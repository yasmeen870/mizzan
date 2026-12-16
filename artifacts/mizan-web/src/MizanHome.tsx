import { useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useSendMizanAssistantMessage } from '@workspace/api-client-react';
import { Bell, CalendarDays, Check, ChevronLeft, CircleHelp, CreditCard, HandCoins, LockKeyhole, LogIn, Plus, Scale, ShieldCheck, Sparkles, UserCog, Wallet, X } from 'lucide-react';
import { MizanAuthDialog, type AuthMode } from './components/MizanAuthDialog';
import MizanAiAssistant, { type MizanAiContext, type MizanAiMessage, type MizanAiProposedEntry } from './components/MizanAiAssistant';
import { MizanOnboarding, type OnboardingPayload } from './components/MizanOnboarding';
import { useMizanTypewriter } from './components/useMizanTypewriter';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zod4Resolver } from '@/lib/zod-resolver';

export type Commitment = {
  id: string; name: string; kind: 'subscription' | 'jamiyya' | 'installment'; amount: number;
  dueDate: string; frequency: 'monthly' | 'one-time'; remainingInstallments?: number | null;
  category?: string | null; isPaid?: boolean; isSample?: boolean;
};
export type CommitmentPayment = {
  id: string; commitmentId: string; dueDate: string; amount: number;
  status: 'unpaid' | 'paid'; paidAt: string | null; expenseId: string | null;
};
export type Expense = {
  id: string; name: string; amount: number; spentAt: string; category: string | null;
  commitmentId: string | null; isLinkedPaidInstallment?: boolean; isSample?: boolean;
};
export type Profile = {
  username: string;
  displayName?: string | null;
  email?: string | null;
  salary: number | null;
  salaryDay?: number | null;
  isSample?: boolean;
};
export type ProfileUpdate = OnboardingPayload;
export type Jamiyya = {
  title: string; phaseLabel: string; turnNumber: number; payoutAmount: number;
  contributionAmount: number; nextPaymentDate: string; completedPayments: number; totalPayments: number; isSample?: boolean;
};
export type MizanHomeProps = {
  mode: 'guest' | 'authenticated';
  loading: boolean;
  profile: Profile | null;
  commitments: Commitment[];
  expenses: Expense[];
  jamiyya: Jamiyya | null;
  onOpenAuth: (mode: AuthMode) => void;
  onSignOut: () => void;
  onSaveSalary: (salary: number) => void;
  onCompleteOnboarding?: (payload: ProfileUpdate) => Promise<boolean>;
  onUpdateProfile?: (payload: ProfileUpdate) => Promise<boolean>;
  profileSaving?: boolean;
  onAddCommitment: (commitment: Omit<Commitment, 'id'>) => Promise<boolean> | void;
  onUpdateCommitment?: (id: string, commitment: Omit<Commitment, 'id'>) => Promise<boolean>;
  onDeleteCommitment?: (commitment: Commitment) => Promise<boolean>;
  onAddExpense: (expense: Omit<Expense, 'id'>) => Promise<boolean> | void;
  onToggleCommitmentPaid?: (commitment: Commitment) => Promise<boolean> | void;
  onSaveJamiyyaSummary: (summary: Jamiyya) => void;
  onRequestJamiyyaAccess: () => void;
  onAuthSubmit?: (mode: AuthMode, username: string, password: string) => Promise<boolean>;
  authPending?: boolean;
  authError?: string | null;
  previousMonthExpenses?: number;
};

type ModalKind = 'salary' | 'commitment' | 'expense' | 'jamiyya' | 'account' | null;
function timeGreeting() {
  const hour = new Date().getHours();
  return hour >= 4 && hour < 12 ? 'صباح الخير' : 'مساء الخير';
}
const money = (n: number) => new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 2 }).format(n);
const expenseCategoryLabels: Record<string, string> = {
  food: 'أكل',
  transport: 'مواصلات',
  shopping: 'تسوق',
  other: 'أخرى',
};
const dateText = (date: string) => date ? new Intl.DateTimeFormat('ar-KW', { day: 'numeric', month: 'short' }).format(new Date(`${date}T00:00:00`)) : '—';
const addDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};
const salarySchema = z.object({ amount: z.coerce.number().positive('أدخلي مبلغاً صحيحاً') });
const accountSchema = z.object({
  displayName: z.string().trim().min(2, 'اكتب اسماً من حرفين على الأقل').max(40, 'الاسم طويل جداً'),
  email: z.string().trim().refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'أدخل بريداً إلكترونياً صحيحاً'),
  salary: z.coerce.number().positive('أدخل راتباً صحيحاً أكبر من صفر'),
  salaryDay: z.coerce.number().int('أدخل رقماً صحيحاً').min(1, 'اليوم يجب أن يكون بين ١ و ٣١').max(31, 'اليوم يجب أن يكون بين ١ و ٣١'),
});
const commitmentSchema = z.object({
  name: z.string().trim().min(1, 'اكتبي اسم الالتزام'),
  amount: z.coerce.number().positive('أدخلي مبلغاً أكبر من صفر'),
  paymentDay: z.coerce.number().int('أدخلي يوماً صحيحاً').min(1, 'يوم الدفع بين ١ و٢٨').max(28, 'يوم الدفع بين ١ و٢٨'),
  kind: z.enum(['subscription', 'jamiyya', 'installment']),
  remainingInstallments: z.preprocess(
    (value) => value === '' || value == null ? null : Number(value),
    z.number().int().min(1, 'أدخلي شهراً واحداً على الأقل').max(360, 'عدد الأشهر كبير جداً').nullable(),
  ),
}).superRefine((values, context) => {
  if (values.kind === 'installment' && values.remainingInstallments == null) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['remainingInstallments'], message: 'أدخلي عدد الأشهر المتبقية للقسط' });
  }
});
const expenseSchema = z.object({
  amount: z.coerce.number().positive('أدخلي مبلغاً أكبر من صفر'),
  category: z.enum(['food', 'transport', 'shopping', 'other']),
  note: z.string().trim().max(200, 'الملاحظة طويلة جداً').optional(),
});
const jamiyyaSchema = z.object({
  title: z.string().min(2, 'اكتبي اسم الجمعية'), phaseLabel: z.string().min(2, 'اكتبي المرحلة'),
  turnNumber: z.coerce.number().int().positive(), payoutAmount: z.coerce.number().positive(),
  contributionAmount: z.coerce.number().positive(), nextPaymentDate: z.string().min(1),
  completedPayments: z.coerce.number().int().min(0), totalPayments: z.coerce.number().int().positive(),
}).superRefine((values, context) => {
  if (values.completedPayments > values.totalPayments) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['completedPayments'], message: 'لا يمكن أن تتجاوز الدفعات المكتملة الإجمالي' });
  }
  if (values.turnNumber > values.totalPayments) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['turnNumber'], message: 'رقم الدور يجب أن يكون ضمن إجمالي الدفعات' });
  }
});
const today = new Date().toISOString().slice(0, 10);
export const demoCommitments: Commitment[] = [
  { id: 'demo-netflix', name: 'اشتراك Netflix', kind: 'subscription', amount: 5, dueDate: addDays(3), frequency: 'monthly', isSample: true },
  { id: 'demo-jamiyya-payment', name: 'مساهمة جمعية الأصدقاء', kind: 'jamiyya', amount: 40, dueDate: addDays(10), frequency: 'monthly', isSample: true },
  { id: 'demo-phone', name: 'قسط الجوال', kind: 'installment', amount: 200, dueDate: addDays(18), frequency: 'monthly', isSample: true },
];
export const demoExpenses: Expense[] = [
  { id: 'demo-grocery', name: 'مشتريات المنزل', amount: 95, spentAt: today, category: 'المنزل', commitmentId: null, isSample: true },
  { id: 'demo-transport', name: 'المواصلات', amount: 50, spentAt: today, category: 'تنقل', commitmentId: null, isSample: true },
  { id: 'demo-lunch', name: 'غداء العمل', amount: 35, spentAt: today, category: 'طعام', commitmentId: null, isSample: true },
];
export const demoProfile: Profile = { username: 'سارة', salary: 1000, isSample: true };
export const demoJamiyya: Jamiyya = {
  title: 'جمعية الأصدقاء',
  phaseLabel: 'المرحلة الثانية',
  turnNumber: 4,
  payoutAmount: 300,
  contributionAmount: 40,
  nextPaymentDate: addDays(10),
  completedPayments: 5,
  totalPayments: 10,
  isSample: true,
};

