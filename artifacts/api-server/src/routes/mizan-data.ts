import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateMizanCommitmentBody,
  CreateMizanCommitmentResponse,
  CreateMizanExpenseBody,
  CreateMizanExpenseResponse,
  DeleteMizanCommitmentParams,
  GetMizanDataResponse,
  ImportMizanGuestDataBody,
  ImportMizanGuestDataResponse,
  SaveMizanJamiyyaBody,
  SaveMizanJamiyyaResponse,
  SetMizanCommitmentPaymentBody,
  SetMizanCommitmentPaymentParams,
  SetMizanCommitmentPaymentResponse,
  UpdateMizanCommitmentBody,
  UpdateMizanCommitmentParams,
  UpdateMizanCommitmentResponse,
  UpdateMizanProfileBody,
  UpdateMizanProfileResponse,
} from "@workspace/api-zod";
import {
  authenticateMizanRequest,
  monthRange,
  MizanSupabaseError,
  mizanSupabaseRest,
  riyadhDateKey,
  riyadhMonthDay,
  supabaseFilter,
  type MizanAuthContext,
} from "../lib/mizan-supabase";

const router: IRouter = Router();
type DbRow = Record<string, unknown>;

const CATEGORY_LABELS: Record<string, string> = {
  food: "أكل",
  transport: "مواصلات",
  shopping: "تسوق",
  other: "أخرى",
};

function numberValue(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function dateValue(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return typeof value === "string" ? value.slice(0, 10) : "";
}

function profileRecord(row: DbRow) {
  const salaryDay = row.salary_day == null ? null : Number(row.salary_day);
  return {
    username: typeof row.username === "string" ? row.username : "",
    displayName: typeof row.display_name === "string" ? row.display_name : null,
    email: typeof row.email === "string" ? row.email : null,
    salary: numberValue(row.salary),
    salaryDay: Number.isInteger(salaryDay) ? salaryDay : null,
  };
}

function paymentRecord(row: DbRow) {
  return {
    id: String(row.id),
    commitmentId: String(row.commitment_id),
    dueDate: dateValue(row.due_date),
    amount: numberValue(row.amount),
    status: row.status === "paid" ? "paid" as const : "unpaid" as const,
    paidAt: typeof row.paid_at === "string" ? row.paid_at : null,
    expenseId: typeof row.expense_id === "string" ? row.expense_id : null,
  };
}

function commitmentRecord(row: DbRow, paidIds: Set<string>) {
  const originalDueDate = dateValue(row.due_date);
  const isMonthly = row.frequency === "monthly";
  const day = Number(originalDueDate.slice(-2));
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as "subscription" | "jamiyya" | "installment",
    amount: numberValue(row.amount),
    // due_date is the existing column used to retain the monthly payment day.
    dueDate: isMonthly && day >= 1 && day <= 28
      ? riyadhMonthDay(day)
      : originalDueDate,
    frequency: row.frequency === "one-time" ? "one-time" as const : "monthly" as const,
    remainingInstallments: row.remaining_installments == null
      ? null
      : numberValue(row.remaining_installments),
    category: typeof row.category === "string" ? row.category : null,
    isPaid: paidIds.has(String(row.id)),
  };
}

function expenseRecord(row: DbRow, paidExpenseIds: Set<string>) {
  return {
    id: String(row.id),
    name: String(row.name),
    amount: numberValue(row.amount),
    spentAt: dateValue(row.spent_at),
    category: typeof row.category === "string" ? row.category : null,
    commitmentId: typeof row.commitment_id === "string" ? row.commitment_id : null,
    isLinkedPaidInstallment: paidExpenseIds.has(String(row.id)),
  };
}

function jamiyyaRecord(row: DbRow) {
  const nextPaymentDate = dateValue(row.next_payment_date);
  return {
    id: String(row.id),
    title: String(row.title),
    phaseLabel: String(row.phase_label),
    turnNumber: numberValue(row.turn_number),
    payoutAmount: numberValue(row.payout_amount),
    contributionAmount: numberValue(row.contribution_amount),
    startsOn: dateValue(row.starts_on) || `${nextPaymentDate.slice(0, 7)}-01`,
    nextPaymentDate,
    completedPayments: numberValue(row.completed_payments),
    totalPayments: numberValue(row.total_payments),
    memberNames: Array.isArray(row.member_names)
      ? row.member_names.filter((name): name is string => typeof name === "string")
      : [],
  };
}

