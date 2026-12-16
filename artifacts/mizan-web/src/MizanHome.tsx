import { useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Bell, CalendarDays, Check, ChevronLeft, CircleHelp, HandCoins, LogIn, Plus, Scale, Sparkles, UserCog, Wallet, X } from 'lucide-react';
import { MizanAuthDialog, type AuthMode } from './components/MizanAuthDialog';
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
  assistantOpen?: boolean;
  onOpenAssistant?: () => void;
};

type ModalKind = 'salary' | 'income' | 'commitment' | 'expense' | 'jamiyya' | 'account' | null;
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
const additionalIncomeSchema = z.object({ amount: z.coerce.number().positive('أدخلي مبلغاً صحيحاً') });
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
    onSaveJamiyyaSummary, onAuthSubmit,
    authPending = false, authError = null,
    assistantOpen = false, onOpenAssistant,
  } = props;
  const [modal, setModal] = useState<ModalKind>(null);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [teaserPromptFocused, setTeaserPromptFocused] = useState(false);
  const { text: teaserPrompt, reducedMotion: teaserReducedMotion } = useMizanTypewriter(!assistantOpen && !teaserPromptFocused);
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
  const sortedPayments = useMemo(
    () => commitments.slice().sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 3),
    [commitments],
  );
  const installmentsTotal = useMemo(
    () => commitments.filter((item) => item.kind === 'installment').reduce((sum, item) => sum + item.amount, 0),
    [commitments],
  );
  const remaining = (profile?.salary ?? 0) - commitmentsTotal - expensesTotal;
  const dateMonth = new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric' }).format(new Date());
  const displayName = (profile?.displayName?.trim() || profile?.username?.trim() || '');
  const hasSalary = profile?.salary != null && profile.salary > 0;
  const needsSalarySetup = mode === 'authenticated' && !loading && Boolean(profile) && !hasSalary;
  const salaryForm = useForm<z.infer<typeof salarySchema>>({ resolver: zod4Resolver(salarySchema), defaultValues: { amount: profile?.salary ?? 0 } });
  const additionalIncomeForm = useForm<z.infer<typeof additionalIncomeSchema>>({ resolver: zod4Resolver(additionalIncomeSchema), defaultValues: { amount: 0 } });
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
  const closeModal = () => {
    setModal(null);
    salaryForm.reset({ amount: profile?.salary ?? 0 });
    additionalIncomeForm.reset({ amount: 0 });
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

  return <main className="mizan" dir="rtl" lang="ar">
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
      </div>
      <section className="mizan-greeting" aria-labelledby="greeting-title">
        <h1 id="greeting-title" data-testid="text-greeting">{displayName ? `${timeGreeting()} ${displayName}` : timeGreeting()}</h1>
      </section>

      <section className="mizan-balance" aria-label="المتبقي هذا الشهر">
        <svg className="mizan-balance-lines" viewBox="0 0 1200 280" preserveAspectRatio="none" aria-hidden="true">
          <path d="M-35 232 C160 150 285 143 438 203 S720 257 875 171 S1095 87 1240 142" />
          <path d="M-45 258 C135 180 305 174 455 226 S724 278 892 194 S1103 116 1248 167" />
          <path d="M-40 199 C148 123 291 116 425 166 S694 222 854 139 S1089 61 1245 116" />
        </svg>
        <span className="mizan-period">{dateMonth}</span>
        <div className="mizan-eyebrow">المتبقي هذا الشهر</div>
        <div className="mizan-amount" data-testid="text-remaining-balance">{!hasSalary ? money(0) : money(remaining)}<small>د.ك</small></div>
        <button type="button" className="mizan-salary-link" onClick={() => { salaryForm.reset({ amount: hasSalary ? (profile?.salary ?? 0) : 0 }); setModal('salary'); }} data-testid="button-edit-salary">
          {!hasSalary ? <><Plus size={15} /> أضيفي راتبك</> : <>الراتب الشهري · {money(profile!.salary!)} د.ك <ChevronLeft size={14} /></>}
        </button>
        <div className="mizan-balance-foot">
          <button type="button" className="mizan-hero-income-btn" onClick={() => { additionalIncomeForm.reset({ amount: 0 }); setModal('income'); }} data-testid="button-hero-add-income">
            <HandCoins size={16} /> دخل إضافي
          </button>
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
          </div>
        </div>
        <button
          type="button"
          className="mizan-ai-teaser-button"
          onClick={() => signedAction(() => onOpenAssistant?.())}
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
            <div><h2 id="mizan-onboarding-title">أهلاً بك في ميزان</h2></div>
          </div>
          <div className="mizan-onboarding-preview"><span>المتبقي الشهري</span><strong>{money(0)} <small>د.ك</small></strong></div>
          <Form {...salaryForm}><form className="mizan-onboarding-form" onSubmit={salaryForm.handleSubmit((values) => onSaveSalary(values.amount))}>
            <FormField control={salaryForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>صافي الراتب الشهري · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" placeholder="مثال: 850" data-testid="input-onboarding-salary" /></FormControl><FormMessage /></FormItem>} />
            <Button type="submit" className="mizan-onboarding-save" data-testid="button-onboarding-save">حفظ ومتابعة</Button>
          </form></Form>
        </section>
      ) : <>
        <div className="mizan-columns">
          <section className="mizan-overview" aria-label="ملخص الشهر">
            <div className="mizan-outgoing-grid">
              <Link href="/commitments" className="mizan-summary-card mizan-summary-link" data-testid="link-commitments-summary">
                <span className="mizan-summary-title">الالتزامات</span>
                <span className="mizan-summary-value" data-testid="text-commitments-total">{money(commitmentsTotal)}<small>د.ك</small></span>
              </Link>
              <Link href="/commitments" className="mizan-summary-card mizan-summary-link" data-testid="link-expenses-summary">
                <span className="mizan-summary-title">المصاريف</span>
                <span className="mizan-summary-value" data-testid="text-expenses-total">{money(expensesTotal)}<small>د.ك</small></span>
              </Link>
              <Link href="/commitments" className="mizan-summary-card mizan-summary-link" data-testid="link-installments-summary">
                <span className="mizan-summary-title">الأقساط</span>
                <span className="mizan-summary-value" data-testid="text-installments-total">{money(installmentsTotal)}<small>د.ك</small></span>
              </Link>
              <Link href="/jamiyya" className="mizan-summary-card mizan-summary-link" data-testid="link-jamiyya-summary">
                <span className="mizan-summary-title">الجمعية</span>
                <span className="mizan-summary-value" data-testid="text-jamiyya-contribution">{money(jamiyya?.contributionAmount ?? 0)}<small>د.ك</small></span>
              </Link>
            </div>
          </section>
          <section className="mizan-upcoming" aria-labelledby="mizan-upcoming-title">
            <div className="mizan-section-head"><h2 id="mizan-upcoming-title">الدفعات القادمة</h2><Link className="mizan-viewall" href="/commitments" data-testid="link-upcoming-view-all">عرض الكل</Link></div>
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
            })}</div> : <div className="mizan-empty"><CalendarDays /><strong>ما عندك دفعات قريبة</strong></div>}
          </section>
        </div>
      </>}
    </div>

    {modal && <div className="mizan-dialog-backdrop" onClick={closeModal}>
      <section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="mizan-dialog-title" onClick={(event) => event.stopPropagation()} data-testid={`dialog-${modal}`}>
        <button type="button" className="mizan-dialog-x" onClick={closeModal} aria-label="إغلاق" data-testid="button-close-dialog"><X /></button>
        {modal === 'salary' && <><h2 id="mizan-dialog-title">راتبك الشهري</h2><Form {...salaryForm}><form onSubmit={salaryForm.handleSubmit((values) => { onSaveSalary(values.amount); closeModal(); })} className="mizan-form"><FormField control={salaryForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>الراتب بالدينار الكويتي</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" inputMode="decimal" data-testid="input-salary" /></FormControl><FormMessage /></FormItem>} /><FormActions close={closeModal} /></form></Form></>}
        {modal === 'income' && <><h2 id="mizan-dialog-title">دخل إضافي</h2><Form {...additionalIncomeForm}><form onSubmit={additionalIncomeForm.handleSubmit((values) => { const updatedSalary = Math.round((((profile?.salary ?? 0) + values.amount) + Number.EPSILON) * 100) / 100; onSaveSalary(updatedSalary); closeModal(); })} className="mizan-form"><FormField control={additionalIncomeForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ الإضافي · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" autoFocus data-testid="input-additional-income-amount" /></FormControl><FormMessage /></FormItem>} /><FormActions close={closeModal} submit="إضافة إلى الراتب" /></form></Form></>}
        {modal === 'commitment' && <><h2 id="mizan-dialog-title">إضافة التزام</h2><Form {...commitmentForm}><form onSubmit={commitmentForm.handleSubmit(async (values) => {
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
        {modal === 'expense' && <><h2 id="mizan-dialog-title">تسجيل مصروف</h2><Form {...expenseForm}><form onSubmit={expenseForm.handleSubmit(async (values) => {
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
        {modal === 'jamiyya' && <><h2 id="mizan-dialog-title">{jamiyya ? 'تعديل ملخص الجمعية' : 'ملخص الجمعية'}</h2><Form {...jamiyyaForm}><form onSubmit={jamiyyaForm.handleSubmit((values) => { onSaveJamiyyaSummary(values); closeModal(); })} className="mizan-form">
          <FormField control={jamiyyaForm.control} name="title" render={({ field }) => <FormItem><FormLabel>اسم الجمعية</FormLabel><FormControl><Input {...field} data-testid="input-jamiyya-title" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="phaseLabel" render={({ field }) => <FormItem><FormLabel>المرحلة</FormLabel><FormControl><Input {...field} placeholder="مثال: مستمرة" data-testid="input-jamiyya-phase" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="turnNumber" render={({ field }) => <FormItem><FormLabel>رقم دورك</FormLabel><FormControl><Input {...field} type="number" min="1" data-testid="input-jamiyya-turn" /></FormControl><FormMessage /></FormItem>} /></div>
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="payoutAmount" render={({ field }) => <FormItem><FormLabel>مبلغ الاستلام</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-jamiyya-payout" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="contributionAmount" render={({ field }) => <FormItem><FormLabel>المساهمة الشهرية</FormLabel><FormControl><Input {...field} type="number" min="0" step="0.01" data-testid="input-jamiyya-contribution" /></FormControl><FormMessage /></FormItem>} /></div>
          <FormField control={jamiyyaForm.control} name="nextPaymentDate" render={({ field }) => <FormItem><FormLabel>موعد الدفعة القادمة</FormLabel><FormControl><Input {...field} type="date" data-testid="input-jamiyya-date" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row"><FormField control={jamiyyaForm.control} name="completedPayments" render={({ field }) => <FormItem><FormLabel>دفعات مكتملة</FormLabel><FormControl><Input {...field} type="number" min="0" data-testid="input-jamiyya-completed" /></FormControl><FormMessage /></FormItem>} /><FormField control={jamiyyaForm.control} name="totalPayments" render={({ field }) => <FormItem><FormLabel>إجمالي الدفعات</FormLabel><FormControl><Input {...field} type="number" min="1" data-testid="input-jamiyya-total" /></FormControl><FormMessage /></FormItem>} /></div><FormActions close={closeModal} submit="حفظ الملخص" />
        </form></Form></>}
        {modal === 'account' && <><h2 id="mizan-dialog-title">حسابي</h2><Form {...accountForm}><form onSubmit={accountForm.handleSubmit(async (values) => { const ok = await onUpdateProfile?.({ displayName: values.displayName, email: values.email.trim() || null, salary: values.salary, salaryDay: values.salaryDay }); if (ok) closeModal(); })} className="mizan-form">
          <FormField control={accountForm.control} name="displayName" render={({ field }) => <FormItem><FormLabel>الاسم المفضل</FormLabel><FormControl><Input {...field} placeholder="مثال: محمد أو سارة" data-testid="input-account-name" /></FormControl><FormMessage /></FormItem>} />
           <FormField control={accountForm.control} name="email" render={({ field }) => <FormItem><FormLabel>الإيميل (اختياري)</FormLabel><FormControl><Input {...field} type="email" dir="ltr" data-testid="input-account-email" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row">
            <FormField control={accountForm.control} name="salary" render={({ field }) => <FormItem><FormLabel>الراتب الشهري · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" data-testid="input-account-salary" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={accountForm.control} name="salaryDay" render={({ field }) => <FormItem><FormLabel>يوم نزول الراتب</FormLabel><FormControl><Input {...field} type="number" min="1" max="31" step="1" inputMode="numeric" data-testid="input-account-salary-day" /></FormControl><FormMessage /></FormItem>} />
          </div>
          <FormActions close={closeModal} submit={profileSaving ? 'جارٍ الحفظ...' : 'حفظ التعديلات'} />
        </form></Form></>}
      </section>
    </div>}
    {authMode && <MizanAuthDialog mode={authMode} pending={authPending} error={authError} onClose={() => setAuthMode(null)} onModeChange={(next) => { setAuthMode(next); onOpenAuth(next); }} onSubmit={async (username, password) => { const signedIn = await onAuthSubmit?.(authMode, username, password); if (signedIn) setAuthMode(null); }} />}
  </main>;
}

function FormActions({ close, submit = 'حفظ', disabled = false }: { close: () => void; submit?: string; disabled?: boolean }) {
  return <div className="mizan-dialog-actions"><button type="button" className="mizan-cancel" onClick={close} disabled={disabled} data-testid="button-cancel-form">إلغاء</button><Button type="submit" className="mizan-check" disabled={disabled} data-testid="button-submit-form"><Check size={16} /> {submit}</Button></div>;
}
