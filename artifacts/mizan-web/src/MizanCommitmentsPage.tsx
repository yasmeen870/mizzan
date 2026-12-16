import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import { CalendarDays, Check, ChevronLeft, CreditCard, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zod4Resolver } from '@/lib/zod-resolver';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MizanAuthDialog } from './components/MizanAuthDialog';
import type { AuthMode } from './components/MizanAuthDialog';
import type { Commitment, MizanHomeProps } from './MizanHome';
import './MizanCommitmentsPage.css';

type Filter = 'all' | 'subscription' | 'jamiyya' | 'installment';
type Props = MizanHomeProps & {
  onUpdateCommitment: (id: string, commitment: Omit<Commitment, 'id'>) => Promise<boolean>;
  onDeleteCommitment: (commitment: Commitment) => Promise<boolean>;
};

const commitmentFormSchema = z.object({
  name: z.string().trim().min(1, 'اكتبي اسم الالتزام').max(80, 'الاسم طويل جداً'),
  amount: z.coerce.number().positive('أدخلي مبلغاً أكبر من صفر'),
  paymentDay: z.coerce.number().int('أدخلي يوماً صحيحاً').min(1, 'يوم الدفع بين ١ و٢٨').max(28, 'يوم الدفع بين ١ و٢٨'),
  kind: z.enum(['subscription', 'jamiyya', 'installment']),
  remainingInstallments: z.preprocess(
    (value) => value === '' || value == null ? null : Number(value),
    z.number().int().min(1, 'أدخلي شهراً واحداً على الأقل').max(360, 'عدد الأشهر كبير جداً').nullable(),
  ),
}).superRefine((values, context) => {
  if (values.kind === 'installment' && values.remainingInstallments == null) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['remainingInstallments'], message: 'أدخلي الأشهر المتبقية للقسط' });
  }
});
const expenseFormSchema = z.object({
  amount: z.coerce.number().positive('أدخلي مبلغاً أكبر من صفر'),
  category: z.enum(['food', 'transport', 'shopping', 'other']),
  note: z.string().trim().max(200, 'الملاحظة طويلة جداً'),
});

type FormValues = z.infer<typeof commitmentFormSchema>;
type ExpenseFormValues = z.infer<typeof expenseFormSchema>;

const money = (amount: number) => new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 2 }).format(amount);
const todayKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const kindLabels: Record<Commitment['kind'], string> = {
  subscription: 'اشتراك',
  jamiyya: 'جمعية',
  installment: 'قسط',
};
const expenseCategoryLabels: Record<ExpenseFormValues['category'], string> = {
  food: 'أكل',
  transport: 'مواصلات',
  shopping: 'تسوق',
  other: 'أخرى',
};

function dueDateForDisplay(commitment: Commitment) {
  if (commitment.frequency === 'one-time') return commitment.dueDate;
  const day = Number(commitment.dueDate.slice(-2));
  const today = todayKey();
  const [year, month] = today.split('-').map(Number);
  const todayDay = Number(today.slice(-2));
  const nextMonth = !commitment.isPaid && day < todayDay ? 1 : 0;
  return new Date(Date.UTC(year, month - 1 + nextMonth, day)).toISOString().slice(0, 10);
}

