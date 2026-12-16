import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateMizanJamiyyaGroupBody,
  CreateMizanJamiyyaGroupResponse,
  CreateMizanJamiyyaMemberBody,
  CreateMizanJamiyyaMemberParams,
  CreateMizanJamiyyaMemberResponse,
  GetMizanJamiyyaDetailParams,
  GetMizanJamiyyaDetailResponse,
  GetMizanJamiyyasResponse,
  SetMizanJamiyyaPaymentBody,
  SetMizanJamiyyaPaymentParams,
  SetMizanJamiyyaPaymentResponse,
  UpdateMizanJamiyyaMemberBody,
  UpdateMizanJamiyyaMemberParams,
  UpdateMizanJamiyyaMemberResponse,
} from "@workspace/api-zod";
import {
  authenticateMizanRequest,
  MizanSupabaseError,
  mizanSupabaseRest,
  supabaseFilter,
  type MizanAuthContext,
} from "../lib/mizan-supabase";

const router: IRouter = Router();
type DbRow = Record<string, unknown>;
const SAFE_SELECT_COLUMNS: Record<string, string> = {
  mizan_jamiyya_groups: "id,title,monthly_contribution,starts_on,owner_name,stage,payout_amount,next_payment_date,completed_payments,total_payments,created_at",
  mizan_jamiyya_members: "id,group_id,display_name,is_owner,role,payout_month,joined_on,created_at",
  mizan_jamiyya_payments: "group_id,member_id,cycle_month,amount,status,paid_at,created_at,updated_at",
};

function records(value: unknown): DbRow[] {
  return Array.isArray(value)
    ? value.filter((row): row is DbRow => Boolean(row && typeof row === "object" && !Array.isArray(row)))
    : [];
}

function firstRecord(value: unknown): DbRow | null {
  if (Array.isArray(value)) return records(value)[0] ?? null;
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as DbRow
    : null;
}

function numberValue(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function dateValue(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 10) : "";
}

function dateKey(value: Date | string): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

function isMonthStart(value: Date | string): boolean {
  const key = dateKey(value);
  return /^\d{4}-\d{2}-01$/.test(key) && !Number.isNaN(Date.parse(`${key}T00:00:00.000Z`));
}