function isObject(value: unknown): value is DbRow {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function records<T>(value: T[] | null): T[] {
  return Array.isArray(value) ? value : [];
}

function query(table: string, filters: Record<string, string>) {
  const search = new URLSearchParams({ select: "*", ...filters });
  return `${table}?${search.toString()}`;
}

function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof MizanSupabaseError)) return fallback;
  if (error.status === 401) return "انتهت جلسة الدخول. سجّلي الدخول من جديد.";
  if (error.status === 403) return "ليس لديك صلاحية لتنفيذ هذا الإجراء.";
  if (error.status === 409 || error.code === "23505") return "هذا السجل موجود مسبقاً.";
  if (error.code === "PGRST204" || error.code === "42703") {
    return "يحتاج جدول mizan_jamiyyah إلى التحديث لإضافة شهر البداية وأسماء الأعضاء.";
  }
  return fallback;
}

function respondWithError(
  req: Request,
  res: Response,
  error: unknown,
  fallback: string,
) {
  const status = error instanceof MizanSupabaseError
    ? error.status >= 500 ? 502 : error.status
    : 500;
  req.log.error(
    { status: error instanceof MizanSupabaseError ? error.status : undefined },
    "Mizan data request failed",
  );
  res.status(status).json({ error: errorMessage(error, fallback) });
}

async function getProfile(auth: MizanAuthContext): Promise<DbRow> {
  const queryPath = query("profiles", {
    id: `eq.${supabaseFilter(auth.userId)}`,
  });
  const existing = records(await mizanSupabaseRest<DbRow[]>(auth, queryPath))[0];
  if (existing) return existing;

  const metaUsername = auth.userMetadata.username;
  const rawUsername = typeof metaUsername === "string"
    ? metaUsername.trim().toLowerCase()
    : auth.email?.toLowerCase().endsWith("@mizan.app")
      ? auth.email.split("@")[0]?.trim().toLowerCase()
      : "";
  const username = rawUsername && /^[a-z0-9][a-z0-9._-]{2,23}$/.test(rawUsername)
    ? rawUsername
    : `user_${auth.userId.replaceAll("-", "").slice(0, 12)}`;
  const created = await mizanSupabaseRest<DbRow[]>(auth, "profiles?select=*", {
    method: "POST",
    body: { id: auth.userId, username, salary: 0 },
    prefer: "return=representation",
  });
  const row = records(created)[0];
  if (row) return row;

  const raced = records(await mizanSupabaseRest<DbRow[]>(auth, queryPath))[0];
  if (!raced) throw new Error("Unable to create profile for authenticated user.");
  return raced;
}

async function authenticated(
  req: Request,
  res: Response,
): Promise<MizanAuthContext | null> {
  return authenticateMizanRequest(req, res);
}

function validateCommitment(body: unknown, update = false) {
  const parsed = (update ? UpdateMizanCommitmentBody : CreateMizanCommitmentBody).safeParse(body);
  if (!parsed.success) {
    return { error: "تحققي من الاسم والمبلغ ويوم الدفع (من 1 إلى 28)." } as const;
  }
  const value = parsed.data;
  if (value.kind === "installment" && !value.remainingInstallments) {
    return { error: "أدخلي عدد الأشهر المتبقية للقسط." } as const;
  }
  return { value } as const;
}

function commitmentDbValues(value: {
  name: string;
  kind: "subscription" | "jamiyya" | "installment";
  amount: number;
  paymentDay: number;
  remainingInstallments?: number | null;
}) {
  return {
    name: value.name.trim(),
    kind: value.kind,
    amount: value.amount,
    due_date: riyadhMonthDay(value.paymentDay),
    frequency: "monthly",
    remaining_installments: value.kind === "installment"
      ? value.remainingInstallments ?? null
      : null,
    category: null,
  };
}

function requestAuth(req: Request, res: Response) {
  return authenticated(req, res);
}

