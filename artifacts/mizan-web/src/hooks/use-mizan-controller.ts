import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  demoCommitments,
  demoExpenses,
  demoJamiyya,
  demoProfile,
  type Commitment,
  type Expense,
  type Jamiyya,
  type MizanHomeProps,
  type Profile,
  type ProfileUpdate,
} from '../MizanHome';
import {
  clearGuestData,
  emptyGuestData,
  readGuestData,
  writeGuestData,
  type GuestData,
} from '../lib/mizan-guest-storage';
import type { NotificationPrefs } from '../components/MizanAccountPage';
import { supabase, supabaseConfigured } from '../lib/supabase';
import { toast } from './use-toast';

type AccountSnapshot = {
  profile: Profile | null;
  commitments: Commitment[];
  expenses: Expense[];
  jamiyya: Jamiyya | null;
  previousMonthExpenses: number;
};

type DbRow = Record<string, unknown>;
type AuthMode = 'login' | 'register';

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,23}$/;

function normalizeUsername(raw: string) {
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

function usernameToEmail(username: string) {
  return `${username}@mizan.app`;
}

function mapSupabaseAuthError(mode: AuthMode, error: { message?: string; status?: number; code?: string }) {
  const message = (error.message ?? '').toLowerCase();
  const code = (error.code ?? '').toLowerCase();

  if (mode === 'register') {
    if (
      code === 'user_already_exists' ||
      code === 'email_exists' ||
      message.includes('already registered') ||
      message.includes('already exists') ||
      message.includes('duplicate') ||
      message.includes('23505')
    ) {
      return 'اسم المستخدم مستخدم من قبل';
    }
    if (
      code === 'weak_password' ||
      message.includes('password should be at least') ||
      message.includes('password is too short') ||
      message.includes('weak password')
    ) {
      return 'كلمة المرور قصيرة';
    }
    if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || error.status === 429 || message.includes('rate limit')) {
      return 'محاولات كثيرة خلال وقت قصير. انتظر قليلاً ثم أعد المحاولة.';
    }
    if (message.includes('email address') && message.includes('invalid')) {
      return 'اسم المستخدم غير صالح. استخدم حروفاً إنجليزية وأرقاماً فقط.';
    }
    return 'تعذر إنشاء الحساب. تحقق من البيانات وأعد المحاولة.';
  }

  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'يلزم تعطيل تأكيد البريد الإلكتروني في إعدادات Supabase Auth لتسجيل الدخول المباشر.';
  }
  if (
    code === 'invalid_credentials' ||
    message.includes('invalid login credentials') ||
    message.includes('invalid credentials') ||
    error.status === 400
  ) {
    return 'اسم المستخدم أو كلمة المرور غير صحيحة';
  }
  if (code === 'over_request_rate_limit' || error.status === 429 || message.includes('rate limit')) {
    return 'محاولات كثيرة خلال وقت قصير. انتظر قليلاً ثم أعد المحاولة.';
  }
  return 'اسم المستخدم أو كلمة المرور غير صحيحة';
}

const emptyAccount = (): AccountSnapshot => ({
  profile: null,
  commitments: [],
  expenses: [],
  jamiyya: null,
  previousMonthExpenses: 0,
});