function daysUntil(date: string) {
  const today = todayKey();
  return Math.round((new Date(`${date}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86_400_000);
}

function dateLabel(date: string) {
  return new Intl.DateTimeFormat('ar-KW', { day: 'numeric', month: 'long' }).format(new Date(`${date}T00:00:00`));
}

export function MizanCommitmentsPage(props: Props) {
  const {
    mode, loading, commitments, profile, onAddCommitment, onUpdateCommitment,
    onDeleteCommitment, onToggleCommitmentPaid, onAddExpense, onOpenAuth, onAuthSubmit,
    authPending = false, authError = null,
  } = props;
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<Commitment | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zod4Resolver(commitmentFormSchema),
    defaultValues: { name: '', amount: 0, paymentDay: Math.min(Number(todayKey().slice(-2)), 28), kind: 'subscription', remainingInstallments: null },
  });
  const expenseForm = useForm<ExpenseFormValues>({
    resolver: zod4Resolver(expenseFormSchema),
    defaultValues: { amount: 0, category: 'food', note: '' },
  });
  const selectedKind = form.watch('kind');
  const monthlyTotal = useMemo(
    () => commitments.filter((item) => item.frequency === 'monthly').reduce((sum, item) => sum + item.amount, 0),
    [commitments],
  );
  const filtered = useMemo(() => commitments
    .filter((item) => filter === 'all' || item.kind === filter)
    .slice()
    .sort((a, b) => dueDateForDisplay(a).localeCompare(dueDateForDisplay(b))),
  [commitments, filter]);

  const openCreate = () => {
    if (mode === 'guest') {
      onOpenAuth('login');
      setAuthMode('login');
      return;
    }
    setEditing(null);
    form.reset({
      name: '',
      amount: 0,
      paymentDay: Math.min(Number(todayKey().slice(-2)), 28),
      kind: 'subscription',
      remainingInstallments: null,
    });
    setShowForm(true);
  };

  const openEdit = (commitment: Commitment) => {
    setEditing(commitment);
    form.reset({
      name: commitment.name,
      amount: commitment.amount,
      paymentDay: Number(commitment.dueDate.slice(-2)),
      kind: commitment.kind,
      remainingInstallments: commitment.remainingInstallments ?? null,
    });
    setShowForm(true);
  };

  const save = async (values: FormValues) => {
    setSaving(true);
    const dueDate = `${todayKey().slice(0, 7)}-${String(values.paymentDay).padStart(2, '0')}`;
    const value: Omit<Commitment, 'id'> = {
      name: values.name.trim(),
      amount: values.amount,
      dueDate,
      kind: values.kind,
      frequency: 'monthly',
      remainingInstallments: values.kind === 'installment' ? values.remainingInstallments : null,
      category: null,
      isPaid: editing?.isPaid ?? false,
      isSample: false,
    };
    try {
      const succeeded = editing
        ? await onUpdateCommitment(editing.id, value)
        : await onAddCommitment(value);
      if (succeeded !== false) setShowForm(false);
    } finally {
      setSaving(false);
    }
  };

  const saveExpense = async (values: ExpenseFormValues) => {
    setSaving(true);
    try {
      const saved = await onAddExpense({
        name: values.note || `مصروف ${expenseCategoryLabels[values.category]}`,
        amount: values.amount,
        spentAt: todayKey(),
        category: values.category,
        commitmentId: null,
        isSample: false,
      });
      if (saved !== false) setShowExpenseForm(false);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: Commitment) => {
    const accepted = window.confirm(`هل تريدين حذف «${item.name}»؟ سيتم حذف سجل دفعاته المرتبط أيضاً.`);
    if (!accepted) return;
    setBusyId(item.id);
    try {
      await onDeleteCommitment(item);
    } finally {
      setBusyId(null);
    }
  };

  const markPaid = async (item: Commitment) => {
    if (!onToggleCommitmentPaid || item.isPaid) return;
    setBusyId(item.id);
    try {
      await onToggleCommitmentPaid(item);
    } finally {
      setBusyId(null);
    }
  };

  return <main className="mizan mizan-commitments-page" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <header className="commitments-header">
        <Link href="/" className="commitments-brand"><span className="commitments-mark">م</span><span>ميزان</span></Link>
        <nav className="commitments-nav" aria-label="التنقل الرئيسي">
          <Link href="/">الرئيسية</Link>
          <Link href="/commitments" aria-current="page">التزاماتي</Link>
        </nav>
        <div className="commitments-header-actions">
          {mode === 'authenticated' && <Link className="commitments-profile" href="/account" data-testid="button-profile-account">
            <UserRound size={16} /> <span>حسابي</span>
          </Link>}
          <Link className="commitments-back" href="/"><ChevronLeft size={16} /> الرئيسية</Link>
        </div>
      </header>

      <section className="commitments-intro">
        <div>
          <span className="mizan-kicker">تنظيم الشهر</span>
          <h1>التزاماتي</h1>
          <p>{profile?.displayName || profile?.username ? `مرحباً ${profile.displayName || profile.username}، ` : ''}تابعي مواعيد الدفع ومبالغ الالتزامات في مكان واحد.</p>
        </div>
        <button type="button" className="commitments-add" onClick={openCreate} data-testid="button-add-commitment-page">
          <Plus size={18} /> أضيفي التزاماً
        </button>
      </section>

      <section className="commitments-total-card" aria-label="إجمالي الالتزامات الشهرية">
        <span><CreditCard size={19} /> إجمالي الالتزامات الشهرية</span>
        <strong>{money(monthlyTotal)} <small>د.ك</small></strong>
        <p>تُخصم الالتزامات الشهرية والمصاريف المسجلة من راتبك لحساب المتبقي.</p>
      </section>

      <div className="commitments-toolbar">
        <div className="commitments-filters" role="group" aria-label="تصفية الالتزامات">
          {([
            ['all', 'الكل'],
            ['subscription', 'اشتراكات'],
            ['jamiyya', 'جمعيات'],
            ['installment', 'أقساط'],
          ] as const).map(([value, label]) => <button
            key={value}
            type="button"
            className={filter === value ? 'active' : ''}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >{label}</button>)}
        </div>
        <span className="commitments-count">{filtered.length} التزامات</span>
      </div>

      {loading ? <div className="commitments-loading" role="status">جارٍ تحميل التزاماتك…</div> : filtered.length ? (
        <section className="commitments-list" aria-label="قائمة الالتزامات">
          {filtered.map((item) => {
            const dueDate = dueDateForDisplay(item);
            const days = daysUntil(dueDate);
            const status = item.isPaid ? 'تم الدفع' : days >= 0 && days <= 3 ? 'قريب خلال 3 أيام' : 'قادم';
            return <article className="commitment-card" key={item.id} data-testid={`commitment-card-${item.id}`}>
              <div className="commitment-card-main">
                <span className="commitment-type">{kindLabels[item.kind]}</span>
                <h2>{item.name}</h2>
                <div className="commitment-details">
                  <span><CalendarDays size={15} /> يوم الدفع {Number(item.dueDate.slice(-2))}</span>
                  {item.remainingInstallments != null && <span>{item.remainingInstallments} شهراً متبقياً</span>}
                </div>
              </div>
              <div className="commitment-card-end">
                <strong className="commitment-amount">{money(item.amount)} <small>د.ك شهرياً</small></strong>
                <span className={`commitment-status${item.isPaid ? ' is-paid' : days >= 0 && days <= 3 ? ' is-soon' : ''}`} aria-label={`الحالة: ${status}`}>
                  {item.isPaid && <Check size={14} />}{status}
                </span>
                <span className="commitment-due-date">{dateLabel(dueDate)}</span>
              </div>
              <div className="commitment-card-actions">
                {item.isSample ? <span className="commitment-sample">بيانات تجريبية</span> : <>
                  <button type="button" onClick={() => openEdit(item)} aria-label={`تعديل ${item.name}`} data-testid={`button-edit-commitment-${item.id}`}><Pencil size={15} /> تعديل</button>
                  <button type="button" className="danger" onClick={() => void remove(item)} disabled={busyId === item.id} aria-label={`حذف ${item.name}`} data-testid={`button-delete-commitment-${item.id}`}><Trash2 size={15} /> حذف</button>
                  <button type="button" className={`mark-paid${item.isPaid ? ' done' : ''}`} onClick={() => void markPaid(item)} disabled={item.isPaid || busyId === item.id} data-testid={`button-mark-paid-${item.id}`}>
                    <Check size={15} /> {item.isPaid ? 'تم الدفع' : busyId === item.id ? 'جارٍ التحديث…' : 'تم الدفع'}
                  </button>
                </>}
              </div>
            </article>;
          })}
        </section>
      ) : <section className="commitments-empty">
        <span className="commitments-empty-icon"><CalendarDays /></span>
        <h2>{filter === 'all' ? 'لا توجد التزامات حتى الآن' : 'لا توجد التزامات في هذه الفئة'}</h2>
        <p>{filter === 'all' ? 'أضيفي اشتراكاً أو جمعية أو قسطاً، وسنرتب مواعيده لك.' : 'جرّبي فئة أخرى أو أضيفي التزاماً جديداً.'}</p>
        {filter === 'all' && <button type="button" className="commitments-add" onClick={openCreate}><Plus size={17} /> أضيفي أول التزام</button>}
      </section>}
    </div>

    {showForm && <div className="mizan-dialog-backdrop" onClick={() => !saving && setShowForm(false)}>
      <section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="commitment-form-title" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="mizan-dialog-x" onClick={() => setShowForm(false)} disabled={saving} aria-label="إغلاق">×</button>
        <h2 id="commitment-form-title">{editing ? 'تعديل الالتزام' : 'إضافة التزام'}</h2>
        <p>أدخلي بيانات الالتزام الشهري ويوم الدفع.</p>
        <Form {...form}><form className="mizan-form" onSubmit={form.handleSubmit(save)}>
          <FormField control={form.control} name="name" render={({ field }) => <FormItem><FormLabel>اسم الالتزام</FormLabel><FormControl><Input {...field} autoFocus maxLength={80} placeholder="مثال: اشتراك النادي" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row">
            <FormField control={form.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ الشهري · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="paymentDay" render={({ field }) => <FormItem><FormLabel>يوم الدفع · ١ إلى ٢٨</FormLabel><FormControl><Input {...field} type="number" min="1" max="28" step="1" inputMode="numeric" /></FormControl><FormMessage /></FormItem>} />
          </div>
          <FormField control={form.control} name="kind" render={({ field }) => <FormItem><FormLabel>النوع</FormLabel><Select onValueChange={(value) => {
            if (value === 'expense') {
              setShowForm(false);
              expenseForm.reset({ amount: 0, category: 'food', note: '' });
              setShowExpenseForm(true);
              return;
            }
            field.onChange(value);
          }} value={field.value}><FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="subscription">اشتراك</SelectItem><SelectItem value="expense">مصروف</SelectItem>{editing?.kind === 'jamiyya' && <SelectItem value="jamiyya">جمعية مسجلة سابقاً</SelectItem>}<SelectItem value="installment">قسط</SelectItem></SelectContent></Select><FormMessage /></FormItem>} />
          {selectedKind === 'installment' && <FormField control={form.control} name="remainingInstallments" render={({ field }) => <FormItem><FormLabel>الأشهر المتبقية</FormLabel><FormControl><Input {...field} value={field.value ?? ''} type="number" min="1" max="360" step="1" inputMode="numeric" /></FormControl><FormMessage /></FormItem>} />}
          <div className="mizan-dialog-actions"><button type="button" className="mizan-cancel" onClick={() => setShowForm(false)} disabled={saving}>إلغاء</button><Button type="submit" className="mizan-check" disabled={saving}>{saving ? 'جارٍ الحفظ…' : editing ? 'حفظ التعديل' : 'حفظ الالتزام'}</Button></div>
        </form></Form>
      </section>
    </div>}

    {showExpenseForm && <div className="mizan-dialog-backdrop" onClick={() => !saving && setShowExpenseForm(false)}>
      <section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="expense-form-title" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="mizan-dialog-x" onClick={() => setShowExpenseForm(false)} disabled={saving} aria-label="إغلاق">×</button>
        <h2 id="expense-form-title">تسجيل مصروف</h2>
        <p>سجّلي مصروف اليوم لتبقى الصورة واضحة.</p>
        <Form {...expenseForm}><form className="mizan-form" onSubmit={expenseForm.handleSubmit(saveExpense)}>
          <FormField control={expenseForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={expenseForm.control} name="category" render={({ field }) => <FormItem><FormLabel>الفئة</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="food">أكل</SelectItem><SelectItem value="transport">مواصلات</SelectItem><SelectItem value="shopping">تسوق</SelectItem><SelectItem value="other">أخرى</SelectItem></SelectContent></Select><FormMessage /></FormItem>} />
          <FormField control={expenseForm.control} name="note" render={({ field }) => <FormItem><FormLabel>ملاحظة <span className="mizan-optional">(اختيارية)</span></FormLabel><FormControl><Input {...field} placeholder="مثال: غداء العمل" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-dialog-actions"><button type="button" className="mizan-cancel" onClick={() => setShowExpenseForm(false)} disabled={saving}>إلغاء</button><Button type="submit" className="mizan-check" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ المصروف'}</Button></div>
        </form></Form>
      </section>
    </div>}

    {authMode && <MizanAuthDialog
      mode={authMode}
      pending={authPending}
      error={authError}
      onClose={() => setAuthMode(null)}
      onModeChange={(next) => { setAuthMode(next); onOpenAuth(next); }}
      onSubmit={async (username, password) => {
        const success = await props.onAuthSubmit?.(authMode, username, password);
        if (success) setAuthMode(null);
      }}
    />}
  </main>;
}