router.get("/mizan/data", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;

  try {
    const today = riyadhDateKey();
    const { currentStart, previousStart, nextStart } = monthRange(today);
    const profilePromise = getProfile(auth);
    const commitmentsPromise = mizanSupabaseRest<DbRow[]>(
      auth,
      query("commitments", {
        user_id: `eq.${supabaseFilter(auth.userId)}`,
        order: "due_date.asc",
      }),
    );
    const expensesPromise = mizanSupabaseRest<DbRow[]>(
      auth,
      query("expenses", {
        user_id: `eq.${supabaseFilter(auth.userId)}`,
        and: `(spent_at.gte.${currentStart},spent_at.lt.${nextStart})`,
        order: "spent_at.desc",
      }),
    );
    const paymentsPromise = mizanSupabaseRest<DbRow[]>(
      auth,
      query("commitment_payments", {
        user_id: `eq.${supabaseFilter(auth.userId)}`,
        status: "eq.paid",
        and: `(due_date.gte.${currentStart},due_date.lt.${nextStart})`,
      }),
    );
    const jamiyyaPromise = mizanSupabaseRest<DbRow[]>(
      auth,
      query("mizan_jamiyyah", {
        user_id: `eq.${supabaseFilter(auth.userId)}`,
        order: "created_at.asc,id.asc",
      }),
    );
    const [profile, commitmentRows, expenseRows, paymentRows, jamiyyaRows] = await Promise.all([
      profilePromise,
      commitmentsPromise,
      expensesPromise,
      paymentsPromise,
      jamiyyaPromise,
    ]);
    const payments = records(paymentRows);
    const paidIds = new Set(payments.map((row) => String(row.commitment_id)));
    const paidExpenseIds = new Set(
      payments
        .map((row) => row.expense_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    );

    // Load the previous month separately so expense summaries use Riyadh calendar dates.
    const previousRows = records(await mizanSupabaseRest<DbRow[]>(
      auth,
      query("expenses", {
        user_id: `eq.${supabaseFilter(auth.userId)}`,
        and: `(spent_at.gte.${previousStart},spent_at.lt.${currentStart})`,
      }),
    ));

    const mappedProfile = profileRecord(profile);
    if (!mappedProfile.displayName && typeof auth.userMetadata.display_name === "string") {
      mappedProfile.displayName = auth.userMetadata.display_name;
    }
    if (!mappedProfile.email && typeof auth.userMetadata.contact_email === "string") {
      mappedProfile.email = auth.userMetadata.contact_email;
    }
    if (!mappedProfile.email && auth.email) mappedProfile.email = auth.email;
    if (mappedProfile.salaryDay == null && auth.userMetadata.salary_day != null) {
      const metadataDay = Number(auth.userMetadata.salary_day);
      if (Number.isInteger(metadataDay) && metadataDay >= 1 && metadataDay <= 31) {
        mappedProfile.salaryDay = metadataDay;
      }
    }

    const jamiyyas = records(jamiyyaRows).map(jamiyyaRecord);
    const payload = {
      profile: mappedProfile,
      commitments: records(commitmentRows).map((row) => commitmentRecord(row, paidIds)),
      expenses: records(expenseRows).map((row) => expenseRecord(row, paidExpenseIds)),
      payments: payments.map(paymentRecord),
      jamiyya: jamiyyas[0] ?? null,
      jamiyyas,
      previousMonthExpenses: previousRows.reduce((sum, row) => sum + numberValue(row.amount), 0),
    };
    const validated = GetMizanDataResponse.safeParse(payload);
    if (!validated.success) {
      req.log.error({ issues: validated.error.issues.length }, "Mizan account response did not match API contract");
      res.status(502).json({ error: "تعذر قراءة بعض بيانات الحساب بشكل صحيح." });
      return;
    }
    res.json(payload);
  } catch (error) {
    respondWithError(req, res, error, "تعذر تحميل بيانات ميزان.");
  }
});