function isValidDate(value: Date | string): boolean {
  const key = dateKey(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const date = new Date(`${key}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === key;
}

function query(table: string, filters: Record<string, string>) {
  return `${table}?${new URLSearchParams({
    select: SAFE_SELECT_COLUMNS[table] ?? "*",
    ...filters,
  }).toString()}`;
}

function jamiyyaError(
  req: Request,
  res: Response,
  error: unknown,
  fallback: string,
  notFoundMessage = "لم يتم العثور على الجمعية أو العضو.",
): void {
  const supabaseError = error instanceof MizanSupabaseError ? error : null;
  let status = supabaseError?.status ?? 500;
  let message = fallback;

  if (supabaseError?.code === "P0002") {
    status = 404;
    message = notFoundMessage;
  } else if (supabaseError?.code === "23505" || status === 409) {
    status = 409;
    message = "العضو موجود بالفعل أو شهر الاستلام مخصص لعضو آخر.";
  } else if (supabaseError?.code === "22023") {
    status = 400;
    message = "راجعي توافق تاريخ الدفعة أو رقم الدور مع إجمالي الدفعات.";
  } else if (supabaseError?.status === 401) {
    message = "انتهت جلسة الدخول. سجّلي الدخول من جديد.";
  } else if (supabaseError?.status === 403 || supabaseError?.code === "42501") {
    status = 403;
    message = "ليس لديك صلاحية لتنفيذ هذا الإجراء.";
  } else if (
    supabaseError?.code === "PGRST202" ||
    supabaseError?.code === "PGRST203" ||
    supabaseError?.code === "PGRST205" ||
    supabaseError?.code === "PGRST204"
  ) {
    status = 503;
    message = "لم يتم إعداد مخطط الجمعيات في قاعدة بيانات ميزان بعد.";
  } else if (status >= 500) {
    status = 502;
  }

  req.log.error(
    { status: supabaseError?.status, code: supabaseError?.code },
    "Mizan jamiyya request failed",
  );
  res.status(status).json({ error: message });
}

async function authenticated(
  req: Request,
  res: Response,
): Promise<MizanAuthContext | null> {
  return authenticateMizanRequest(req, res);
}

type GroupWithMembers = {
  group: DbRow;
  members: DbRow[];
};

async function loadGroup(
  auth: MizanAuthContext,
  groupId: string,
): Promise<GroupWithMembers | null> {
  const groupRows = await mizanSupabaseRest<DbRow[]>(
    auth,
    query("mizan_jamiyya_groups", {
      id: `eq.${supabaseFilter(groupId)}`,
      limit: "1",
    }),
  );
  const group = records(groupRows)[0];
  if (!group) return null;

  const memberRows = await mizanSupabaseRest<DbRow[]>(
    auth,
    query("mizan_jamiyya_members", {
      group_id: `eq.${supabaseFilter(groupId)}`,
      order: "payout_month.asc,created_at.asc",
    }),
  );
  return { group, members: records(memberRows) };
}

async function canManageJamiyya(auth: MizanAuthContext, groupId: string): Promise<boolean> {
  const result = await mizanSupabaseRest<unknown>(
    auth,
    "rpc/mizan_can_manage_jamiyya",
    { method: "POST", body: { p_group_id: groupId } },
  );
  return result === true || (Array.isArray(result) && result[0] === true);
}

function groupRecord(group: DbRow, members: DbRow[], canManage: boolean) {
  const contribution = numberValue(group.monthly_contribution);
  const ownerMember = members.find((member) => member.is_owner === true);
  const startsOn = dateValue(group.starts_on);
  const ownerPayoutMonth = ownerMember?.payout_month ? dateValue(ownerMember.payout_month) : startsOn;
  const startDate = new Date(`${startsOn}T00:00:00.000Z`);
  const ownerDate = new Date(`${ownerPayoutMonth}T00:00:00.000Z`);
  const turnNumber = Number.isNaN(startDate.getTime()) || Number.isNaN(ownerDate.getTime())
    ? 1
    : Math.max(1, (ownerDate.getUTCFullYear() - startDate.getUTCFullYear()) * 12
      + ownerDate.getUTCMonth() - startDate.getUTCMonth() + 1);

  return {
    id: String(group.id),
    title: String(group.title),
    monthlyContribution: contribution,
    startsOn,
    ownerName: typeof group.owner_name === "string" ? group.owner_name : "منسقة الجمعية",
    memberCount: members.length,
    turnNumber,
    stage: group.stage === "completed" || group.stage === "paused" ? group.stage : "ongoing",
    payoutAmount: numberValue(group.payout_amount),
    nextPaymentDate: dateValue(group.next_payment_date),
    completedPayments: numberValue(group.completed_payments),
    totalPayments: numberValue(group.total_payments),
    canManage,
  };
}

function memberRecord(member: DbRow, monthlyPayout: number) {
  return {
    id: String(member.id),
    displayName: String(member.display_name),
    isOwner: member.is_owner === true,
    role: member.role === "organizer" ? "organizer" as const : "member" as const,
    payoutMonth: member.payout_month ? dateValue(member.payout_month) : null,
    joinedOn: dateValue(member.joined_on),
    payoutAmount: monthlyPayout,
  };
}

function memberPayoutAmount(member: DbRow, members: DbRow[], group: DbRow): number {
  if (member.is_owner === true) return numberValue(group.payout_amount);
  const payoutMonth = dateValue(member.payout_month);
  const contributors = members.filter(
    (candidate) => dateValue(candidate.joined_on) <= payoutMonth,
  ).length;
  return numberValue(group.monthly_contribution) * contributors;
}

router.get("/mizan/jamiyyas", async (req, res): Promise<void> => {
  const auth = await authenticated(req, res);
  if (!auth) return;

  try {
    const groupRows = records(await mizanSupabaseRest<DbRow[]>(
      auth,
      query("mizan_jamiyya_groups", { order: "starts_on.asc,created_at.asc" }),
    ));
    const payload = await Promise.all(groupRows.map(async (group) => {
      const groupId = String(group.id);
      const [loaded, canManage] = await Promise.all([
        loadGroup(auth, groupId),
        canManageJamiyya(auth, groupId),
      ]);
      return loaded ? groupRecord(loaded.group, loaded.members, canManage) : null;
    }));
    const result = payload.filter((row) => row !== null);
    if (!GetMizanJamiyyasResponse.safeParse(result).success) {
      res.status(502).json({ error: "تعذر قراءة بيانات الجمعيات بشكل صحيح." });
      return;
    }
    res.json(result);
  } catch (error) {
    jamiyyaError(req, res, error, "تعذر تحميل الجمعيات.");
  }
});

router.post("/mizan/jamiyyas", async (req, res): Promise<void> => {
  const auth = await authenticated(req, res);
  if (!auth) return;
  const parsed = CreateMizanJamiyyaGroupBody.safeParse(req.body);
  if (
    !parsed.success ||
    !isMonthStart(parsed.data.startsOn) ||
    !isValidDate(parsed.data.nextPaymentDate) ||
    dateKey(parsed.data.nextPaymentDate) < dateKey(parsed.data.startsOn)
  ) {
    res.status(400).json({ error: "أدخلي تفاصيل الجمعية وتاريخ الدفعة القادمة بشكل صحيح." });
    return;
  }

  try {
    const created = await mizanSupabaseRest<unknown>(
      auth,
      "rpc/mizan_create_jamiyya_group",
      {
        method: "POST",
        body: {
          p_title: parsed.data.title.trim(),
          p_monthly_contribution: parsed.data.monthlyContribution,
          p_starts_on: dateKey(parsed.data.startsOn),
          p_turn_number: parsed.data.turnNumber,
          p_stage: parsed.data.stage,
          p_payout_amount: parsed.data.payoutAmount,
          p_next_payment_date: dateKey(parsed.data.nextPaymentDate),
          p_completed_payments: parsed.data.completedPayments,
          p_total_payments: parsed.data.totalPayments,
        },
      },
    );
    const groupRow = firstRecord(created);
    if (!groupRow || typeof groupRow.id !== "string") {
      res.status(502).json({ error: "تعذر تأكيد إنشاء الجمعية." });
      return;
    }
    const loaded = await loadGroup(auth, String(groupRow.id));
    if (!loaded) {
      res.status(502).json({ error: "تم إنشاء الجمعية لكن تعذر تحميل تفاصيلها." });
      return;
    }
    const value = groupRecord(
      loaded.group,
      loaded.members,
      await canManageJamiyya(auth, String(groupRow.id)),
    );
    if (!CreateMizanJamiyyaGroupResponse.safeParse(value).success) {
      res.status(502).json({ error: "تعذر إنشاء الجمعية بشكل صحيح." });
      return;
    }
    res.status(201).json(value);
  } catch (error) {
    jamiyyaError(req, res, error, "تعذر إنشاء الجمعية.");
  }
});

router.get("/mizan/jamiyyas/:groupId/cycles/:cycleMonth", async (req, res): Promise<void> => {
  const auth = await authenticated(req, res);
  if (!auth) return;
  const params = GetMizanJamiyyaDetailParams.safeParse(req.params);
  if (!params.success || !isMonthStart(params.data.cycleMonth)) {
    res.status(400).json({ error: "اختاري شهراً صحيحاً." });
    return;
  }

  try {
    const loaded = await loadGroup(auth, params.data.groupId);
    if (!loaded) {
      res.status(404).json({ error: "لم يتم العثور على الجمعية، أو لا تملكين صلاحية عرضها." });
      return;
    }
    const cycleMonth = dateKey(params.data.cycleMonth);
    if (cycleMonth < dateValue(loaded.group.starts_on)) {
      res.status(400).json({ error: "شهر المتابعة يسبق بداية الجمعية." });
      return;
    }
    const paymentRows = records(await mizanSupabaseRest<DbRow[]>(
      auth,
      query("mizan_jamiyya_payments", {
        group_id: `eq.${supabaseFilter(params.data.groupId)}`,
        cycle_month: `eq.${cycleMonth}`,
      }),
    ));
    const paymentByMember = new Map(paymentRows.map((payment) => [String(payment.member_id), payment]));
    const groupPayload = groupRecord(
      loaded.group,
      loaded.members,
      await canManageJamiyya(auth, params.data.groupId),
    );
    const payments = loaded.members.map((member) => {
      const stored = paymentByMember.get(String(member.id));
      const notDue = dateValue(member.joined_on) > cycleMonth;
      const paid = !notDue && stored?.status === "paid";
      return {
        memberId: String(member.id),
        memberName: String(member.display_name),
        cycleMonth,
        amount: notDue ? 0 : stored ? numberValue(stored.amount) : groupPayload.monthlyContribution,
        status: notDue ? "not_due" as const : paid ? "paid" as const : "unpaid" as const,
        paidAt: paid && typeof stored?.paid_at === "string" ? stored.paid_at : null,
      };
    });
    const result = {
      group: groupPayload,
      members: loaded.members.map((member) => memberRecord(
        member,
        memberPayoutAmount(member, loaded.members, loaded.group),
      )),
      payments,
      cycleMonth,
      collectedAmount: payments.reduce(
        (total, payment) => total + (payment.status === "paid" ? payment.amount : 0),
        0,
      ),
      remainingAmount: payments.reduce(
        (total, payment) => total + (payment.status === "unpaid" ? payment.amount : 0),
        0,
      ),
    };
    if (!GetMizanJamiyyaDetailResponse.safeParse(result).success) {
      res.status(502).json({ error: "تعذر قراءة تفاصيل الجمعية بشكل صحيح." });
      return;
    }
    res.json(result);
  } catch (error) {
    jamiyyaError(req, res, error, "تعذر تحميل تفاصيل الجمعية.");
  }
});

router.post("/mizan/jamiyyas/:groupId/members", async (req, res): Promise<void> => {
  const auth = await authenticated(req, res);
  if (!auth) return;
  const params = CreateMizanJamiyyaMemberParams.safeParse(req.params);
  const parsed = CreateMizanJamiyyaMemberBody.safeParse(req.body);
  if (!params.success || !parsed.success || !isMonthStart(parsed.data.payoutMonth)) {
    res.status(400).json({ error: "أدخلي اسم العضو وشهر القبض بشكل صحيح." });
    return;
  }

  try {
    const loaded = await loadGroup(auth, params.data.groupId);
    if (!loaded) {
      res.status(404).json({ error: "لم يتم العثور على الجمعية." });
      return;
    }
    if (dateKey(parsed.data.payoutMonth) < dateValue(loaded.group.starts_on)) {
      res.status(400).json({ error: "شهر الاستلام يجب أن يكون في بداية الجمعية أو بعدها." });
      return;
    }
    const inserted = records(await mizanSupabaseRest<DbRow[]>(
      auth,
        "mizan_jamiyya_members?select=id,group_id,display_name,is_owner,role,payout_month,joined_on,created_at",
      {
        method: "POST",
        body: {
          group_id: params.data.groupId,
          display_name: parsed.data.displayName.trim(),
          payout_month: dateKey(parsed.data.payoutMonth),
        },
        prefer: "return=representation",
      },
    ))[0];
    if (!inserted) {
      res.status(502).json({ error: "تعذر تأكيد إضافة العضو." });
      return;
    }
    const updatedGroup = await loadGroup(auth, params.data.groupId);
    if (!updatedGroup) {
      res.status(404).json({ error: "لم يتم العثور على الجمعية." });
      return;
    }
    const value = memberRecord(
      inserted,
      memberPayoutAmount(inserted, updatedGroup.members, updatedGroup.group),
    );
    if (!CreateMizanJamiyyaMemberResponse.safeParse(value).success) {
      res.status(502).json({ error: "تعذر إضافة العضو بشكل صحيح." });
      return;
    }
    res.status(201).json(value);
  } catch (error) {
    jamiyyaError(req, res, error, "تعذر إضافة العضو.");
  }
});

router.patch("/mizan/jamiyyas/:groupId/members/:memberId", async (req, res): Promise<void> => {
  const auth = await authenticated(req, res);
  if (!auth) return;
  const params = UpdateMizanJamiyyaMemberParams.safeParse(req.params);
  const parsed = UpdateMizanJamiyyaMemberBody.safeParse(req.body);
  if (!params.success || !parsed.success || Object.keys(parsed.data).length === 0) {
    res.status(400).json({ error: "اختاري الدور أو شهر القبض أو الاسم لتحديثه." });
    return;
  }
  if (parsed.data.payoutMonth && !isMonthStart(parsed.data.payoutMonth)) {
    res.status(400).json({ error: "اختاري أول يوم من شهر القبض." });
    return;
  }

  const update: DbRow = {};
  if (parsed.data.displayName !== undefined) update.display_name = parsed.data.displayName.trim();
  if (parsed.data.role !== undefined) update.role = parsed.data.role;
  if (parsed.data.payoutMonth !== undefined) update.payout_month = dateKey(parsed.data.payoutMonth);

  try {
    const loadedBeforeUpdate = await loadGroup(auth, params.data.groupId);
    if (!loadedBeforeUpdate) {
      res.status(404).json({ error: "لم يتم العثور على الجمعية." });
      return;
    }
    if (
      parsed.data.payoutMonth &&
      dateKey(parsed.data.payoutMonth) < dateValue(loadedBeforeUpdate.group.starts_on)
    ) {
      res.status(400).json({ error: "شهر الاستلام يجب أن يكون في بداية الجمعية أو بعدها." });
      return;
    }
    const updated = records(await mizanSupabaseRest<DbRow[]>(
      auth,
      query("mizan_jamiyya_members", {
        id: `eq.${supabaseFilter(params.data.memberId)}`,
        group_id: `eq.${supabaseFilter(params.data.groupId)}`,
      }),
      {
        method: "PATCH",
        body: update,
        prefer: "return=representation",
      },
    ))[0];
    if (!updated) {
      res.status(404).json({ error: "لم يتم العثور على العضو." });
      return;
    }
    const loaded = await loadGroup(auth, params.data.groupId);
    if (!loaded) {
      res.status(404).json({ error: "لم يتم العثور على الجمعية." });
      return;
    }
    const value = memberRecord(
      updated,
      memberPayoutAmount(updated, loaded.members, loaded.group),
    );
    if (!UpdateMizanJamiyyaMemberResponse.safeParse(value).success) {
      res.status(502).json({ error: "تعذر تحديث العضو بشكل صحيح." });
      return;
    }
    res.json(value);
  } catch (error) {
    jamiyyaError(req, res, error, "تعذر تحديث بيانات العضو.");
  }
});

router.put("/mizan/jamiyyas/:groupId/payments/:memberId", async (req, res): Promise<void> => {
  const auth = await authenticated(req, res);
  if (!auth) return;
  const params = SetMizanJamiyyaPaymentParams.safeParse(req.params);
  const parsed = SetMizanJamiyyaPaymentBody.safeParse(req.body);
  if (!params.success || !parsed.success || !isMonthStart(parsed.data.cycleMonth)) {
    res.status(400).json({ error: "اختاري شهراً صحيحاً وحالة الدفع." });
    return;
  }

  try {
    const saved = await mizanSupabaseRest<unknown>(
      auth,
      "rpc/mizan_set_jamiyya_payment",
      {
        method: "POST",
        body: {
          p_group_id: params.data.groupId,
          p_member_id: params.data.memberId,
          p_cycle_month: dateKey(parsed.data.cycleMonth),
          p_paid: parsed.data.paid,
        },
      },
    );
    const payment = firstRecord(saved);
    if (!payment) {
      res.status(502).json({ error: "تعذر تأكيد تسجيل حالة الدفع." });
      return;
    }
    const memberRows = await mizanSupabaseRest<DbRow[]>(
      auth,
      query("mizan_jamiyya_members", {
        id: `eq.${supabaseFilter(params.data.memberId)}`,
        group_id: `eq.${supabaseFilter(params.data.groupId)}`,
        limit: "1",
      }),
    );
    const member = records(memberRows)[0];
    if (!member) {
      res.status(404).json({ error: "لم يتم العثور على العضو." });
      return;
    }
    const value = {
      memberId: String(payment.member_id),
      memberName: String(member.display_name),
      cycleMonth: dateValue(payment.cycle_month),
      amount: numberValue(payment.amount),
      status: payment.status === "paid" ? "paid" as const : "unpaid" as const,
      paidAt: typeof payment.paid_at === "string" ? payment.paid_at : null,
    };
    if (!SetMizanJamiyyaPaymentResponse.safeParse(value).success) {
      res.status(502).json({ error: "تعذر تحديث حالة الدفع بشكل صحيح." });
      return;
    }
    res.json(value);
  } catch (error) {
    jamiyyaError(req, res, error, "تعذر تسجيل حالة الدفع.");
  }
});

export default router;
