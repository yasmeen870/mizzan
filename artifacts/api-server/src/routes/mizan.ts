import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODEL = "openai/gpt-6-luna";
const VALID_KINDS = new Set(["purchase", "installment", "subscription", "jamiyya"]);

type PurchaseKind = "purchase" | "installment" | "subscription" | "jamiyya";
type PurchaseVerdict = "yes" | "tight" | "no";

type PurchaseAdviceInput = {
  itemName: string;
  kind: PurchaseKind;
  amount: number;
  salary: number;
  commitmentsTotal: number;
  expensesTotal: number;
  linkedPaidAmount: number;
  jamiyyaContribution: number | null;
  jamiyyaTurnNumber: number | null;
};

const KIND_LABELS: Record<PurchaseKind, string> = {
  purchase: "شراء مباشر",
  installment: "قسط شهري",
  subscription: "اشتراك شهري",
  jamiyya: "مساهمة جمعية",
};

const VERDICT_LABELS: Record<PurchaseVerdict, string> = {
  yes: "تقدرين تشترينه",
  tight: "تقدرين، لكن الهامش ضيق",
  no: "الأفضل تنتظرين",
};

function roundMoney(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

function parseInput(body: unknown): PurchaseAdviceInput | null {
  if (!body || typeof body !== "object") return null;
  const raw = body as Record<string, unknown>;

  const kind = typeof raw.kind === "string" && VALID_KINDS.has(raw.kind)
    ? (raw.kind as PurchaseKind)
    : "purchase";

  const itemName = typeof raw.itemName === "string"
    ? raw.itemName.trim().slice(0, 80)
    : "";

  const amount = asFiniteNumber(raw.amount);
  const salary = asFiniteNumber(raw.salary);
  const commitmentsTotal = asFiniteNumber(raw.commitmentsTotal);
  const expensesTotal = asFiniteNumber(raw.expensesTotal);
  const linkedPaidAmount = asFiniteNumber(raw.linkedPaidAmount ?? 0);

  if (
    amount === null || amount <= 0 || amount > 1_000_000 ||
    salary === null || salary <= 0 || salary > 1_000_000 ||
    commitmentsTotal === null || commitmentsTotal < 0 || commitmentsTotal > 1_000_000 ||
    expensesTotal === null || expensesTotal < 0 || expensesTotal > 1_000_000 ||
    linkedPaidAmount === null || linkedPaidAmount < 0 || linkedPaidAmount > 1_000_000
  ) {
    return null;
  }

  const jamiyyaContribution = raw.jamiyyaContribution == null
    ? null
    : asFiniteNumber(raw.jamiyyaContribution);
  const jamiyyaTurnNumber = raw.jamiyyaTurnNumber == null
    ? null
    : asFiniteNumber(raw.jamiyyaTurnNumber);

  return {
    itemName,
    kind,
    amount: roundMoney(amount),
    salary: roundMoney(salary),
    commitmentsTotal: roundMoney(commitmentsTotal),
    expensesTotal: roundMoney(expensesTotal),
    linkedPaidAmount: roundMoney(linkedPaidAmount),
    jamiyyaContribution: jamiyyaContribution !== null && jamiyyaContribution >= 0
      ? roundMoney(jamiyyaContribution)
      : null,
    jamiyyaTurnNumber: jamiyyaTurnNumber !== null && jamiyyaTurnNumber > 0
      ? Math.floor(jamiyyaTurnNumber)
      : null,
  };
}

function formatKwd(value: number): string {
  return new Intl.NumberFormat("ar-KW", { maximumFractionDigits: 2 }).format(value);
}

router.post("/mizan/purchase-advice", async (req, res) => {
  const input = parseInput(req.body);
  if (!input) {
    res.status(400).json({ error: "يرجى إدخال مبلغ صحيح وراتب شهري لحساب القرار." });
    return;
  }

  const currentRemaining = roundMoney(
    input.salary - input.commitmentsTotal - input.expensesTotal + input.linkedPaidAmount,
  );
  const remainingAfter = roundMoney(currentRemaining - input.amount);
  const bufferRatio = input.salary > 0 ? remainingAfter / input.salary : 0;

  let verdict: PurchaseVerdict;
  if (input.amount > currentRemaining) {
    verdict = "no";
  } else if (bufferRatio >= 0.15) {
    verdict = "yes";
  } else {
    verdict = "tight";
  }

  const deterministic = {
    verdict,
    verdictLabel: VERDICT_LABELS[verdict],
    currentRemaining,
    remainingAfter,
    model: OPENROUTER_MODEL,
  };

  const apiKey = process.env.AI_CHAT_KEY?.trim();
  if (!apiKey) {
    res.json({
      ...deterministic,
      aiAvailable: false,
      aiExplanation: null,
      aiError: "مفتاح الذكاء الاصطناعي غير مضبوط حالياً، وعرضنا لك الحساب الدقيق أعلاه.",
    });
    return;
  }

  const jamiyyaNote = input.jamiyyaContribution
    ? `مساهمة الجمعية الشهرية الحالية: ${formatKwd(input.jamiyyaContribution)} د.ك${input.jamiyyaTurnNumber ? ` (الدور رقم ${input.jamiyyaTurnNumber})` : ""}.`
    : "لا توجد جمعية مسجلة حالياً.";

  const userPrompt = [
    `النوع: ${KIND_LABELS[input.kind]}`,
    input.itemName ? `البند: ${input.itemName}` : "البند: غير محدد",
    `المبلغ المطلوب: ${formatKwd(input.amount)} د.ك`,
    `الراتب الشهري: ${formatKwd(input.salary)} د.ك`,
    `الالتزامات الشهرية المتوقعة: ${formatKwd(input.commitmentsTotal)} د.ك`,
    `المصاريف الفعلية هذا الشهر: ${formatKwd(input.expensesTotal)} د.ك`,
    jamiyyaNote,
    `المتبقي الحالي قبل القرار: ${formatKwd(currentRemaining)} د.ك`,
    `المتبقي بعد القرار: ${formatKwd(remainingAfter)} د.ك`,
    `الحكم الحسابي المعتمد (لا تغيّره ولا تناقضه): ${VERDICT_LABELS[verdict]}`,
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://mizan.replit.app",
        "X-Title": "Mizan",
      },
      body: JSON.stringify({
        model: OPENROUTER_MODEL,
        max_tokens: 512,
        temperature: 0.3,
        messages: [
          {
            role: "system",
            content:
              "أنت مستشار مالي شخصي هادئ وودود لتطبيق ميزان في الخليج. خاطب المستخدمة بصيغة مؤنثة لطيفة وواضحة بالعربية. التزم تماماً بالأرقام والحكم الحسابي المعطى دون إعادة حساب أو تناقض. اكتب فقرة قصيرة من جملتين إلى ثلاث جمل فقط تشرح السبب وتذكر كم سيبقى معها آخر الشهر، وبنصيحة عملية هادئة دون رموز تعبيرية أو تنسيق ماركداون.",
          },
          {
            role: "user",
            content: userPrompt,
          },
        ],
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      logger.warn({ status: response.status }, "OpenRouter purchase advice request failed");
      res.json({
        ...deterministic,
        aiAvailable: false,
        aiExplanation: null,
        aiError: "تعذّر الحصول على شرح الذكاء الاصطناعي حالياً، لكن الحساب الدقيق أعلاه جاهز.",
      });
      return;
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const explanation = payload.choices?.[0]?.message?.content?.trim() ?? "";

    if (!explanation) {
      res.json({
        ...deterministic,
        aiAvailable: false,
        aiExplanation: null,
        aiError: "لم يصل شرح من الذكاء الاصطناعي، لكن الحساب الدقيق أعلاه جاهز.",
      });
      return;
    }

    res.json({
      ...deterministic,
      aiAvailable: true,
      aiExplanation: explanation,
      aiError: null,
    });
  } catch (error) {
    clearTimeout(timeout);
    logger.warn(
      { err: error instanceof Error ? error.message : "unknown_error" },
      "OpenRouter purchase advice request threw",
    );
    res.json({
      ...deterministic,
      aiAvailable: false,
      aiExplanation: null,
      aiError: "تعذّر الاتصال بخدمة الذكاء الاصطناعي حالياً، لكن الحساب الدقيق أعلاه جاهز.",
    });
  }
});

export default router;
