import { useMemo, useState } from 'react';
import { useSendMizanAssistantMessage } from '@workspace/api-client-react';
import { Bell, CalendarDays, Check, ChevronLeft, CircleHelp, CreditCard, HandCoins, LockKeyhole, LogIn, Plus, Scale, ShieldCheck, Sparkles, Wallet, X } from 'lucide-react';
import { MizanAuthDialog, type AuthMode } from './components/MizanAuthDialog';
import MizanAiAssistant, { type MizanAiContext, type MizanAiMessage } from './components/MizanAiAssistant';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';

export type Commitment = {
  id: string; name: string; kind: 'subscription' | 'jamiyya' | 'installment'; amount: number;
  dueDate: string; frequency: 'monthly' | 'one-time'; isSample?: boolean;
};
export type Expense = {
  id: string; name: string; amount: number; spentAt: string; category: string | null;
  commitmentId: string | null; isSample?: boolean;
};
export type Profile = { username: string; salary: number | null; isSample?: boolean };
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
  onAddCommitment: (commitment: Omit<Commitment, 'id'>) => void;
  onAddExpense: (expense: Omit<Expense, 'id'>) => void;
  onSaveJamiyyaSummary: (summary: Jamiyya) => void;
  onRequestJamiyyaAccess: () => void;
  onAuthSubmit?: (mode: AuthMode, username: string, password: string) => Promise<boolean>;
  onGoogleSignIn?: () => void;
  authPending?: boolean;
  authError?: string | null;
  previousMonthExpenses?: number;
};

