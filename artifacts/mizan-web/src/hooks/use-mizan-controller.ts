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
} from '../MizanHome';
import {
  clearGuestData,
  emptyGuestData,
  readGuestData,
  writeGuestData,
  type GuestData,
} from '../lib/mizan-guest-storage';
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
type SessionTokens = {
  access_token?: string;
  refresh_token?: string;
};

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

function rowToCommitment(row: DbRow): Commitment {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as Commitment['kind'],
    amount: moneyValue(row.amount),
    dueDate: String(row.due_date),
    frequency: row.frequency as Commitment['frequency'],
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

function usernameForUser(userId: string) {
  return `user_${userId.replaceAll('-', '').slice(0, 12)}`;
}

async function loadAccount(userId: string): Promise<AccountSnapshot> {
  if (!supabase) throw new Error('إعداد Supabase غير مكتمل.');

  let profileResult = await supabase
    .from('mizan_profiles')
    .select('user_id, username, salary')
    .eq('user_id', userId)
    .maybeSingle();
  if (profileResult.error) throw new Error('تعذر تحميل الملف الشخصي.');

  if (!profileResult.data) {
    const { error: insertError } = await supabase
      .from('mizan_profiles')
      .insert({ user_id: userId, username: usernameForUser(userId) });
    if (insertError && insertError.code !== '23505') {
      throw new Error('تعذر إنشاء الملف الشخصي.');
    }
    profileResult = await supabase
      .from('mizan_profiles')
      .select('user_id, username, salary')
      .eq('user_id', userId)
      .maybeSingle();
    if (profileResult.error || !profileResult.data) {
      throw new Error('تعذر تحميل الملف الشخصي.');
    }
  }

  const { currentStart, nextStart, previousStart } = monthBounds();
  const [commitmentsResult, expensesResult, jamiyyaResult] = await Promise.all([
    supabase
      .from('mizan_commitments')
      .select('id, name, kind, amount, due_date, frequency')
      .eq('user_id', userId)
      .order('due_date', { ascending: true }),
    supabase
      .from('mizan_expenses')
      .select('id, name, amount, spent_at, category, commitment_id')
      .eq('user_id', userId)
      .gte('spent_at', previousStart)
      .lt('spent_at', nextStart)
      .order('spent_at', { ascending: false }),
    supabase
      .from('mizan_jamiyyah')
      .select('title, phase_label, turn_number, payout_amount, contribution_amount, next_payment_date, completed_payments, total_payments')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);

  if (commitmentsResult.error || expensesResult.error || jamiyyaResult.error) {
    throw new Error('تعذر تحميل بيانات ميزان.');
  }

  const expenseRows = (expensesResult.data ?? []) as DbRow[];
  const currentExpenses = expenseRows
    .filter((row) => String(row.spent_at) >= currentStart)
    .map(rowToExpense);
  const previousMonthExpenses = expenseRows
    .filter((row) => String(row.spent_at) < currentStart)
    .reduce((sum, row) => sum + moneyValue(row.amount), 0);
  const profileRow = profileResult.data as DbRow;
  const jamiyyaRow = jamiyyaResult.data as DbRow | null;

  return {
    profile: {
      username: String(profileRow.username),
      salary: profileRow.salary == null ? null : moneyValue(profileRow.salary),
    },
    commitments: ((commitmentsResult.data ?? []) as DbRow[]).map(rowToCommitment),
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

async function edgeErrorMessage(error: unknown) {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    const body = await context.clone().json().catch(() => null) as { error?: string } | null;
    if (body?.error) return body.error;
  }
  return error instanceof Error ? error.message : 'تعذر تسجيل الدخول.';
}

export function useMizanController(): MizanHomeProps {
  const guestDataRef = useRef<GuestData>(readGuestData());
  const [guestData, setGuestData] = useState(guestDataRef.current);
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<AccountSnapshot>(emptyAccount);
  const [loading, setLoading] = useState(supabaseConfigured);
  const [authPending, setAuthPending] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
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

  const refreshAccount = useCallback(async (userId: string) => {
    const next = await loadAccount(userId);
    setAccount(next);
  }, []);

  const handleSession = useCallback(async (session: Session | null) => {
    const requestId = ++accountLoadId.current;
    const nextUser = session?.user ?? null;
    setUser(nextUser);
    setAuthError(null);

    if (!nextUser) {
      setAccount(emptyAccount());
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const nextAccount = await loadAccount(nextUser.id);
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
      .from('mizan_profiles')
      .update({ salary })
      .eq('user_id', user.id);
    if (error) {
      toast({ title: 'تعذر حفظ الراتب', description: 'حاولي مرة أخرى بعد التحقق من الاتصال.' });
      return;
    }
    setAccount((previous) => ({
      ...previous,
      profile: previous.profile ? { ...previous.profile, salary } : previous.profile,
    }));
  }, [commitGuestData, user]);

  const addCommitment = useCallback(async (commitment: Omit<Commitment, 'id'>) => {
    if (!user || !supabase) {
      setAuthError('سجّلي الدخول لحفظ الالتزامات في حسابك.');
      return;
    }
    const { data, error } = await supabase
      .from('mizan_commitments')
      .insert({
        user_id: user.id,
        name: commitment.name.trim(),
        kind: commitment.kind,
        amount: commitment.amount,
        due_date: commitment.dueDate,
        frequency: commitment.frequency,
      })
      .select('id, name, kind, amount, due_date, frequency')
      .single();
    if (error || !data) {
      toast({ title: 'تعذر حفظ الالتزام', description: 'راجعي البيانات وحاولي مرة أخرى.' });
      return;
    }
    setAccount((previous) => ({
      ...previous,
      commitments: [...previous.commitments, rowToCommitment(data as DbRow)]
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    }));
    toast({ title: 'تم حفظ الالتزام' });
  }, [user]);

  const addExpense = useCallback(async (expense: Omit<Expense, 'id'>) => {
    const id = crypto.randomUUID();
    if (!user || !supabase) {
      commitGuestData((previous) => ({
        ...previous,
        expenses: [...previous.expenses, { ...expense, id, isSample: false }],
      }));
      toast({ title: 'تم حفظ المصروف على هذا الجهاز' });
      return;
    }

    const { data, error } = await supabase
      .from('mizan_expenses')
      .insert({
        id,
        user_id: user.id,
        name: expense.name.trim(),
        amount: expense.amount,
        spent_at: expense.spentAt,
        category: expense.category,
        commitment_id: expense.commitmentId,
      })
      .select('id, name, amount, spent_at, category, commitment_id')
      .single();
    if (error || !data) {
      toast({ title: 'تعذر حفظ المصروف', description: 'راجعي البيانات وحاولي مرة أخرى.' });
      return;
    }
    const mapped = rowToExpense(data as DbRow);
    setAccount((previous) => ({ ...previous, expenses: [mapped, ...previous.expenses] }));
    toast({ title: 'تم حفظ المصروف' });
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
    setAuthPending(true);
    setAuthError(null);
    try {
      const { data, error } = await supabase.functions.invoke<SessionTokens>('mizan-auth', {
        body: { action: mode, username, password },
      });
      if (error) {
        setAuthError(await edgeErrorMessage(error));
        return false;
      }
      if (!data?.access_token || !data.refresh_token) {
        setAuthError('تعذر إنشاء جلسة آمنة. حاولي مرة أخرى.');
        return false;
      }

      const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });
      if (sessionError || !sessionData.session) {
        setAuthError('تعذر بدء الجلسة. حاولي مرة أخرى.');
        return false;
      }

      const authenticatedUser = sessionData.session.user;
      setUser(authenticatedUser);
      if (mode === 'register') {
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
      }
      await refreshAccount(authenticatedUser.id);
      return true;
    } catch (error) {
      setAuthError(friendlyError(error, 'تعذر تسجيل الدخول. حاولي مرة أخرى.'));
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
    onAddCommitment: (commitment) => void addCommitment(commitment),
    onAddExpense: (expense) => void addExpense(expense),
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
      .from('mizan_profiles')
      .update({ salary: guest.salary })
      .eq('user_id', userId);
    if (error) throw new Error('تعذر نقل الراتب.');
  }

  const commitments = withoutSample(guest.commitments);
  if (commitments.length) {
    const { error } = await supabase.from('mizan_commitments').upsert(
      commitments.map(({ id, name, kind, amount, dueDate, frequency }) => ({
        id,
        user_id: userId,
        name,
        kind,
        amount,
        due_date: dueDate,
        frequency,
      })),
      { onConflict: 'id' },
    );
    if (error) throw new Error('تعذر نقل الالتزامات.');
  }

  const expenses = withoutSample(guest.expenses);
  if (expenses.length) {
    const { error } = await supabase.from('mizan_expenses').upsert(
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
    if (error) throw new Error('تعذر نقل المصاريف.');
  }
}