router.put("/mizan/profile", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;
  const parsed = UpdateMizanProfileBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "تحققي من الاسم والبريد والراتب ويوم الراتب." });
    return;
  }
  const { displayName, email, salary, salaryDay } = parsed.data;

  try {
    const result = await mizanSupabaseRest<DbRow[]>(auth, query("profiles", {
      id: `eq.${supabaseFilter(auth.userId)}`,
    }), {
      method: "PATCH",
      body: {
        display_name: displayName.trim(),
        email,
        salary,
        salary_day: salaryDay,
      },
      prefer: "return=representation",
    });
    const row = records(result)[0];
    if (!row) {
      res.status(404).json({ error: "لم يتم العثور على الملف الشخصي." });
      return;
    }
    const profile = profileRecord(row);
    if (!UpdateMizanProfileResponse.safeParse(profile).success) {
      res.status(502).json({ error: "تعذر حفظ بيانات الحساب بشكل صحيح." });
      return;
    }
    res.json(profile);
  } catch (error) {
    respondWithError(req, res, error, "تعذر حفظ بيانات الحساب.");
  }
});

router.post("/mizan/commitments", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;
  const parsed = validateCommitment(req.body);
  if ("error" in parsed) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  try {
    const result = await mizanSupabaseRest<DbRow[]>(auth, "commitments?select=*", {
      method: "POST",
      body: {
        ...commitmentDbValues(parsed.value),
        user_id: auth.userId,
      },
      prefer: "return=representation",
    });
    const row = records(result)[0];
    if (!row) {
      res.status(502).json({ error: "تعذر تأكيد حفظ الالتزام." });
      return;
    }
    const value = commitmentRecord(row, new Set());
    const validation = CreateMizanCommitmentResponse.safeParse(value);
    if (!validation.success) {
      res.status(502).json({ error: "تعذر حفظ الالتزام بشكل صحيح." });
      return;
    }
    res.status(201).json(value);
  } catch (error) {
    respondWithError(req, res, error, "تعذر حفظ الالتزام.");
  }
});

router.patch("/mizan/commitments/:id", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;
  const params = UpdateMizanCommitmentParams.safeParse(req.params);
  const parsed = validateCommitment(req.body, true);
  if (!params.success || "error" in parsed) {
    res.status(400).json({ error: "تحققي من بيانات الالتزام." });
    return;
  }

  try {
    const result = await mizanSupabaseRest<DbRow[]>(auth, query("commitments", {
      id: `eq.${supabaseFilter(params.data.id)}`,
      user_id: `eq.${supabaseFilter(auth.userId)}`,
    }), {
      method: "PATCH",
      body: commitmentDbValues(parsed.value),
      prefer: "return=representation",
    });
    const row = records(result)[0];
    if (!row) {
      res.status(404).json({ error: "لم يتم العثور على الالتزام." });
      return;
    }
    const value = commitmentRecord(row, new Set());
    if (!UpdateMizanCommitmentResponse.safeParse(value).success) {
      res.status(502).json({ error: "تعذر تحديث الالتزام بشكل صحيح." });
      return;
    }
    res.json(value);
  } catch (error) {
    respondWithError(req, res, error, "تعذر تحديث الالتزام.");
  }
});

router.delete("/mizan/commitments/:id", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;
  const params = DeleteMizanCommitmentParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "معرّف الالتزام غير صالح." });
    return;
  }
  try {
    const result = await mizanSupabaseRest<DbRow[]>(auth, query("commitments", {
      id: `eq.${supabaseFilter(params.data.id)}`,
      user_id: `eq.${supabaseFilter(auth.userId)}`,
    }), {
      method: "DELETE",
      prefer: "return=representation",
    });
    if (!records(result).length) {
      res.status(404).json({ error: "لم يتم العثور على الالتزام." });
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    respondWithError(req, res, error, "تعذر حذف الالتزام.");
  }
});