type ModalKind = 'salary' | 'commitment' | 'expense' | 'jamiyya' | null;
const money = (n: number) => new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 2 }).format(n);
const dateText = (date: string) => date ? new Intl.DateTimeFormat('ar-KW', { day: 'numeric', month: 'short' }).format(new Date(`${date}T00:00:00`)) : '—';
const addDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};
const salarySchema = z.object({ amount: z.coerce.number().positive('أدخلي مبلغاً صحيحاً') });
const commitmentSchema = z.object({
  name: z.string().min(2, 'اكتبي اسم الالتزام'), amount: z.coerce.number().positive('أدخلي مبلغاً صحيحاً'),
  dueDate: z.string().min(1, 'اختاري موعد الدفع'), kind: z.enum(['subscription', 'jamiyya', 'installment']),
  frequency: z.enum(['monthly', 'one-time']),
});
const expenseSchema = z.object({
  name: z.string().min(2, 'اكتبي وصف المصروف'), amount: z.coerce.number().positive('أدخلي مبلغاً صحيحاً'),
  spentAt: z.string().min(1, 'اختاري تاريخ المصروف'), category: z.string().optional(),
  commitmentId: z.string().optional(),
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
    onOpenAuth, onSignOut, onSaveSalary, onAddCommitment, onAddExpense,
    onSaveJamiyyaSummary, onRequestJamiyyaAccess, onAuthSubmit, onGoogleSignIn,
    authPending = false, authError = null, previousMonthExpenses: suppliedPreviousMonthExpenses,
  } = props;
  const [modal, setModal] = useState<ModalKind>(null);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMessages, setAssistantMessages] = useState<MizanAiMessage[]>([]);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const assistantMutation = useSendMizanAssistantMessage();
  const [details, setDetails] = useState<'commitments' | 'expenses' | null>(null);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const monthKey = today.slice(0, 7);
  const monthlyCommitments = useMemo(() => commitments.filter((item) =>
    item.frequency === 'monthly' || item.dueDate.slice(0, 7) === monthKey), [commitments, monthKey]);
  const currentMonthExpenses = useMemo(() => expenses.filter((item) =>
    item.spentAt.slice(0, 7) === monthKey), [expenses, monthKey]);
  const commitmentsTotal = useMemo(() => monthlyCommitments.reduce((sum, item) => sum + item.amount, 0), [monthlyCommitments]);
  const expensesTotal = useMemo(() => currentMonthExpenses.reduce((sum, item) => sum + item.amount, 0), [currentMonthExpenses]);
  const linkedPaidAmount = useMemo(() => monthlyCommitments.reduce((sum, commitment) => {
    const linkedExpenses = currentMonthExpenses
      .filter((expense) => expense.commitmentId === commitment.id)
      .reduce((expenseSum, expense) => expenseSum + expense.amount, 0);
    return sum + Math.min(commitment.amount, linkedExpenses);
  }, 0), [currentMonthExpenses, monthlyCommitments]);
  const remaining = (profile?.salary ?? 0) - commitmentsTotal - expensesTotal + linkedPaidAmount;
  const previousMonthExpenses = suppliedPreviousMonthExpenses ?? (mode === 'guest' ? 210 : 0);
  const changePercent = previousMonthExpenses ? Math.round(((previousMonthExpenses - expensesTotal) / previousMonthExpenses) * 100) : 0;
  const dateMonth = new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric' }).format(new Date());
  const needsSalarySetup = mode === 'authenticated' && !loading && Boolean(profile) && profile?.salary == null;
  const sortedPayments = useMemo(() => commitments
    .slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 5), [commitments]);
  const assistantContext: MizanAiContext = {
    salary: profile?.salary ?? null,
    remaining: profile?.salary == null ? null : remaining,
    commitmentsTotal,
    expensesTotal,
    linkedPaidAmount,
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

  const salaryForm = useForm<z.infer<typeof salarySchema>>({ resolver: zodResolver(salarySchema), defaultValues: { amount: profile?.salary ?? 0 } });
  const commitmentForm = useForm<z.infer<typeof commitmentSchema>>({ resolver: zodResolver(commitmentSchema), defaultValues: { name: '', amount: 0, dueDate: today, kind: 'subscription', frequency: 'monthly' } });
  const expenseForm = useForm<z.infer<typeof expenseSchema>>({ resolver: zodResolver(expenseSchema), defaultValues: { name: '', amount: 0, spentAt: today, category: '', commitmentId: 'none' } });
  const jamiyyaForm = useForm<z.infer<typeof jamiyyaSchema>>({ resolver: zodResolver(jamiyyaSchema), defaultValues: {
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
          }]);
        },
        onError: (error) => {
          const apiError = error as { data?: { error?: string } };
          setAssistantError(apiError.data?.error ?? 'تعذّر إرسال الرسالة. حاولي مرة أخرى بعد قليل.');
        },
      },
    );
  };
  const closeModal = () => {
    setModal(null);
    salaryForm.reset({ amount: profile?.salary ?? 0 });
    commitmentForm.reset({ name: '', amount: 0, dueDate: today, kind: 'subscription', frequency: 'monthly' });
    expenseForm.reset({ name: '', amount: 0, spentAt: today, category: '', commitmentId: 'none' });
  };
  const signedAction = (action: () => void) => mode === 'guest' ? auth('login') : action();

  return <main className={`mizan${assistantOpen ? ' mizan-assistant-open' : ''}`} dir="rtl" lang="ar">
    <div className="mizan-shell">
      <div className="mizan-topbar">
        <header className="mizan-header">
          <div className="mizan-brand"><img className="mizan-brand-logo" src={`${import.meta.env.BASE_URL}mizan-logo.png`} alt="" aria-hidden="true" /><span>ميزان</span></div>
          <div className="mizan-tools" aria-label="أدوات الحساب">
            <button className="mizan-iconbtn" type="button" aria-label="التنبيهات القادمة" onClick={() => document.getElementById('mizan-upcoming-title')?.scrollIntoView({ behavior: 'smooth' })} data-testid="button-upcoming"><Bell /><i className="mizan-dot" /></button>
            {mode === 'authenticated' ? <div className="mizan-account-wrap">
              <button className="mizan-account" type="button" onClick={() => setShowAccountMenu((open) => !open)} aria-expanded={showAccountMenu} data-testid="button-account-menu"><span>{profile?.username?.slice(0, 1) ?? 'م'}</span><span className="mizan-account-label">{profile?.username ?? 'حسابي'}</span></button>
              {showAccountMenu && <div className="mizan-account-menu"><span>{profile?.username ?? 'حسابي'}</span><button type="button" onClick={() => { setShowAccountMenu(false); onSignOut(); }} data-testid="button-sign-out">تسجيل الخروج</button></div>}
            </div> :
              <button className="mizan-account" type="button" onClick={() => auth('login')} data-testid="button-open-login"><LogIn /><span className="mizan-account-label">دخول</span></button>}
          </div>
        </header>
        <nav className="mizan-nav-capsule" aria-label="التنقل الرئيسي">
          <a href="#greeting-title" aria-current="page" data-testid="link-home">الرئيسية</a>
          <a href="#mizan-overview-title" data-testid="link-commitments">التزاماتي</a>
          <a href="#mizan-upcoming-title" data-testid="link-payments">الدفعات</a>
        </nav>
      </div>
      <section className="mizan-greeting" aria-labelledby="greeting-title">
        <h1 id="greeting-title">أهلاً {profile?.username || 'فيك'}</h1>
        <p>نظرة هادئة وواضحة على أموالك هذا الشهر.</p>
      </section>

      <section className="mizan-balance" aria-label="المتبقي هذا الشهر">
        <span className="mizan-period">{dateMonth}</span>
        <div className="mizan-eyebrow">المتبقي هذا الشهر</div>
        <div className="mizan-amount" data-testid="text-remaining-balance">{profile?.salary == null ? money(0) : money(remaining)}<small>د.ك</small></div>
        <div className="mizan-balance-note">{profile?.salary == null ? 'ابدئي براتبك، وميزان يوضح لك الصورة خطوة بخطوة.' : 'هذا المتبقي بعد خصم التزاماتك ومصاريفك المسجّلة.'}</div>
        <button type="button" className="mizan-salary-link" onClick={() => { salaryForm.reset({ amount: profile?.salary ?? 0 }); setModal('salary'); }} data-testid="button-edit-salary">
          {profile?.salary == null ? <><Plus size={15} /> أضيفي راتبك</> : <>الراتب الشهري · {money(profile.salary)} د.ك <ChevronLeft size={14} /></>}
        </button>
        <div className="mizan-balance-foot"><BrandMark /><span>خطوة بخطوة، نظّمي أموالك بثقة</span></div>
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
        <button type="button" className="mizan-ai-teaser-button" onClick={openAssistant} data-testid="button-open-ai-purchase">
          <CircleHelp /> اسأل المستشار <ChevronLeft />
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
        <div className="mizan-action-row">
          <button type="button" className="mizan-add-action" onClick={() => signedAction(() => setModal('commitment'))} data-testid="button-add-commitment"><span><CreditCard /></span><span><b>أضيفي التزاماً</b><small>اشتراك أو قسط</small></span><Plus /></button>
          <button type="button" className="mizan-add-action expense" onClick={() => setModal('expense')} data-testid="button-add-expense"><span><Wallet /></span><span><b>سجّلي مصروفاً</b><small>مصروف اليوم</small></span><Plus /></button>
        </div>
        {(profile?.isSample || jamiyya?.isSample || commitments.some((item) => item.isSample) || expenses.some((item) => item.isSample)) && <div className="mizan-sample-banner" role="note" data-testid="status-sample-data"><Sparkles /><span>بعض الأرقام المعروضة بيانات تجريبية للتوضيح.</span><b>عينة</b></div>}
        <div className="mizan-columns">
          <section className="mizan-overview" aria-labelledby="mizan-overview-title">
            <div className="mizan-section-head"><h2 id="mizan-overview-title">نظرة شاملة على أموالك الخارجة</h2></div>
            <div className="mizan-outgoing-grid">
              <button className="mizan-summary-card" type="button" onClick={() => setDetails('commitments')} aria-label="عرض تفاصيل التزاماتي" data-testid="button-commitments-details">
                <span className="mizan-summary-top"><span className="mizan-summary-title">التزاماتي</span><span className="mizan-summary-icon"><CreditCard /></span></span>
                <div className="mizan-summary-value" data-testid="text-commitments-total">{money(commitmentsTotal)}<small>د.ك</small></div>
                <div className="mizan-summary-caption">مبالغ متوقعة شهرياً</div><ChevronLeft className="mizan-summary-open" />
              </button>
              <button className="mizan-summary-card" type="button" onClick={() => setDetails('expenses')} aria-label="عرض تفاصيل مصاريفي" data-testid="button-expenses-details">
                <span className="mizan-summary-top"><span className="mizan-summary-title">مصاريفي</span><span className="mizan-summary-icon"><Wallet /></span></span>
                <div className="mizan-summary-value" data-testid="text-expenses-total">{money(expensesTotal)}<small>د.ك</small></div>
                <div className="mizan-summary-caption">مبالغ فعلية</div><ChevronLeft className="mizan-summary-open" />
              </button>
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
              const urgency = days < 0 ? 'late' : days === 0 ? 'today' : days <= 3 ? 'soon' : '';
              return <article className={`mizan-payment${urgency ? ` ${urgency}` : ''}`} key={item.id} data-testid={`payment-${item.id}`}>
                <div className="mizan-payment-icon"><CalendarDays /></div><div className="mizan-payment-main"><strong>{item.name}{item.isSample && <small className="mizan-sample-tag">عينة</small>}</strong><span>{dateText(item.dueDate)} · {days < 0 ? `متأخرة ${Math.abs(days)} يوم` : days === 0 ? 'مستحقة اليوم' : `متبقي ${days} يوم`}</span></div>
                <div className="mizan-payment-end"><strong className="mizan-payment-amount">{money(item.amount)} د.ك</strong><span className="mizan-status">{item.frequency === 'monthly' ? 'شهري' : 'مرة واحدة'}</span></div>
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
        {modal === 'commitment' && <><h2 id="mizan-dialog-title">إضافة التزام</h2><p>أضيفي الاشتراكات والأقساط ومواعيدها.</p><Form {...commitmentForm}><form onSubmit={commitmentForm.handleSubmit((values) => { onAddCommitment({ ...values, isSample: false }); closeModal(); })} className="mizan-form">
          <FormField control={commitmentForm.control} name="name" render={({ field }) => <FormItem><FormLabel>اسم الالتزام</FormLabel><FormControl><Input {...field} placeholder="مثال: اشتراك النادي" data-testid="input-commitment-name" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={commitmentForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-commitment-amount" /></FormControl><FormMessage /></FormItem>} /><FormField control={commitmentForm.control} name="dueDate" render={({ field }) => <FormItem><FormLabel>موعد الدفع</FormLabel><FormControl><Input {...field} type="date" data-testid="input-commitment-date" /></FormControl><FormMessage /></FormItem>} /></div>
          <div className="mizan-form-row"><FormField control={commitmentForm.control} name="kind" render={({ field }) => <FormItem><FormLabel>النوع</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger data-testid="select-commitment-kind"><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="subscription">اشتراك</SelectItem><SelectItem value="jamiyya">جمعية</SelectItem><SelectItem value="installment">قسط</SelectItem></SelectContent></Select><FormMessage /></FormItem>} /><FormField control={commitmentForm.control} name="frequency" render={({ field }) => <FormItem><FormLabel>التكرار</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger data-testid="select-commitment-frequency"><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="monthly">شهري</SelectItem><SelectItem value="one-time">مرة واحدة</SelectItem></SelectContent></Select><FormMessage /></FormItem>} /></div>
          <FormActions close={closeModal} submit="حفظ الالتزام" />
        </form></Form></>}
        {modal === 'expense' && <><h2 id="mizan-dialog-title">تسجيل مصروف</h2><p>سجّلي مصاريفك اليومية لتبقى الصورة واضحة.</p><Form {...expenseForm}><form onSubmit={expenseForm.handleSubmit((values) => { onAddExpense({ ...values, category: values.category || null, commitmentId: values.commitmentId && values.commitmentId !== 'none' ? values.commitmentId : null, isSample: false }); closeModal(); })} className="mizan-form">
          <FormField control={expenseForm.control} name="name" render={({ field }) => <FormItem><FormLabel>وصف المصروف</FormLabel><FormControl><Input {...field} placeholder="مثال: غداء العمل" data-testid="input-expense-name" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={expenseForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-expense-amount" /></FormControl><FormMessage /></FormItem>} /><FormField control={expenseForm.control} name="spentAt" render={({ field }) => <FormItem><FormLabel>التاريخ</FormLabel><FormControl><Input {...field} type="date" data-testid="input-expense-date" /></FormControl><FormMessage /></FormItem>} /></div>
           <FormField control={expenseForm.control} name="category" render={({ field }) => <FormItem><FormLabel>التصنيف <span className="mizan-optional">(اختياري)</span></FormLabel><FormControl><Input {...field} placeholder="طعام، مواصلات..." data-testid="input-expense-category" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={expenseForm.control} name="commitmentId" render={({ field }) => <FormItem><FormLabel>الالتزام المرتبط <span className="mizan-optional">(اختياري، لتجنب تكرار المبلغ)</span></FormLabel><Select onValueChange={field.onChange} value={field.value || 'none'}><FormControl><SelectTrigger data-testid="select-expense-commitment"><SelectValue placeholder="لا يوجد" /></SelectTrigger></FormControl><SelectContent><SelectItem value="none">لا يوجد</SelectItem>{monthlyCommitments.filter((item) => !item.isSample).map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><FormMessage /></FormItem>} />
           <FormActions close={closeModal} submit="حفظ المصروف" />
        </form></Form></>}
        {modal === 'jamiyya' && <><h2 id="mizan-dialog-title">{jamiyya ? 'تعديل ملخص الجمعية' : 'ملخص الجمعية'}</h2><p>أضيفي الأرقام الأساسية لمتابعة دورك ومساهماتك.</p><Form {...jamiyyaForm}><form onSubmit={jamiyyaForm.handleSubmit((values) => { onSaveJamiyyaSummary(values); closeModal(); })} className="mizan-form">
          <FormField control={jamiyyaForm.control} name="title" render={({ field }) => <FormItem><FormLabel>اسم الجمعية</FormLabel><FormControl><Input {...field} data-testid="input-jamiyya-title" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="phaseLabel" render={({ field }) => <FormItem><FormLabel>المرحلة</FormLabel><FormControl><Input {...field} placeholder="مثال: مستمرة" data-testid="input-jamiyya-phase" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="turnNumber" render={({ field }) => <FormItem><FormLabel>رقم دورك</FormLabel><FormControl><Input {...field} type="number" min="1" data-testid="input-jamiyya-turn" /></FormControl><FormMessage /></FormItem>} /></div>
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="payoutAmount" render={({ field }) => <FormItem><FormLabel>مبلغ الاستلام</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-jamiyya-payout" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="contributionAmount" render={({ field }) => <FormItem><FormLabel>المساهمة الشهرية</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-jamiyya-contribution" /></FormControl><FormMessage /></FormItem>} /></div>
          <FormField control={jamiyyaForm.control} name="nextPaymentDate" render={({ field }) => <FormItem><FormLabel>موعد الدفعة القادمة</FormLabel><FormControl><Input {...field} type="date" data-testid="input-jamiyya-date" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="completedPayments" render={({ field }) => <FormItem><FormLabel>دفعات مكتملة</FormLabel><FormControl><Input {...field} type="number" min="0" data-testid="input-jamiyya-completed" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="totalPayments" render={({ field }) => <FormItem><FormLabel>إجمالي الدفعات</FormLabel><FormControl><Input {...field} type="number" min="1" data-testid="input-jamiyya-total" /></FormControl><FormMessage /></FormItem>} /></div><FormActions close={closeModal} submit="حفظ الملخص" />
        </form></Form></>}
      </section>
    </div>}
    {details && <div className="mizan-dialog-backdrop" onClick={() => setDetails(null)}><section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="mizan-details-title" onClick={(event) => event.stopPropagation()} data-testid="dialog-details">
      <button type="button" className="mizan-dialog-x" onClick={() => setDetails(null)} aria-label="إغلاق" data-testid="button-close-details"><X /></button><h2 id="mizan-details-title">{details === 'commitments' ? 'تفاصيل التزاماتك' : 'تفاصيل مصاريفك'}</h2><p>{details === 'commitments' ? 'المبالغ المتوقعة لهذا الشهر' : 'المبالغ الفعلية المسجلة هذا الشهر'}</p>
       {detailItems.length ? detailItems.map((item) => <div className="mizan-detail-line" key={item.id} data-testid={`detail-${details}-${item.id}`}><span>{item.name}{item.isSample && <small className="mizan-sample-tag">بيانات تجريبية</small>}</span><strong>{money(item.amount)} د.ك</strong></div>) : <div className="mizan-empty mizan-empty-small"><Sparkles /><strong>ما فيه بيانات مسجلة بعد</strong><span>ابدئي بإضافة أول {details === 'commitments' ? 'التزام' : 'مصروف'} لك.</span></div>}
      <button type="button" className="mizan-details-close" onClick={() => setDetails(null)} data-testid="button-close-details-done">تم</button>
    </section></div>}
    {authMode && <MizanAuthDialog mode={authMode} pending={authPending} error={authError} onClose={() => setAuthMode(null)} onModeChange={(next) => { setAuthMode(next); onOpenAuth(next); }} onSubmit={async (username, password) => { const signedIn = await onAuthSubmit?.(authMode, username, password); if (signedIn) setAuthMode(null); }} onGoogle={() => onGoogleSignIn?.()} />}
    <MizanAiAssistant
      open={assistantOpen}
      onOpenChange={setAssistantOpen}
      messages={assistantMessages}
      pending={assistantMutation.isPending}
      error={assistantError}
      context={assistantContext}
      onSend={sendAssistantMessage}
    />
  </main>;
}

function FormActions({ close, submit = 'حفظ' }: { close: () => void; submit?: string }) {
  return <div className="mizan-dialog-actions"><button type="button" className="mizan-cancel" onClick={close} data-testid="button-cancel-form">إلغاء</button><Button type="submit" className="mizan-check" data-testid="button-submit-form"><Check size={16} /> {submit}</Button></div>;
}
