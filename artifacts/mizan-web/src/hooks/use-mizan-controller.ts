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
  jamiyyas: Jamiyya[];
  previousMonthExpenses: number;
};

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
  jamiyyas: [],
  previousMonthExpenses: 0,
});

function moneyValue(value: unknown) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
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

type MizanDataResponse = {
  profile: Profile;
  commitments: Commitment[];
  expenses: Expense[];
  jamiyya: Jamiyya | null;
  jamiyyas: Jamiyya[];
  previousMonthExpenses: number;
};

async function mizanApiRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  if (!supabase) throw new Error('إعدادات Supabase غير مكتملة.');
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error('انتهت جلسة الدخول. سجّلي الدخول من جديد.');
  }

  const response = await fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) {
    throw new Error(payload?.error || 'تعذر إكمال العملية. حاولي مرة أخرى.');
  }
  return payload as T;
}

async function loadAccount(_user: Pick<User, 'id' | 'email' | 'user_metadata'>): Promise<AccountSnapshot> {
  const data = await mizanApiRequest<MizanDataResponse>('/mizan/data');
  return {
    profile: data.profile,
    commitments: data.commitments,
    expenses: data.expenses,
    jamiyya: data.jamiyya,
    jamiyyas: data.jamiyyas,
    previousMonthExpenses: moneyValue(data.previousMonthExpenses),
  };
}

function withoutSample<T extends { isSample?: boolean }>(rows: T[]) {
  return rows.filter((row) => !row.isSample);
}