router.put("/mizan/commitments/:id/payment", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;
  const params = SetMizanCommitmentPaymentParams.safeParse(req.params);
  const parsed = SetMizanCommitmentPaymentBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "حالة الدفعة غير صالحة." });
    return;
  }

  try {
    const commitmentRows = await mizanSupabaseRest<DbRow[]>(auth, query("commitments", {
      id: `eq.${supabaseFilter(params.data.id)}`,
      user_id: `eq.${supabaseFilter(auth.userId)}`,
    }));
    const commitment = records(commitmentRows)[0];
    if (!commitment) {
      res.status(404).json({ error: "لم يتم العثور على الالتزام." });
      return;
    }
    const day = Number(dateValue(commitment.due_date).slice(-2));
    if (day < 1 || day > 28) {
      res.status(400).json({ error: "موعد دفع الالتزام غير صالح." });
      return;
    }
    const dueDate = riyadhMonthDay(day);
    const cycleQuery = query("commitment_payments", {
      commitment_id: `eq.${supabaseFilter(params.data.id)}`,
      user_id: `eq.${supabaseFilter(auth.userId)}`,
      due_date: `eq.${dueDate}`,
    });

    if (parsed.data.paid) {
      const result = await mizanSupabaseRest<DbRow[]>(auth, `${cycleQuery}&on_conflict=commitment_id,due_date`, {
        method: "POST",
        body: {
          user_id: auth.userId,
          commitment_id: params.data.id,
          due_date: dueDate,
          amount: numberValue(commitment.amount),
          status: "paid",
          paid_at: new Date().toISOString(),
        },
        prefer: "resolution=merge-duplicates,return=representation",
      });
      const row = records(result)[0];
      if (!row) {
        res.status(502).json({ error: "تعذر تسجيل الدفعة." });
        return;
      }
      const value = paymentRecord(row);
      if (!SetMizanCommitmentPaymentResponse.safeParse(value).success) {
        res.status(502).json({ error: "تعذر تأكيد حالة الدفعة." });
        return;
      }
      res.json(value);
      return;
    }

    const currentRows = records(await mizanSupabaseRest<DbRow[]>(auth, cycleQuery));
    const current = currentRows[0];
    if (!current) {
      res.status(404).json({ error: "لا توجد دفعة مسجلة لهذا الشهر." });
      return;
    }
    if (typeof current.expense_id === "string") {
      res.status(409).json({ error: "لا يمكن إلغاء الدفع بعد ربطه بمصروف مسجل." });
      return;
    }
    const updated = await mizanSupabaseRest<DbRow[]>(auth, query("commitment_payments", {
      id: `eq.${supabaseFilter(String(current.id))}`,
      user_id: `eq.${supabaseFilter(auth.userId)}`,
      expense_id: "is.null",
      status: "eq.paid",
    }), {
      method: "PATCH",
      body: { status: "unpaid", paid_at: null },
      prefer: "return=representation",
    });
    const row = records(updated)[0];
    if (!row) {
      res.status(409).json({ error: "تغيرت حالة الدفعة. حدّثي الصفحة وحاولي مجدداً." });
      return;
    }
    res.json(paymentRecord(row));
  } catch (error) {
    respondWithError(req, res, error, "تعذر تحديث حالة الدفعة.");
  }
});

router.post("/mizan/expenses", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;
  const parsed = CreateMizanExpenseBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "أدخلي مبلغاً أكبر من صفر واختاري فئة المصروف." });
    return;
  }
  const explicitName = parsed.data.name?.trim() ?? "";
  const note = parsed.data.note?.trim() ?? "";
  const name = (explicitName || note || `مصروف ${CATEGORY_LABELS[parsed.data.category]}`).slice(0, 80);
  const spentAt = parsed.data.spentAt
    ? parsed.data.spentAt.toISOString().slice(0, 10)
    : riyadhDateKey();
  try {
    const result = await mizanSupabaseRest<DbRow[]>(auth, "expenses?select=*", {
      method: "POST",
      body: {
        user_id: auth.userId,
        name,
        amount: parsed.data.amount,
        spent_at: spentAt,
        category: parsed.data.category,
        commitment_id: null,
      },
      prefer: "return=representation",
    });
    const row = records(result)[0];
    if (!row) {
      res.status(502).json({ error: "تعذر تأكيد حفظ المصروف." });
      return;
    }
    const value = expenseRecord(row, new Set());
    if (!CreateMizanExpenseResponse.safeParse(value).success) {
      res.status(502).json({ error: "تعذر حفظ المصروف بشكل صحيح." });
      return;
    }
    res.status(201).json(value);
  } catch (error) {
    respondWithError(req, res, error, "تعذر حفظ المصروف.");
  }
});