function moneyValue(value: unknown) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monthBounds() {
  const now = new Date();
  const currentStart = dateKey(new Date(now.getFullYear(), now.getMonth(), 1));
  const nextStart = dateKey(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  const previousStart = dateKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  return { currentStart, nextStart, previousStart };
}

function rowToCommitment(row: DbRow, paidCommitmentIds: Set<string> = new Set()): Commitment {
  const id = String(row.id);
  const rawRemaining = row.remaining_installments;
  const parsedRemaining = rawRemaining == null ? null : Number(rawRemaining);
  return {
    id,
    name: String(row.name),
    kind: row.kind as Commitment['kind'],
    amount: moneyValue(row.amount),
    dueDate: String(row.due_date),
    frequency: row.frequency as Commitment['frequency'],
    remainingInstallments: parsedRemaining != null && Number.isInteger(parsedRemaining) ? parsedRemaining : null,
    category: typeof row.category === 'string' ? row.category : null,
    isPaid: paidCommitmentIds.has(id),
  };
}

function rowToExpense(row: DbRow): Expense {
  return {
    id: String(row.id),
    name: String(row.name),
    amount: moneyValue(row.amount),
    spentAt: String(row.spent_at),
    category: typeof row.category === 'string' ? row.category : null,
    commitmentId: typeof row.commitment_id === 'string' ? row.commitment_id : null,
    isLinkedPaidInstallment: false,
  };
}

function rowToJamiyya(row: DbRow): Jamiyya {
  return {
    title: String(row.title),
    phaseLabel: String(row.phase_label),
    turnNumber: moneyValue(row.turn_number),
    payoutAmount: moneyValue(row.payout_amount),
    contributionAmount: moneyValue(row.contribution_amount),
    nextPaymentDate: String(row.next_payment_date),
    completedPayments: moneyValue(row.completed_payments),
    totalPayments: moneyValue(row.total_payments),
  };
}

function usernameForUser(user: Pick<User, 'id' | 'email' | 'user_metadata'>) {
  const fromMeta = typeof user.user_metadata?.username === 'string'
    ? normalizeUsername(user.user_metadata.username)
    : '';
  if (USERNAME_PATTERN.test(fromMeta)) return fromMeta;

  if (typeof user.email === 'string' && user.email.toLowerCase().endsWith('@mizan.app')) {
    const fromEmail = normalizeUsername(user.email.split('@')[0] ?? '');
    if (USERNAME_PATTERN.test(fromEmail)) return fromEmail;
  }

  return `user_${user.id.replaceAll('-', '').slice(0, 12)}`;
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === 'PGRST205' || error.code === '42P01'));
}

function isMissingColumnError(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === '42703' || error.code === 'PGRST204'));
}

function profileFromRow(row: DbRow, user: Pick<User, 'user_metadata'>): Profile {
  const meta = user.user_metadata ?? {};
  const displayName = typeof row.display_name === 'string' && row.display_name.trim()
    ? row.display_name.trim()
    : typeof meta.display_name === 'string' && meta.display_name.trim()
      ? meta.display_name.trim()
      : null;
  const email = typeof row.email === 'string' && row.email.trim()
    ? row.email.trim()
    : typeof meta.contact_email === 'string' && meta.contact_email.trim()
      ? meta.contact_email.trim()
      : null;
  const rawSalaryDay = row.salary_day ?? meta.salary_day;
  const parsedDay = rawSalaryDay == null ? null : Number(rawSalaryDay);
  const salaryDay = parsedDay != null && Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 31
    ? parsedDay
    : null;

  return {
    username: String(row.username),
    displayName,
    email,
    salary: row.salary == null ? 0 : moneyValue(row.salary),
    salaryDay,
  };
}

async function fetchProfileRow(userId: string) {
  if (!supabase) throw new Error('إعداد Supabase غير مكتمل.');
  const fullResult = await supabase
    .from('profiles')
    .select('id, username, display_name, email, salary, salary_day')
    .eq('id', userId)
    .maybeSingle();
  if (!fullResult.error) return fullResult;
  if (!isMissingColumnError(fullResult.error)) return fullResult;

  return supabase
    .from('profiles')
    .select('id, username, salary')
    .eq('id', userId)
    .maybeSingle();
}