function BrandMark({ className = '' }: { className?: string }) {
  return <Scale className={className} strokeWidth={1.65} aria-hidden="true" />;
}

export function MizanHome(props: MizanHomeProps) {
  const {
    mode, loading, profile, commitments, expenses, jamiyya,
    onOpenAuth, onSignOut, onSaveSalary, onCompleteOnboarding, onUpdateProfile, profileSaving = false,
    onAddCommitment, onAddExpense, onToggleCommitmentPaid,
    onSaveJamiyyaSummary, onRequestJamiyyaAccess, onAuthSubmit,
    authPending = false, authError = null, previousMonthExpenses: suppliedPreviousMonthExpenses,
  } = props;
  const [modal, setModal] = useState<ModalKind>(null);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [teaserPromptFocused, setTeaserPromptFocused] = useState(false);
  const [assistantMessages, setAssistantMessages] = useState<MizanAiMessage[]>([]);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const assistantMutation = useSendMizanAssistantMessage();
  const { text: teaserPrompt, reducedMotion: teaserReducedMotion } = useMizanTypewriter(!assistantOpen && !teaserPromptFocused);
  const [details, setDetails] = useState<'commitments' | 'expenses' | null>(null);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [formSaving, setFormSaving] = useState(false);
  const [, setLocation] = useLocation();
  const monthKey = today.slice(0, 7);
  const monthlyCommitments = useMemo(() => commitments.filter((item) =>
    item.frequency === 'monthly' || item.dueDate.slice(0, 7) === monthKey), [commitments, monthKey]);
  const currentMonthExpenses = useMemo(() => expenses.filter((item) =>
    item.spentAt.slice(0, 7) === monthKey), [expenses, monthKey]);
  const expensesTotal = useMemo(() => currentMonthExpenses.reduce((sum, item) => sum + item.amount, 0), [currentMonthExpenses]);
  const linkedPaidAmount = useMemo(() => monthlyCommitments.reduce((sum, commitment) => {
    const linkedExpenses = currentMonthExpenses
      .filter((expense) =>
        expense.commitmentId === commitment.id &&
        (expense.isLinkedPaidInstallment === true || (mode === 'guest' && commitment.isPaid)),
      )
      .reduce((expenseSum, expense) => expenseSum + expense.amount, 0);
    return sum + Math.min(commitment.amount, linkedExpenses);
  }, 0), [currentMonthExpenses, mode, monthlyCommitments]);
  const commitmentsTotal = useMemo(
    () => Math.max(0, monthlyCommitments.reduce((sum, item) => sum + item.amount, 0) - linkedPaidAmount),
    [linkedPaidAmount, monthlyCommitments],
  );
  const remaining = (profile?.salary ?? 0) - commitmentsTotal - expensesTotal;
  const previousMonthExpenses = suppliedPreviousMonthExpenses ?? (mode === 'guest' ? 210 : 0);
  const changePercent = previousMonthExpenses ? Math.round(((previousMonthExpenses - expensesTotal) / previousMonthExpenses) * 100) : 0;
  const dateMonth = new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric' }).format(new Date());
  const displayName = (profile?.displayName?.trim() || profile?.username?.trim() || '');
  const hasSalary = profile?.salary != null && profile.salary > 0;
  const needsSalarySetup = mode === 'authenticated' && !loading && Boolean(profile) && !hasSalary;
  const sortedPayments = useMemo(() => commitments
    .slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 5), [commitments]);
  const assistantContext: MizanAiContext = {
    displayName: displayName || null,
    salary: hasSalary ? profile!.salary : null,
    remaining: hasSalary ? remaining : null,
    commitmentsTotal,
    expensesTotal,
    linkedPaidAmount: 0,
    expensesCount: currentMonthExpenses.length,
    upcomingCommitments: sortedPayments.map(({ name, amount, dueDate, kind, frequency }) => ({
      name,
      amount,
      dueDate,
      kind,
      frequency,
    })),
    isSampleData: Boolean(
      profile?.isSample ||
      jamiyya?.isSample ||
      commitments.some((item) => item.isSample) ||
      expenses.some((item) => item.isSample),
    ),
  };
  const detailItems = details === 'commitments' ? monthlyCommitments : currentMonthExpenses;
  const jamiyyaProgressSegments = jamiyya ? Math.min(Math.max(jamiyya.totalPayments, 1), 12) : 0;
  const completedProgressSegments = jamiyya
    ? Math.round((jamiyya.completedPayments / Math.max(jamiyya.totalPayments, 1)) * jamiyyaProgressSegments)
    : 0;

  const salaryForm = useForm<z.infer<typeof salarySchema>>({ resolver: zod4Resolver(salarySchema), defaultValues: { amount: profile?.salary ?? 0 } });
  const accountForm = useForm<z.infer<typeof accountSchema>>({
    resolver: zod4Resolver(accountSchema),
    defaultValues: {
      displayName: profile?.displayName ?? profile?.username ?? '',
      email: profile?.email ?? '',
      salary: profile?.salary ?? 0,
      salaryDay: profile?.salaryDay ?? 25,
    },
  });
  const commitmentForm = useForm<z.infer<typeof commitmentSchema>>({ resolver: zod4Resolver(commitmentSchema), defaultValues: { name: '', amount: 0, paymentDay: Math.min(Number(today.slice(-2)), 28), kind: 'subscription', remainingInstallments: null } });
  const expenseForm = useForm<z.infer<typeof expenseSchema>>({ resolver: zod4Resolver(expenseSchema), defaultValues: { amount: 0, category: 'food', note: '' } });
  const commitmentKind = commitmentForm.watch('kind');
  const jamiyyaForm = useForm<z.infer<typeof jamiyyaSchema>>({ resolver: zod4Resolver(jamiyyaSchema), defaultValues: {
    title: jamiyya?.title ?? '', phaseLabel: jamiyya?.phaseLabel ?? '', turnNumber: jamiyya?.turnNumber ?? 1,
    payoutAmount: jamiyya?.payoutAmount ?? 0, contributionAmount: jamiyya?.contributionAmount ?? 0,
    nextPaymentDate: jamiyya?.nextPaymentDate ?? today, completedPayments: jamiyya?.completedPayments ?? 0,
    totalPayments: jamiyya?.totalPayments ?? 10,
  } });
  const auth = (modeToOpen: AuthMode) => { setAuthMode(modeToOpen); onOpenAuth(modeToOpen); };
  const openAssistant = () => {
    setAssistantError(null);
    setAssistantOpen(true);
  };
  const sendAssistantMessage = (message: string) => {
    const history = assistantMessages.slice(-10).map(({ role, content }) => ({ role, content }));
    setAssistantMessages((current) => [...current, { id: crypto.randomUUID(), role: 'user', content: message }]);
    setAssistantError(null);
    assistantMutation.mutate(
      { data: { message, history, context: assistantContext } },
      {
        onSuccess: (response) => {
          setAssistantMessages((current) => [...current, {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: response.reply,
            assessment: response.assessment ? {
              verdictLabel: response.assessment.verdictLabel,
              amount: response.assessment.amount,
              remainingAfter: response.assessment.remainingAfter,
            } : undefined,
            proposedEntry: response.proposedEntry ? {
              entryType: response.proposedEntry.entryType,
              name: response.proposedEntry.name,
              amount: response.proposedEntry.amount,
              kind: response.proposedEntry.kind,
              category: response.proposedEntry.category ?? null,
              dueDate: response.proposedEntry.dueDate,
              frequency: response.proposedEntry.frequency,
              remainingInstallments: response.proposedEntry.remainingInstallments ?? null,
              alreadyPaid: response.proposedEntry.alreadyPaid ?? false,
            } : undefined,
            proposalStatus: response.proposedEntry ? 'pending' : undefined,
          }]);
        },
        onError: (error) => {
          const apiError = error as { data?: { error?: string } };
          setAssistantError(apiError.data?.error ?? 'تعذّر إرسال الرسالة. حاولي مرة أخرى بعد قليل.');
        },
      },
    );
  };
  const confirmAssistantProposal = async (messageId: string, entry: MizanAiProposedEntry): Promise<boolean> => {
    const existingMatch = commitments.find(
      (item) => !item.isSample && item.name.trim().toLowerCase() === entry.name.trim().toLowerCase(),
    );

    let saved = false;
    if (entry.alreadyPaid && existingMatch && onToggleCommitmentPaid) {
      if (!existingMatch.isPaid) {
        const res = await onToggleCommitmentPaid(existingMatch);
        saved = res !== false;
      } else {
        saved = true;
      }
    } else if (entry.entryType === 'commitment') {
      const res = await onAddCommitment({
        name: entry.name,
        kind: entry.kind,
        amount: entry.amount,
        dueDate: entry.dueDate,
        frequency: entry.frequency,
        remainingInstallments: entry.remainingInstallments ?? null,
        category: entry.category ?? null,
        isPaid: Boolean(entry.alreadyPaid),
        isSample: false,
      });
      saved = res !== false;
    } else {
      const res = await onAddExpense({
        name: entry.name,
        amount: entry.amount,
        spentAt: entry.dueDate,
        category: entry.category ?? null,
        commitmentId: existingMatch ? existingMatch.id : null,
        isSample: false,
      });
      saved = res !== false;
    }

    if (saved) {
      setAssistantMessages((current) =>
        current.map((msg) =>
          msg.id === messageId
            ? { ...msg, proposalStatus: 'saved', savedAs: entry.entryType }
            : msg,
        ),
      );
    }
    return saved;
  };

  const cancelAssistantProposal = (messageId: string) => {
    setAssistantMessages((current) =>
      current.map((msg) =>
        msg.id === messageId
          ? { ...msg, proposalStatus: 'cancelled' }
          : msg,
      ),
    );
  };

  const closeModal = () => {
    setModal(null);
    salaryForm.reset({ amount: profile?.salary ?? 0 });
    commitmentForm.reset({ name: '', amount: 0, paymentDay: Math.min(Number(today.slice(-2)), 28), kind: 'subscription', remainingInstallments: null });
    expenseForm.reset({ amount: 0, category: 'food', note: '' });
    setFormSaving(false);
  };
  const openAccountModal = () => {
    setShowAccountMenu(false);
    accountForm.reset({
      displayName: profile?.displayName ?? profile?.username ?? '',
      email: profile?.email ?? '',
      salary: profile?.salary ?? 0,
      salaryDay: profile?.salaryDay ?? 25,
    });
    setModal('account');
  };
  const signedAction = (action: () => void) => mode === 'guest' ? auth('login') : action();

  if (needsSalarySetup && onCompleteOnboarding) {
    return (
      <MizanOnboarding
        initialName={profile?.displayName ?? ''}
        pending={profileSaving}
        onComplete={onCompleteOnboarding}
      />
    );
  }

  return <main className={`mizan${assistantOpen ? ' mizan-assistant-open' : ''}`} dir="rtl" lang="ar">
    <div className="mizan-shell">
      <div className="mizan-topbar">
        <header className="mizan-header">
          <div className="mizan-brand"><img className="mizan-brand-logo" src={`${import.meta.env.BASE_URL}mizan-logo.png`} alt="" aria-hidden="true" /><span>ميزان</span></div>
          <div className="mizan-tools" aria-label="أدوات الحساب">
            <button className="mizan-iconbtn" type="button" aria-label="التنبيهات القادمة" onClick={() => document.getElementById('mizan-upcoming-title')?.scrollIntoView({ behavior: 'smooth' })} data-testid="button-upcoming"><Bell /><i className="mizan-dot" /></button>
            {mode === 'authenticated' ? <div className="mizan-account-wrap">
              <button className="mizan-account" type="button" onClick={() => setShowAccountMenu((open) => !open)} aria-expanded={showAccountMenu} data-testid="button-account-menu"><span>{(displayName || 'م').slice(0, 1)}</span><span className="mizan-account-label">{displayName || 'حسابي'}</span></button>
              {showAccountMenu && <div className="mizan-account-menu"><span>{displayName || 'حسابي'}</span><button type="button" onClick={() => { setShowAccountMenu(false); setLocation('/account'); }} data-testid="button-open-account"><UserCog size={14} /> حسابي</button><button type="button" onClick={() => { setShowAccountMenu(false); onSignOut(); }} data-testid="button-sign-out">تسجيل الخروج</button></div>}
            </div> :
              <button className="mizan-account" type="button" onClick={() => auth('login')} data-testid="button-open-login"><LogIn /><span className="mizan-account-label">دخول</span></button>}
          </div>
        </header>
        <nav className="mizan-nav-capsule" aria-label="التنقل الرئيسي">
          <a href="#greeting-title" aria-current="page" data-testid="link-home">الرئيسية</a>
          <Link href="/commitments" data-testid="link-commitments">التزاماتي</Link>
          <a href="#mizan-upcoming-title" data-testid="link-payments">الدفعات</a>
        </nav>
      </div>
      <section className="mizan-greeting" aria-labelledby="greeting-title">
        <h1 id="greeting-title" data-testid="text-greeting">{displayName ? `${timeGreeting()} ${displayName}` : timeGreeting()}</h1>
        <p>نظرة هادئة وواضحة على أموالك هذا الشهر.</p>
      </section>

      <section className="mizan-balance" aria-label="المتبقي هذا الشهر">
        <span className="mizan-period">{dateMonth}</span>
        <div className="mizan-eyebrow">المتبقي هذا الشهر</div>
        <div className="mizan-amount" data-testid="text-remaining-balance">{!hasSalary ? money(0) : money(remaining)}<small>د.ك</small></div>
        <div className="mizan-balance-note">{!hasSalary ? 'ابدئي براتبك، وميزان يوضح لك الصورة خطوة بخطوة.' : 'هذا المتبقي بعد خصم التزاماتك ومصاريفك المسجّلة.'}</div>
        <button type="button" className="mizan-salary-link" onClick={() => { salaryForm.reset({ amount: hasSalary ? (profile?.salary ?? 0) : 0 }); setModal('salary'); }} data-testid="button-edit-salary">
          {!hasSalary ? <><Plus size={15} /> أضيفي راتبك</> : <>الراتب الشهري · {money(profile!.salary!)} د.ك <ChevronLeft size={14} /></>}
        </button>
        <div className="mizan-balance-foot">
          <div className="mizan-balance-foot-brand"><BrandMark /><span>خطوة بخطوة، نظّمي أموالك بثقة</span></div>
          <button type="button" className="mizan-hero-expense-btn" onClick={() => setModal('expense')} data-testid="button-hero-add-expense">
            <Wallet size={15} /> سجّلي مصروفك
          </button>
        </div>
      </section>

      <section className="mizan-ai-teaser" aria-labelledby="mizan-ai-teaser-title" data-testid="section-ai-purchase">
        <div className="mizan-ai-teaser-copy">
          <span className="mizan-ai-teaser-mark"><Sparkles /></span>
          <div>
            <span className="mizan-kicker">مساعدك المالي</span>
            <h2 id="mizan-ai-teaser-title">المستشار الذكي</h2>
            <p>اسأل عن شراء جديد أو التزاماتك ومصاريفك، واكتب بالطريقة واللهجة اللي تريحك.</p>
          </div>
        </div>
        <button
          type="button"
          className="mizan-ai-teaser-button"
          onClick={openAssistant}
          onFocus={() => setTeaserPromptFocused(true)}
          onBlur={() => setTeaserPromptFocused(false)}
          aria-label="اسأل المستشار الذكي"
          data-testid="button-open-ai-purchase"
        >
          <CircleHelp />
          <span className="mizan-ai-teaser-prompt" aria-hidden="true">
            {teaserPrompt}<span className={`mizan-ai-caret${teaserReducedMotion ? ' is-static' : ''}`}>|</span>
          </span>
          <ChevronLeft />
        </button>
      </section>

      {loading ? <div className="mizan-skeleton" role="status" aria-label="جارٍ تحميل بياناتك" data-testid="status-loading">
        <div className="mizan-skeleton-line wide" /><div className="mizan-skeleton-grid"><i /><i /><i /></div><div className="mizan-skeleton-line" />
      </div> : needsSalarySetup ? (
        <section className="mizan-onboarding" aria-labelledby="mizan-onboarding-title" data-testid="section-first-setup">
          <div className="mizan-onboarding-intro">
            <span className="mizan-onboarding-mark"><BrandMark /></span>
            <div><span className="mizan-kicker">خطوتك الأولى</span><h2 id="mizan-onboarding-title">أهلاً بك في ميزان</h2><p>نجمع التزاماتك ومصاريفك في مكان واحد، لتعرفي كم يتبقى لك كل شهر.</p></div>
          </div>
          <div className="mizan-onboarding-preview"><span>المتبقي الشهري المبدئي</span><strong>{money(0)} <small>د.ك</small></strong><small>يبدأ من صفر ويتحدث بعد إدخال راتبك.</small></div>
          <Form {...salaryForm}><form className="mizan-onboarding-form" onSubmit={salaryForm.handleSubmit((values) => onSaveSalary(values.amount))}>
            <FormField control={salaryForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>صافي الراتب الشهري · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="مثال: 850" data-testid="input-onboarding-salary" /></FormControl><FormMessage /></FormItem>} />
            <p>اكتبي المبلغ الذي يصل لحسابك بعد الاستقطاعات.</p>
            <Button type="submit" className="mizan-onboarding-save" data-testid="button-onboarding-save">حفظ ومتابعة</Button>
          </form></Form>
          <div className="mizan-onboarding-steps" aria-label="الخطوات التالية">
            <div className="mizan-onboarding-step"><span>١</span><div><b>أضيفي التزاماتك</b><small>الاشتراكات والأقساط والجمعية</small></div><CreditCard /></div>
            <div className="mizan-onboarding-step"><span>٢</span><div><b>سجّلي مصاريفك</b><small>لتعرفي كم بقي معك</small></div><Wallet /></div>
          </div>
        </section>
      ) : <>
        {(profile?.isSample || jamiyya?.isSample || commitments.some((item) => item.isSample) || expenses.some((item) => item.isSample)) && <div className="mizan-sample-banner" role="note" data-testid="status-sample-data"><Sparkles /><span>بعض الأرقام المعروضة بيانات تجريبية للتوضيح.</span><b>عينة</b></div>}
        <div className="mizan-columns">
          <section className="mizan-overview" aria-labelledby="mizan-overview-title">
            <div className="mizan-section-head"><h2 id="mizan-overview-title">نظرة شاملة على أموالك الخارجة</h2></div>
            <div className="mizan-outgoing-grid">
              <article className="mizan-summary-card">
                <div className="mizan-summary-top">
                  <span className="mizan-summary-title">التزاماتي</span>
                  <div className="mizan-summary-top-actions">
                    <button type="button" className="mizan-summary-add" onClick={() => signedAction(() => setModal('commitment'))} data-testid="button-add-commitment"><Plus size={13} /> إضافة</button>
                    <span className="mizan-summary-icon"><CreditCard /></span>
                  </div>
                </div>
                <button className="mizan-summary-details" type="button" onClick={() => setDetails('commitments')} aria-label="عرض تفاصيل التزاماتي" data-testid="button-commitments-details">
                  <div className="mizan-summary-value" data-testid="text-commitments-total">{money(commitmentsTotal)}<small>د.ك</small></div>
                  <div className="mizan-summary-caption">مبالغ متوقعة شهرياً</div><ChevronLeft className="mizan-summary-open" />
                </button>
              </article>
              <article className="mizan-summary-card">
                <div className="mizan-summary-top">
                  <span className="mizan-summary-title">مصاريفي</span>
                  <div className="mizan-summary-top-actions">
                    <button type="button" className="mizan-summary-add" onClick={() => setModal('expense')} data-testid="button-add-expense"><Plus size={13} /> إضافة</button>
                    <span className="mizan-summary-icon"><Wallet /></span>
                  </div>
                </div>
                <button className="mizan-summary-details" type="button" onClick={() => setDetails('expenses')} aria-label="عرض تفاصيل مصاريفي" data-testid="button-expenses-details">
                  <div className="mizan-summary-value" data-testid="text-expenses-total">{money(expensesTotal)}<small>د.ك</small></div>
                  <div className="mizan-summary-caption">مبالغ فعلية</div><ChevronLeft className="mizan-summary-open" />
                </button>
              </article>
            </div>
            <div className="mizan-chart-card" role="img" aria-label={`مقارنة الالتزامات ${money(commitmentsTotal)} دينار والمصاريف ${money(expensesTotal)} دينار`}>
              <h3 className="mizan-chart-title">مقارنة هذا الشهر</h3>
              <div className="mizan-chart-row"><div className="mizan-chart-labels"><span>الالتزامات المتوقعة</span><strong>{money(commitmentsTotal)} د.ك</strong></div><div className="mizan-chart-track"><div className="mizan-chart-fill" style={{ width: `${commitmentsTotal / Math.max(commitmentsTotal, expensesTotal, 1) * 100}%` }} /></div></div>
              <div className="mizan-chart-row"><div className="mizan-chart-labels"><span>المصاريف الفعلية</span><strong>{money(expensesTotal)} د.ك</strong></div><div className="mizan-chart-track"><div className="mizan-chart-fill expenses" style={{ width: `${expensesTotal / Math.max(commitmentsTotal, expensesTotal, 1) * 100}%` }} /></div></div>
              <p className="mizan-chart-note">الدفعة المسجلة كمصروف تُحتسب مرة واحدة ضمن المصاريف الفعلية.</p>
            </div>
          </section>
          <section className="mizan-upcoming" aria-labelledby="mizan-upcoming-title">
            <div className="mizan-section-head"><h2 id="mizan-upcoming-title">الدفعات القادمة</h2><span className="mizan-viewall">مرتبة حسب الموعد</span></div>
            {sortedPayments.length ? <div className="mizan-payment-list">{sortedPayments.map((item) => {
              const days = Math.ceil((new Date(`${item.dueDate}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86_400_000);
              const urgency = item.isPaid ? 'paid' : days < 0 ? 'late' : days === 0 ? 'today' : days <= 3 ? 'soon' : '';
              return <article className={`mizan-payment${urgency ? ` ${urgency}` : ''}`} key={item.id} data-testid={`payment-${item.id}`}>
                <div className="mizan-payment-icon">{item.isPaid ? <Check /> : <CalendarDays />}</div>
                <div className="mizan-payment-main">
                  <strong>{item.name}{item.isSample && <small className="mizan-sample-tag">عينة</small>}</strong>
                  <span>
                    {dateText(item.dueDate)} · {item.isPaid ? 'مدفوعة ✓' : days < 0 ? `متأخرة ${Math.abs(days)} يوم` : days === 0 ? 'مستحقة اليوم' : `متبقي ${days} يوم`}
                    {item.remainingInstallments != null && ` · باقي ${item.remainingInstallments} قسط`}
                  </span>
                </div>
                <div className="mizan-payment-end">
                  <strong className="mizan-payment-amount">{money(item.amount)} د.ك</strong>
                  {!item.isSample && onToggleCommitmentPaid ? (
                    <button
                      type="button"
                      className={`mizan-pay-toggle${item.isPaid ? ' is-paid' : ''}`}
                      onClick={() => void onToggleCommitmentPaid(item)}
                      data-testid={`button-toggle-paid-${item.id}`}
                    >
                      {item.isPaid ? 'تراجع' : 'سجّل الدفع'}
                    </button>
                  ) : (
                    <span className="mizan-status">{item.frequency === 'monthly' ? 'شهري' : 'مرة واحدة'}</span>
                  )}
                </div>
              </article>;
            })}</div> : <div className="mizan-empty"><CalendarDays /><strong>ما عندك دفعات قريبة</strong><span>أضيفي التزاماتك عشان نرتّب مواعيدها هنا.</span></div>}
            <div className="mizan-footnote"><ShieldCheck /><span>قراراتك المالية، على راحتك</span></div>
          </section>
        </div>
        <section className="mizan-jamiyya" aria-labelledby="mizan-jamiyya-title" data-testid="section-jamiyya">
          <div className="mizan-jamiyya-intro"><span className="mizan-jamiyya-symbol"><HandCoins /></span><div><div className="mizan-kicker">التزام جماعي</div><h2 id="mizan-jamiyya-title">الجمعية</h2><p>تابعي دورك ومواعيد مساهمتك بسهولة.</p></div></div>
          {jamiyya ? <div className="mizan-jamiyya-content">
            <div className="mizan-jamiyya-title-row"><div><h3>{jamiyya.title}</h3><span>{jamiyya.phaseLabel}{jamiyya.isSample ? ' · عينة' : ''}</span></div><span className="mizan-jamiyya-turn">دورك الشهر {money(jamiyya.turnNumber)}</span></div>
            <div className="mizan-jamiyya-metrics"><div><small>مبلغ الاستلام</small><strong>{money(jamiyya.payoutAmount)} <i>د.ك</i></strong></div><div><small>المساهمة الشهرية</small><strong>{money(jamiyya.contributionAmount)} <i>د.ك</i></strong></div><div><small>الدفعة القادمة</small><strong>{dateText(jamiyya.nextPaymentDate)}</strong></div></div>
            <div className="mizan-progress-label"><span>التقدم في الجمعية</span><span>{jamiyya.completedPayments} من {jamiyya.totalPayments}</span></div><div className="mizan-progress" role="img" aria-label={`اكتملت ${jamiyya.completedPayments} من ${jamiyya.totalPayments} دفعات`} data-testid="status-jamiyya-progress">{Array.from({ length: jamiyyaProgressSegments }, (_, index) => <i key={index} className={index < completedProgressSegments ? 'complete' : ''} />)}</div>
            <button type="button" className="mizan-jamiyya-edit" onClick={() => { signedAction(() => { jamiyyaForm.reset(jamiyya); setModal('jamiyya'); }); }} data-testid="button-edit-jamiyya">تعديل الملخص <ChevronLeft /></button>
          </div> : <div className="mizan-jamiyya-empty"><span>معلومات الجمعية تساعدك على التخطيط للدفعة القادمة.</span><button type="button" onClick={() => { if (mode === 'guest') { onRequestJamiyyaAccess(); auth('login'); } else { jamiyyaForm.reset({ title: '', phaseLabel: '', turnNumber: 1, payoutAmount: 0, contributionAmount: 0, nextPaymentDate: today, completedPayments: 0, totalPayments: 10 }); setModal('jamiyya'); } }} data-testid="button-jamiyya-access">{mode === 'guest' ? <><LockKeyhole /> سجّلي الدخول لعرض الجمعية</> : <><Plus /> أضيفي ملخص الجمعية</>}</button></div>}
        </section>
        <section className="mizan-monthly-card" aria-labelledby="mizan-monthly-title">
          <div className="mizan-monthly-heading"><div><h2 id="mizan-monthly-title">مقارنة شهرية</h2><p>مصاريفك الفعلية هذا الشهر مقارنة بالشهر الماضي</p></div><span className="mizan-monthly-change">{previousMonthExpenses === 0 ? 'لا توجد بيانات سابقة' : changePercent >= 0 ? `انخفاض ${changePercent}%` : `ارتفاع ${Math.abs(changePercent)}%`}</span></div>
          <div className="mizan-monthly-bars" role="img" aria-label={`مصاريف هذا الشهر ${money(expensesTotal)} دينار، والشهر الماضي ${money(previousMonthExpenses)} دينار`}>
            <div className="mizan-monthly-row"><div className="mizan-monthly-label"><span>{dateMonth} · هذا الشهر</span><strong>{money(expensesTotal)} د.ك</strong></div><div className="mizan-chart-track"><div className="mizan-chart-fill mizan-month-current" style={{ width: `${previousMonthExpenses > 0 ? Math.min(expensesTotal / previousMonthExpenses * 100, 100) : 0}%` }} /></div></div>
            <div className="mizan-monthly-row"><div className="mizan-monthly-label"><span>الشهر الماضي</span><strong>{money(previousMonthExpenses)} د.ك</strong></div><div className="mizan-chart-track"><div className="mizan-chart-fill mizan-month-previous" style={{ width: previousMonthExpenses > 0 ? '100%' : '0%' }} /></div></div>
          </div>
          <p className="mizan-monthly-note">{previousMonthExpenses === 0 ? 'تظهر المقارنة بعد تسجيل مصاريف الشهر الماضي.' : changePercent >= 0 ? <>وفّرتِ {money(previousMonthExpenses - expensesTotal)} د.ك مقارنة بالشهر الماضي.</> : <>زادت مصاريفك {money(expensesTotal - previousMonthExpenses)} د.ك مقارنة بالشهر الماضي.</>}</p>
        </section>
      </>}
    </div>

    {modal && <div className="mizan-dialog-backdrop" onClick={closeModal}>
      <section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="mizan-dialog-title" onClick={(event) => event.stopPropagation()} data-testid={`dialog-${modal}`}>
        <button type="button" className="mizan-dialog-x" onClick={closeModal} aria-label="إغلاق" data-testid="button-close-dialog"><X /></button>
        {modal === 'salary' && <><h2 id="mizan-dialog-title">راتبك الشهري</h2><p>اختياري — يساعدك على فهم المتبقي بعد الالتزامات والمصاريف.</p><Form {...salaryForm}><form onSubmit={salaryForm.handleSubmit((values) => { onSaveSalary(values.amount); closeModal(); })} className="mizan-form"><FormField control={salaryForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>الراتب بالدينار الكويتي</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" inputMode="decimal" data-testid="input-salary" /></FormControl><FormMessage /></FormItem>} /><FormActions close={closeModal} /></form></Form></>}
        {modal === 'commitment' && <><h2 id="mizan-dialog-title">إضافة التزام</h2><p>أضيفي اشتراكاً أو جمعية أو قسطاً شهرياً.</p><Form {...commitmentForm}><form onSubmit={commitmentForm.handleSubmit(async (values) => {
          setFormSaving(true);
          const dueDate = `${today.slice(0, 7)}-${String(values.paymentDay).padStart(2, '0')}`;
          try {
            const saved = await onAddCommitment({
              name: values.name.trim(),
              amount: values.amount,
              dueDate,
              kind: values.kind,
              frequency: 'monthly',
              remainingInstallments: values.kind === 'installment' ? values.remainingInstallments : null,
              category: null,
              isPaid: false,
              isSample: false,
            });
            if (saved !== false) closeModal();
          } finally {
            setFormSaving(false);
          }
        })} className="mizan-form">
          <FormField control={commitmentForm.control} name="name" render={({ field }) => <FormItem><FormLabel>اسم الالتزام</FormLabel><FormControl><Input {...field} placeholder="مثال: اشتراك النادي" data-testid="input-commitment-name" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={commitmentForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ الشهري · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" data-testid="input-commitment-amount" /></FormControl><FormMessage /></FormItem>} /><FormField control={commitmentForm.control} name="paymentDay" render={({ field }) => <FormItem><FormLabel>يوم الدفع · من ١ إلى ٢٨</FormLabel><FormControl><Input {...field} type="number" min="1" max="28" step="1" inputMode="numeric" data-testid="input-commitment-day" /></FormControl><FormMessage /></FormItem>} /></div>
          <FormField control={commitmentForm.control} name="kind" render={({ field }) => <FormItem><FormLabel>نوع الالتزام</FormLabel><Select onValueChange={(value) => {
            if (value === 'expense') {
              expenseForm.reset({ amount: 0, category: 'food', note: '' });
              setModal('expense');
              return;
            }
            field.onChange(value);
          }} value={field.value}><FormControl><SelectTrigger data-testid="select-commitment-kind"><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="subscription">اشتراك</SelectItem><SelectItem value="expense">مصروف</SelectItem><SelectItem value="installment">قسط</SelectItem></SelectContent></Select><FormMessage /></FormItem>} />
          {commitmentKind === 'installment' && <FormField control={commitmentForm.control} name="remainingInstallments" render={({ field }) => <FormItem><FormLabel>الأشهر المتبقية</FormLabel><FormControl><Input {...field} value={field.value ?? ''} type="number" min="1" max="360" step="1" inputMode="numeric" data-testid="input-commitment-remaining-months" /></FormControl><FormMessage /></FormItem>} />}
          <FormActions close={closeModal} submit={formSaving ? 'جارٍ الحفظ...' : 'حفظ الالتزام'} disabled={formSaving} />
        </form></Form></>}
        {modal === 'expense' && <><h2 id="mizan-dialog-title">تسجيل مصروف</h2><p>سجّلي مصروف اليوم لتبقى الصورة واضحة.</p><Form {...expenseForm}><form onSubmit={expenseForm.handleSubmit(async (values) => {
          setFormSaving(true);
          try {
            const saved = await onAddExpense({
              name: values.note?.trim() || `مصروف ${expenseCategoryLabels[values.category]}`,
              amount: values.amount,
              spentAt: today,
              category: values.category,
              commitmentId: null,
              isSample: false,
            });
            if (saved !== false) closeModal();
          } finally {
            setFormSaving(false);
          }
        })} className="mizan-form">
          <FormField control={expenseForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" data-testid="input-expense-amount" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={expenseForm.control} name="category" render={({ field }) => <FormItem><FormLabel>الفئة</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger data-testid="select-expense-category"><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="food">أكل</SelectItem><SelectItem value="transport">مواصلات</SelectItem><SelectItem value="shopping">تسوق</SelectItem><SelectItem value="other">أخرى</SelectItem></SelectContent></Select><FormMessage /></FormItem>} />
          <FormField control={expenseForm.control} name="note" render={({ field }) => <FormItem><FormLabel>ملاحظة <span className="mizan-optional">(اختيارية)</span></FormLabel><FormControl><Input {...field} placeholder="مثال: غداء العمل" data-testid="input-expense-note" /></FormControl><FormMessage /></FormItem>} />
          <FormActions close={closeModal} submit={formSaving ? 'جارٍ الحفظ...' : 'حفظ المصروف'} disabled={formSaving} />
        </form></Form></>}
        {modal === 'jamiyya' && <><h2 id="mizan-dialog-title">{jamiyya ? 'تعديل ملخص الجمعية' : 'ملخص الجمعية'}</h2><p>أضيفي الأرقام الأساسية لمتابعة دورك ومساهماتك.</p><Form {...jamiyyaForm}><form onSubmit={jamiyyaForm.handleSubmit((values) => { onSaveJamiyyaSummary(values); closeModal(); })} className="mizan-form">
          <FormField control={jamiyyaForm.control} name="title" render={({ field }) => <FormItem><FormLabel>اسم الجمعية</FormLabel><FormControl><Input {...field} data-testid="input-jamiyya-title" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="phaseLabel" render={({ field }) => <FormItem><FormLabel>المرحلة</FormLabel><FormControl><Input {...field} placeholder="مثال: مستمرة" data-testid="input-jamiyya-phase" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="turnNumber" render={({ field }) => <FormItem><FormLabel>رقم دورك</FormLabel><FormControl><Input {...field} type="number" min="1" data-testid="input-jamiyya-turn" /></FormControl><FormMessage /></FormItem>} /></div>
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="payoutAmount" render={({ field }) => <FormItem><FormLabel>مبلغ الاستلام</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-jamiyya-payout" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="contributionAmount" render={({ field }) => <FormItem><FormLabel>المساهمة الشهرية</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-jamiyya-contribution" /></FormControl><FormMessage /></FormItem>} /></div>
          <FormField control={jamiyyaForm.control} name="nextPaymentDate" render={({ field }) => <FormItem><FormLabel>موعد الدفعة القادمة</FormLabel><FormControl><Input {...field} type="date" data-testid="input-jamiyya-date" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="completedPayments" render={({ field }) => <FormItem><FormLabel>دفعات مكتملة</FormLabel><FormControl><Input {...field} type="number" min="0" data-testid="input-jamiyya-completed" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="totalPayments" render={({ field }) => <FormItem><FormLabel>إجمالي الدفعات</FormLabel><FormControl><Input {...field} type="number" min="1" data-testid="input-jamiyya-total" /></FormControl><FormMessage /></FormItem>} /></div><FormActions close={closeModal} submit="حفظ الملخص" />
        </form></Form></>}
        {modal === 'account' && <><h2 id="mizan-dialog-title">حسابي</h2><p>عدّلي بياناتك الشخصية وتفاصيل الراتب في أي وقت.</p><Form {...accountForm}><form onSubmit={accountForm.handleSubmit(async (values) => { const ok = await onUpdateProfile?.({ displayName: values.displayName, email: values.email.trim() || null, salary: values.salary, salaryDay: values.salaryDay }); if (ok) closeModal(); })} className="mizan-form">
          <FormField control={accountForm.control} name="displayName" render={({ field }) => <FormItem><FormLabel>الاسم المفضل</FormLabel><FormControl><Input {...field} placeholder="مثال: محمد أو سارة" data-testid="input-account-name" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={accountForm.control} name="email" render={({ field }) => <FormItem><FormLabel>الإيميل <span className="mizan-optional">(اختياري — لتذكيرك بالمواعيد)</span></FormLabel><FormControl><Input {...field} type="email" dir="ltr" placeholder="name@example.com" data-testid="input-account-email" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row">
            <FormField control={accountForm.control} name="salary" render={({ field }) => <FormItem><FormLabel>الراتب الشهري · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" data-testid="input-account-salary" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={accountForm.control} name="salaryDay" render={({ field }) => <FormItem><FormLabel>يوم نزول الراتب</FormLabel><FormControl><Input {...field} type="number" min="1" max="31" step="1" inputMode="numeric" data-testid="input-account-salary-day" /></FormControl><FormMessage /></FormItem>} />
          </div>
          <FormActions close={closeModal} submit={profileSaving ? 'جارٍ الحفظ...' : 'حفظ التعديلات'} />
        </form></Form></>}
      </section>
    </div>}
    {details && <div className="mizan-dialog-backdrop" onClick={() => setDetails(null)}><section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="mizan-details-title" onClick={(event) => event.stopPropagation()} data-testid="dialog-details">
      <button type="button" className="mizan-dialog-x" onClick={() => setDetails(null)} aria-label="إغلاق" data-testid="button-close-details"><X /></button><h2 id="mizan-details-title">{details === 'commitments' ? 'تفاصيل التزاماتك' : 'تفاصيل مصاريفك'}</h2><p>{details === 'commitments' ? 'المبالغ المتوقعة لهذا الشهر' : 'المبالغ الفعلية المسجلة هذا الشهر'}</p>
       {detailItems.length ? detailItems.map((item) => <div className="mizan-detail-line" key={item.id} data-testid={`detail-${details}-${item.id}`}><span>{item.name}{item.isSample && <small className="mizan-sample-tag">بيانات تجريبية</small>}</span><strong>{money(item.amount)} د.ك</strong></div>) : <div className="mizan-empty mizan-empty-small"><Sparkles /><strong>ما فيه بيانات مسجلة بعد</strong><span>ابدئي بإضافة أول {details === 'commitments' ? 'التزام' : 'مصروف'} لك.</span></div>}
      <button type="button" className="mizan-details-close" onClick={() => setDetails(null)} data-testid="button-close-details-done">تم</button>
    </section></div>}
    {authMode && <MizanAuthDialog mode={authMode} pending={authPending} error={authError} onClose={() => setAuthMode(null)} onModeChange={(next) => { setAuthMode(next); onOpenAuth(next); }} onSubmit={async (username, password) => { const signedIn = await onAuthSubmit?.(authMode, username, password); if (signedIn) setAuthMode(null); }} />}
    <MizanAiAssistant
      open={assistantOpen}
      onOpenChange={setAssistantOpen}
      messages={assistantMessages}
      pending={assistantMutation.isPending}
      error={assistantError}
      context={assistantContext}
      onSend={sendAssistantMessage}
      onConfirmProposal={confirmAssistantProposal}
      onCancelProposal={cancelAssistantProposal}
    />
  </main>;
}

function FormActions({ close, submit = 'حفظ', disabled = false }: { close: () => void; submit?: string; disabled?: boolean }) {
  return <div className="mizan-dialog-actions"><button type="button" className="mizan-cancel" onClick={close} disabled={disabled} data-testid="button-cancel-form">إلغاء</button><Button type="submit" className="mizan-check" disabled={disabled} data-testid="button-submit-form"><Check size={16} /> {submit}</Button></div>;
}