function friendlyError(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function normalizeExpenseCategory(value: string | null | undefined): 'food' | 'transport' | 'shopping' | 'other' {
  const category = (value ?? '').trim().toLowerCase();
  if (category === 'food' || category.includes('أكل') || category.includes('طعام')) return 'food';
  if (category === 'transport' || category.includes('مواصلات') || category.includes('تنقل')) return 'transport';
  if (category === 'shopping' || category.includes('تسوق') || category.includes('شراء')) return 'shopping';
  return 'other';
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
  userId: string | null;
  notificationPrefs: NotificationPrefs;
  onChangePassword: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateNotifications: (prefs: NotificationPrefs) => Promise<boolean>;
  onUpdateCommitment: (id: string, commitment: Omit<Commitment, 'id'>) => Promise<boolean>;
  onDeleteCommitment: (commitment: Commitment) => Promise<boolean>;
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
  const activeUserId = useRef<string | null>(null);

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
    if (activeUserId.current === targetUser.id) setAccount(next);
  }, []);

  const handleSession = useCallback(async (session: Session | null) => {
    const requestId = ++accountLoadId.current;
    const nextUser = session?.user ?? null;
    const nextUserId = nextUser?.id ?? null;
    if (activeUserId.current !== nextUserId) setAccount(emptyAccount());
    activeUserId.current = nextUserId;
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
  const jamiyyas = isAuthenticated ? account.jamiyyas : jamiyya ? [jamiyya] : [];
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

    try {
      const currentProfile = account.profile;
      const nextProfile = await mizanApiRequest<Profile>('/mizan/profile', {
        method: 'PUT',
        body: {
          displayName: currentProfile?.displayName || currentProfile?.username || usernameForUser(user),
          email: currentProfile?.email ?? null,
          salary,
          salaryDay: currentProfile?.salaryDay ?? 25,
        },
      });
      if (activeUserId.current === user.id) {
        setAccount((previous) => ({ ...previous, profile: nextProfile }));
      }
    } catch (error) {
      toast({ title: 'تعذر حفظ الراتب', description: friendlyError(error, 'حاولي مرة أخرى بعد التحقق من الاتصال.') });
      return;
    }
  }, [account.profile, commitGuestData, user]);

  const setCommitmentPayment = useCallback(async (commitmentId: string, paid: boolean): Promise<boolean> => {
    if (!user || !supabase) return false;
    try {
      await mizanApiRequest(`/mizan/commitments/${encodeURIComponent(commitmentId)}/payment`, {
        method: 'PUT',
        body: { paid },
      });
      if (activeUserId.current !== user.id) return false;
      setAccount((previous) => ({
        ...previous,
        commitments: previous.commitments.map((item) =>
          item.id === commitmentId ? { ...item, isPaid: paid } : item,
        ),
      }));
      toast({ title: paid ? 'تم تسجيل الدفعة لهذا الشهر' : 'تمت إعادة الحالة إلى غير مدفوع' });
      return true;
    } catch (error) {
      toast({ title: 'تعذر تحديث حالة الدفعة', description: friendlyError(error, 'حاولي مرة أخرى بعد قليل.') });
      return false;
    }
  }, [user]);

  const updateProfile = useCallback(async (payload: ProfileUpdate): Promise<boolean> => {
    if (!user || !supabase) return false;
    setProfileSaving(true);
    try {
      const cleanedName = payload.displayName.trim();
      const cleanedEmail = payload.email?.trim() ? payload.email.trim().toLowerCase() : null;
      const savedProfile = await mizanApiRequest<Profile>('/mizan/profile', {
        method: 'PUT',
        body: {
          displayName: cleanedName,
          email: cleanedEmail,
          salary: payload.salary,
          salaryDay: payload.salaryDay,
        },
      });

      if (activeUserId.current !== user.id) return false;
      setAccount((previous) => ({
        ...previous,
        profile: savedProfile,
      }));
      toast({ title: 'تم حفظ بيانات حسابك' });
      return true;
    } catch (error) {
      toast({ title: 'تعذر حفظ البيانات', description: friendlyError(error, 'تحققي من الاتصال وحاولي مرة أخرى.') });
      return false;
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

    try {
      const saved = await mizanApiRequest<Commitment>('/mizan/commitments', {
        method: 'POST',
        body: {
          name: commitment.name.trim(),
          kind: commitment.kind,
          amount: commitment.amount,
          paymentDay: Number(commitment.dueDate.slice(-2)),
          remainingInstallments: commitment.kind === 'installment'
            ? commitment.remainingInstallments ?? null
            : null,
        },
      });
      if (activeUserId.current !== user.id) return false;
      const withPayment = { ...saved, isPaid: false, isSample: false };
      setAccount((previous) => ({
        ...previous,
        commitments: [...previous.commitments, withPayment].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      }));
      if (commitment.isPaid) {
        await setCommitmentPayment(saved.id, true);
      }
      toast({ title: 'تم حفظ الالتزام' });
      return true;
    } catch (error) {
      toast({ title: 'تعذر حفظ الالتزام', description: friendlyError(error, 'راجعي البيانات وحاولي مرة أخرى.') });
      return false;
    }
  }, [commitGuestData, setCommitmentPayment, user]);

  const updateCommitment = useCallback(async (id: string, commitment: Omit<Commitment, 'id'>): Promise<boolean> => {
    if (!user || !supabase) {
      commitGuestData((previous) => ({
        ...previous,
        commitments: previous.commitments
          .map((item) => item.id === id ? { ...commitment, id, isSample: false } : item)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      }));
      return true;
    }
    try {
      const saved = await mizanApiRequest<Commitment>(`/mizan/commitments/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: {
          name: commitment.name.trim(),
          kind: commitment.kind,
          amount: commitment.amount,
          paymentDay: Number(commitment.dueDate.slice(-2)),
          remainingInstallments: commitment.kind === 'installment'
            ? commitment.remainingInstallments ?? null
            : null,
        },
      });
      if (activeUserId.current !== user.id) return false;
      setAccount((previous) => ({
        ...previous,
        commitments: previous.commitments
          .map((item) => item.id === id ? { ...saved, isPaid: item.isPaid, isSample: false } : item)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      }));
      toast({ title: 'تم تحديث الالتزام' });
      return true;
    } catch (error) {
      toast({ title: 'تعذر تحديث الالتزام', description: friendlyError(error, 'حاولي مرة أخرى.') });
      return false;
    }
  }, [commitGuestData, user]);

  const deleteCommitment = useCallback(async (commitment: Commitment): Promise<boolean> => {
    if (!user || !supabase) {
      commitGuestData((previous) => ({
        ...previous,
        commitments: previous.commitments.filter((item) => item.id !== commitment.id),
      }));
      return true;
    }
    try {
      await mizanApiRequest<void>(`/mizan/commitments/${encodeURIComponent(commitment.id)}`, { method: 'DELETE' });
      if (activeUserId.current !== user.id) return false;
      setAccount((previous) => ({
        ...previous,
        commitments: previous.commitments.filter((item) => item.id !== commitment.id),
      }));
      toast({ title: 'تم حذف الالتزام' });
      return true;
    } catch (error) {
      toast({ title: 'تعذر حذف الالتزام', description: friendlyError(error, 'حاولي مرة أخرى.') });
      return false;
    }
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

    try {
      const category = normalizeExpenseCategory(expense.category);
      const trimmedName = expense.name.trim() || null;
      const saved = await mizanApiRequest<Expense>('/mizan/expenses', {
        method: 'POST',
        body: {
          name: trimmedName,
          amount: expense.amount,
          spentAt: expense.spentAt || null,
          category,
          note: trimmedName,
        },
      });
      if (activeUserId.current !== user.id) return false;
      setAccount((previous) => ({ ...previous, expenses: [saved, ...previous.expenses] }));
      toast({ title: 'تم حفظ المصروف' });
      return true;
    } catch (error) {
      toast({ title: 'تعذر حفظ المصروف', description: friendlyError(error, 'راجعي البيانات وحاولي مرة أخرى.') });
      return false;
    }
  }, [commitGuestData, user]);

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

    return setCommitmentPayment(commitment.id, nextPaid);
  }, [commitGuestData, setCommitmentPayment, user]);

  const applyJamiyyaChange = useCallback((saved: Jamiyya) => {
    setAccount((previous) => {
      const exists = previous.jamiyyas.some((item) => item.id === saved.id);
      return {
        ...previous,
        jamiyya: previous.jamiyya?.id === saved.id || !previous.jamiyya ? saved : previous.jamiyya,
        jamiyyas: exists
          ? previous.jamiyyas.map((item) => item.id === saved.id ? saved : item)
          : [...previous.jamiyyas, saved],
      };
    });
  }, []);

  const saveJamiyyaSummary = useCallback(async (summary: Jamiyya) => {
    if (!user || !supabase) {
      setAuthError('سجّلي الدخول لحفظ ملخص الجمعية.');
      return null;
    }
    try {
      const saved = await mizanApiRequest<Jamiyya>('/mizan/jamiyya', {
        method: 'PUT',
        body: { ...summary, id: summary.id ?? account.jamiyya?.id },
      });
      if (activeUserId.current !== user.id) return null;
      applyJamiyyaChange(saved);
      toast({ title: 'تم حفظ ملخص الجمعية' });
      return saved;
    } catch (error) {
      toast({ title: 'تعذر حفظ ملخص الجمعية', description: friendlyError(error, 'راجعي الأرقام وحاولي مرة أخرى.') });
      return null;
    }
  }, [account.jamiyya?.id, applyJamiyyaChange, user]);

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
      setAuthError('استخدم 3 إلى 24 حرفاً إنجليزياً أو رقماً أو الرموز . _ -');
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
          await importGuestData(guest);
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
    userId: user?.id ?? null,
    loading,
    profile,
    commitments,
    expenses,
    jamiyya,
    jamiyyas,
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
    onUpdateCommitment: updateCommitment,
    onDeleteCommitment: deleteCommitment,
    onAddExpense: addExpense,
    onToggleCommitmentPaid: toggleCommitmentPaid,
    onSaveJamiyyaSummary: (summary) => void saveJamiyyaSummary(summary),
    onJamiyyaSaved: applyJamiyyaChange,
    onRequestJamiyyaAccess: requestJamiyyaAccess,
    onAuthSubmit: submitAuth,
    authPending,
    authError,
  };
}

async function importGuestData(guest: GuestData) {
  const commitments = withoutSample(guest.commitments);
  const expenses = withoutSample(guest.expenses);
  await mizanApiRequest('/mizan/import-guest', {
    method: 'POST',
    body: {
      salary: guest.salary,
      commitments: commitments.map(({ id, name, kind, amount, dueDate, frequency, remainingInstallments, category }) => ({
        id,
        name,
        kind,
        amount,
        dueDate,
        frequency,
        remainingInstallments: remainingInstallments ?? null,
        category: category ?? null,
      })),
      expenses: expenses.map(({ id, name, amount, spentAt, category, commitmentId }) => ({
        id,
        name,
        amount,
        spentAt,
        category: category ?? null,
        commitmentId,
      })),
    },
  });
}