async function loadAccount(user: Pick<User, 'id' | 'email' | 'user_metadata'>): Promise<AccountSnapshot> {
  if (!supabase) throw new Error('إعداد Supabase غير مكتمل.');

  const userId = user.id;
  let profileResult = await fetchProfileRow(userId);
  if (profileResult.error) throw new Error('تعذر تحميل الملف الشخصي.');

  if (!profileResult.data) {
    const fallbackUsername = usernameForUser(user);
    const { error: insertError } = await supabase
      .from('profiles')
      .insert({ id: userId, username: fallbackUsername, salary: 0 });
    if (insertError && insertError.code !== '23505') {
      throw new Error('تعذر إنشاء الملف الشخصي.');
    }
    profileResult = await fetchProfileRow(userId);
    if (profileResult.error || !profileResult.data) {
      throw new Error('تعذر تحميل الملف الشخصي.');
    }
  }

  const { currentStart, nextStart, previousStart } = monthBounds();
  const [commitmentsResult, expensesResult, paymentsResult, jamiyyaResult] = await Promise.all([
    supabase
      .from('commitments')
      .select('id, name, kind, amount, due_date, frequency, remaining_installments, category')
      .eq('user_id', userId)
      .order('due_date', { ascending: true }),
    supabase
      .from('expenses')
      .select('id, name, amount, spent_at, category, commitment_id, commitment_payment_id')
      .eq('user_id', userId)
      .gte('spent_at', previousStart)
      .lt('spent_at', nextStart)
      .order('spent_at', { ascending: false }),
    supabase
      .from('commitment_payments')
      .select('id, commitment_id, due_date, amount, status, paid_at, expense_id')
      .eq('user_id', userId)
      .eq('status', 'paid'),
    supabase
      .from('mizan_jamiyyah')
      .select('title, phase_label, turn_number, payout_amount, contribution_amount, next_payment_date, completed_payments, total_payments')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);

  if (
    (commitmentsResult.error && !isMissingTableError(commitmentsResult.error)) ||
    (expensesResult.error && !isMissingTableError(expensesResult.error)) ||
    (paymentsResult.error && !isMissingTableError(paymentsResult.error)) ||
    (jamiyyaResult.error && !isMissingTableError(jamiyyaResult.error))
  ) {
    throw new Error('تعذر تحميل بيانات ميزان.');
  }

  const expenseRows = ((expensesResult.error ? [] : expensesResult.data) ?? []) as DbRow[];
  const paidRows = ((paymentsResult.error ? [] : paymentsResult.data) ?? []) as DbRow[];
  const paidExpenseIds = new Set(
    paidRows
      .map((row) => row.expense_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const currentExpenses = expenseRows
    .filter((row) => String(row.spent_at) >= currentStart)
    .map((row) => ({
      ...rowToExpense(row),
      isLinkedPaidInstallment: paidExpenseIds.has(String(row.id)),
    }));
  const previousMonthExpenses = expenseRows
    .filter((row) => String(row.spent_at) < currentStart)
    .reduce((sum, row) => sum + moneyValue(row.amount), 0);
  const paidCommitmentIds = new Set<string>(
    paidRows
      .filter((row) => String(row.due_date) >= currentStart && String(row.due_date) < nextStart)
      .map((row) => String(row.commitment_id)),
  );
  const profileRow = profileResult.data as DbRow;
  const jamiyyaRow = (jamiyyaResult.error ? null : jamiyyaResult.data) as DbRow | null;

  return {
    profile: profileFromRow(profileRow, user),
    commitments: (((commitmentsResult.error ? [] : commitmentsResult.data) ?? []) as DbRow[])
      .map((row) => rowToCommitment(row, paidCommitmentIds)),
    expenses: currentExpenses,
    jamiyya: jamiyyaRow ? rowToJamiyya(jamiyyaRow) : null,
    previousMonthExpenses,
  };
}

function withoutSample<T extends { isSample?: boolean }>(rows: T[]) {
  return rows.filter((row) => !row.isSample);
}

function friendlyError(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  paymentReminders: true,
  salaryReminder: true,
  monthlySummary: false,
};

function readNotificationPrefs(user: User | null): NotificationPrefs {
  const raw = user?.user_metadata?.notification_prefs;
  if (!raw || typeof raw !== 'object') return DEFAULT_NOTIFICATION_PREFS;
  const record = raw as Record<string, unknown>;
  return {
    paymentReminders: typeof record.paymentReminders === 'boolean' ? record.paymentReminders : true,
    salaryReminder: typeof record.salaryReminder === 'boolean' ? record.salaryReminder : true,
    monthlySummary: typeof record.monthlySummary === 'boolean' ? record.monthlySummary : false,
  };
}

export function useMizanController(): MizanHomeProps & {
  notificationPrefs: NotificationPrefs;
  onChangePassword: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateNotifications: (prefs: NotificationPrefs) => Promise<boolean>;
} {
  const guestDataRef = useRef<GuestData>(readGuestData());
  const [guestData, setGuestData] = useState(guestDataRef.current);
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<AccountSnapshot>(emptyAccount);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [authPending, setAuthPending] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const accountLoadId = useRef(0);

  const commitGuestData = useCallback((update: (previous: GuestData) => GuestData) => {
    const next = update(guestDataRef.current);
    guestDataRef.current = next;
    setGuestData(next);
    if (!writeGuestData(next)) {
      toast({
        title: 'تعذر حفظ بيانات الضيف',
        description: 'تأكدي من السماح بالتخزين في المتصفح قبل تحديث الصفحة.',
      });
    }
  }, []);

  const refreshAccount = useCallback(async (targetUser: User) => {
    const next = await loadAccount(targetUser);
    setAccount(next);
  }, []);

  const handleSession = useCallback(async (session: Session | null) => {
    const requestId = ++accountLoadId.current;
    const nextUser = session?.user ?? null;
    setUser(nextUser);
    setNotificationPrefs(readNotificationPrefs(nextUser));
    setAuthError(null);

    if (!nextUser) {
      setAccount(emptyAccount());
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const nextAccount = await loadAccount(nextUser);
      if (requestId === accountLoadId.current) setAccount(nextAccount);
    } catch (error) {
      if (requestId === accountLoadId.current) {
        toast({
          title: 'تعذر تحميل بيانات ميزان',
          description: friendlyError(error, 'تحققي من اتصال Supabase ثم أعيدي المحاولة.'),
        });
      }
    } finally {
      if (requestId === accountLoadId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => {
        void handleSession(session);
      }, 0);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        setLoading(false);
        toast({ title: 'تعذر التحقق من الجلسة', description: 'حاولي تحديث الصفحة.' });
        return;
      }
      void handleSession(data.session);
    });

    return () => {
      accountLoadId.current += 1;
      authListener.subscription.unsubscribe();
    };
  }, [handleSession]);

  const isAuthenticated = Boolean(user);
  const guestHasOwnData = guestData.salary !== null ||
    guestData.commitments.length > 0 ||
    guestData.expenses.length > 0;
  const showGuestDemo = !isAuthenticated && !loading && !guestHasOwnData;
  const profile = isAuthenticated
    ? account.profile
    : guestHasOwnData
      ? { username: 'ضيف', salary: guestData.salary }
      : showGuestDemo
        ? demoProfile
        : null;
  const commitments = isAuthenticated
    ? account.commitments
    : guestHasOwnData
      ? guestData.commitments
      : showGuestDemo
        ? demoCommitments
        : [];
  const expenses = isAuthenticated
    ? account.expenses
    : guestHasOwnData
      ? guestData.expenses
      : showGuestDemo
        ? demoExpenses
        : [];
  const jamiyya = isAuthenticated ? account.jamiyya : showGuestDemo ? demoJamiyya : null;
  const previousMonthExpenses = isAuthenticated
    ? account.previousMonthExpenses
    : guestHasOwnData
      ? 0
      : showGuestDemo
        ? 210
        : 0;

  const saveSalary = useCallback(async (salary: number) => {
    if (!user || !supabase) {
      commitGuestData((previous) => ({ ...previous, salary }));
      return;
    }

    const { error } = await supabase
      .from('profiles')
      .update({ salary })
      .eq('id', user.id);
    if (error) {
      toast({ title: 'تعذر حفظ الراتب', description: 'حاولي مرة أخرى بعد التحقق من الاتصال.' });
      return;
    }
    setAccount((previous) => ({
      ...previous,
      profile: previous.profile ? { ...previous.profile, salary } : previous.profile,
    }));
  }, [commitGuestData, user]);

  const updateProfile = useCallback(async (payload: ProfileUpdate): Promise<boolean> => {
    if (!user || !supabase) return false;
    setProfileSaving(true);
    try {
      const cleanedName = payload.displayName.trim();
      const cleanedEmail = payload.email?.trim() ? payload.email.trim().toLowerCase() : null;
      const fullUpdate = await supabase
        .from('profiles')
        .update({
          display_name: cleanedName,
          email: cleanedEmail,
          salary: payload.salary,
          salary_day: payload.salaryDay,
        })
        .eq('id', user.id);

      if (fullUpdate.error) {
        if (isMissingColumnError(fullUpdate.error)) {
          const salaryUpdate = await supabase
            .from('profiles')
            .update({ salary: payload.salary })
            .eq('id', user.id);
          if (salaryUpdate.error) {
            toast({ title: 'تعذر حفظ البيانات', description: 'تحققي من الاتصال وحاولي مرة أخرى.' });
            return false;
          }
          await supabase.auth.updateUser({
            data: {
              display_name: cleanedName,
              contact_email: cleanedEmail,
              salary_day: payload.salaryDay,
            },
          });
        } else {
          toast({ title: 'تعذر حفظ البيانات', description: 'تحققي من الاتصال وحاولي مرة أخرى.' });
          return false;
        }
      }

      setAccount((previous) => ({
        ...previous,
        profile: previous.profile
          ? {
              ...previous.profile,
              displayName: cleanedName,
              email: cleanedEmail,
              salary: payload.salary,
              salaryDay: payload.salaryDay,
            }
          : {
              username: usernameForUser(user),
              displayName: cleanedName,
              email: cleanedEmail,
              salary: payload.salary,
              salaryDay: payload.salaryDay,
            },
      }));
      toast({ title: 'تم حفظ بيانات حسابك' });
      return true;
    } finally {
      setProfileSaving(false);
    }
  }, [user]);

  const addCommitment = useCallback(async (commitment: Omit<Commitment, 'id'>): Promise<boolean> => {
    const id = crypto.randomUUID();
    if (!user || !supabase) {
      commitGuestData((previous) => ({
        ...previous,
        commitments: [...previous.commitments, { ...commitment, id, isSample: false }]
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      }));
      toast({ title: 'تم حفظ الالتزام على هذا الجهاز' });
      return true;
    }

    const { data, error } = await supabase
      .from('commitments')
      .insert({
        id,
        user_id: user.id,
        name: commitment.name.trim(),
        kind: commitment.kind,
        amount: commitment.amount,
        due_date: commitment.dueDate,
        frequency: commitment.frequency,
        remaining_installments: commitment.remainingInstallments ?? null,
        category: commitment.category ?? null,
      })
      .select('id, name, kind, amount, due_date, frequency, remaining_installments, category')
      .single();

    if (error || !data) {
      if (isMissingTableError(error)) {
        toast({
          title: 'جداول Supabase غير مفعّلة بعد',
          description: 'شغّلي ملف supabase/mizan_profiles_setup.sql في Supabase SQL Editor لحفظ الالتزامات.',
        });
      } else {
        toast({ title: 'تعذر حفظ الالتزام', description: 'راجعي البيانات وحاولي مرة أخرى.' });
      }
      return false;
    }

    const paymentStatus = commitment.isPaid ? 'paid' : 'unpaid';
    await supabase.from('commitment_payments').upsert(
      {
        user_id: user.id,
        commitment_id: String((data as DbRow).id),
        due_date: commitment.dueDate,
        amount: commitment.amount,
        status: paymentStatus,
        paid_at: commitment.isPaid ? new Date().toISOString() : null,
      },
      { onConflict: 'commitment_id,due_date' },
    );

    const paidSet = commitment.isPaid ? new Set([String((data as DbRow).id)]) : new Set<string>();
    setAccount((previous) => ({
      ...previous,
      commitments: [...previous.commitments, rowToCommitment(data as DbRow, paidSet)]
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    }));
    toast({ title: 'تم حفظ الالتزام' });
    return true;
  }, [commitGuestData, user]);

  const addExpense = useCallback(async (expense: Omit<Expense, 'id'>): Promise<boolean> => {
    const id = crypto.randomUUID();
    if (!user || !supabase) {
      commitGuestData((previous) => ({
        ...previous,
        expenses: [...previous.expenses, { ...expense, id, isSample: false }],
      }));
      toast({ title: 'تم حفظ المصروف على هذا الجهاز' });
      return true;
    }

    if (expense.commitmentId) {
      const linkedResult = await supabase.rpc('record_commitment_expense', {
        p_expense_id: id,
        p_user_id: user.id,
        p_commitment_id: expense.commitmentId,
        p_name: expense.name.trim(),
        p_amount: expense.amount,
        p_spent_at: expense.spentAt,
        p_category: expense.category,
      });
      if (linkedResult.error) {
        toast({
          title: 'تعذر تسجيل الدفعة والمصروف معاً',
          description: 'لم يُحفظ أي منهما. تحققي من حالة الالتزام وحاولي مرة أخرى.',
        });
        return false;
      }

      const mapped: Expense = {
        ...expense,
        id,
        isLinkedPaidInstallment: true,
        isSample: false,
      };
      setAccount((previous) => ({
        ...previous,
        expenses: [mapped, ...previous.expenses],
        commitments: previous.commitments.map((c) =>
          c.id === expense.commitmentId ? { ...c, isPaid: true } : c,
        ),
      }));
      toast({ title: 'تم تسجيل الدفعة والمصروف معاً' });
      return true;
    }

    const { data, error } = await supabase
      .from('expenses')
      .insert({
        id,
        user_id: user.id,
        name: expense.name.trim(),
        amount: expense.amount,
        spent_at: expense.spentAt,
        category: expense.category,
        commitment_id: null,
      })
      .select('id, name, amount, spent_at, category, commitment_id')
      .single();
    if (error || !data) {
      if (isMissingTableError(error)) {
        toast({
          title: 'جداول Supabase غير مفعّلة بعد',
          description: 'شغّلي ملف supabase/mizan_profiles_setup.sql في Supabase SQL Editor لحفظ المصاريف.',
        });
      } else {
        toast({ title: 'تعذر حفظ المصروف', description: 'راجعي البيانات وحاولي مرة أخرى.' });
      }
      return false;
    }

    const mapped = rowToExpense(data as DbRow);
    setAccount((previous) => ({ ...previous, expenses: [mapped, ...previous.expenses] }));
    toast({ title: 'تم حفظ المصروف' });
    return true;
  }, [account.commitments, commitGuestData, user]);

  const toggleCommitmentPaid = useCallback(async (commitment: Commitment): Promise<boolean> => {
    const nextPaid = !commitment.isPaid;
    if (!user || !supabase) {
      commitGuestData((previous) => ({
        ...previous,
        commitments: previous.commitments.map((c) =>
          c.id === commitment.id ? { ...c, isPaid: nextPaid } : c,
        ),
      }));
      toast({ title: nextPaid ? 'تم تسجيل القسط كمدفوع' : 'تمت إعادة الحالة إلى غير مدفوع' });
      return true;
    }

    const { error } = await supabase.from('commitment_payments').upsert(
      {
        user_id: user.id,
        commitment_id: commitment.id,
        due_date: commitment.dueDate,
        amount: commitment.amount,
        status: nextPaid ? 'paid' : 'unpaid',
        paid_at: nextPaid ? new Date().toISOString() : null,
      },
      { onConflict: 'commitment_id,due_date' },
    );

    if (error) {
      toast({ title: 'تعذر تحديث حالة الدفعة', description: 'حاولي مرة أخرى بعد قليل.' });
      return false;
    }

    setAccount((previous) => ({
      ...previous,
      commitments: previous.commitments.map((c) =>
        c.id === commitment.id ? { ...c, isPaid: nextPaid } : c,
      ),
    }));
    toast({ title: nextPaid ? 'تم تسجيل القسط كمدفوع بدون تكرار' : 'تمت إعادة الحالة إلى غير مدفوع' });
    return true;
  }, [commitGuestData, user]);

  const saveJamiyyaSummary = useCallback(async (summary: Jamiyya) => {
    if (!user || !supabase) {
      setAuthError('سجّلي الدخول لحفظ ملخص الجمعية.');
      return;
    }
    const { data, error } = await supabase
      .from('mizan_jamiyyah')
      .upsert({
        user_id: user.id,
        title: summary.title.trim(),
        phase_label: summary.phaseLabel.trim(),
        turn_number: summary.turnNumber,
        payout_amount: summary.payoutAmount,
        contribution_amount: summary.contributionAmount,
        next_payment_date: summary.nextPaymentDate,
        completed_payments: summary.completedPayments,
        total_payments: summary.totalPayments,
      }, { onConflict: 'user_id' })
      .select('title, phase_label, turn_number, payout_amount, contribution_amount, next_payment_date, completed_payments, total_payments')
      .single();
    if (error || !data) {
      toast({ title: 'تعذر حفظ ملخص الجمعية', description: 'راجعي الأرقام وحاولي مرة أخرى.' });
      return;
    }
    setAccount((previous) => ({ ...previous, jamiyya: rowToJamiyya(data as DbRow) }));
    toast({ title: 'تم حفظ ملخص الجمعية' });
  }, [user]);

  const submitAuth = useCallback(async (
    mode: AuthMode,
    username: string,
    password: string,
  ) => {
    if (!supabase) {
      setAuthError('إعدادات Supabase غير متاحة. أضيفي رابط المشروع ومفتاح النشر في متغيرات البيئة.');
      return false;
    }

    const normalizedUsername = normalizeUsername(username);
    if (!USERNAME_PATTERN.test(normalizedUsername)) {
      setAuthError('استخدم ٣ إلى ٢٤ حرفاً إنجليزياً أو رقماً أو الرموز . _ -');
      return false;
    }
    if (password.length < 8) {
      setAuthError('كلمة المرور قصيرة');
      return false;
    }

    const email = usernameToEmail(normalizedUsername);
    setAuthPending(true);
    setAuthError(null);
    try {
      if (mode === 'register') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { username: normalizedUsername },
          },
        });
        if (error) {
          setAuthError(mapSupabaseAuthError('register', error));
          return false;
        }
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setAuthError('اسم المستخدم مستخدم من قبل');
          return false;
        }

        let session = data.session;
        if (!session) {
          const signInResult = await supabase.auth.signInWithPassword({ email, password });
          if (signInResult.error || !signInResult.data.session) {
            setAuthError(
              signInResult.error
                ? mapSupabaseAuthError('login', signInResult.error)
                : 'يلزم تعطيل تأكيد البريد الإلكتروني في إعدادات Supabase Auth للدخول المباشر بعد التسجيل.',
            );
            return false;
          }
          session = signInResult.data.session;
        }

        const authenticatedUser = session.user;
        setUser(authenticatedUser);
        const guest = guestDataRef.current;
        try {
          await importGuestData(authenticatedUser.id, guest);
          clearGuestData();
          guestDataRef.current = emptyGuestData();
          setGuestData(guestDataRef.current);
        } catch {
          toast({
            title: 'تم إنشاء الحساب',
            description: 'بقيت بيانات الضيف محفوظة على هذا الجهاز ولم تُنقل بعد.',
          });
        }
        await refreshAccount(authenticatedUser);
        return true;
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) {
        setAuthError(mapSupabaseAuthError('login', error));
        return false;
      }
      if (!data.session) {
        setAuthError('اسم المستخدم أو كلمة المرور غير صحيحة');
        return false;
      }

      const authenticatedUser = data.session.user;
      setUser(authenticatedUser);
      await refreshAccount(authenticatedUser);
      return true;
    } catch (error) {
      setAuthError(friendlyError(error, mode === 'register' ? 'تعذر إنشاء الحساب. حاول مرة أخرى.' : 'اسم المستخدم أو كلمة المرور غير صحيحة'));
      return false;
    } finally {
      setAuthPending(false);
    }
  }, [refreshAccount]);

  const googleSignIn = useCallback(async () => {
    if (!supabase) {
      setAuthError('إعدادات Supabase غير متاحة. أضيفي متغيرات البيئة المطلوبة.');
      return;
    }
    setAuthPending(true);
    setAuthError(null);
    const redirectTo = `${window.location.origin}${import.meta.env.BASE_URL}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) {
      setAuthError('تعذر بدء تسجيل الدخول عبر Google. تأكدي من تفعيل مزود Google في Supabase.');
      setAuthPending(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) {
      toast({ title: 'تعذر تسجيل الخروج', description: 'حاولي مرة أخرى.' });
    }
  }, []);

  const changePassword = useCallback(async (newPassword: string): Promise<{ ok: boolean; error?: string }> => {
    if (!user || !supabase) {
      return { ok: false, error: 'يرجى تسجيل الدخول أولاً.' };
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      const msg = (error.message ?? '').toLowerCase();
      if (msg.includes('different from the old password') || msg.includes('same password')) {
        return { ok: false, error: 'يجب أن تختلف كلمة المرور الجديدة عن الحالية.' };
      }
      if (msg.includes('weak') || msg.includes('short') || msg.includes('at least')) {
        return { ok: false, error: 'كلمة المرور قصيرة أو ضعيفة.' };
      }
      return { ok: false, error: 'تعذر تحديث كلمة المرور. حاولي مرة أخرى.' };
    }
    toast({ title: 'تم تحديث كلمة المرور بنجاح' });
    return { ok: true };
  }, [user]);

  const updateNotifications = useCallback(async (prefs: NotificationPrefs): Promise<boolean> => {
    if (!user || !supabase) return false;
    setNotificationPrefs(prefs);
    const { error } = await supabase.auth.updateUser({
      data: { notification_prefs: prefs },
    });
    if (error) {
      setNotificationPrefs(readNotificationPrefs(user));
      toast({ title: 'تعذر حفظ إعدادات التنبيهات', description: 'حاولي مرة أخرى.' });
      return false;
    }
    toast({ title: 'تم حفظ إعدادات التنبيهات' });
    return true;
  }, [user]);

  const requestJamiyyaAccess = useCallback(() => {
    setAuthError(null);
  }, []);

  return {
    mode: isAuthenticated ? 'authenticated' : 'guest',
    loading,
    profile,
    commitments,
    expenses,
    jamiyya,
    previousMonthExpenses,
    onOpenAuth: () => setAuthError(null),
    onSignOut: () => void signOut(),
    onSaveSalary: (salary) => void saveSalary(salary),
    onCompleteOnboarding: updateProfile,
    onUpdateProfile: updateProfile,
    profileSaving,
    notificationPrefs,
    onChangePassword: changePassword,
    onUpdateNotifications: updateNotifications,
    onAddCommitment: addCommitment,
    onAddExpense: addExpense,
    onToggleCommitmentPaid: toggleCommitmentPaid,
    onSaveJamiyyaSummary: (summary) => void saveJamiyyaSummary(summary),
    onRequestJamiyyaAccess: requestJamiyyaAccess,
    onAuthSubmit: submitAuth,
    onGoogleSignIn: () => void googleSignIn(),
    authPending,
    authError,
  };
}

async function importGuestData(userId: string, guest: GuestData) {
  if (!supabase) throw new Error('إعداد Supabase غير مكتمل.');

  if (guest.salary !== null) {
    const { error } = await supabase
      .from('profiles')
      .update({ salary: guest.salary })
      .eq('id', userId);
    if (error) throw new Error('تعذر نقل الراتب.');
  }

  const commitments = withoutSample(guest.commitments);
  if (commitments.length) {
    const { error } = await supabase.from('commitments').upsert(
      commitments.map(({ id, name, kind, amount, dueDate, frequency, remainingInstallments, category }) => ({
        id,
        user_id: userId,
        name,
        kind,
        amount,
        due_date: dueDate,
        frequency,
        remaining_installments: remainingInstallments ?? null,
        category: category ?? null,
      })),
      { onConflict: 'id' },
    );
    if (error && !isMissingTableError(error)) throw new Error('تعذر نقل الالتزامات.');
  }

  const expenses = withoutSample(guest.expenses);
  if (expenses.length) {
    const { error } = await supabase.from('expenses').upsert(
      expenses.map(({ id, name, amount, spentAt, category, commitmentId }) => ({
        id,
        user_id: userId,
        name,
        amount,
        spent_at: spentAt,
        category,
        commitment_id: commitmentId,
      })),
      { onConflict: 'id' },
    );
    if (error && !isMissingTableError(error)) throw new Error('تعذر نقل المصاريف.');
  }
}