router.put("/mizan/jamiyya", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;
  const parsed = SaveMizanJamiyyaBody.safeParse(req.body);
  const startsOn = parsed.success && parsed.data.startsOn ? dateValue(parsed.data.startsOn) : "";
  const nextPaymentDate = parsed.success ? dateValue(parsed.data.nextPaymentDate) : "";
  if (
    !parsed.success ||
    parsed.data.completedPayments > parsed.data.totalPayments ||
    parsed.data.turnNumber > parsed.data.totalPayments ||
    Boolean(startsOn && nextPaymentDate && startsOn > nextPaymentDate)
  ) {
    res.status(400).json({ error: "تحققي من أرقام ملخص الجمعية." });
    return;
  }
  try {
    const body: DbRow = {
      user_id: auth.userId,
      title: parsed.data.title.trim(),
      phase_label: parsed.data.phaseLabel.trim(),
      turn_number: parsed.data.turnNumber,
      payout_amount: parsed.data.payoutAmount,
      contribution_amount: parsed.data.contributionAmount,
      next_payment_date: dateValue(parsed.data.nextPaymentDate),
      completed_payments: parsed.data.completedPayments,
      total_payments: parsed.data.totalPayments,
    };
    if (startsOn) body.starts_on = startsOn;
    if (parsed.data.memberNames) body.member_names = parsed.data.memberNames.map((name) => name.trim());
    const isUpdate = Boolean(parsed.data.id);
    const target = isUpdate
      ? query("mizan_jamiyyah", {
        id: `eq.${supabaseFilter(parsed.data.id!)}`,
        user_id: `eq.${supabaseFilter(auth.userId)}`,
      })
      : query("mizan_jamiyyah", {});
    const result = await mizanSupabaseRest<DbRow[]>(auth, target, {
      method: isUpdate ? "PATCH" : "POST",
      body,
      prefer: "return=representation",
    });
    const row = records(result)[0];
    if (!row) {
      res.status(isUpdate ? 404 : 502).json({ error: isUpdate ? "الجمعية غير موجودة." : "تعذر تأكيد حفظ ملخص الجمعية." });
      return;
    }
    const value = jamiyyaRecord(row);
    if (!SaveMizanJamiyyaResponse.safeParse(value).success) {
      res.status(502).json({ error: "تعذر حفظ ملخص الجمعية بشكل صحيح." });
      return;
    }
    res.json(value);
  } catch (error) {
    respondWithError(req, res, error, "تعذر حفظ ملخص الجمعية.");
  }
});

router.post("/mizan/import-guest", async (req, res): Promise<void> => {
  const auth = await requestAuth(req, res);
  if (!auth) return;
  const parsed = ImportMizanGuestDataBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "تعذر نقل بعض بيانات الضيف لأنها غير صالحة." });
    return;
  }
  const { salary, commitments, expenses } = parsed.data;
  try {
    if (salary !== null) {
      const updated = await mizanSupabaseRest<DbRow[]>(auth, query("profiles", {
        id: `eq.${supabaseFilter(auth.userId)}`,
      }), {
        method: "PATCH",
        body: { salary },
        prefer: "return=representation",
      });
      if (!records(updated).length) throw new Error("Profile salary was not updated.");
    }
    if (commitments.length) {
      await mizanSupabaseRest<DbRow[]>(auth, "commitments?on_conflict=id", {
        method: "POST",
        body: commitments.map((row) => ({
          id: row.id,
          user_id: auth.userId,
          name: row.name.trim(),
          kind: row.kind,
          amount: row.amount,
          due_date: dateValue(row.dueDate),
          frequency: row.frequency,
          remaining_installments: row.remainingInstallments ?? null,
          category: row.category ?? null,
        })),
        prefer: "resolution=merge-duplicates,return=minimal",
      });
    }
    if (expenses.length) {
      await mizanSupabaseRest<DbRow[]>(auth, "expenses?on_conflict=id", {
        method: "POST",
        body: expenses.map((row) => ({
          id: row.id,
          user_id: auth.userId,
          name: row.name.trim(),
          amount: row.amount,
          spent_at: dateValue(row.spentAt),
          category: row.category ?? null,
          commitment_id: row.commitmentId ?? null,
        })),
        prefer: "resolution=merge-duplicates,return=minimal",
      });
    }
    const response = { imported: true };
    if (!ImportMizanGuestDataResponse.safeParse(response).success) {
      res.status(502).json({ error: "تعذر تأكيد نقل بيانات الضيف." });
      return;
    }
    res.json(response);
  } catch (error) {
    respondWithError(req, res, error, "تعذر نقل بيانات الضيف. بقيت محفوظة على هذا الجهاز.");
  }
});

export default router;
