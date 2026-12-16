import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { CalendarDays, Check, ChevronDown, ChevronLeft, CreditCard, Filter, Pencil, Plus, RotateCcw, Trash2, UserRound, Wallet } from 'lucide-react';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zod4Resolver } from '@/lib/zod-resolver';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MizanAuthDialog } from './components/MizanAuthDialog';
import type { AuthMode } from './components/MizanAuthDialog';
import type { Commitment, Expense, Jamiyya, MizanHomeProps } from './MizanHome';
import './MizanCommitmentsPage.css';

type Filter = 'all' | 'subscription' | 'jamiyya' | 'installment' | 'expense';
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
  name: z.string().trim().min(1, 'اكتبي اسم المصروف').max(80, 'اسم المصروف طويل جداً'),
  amount: z.coerce.number().positive('أدخلي مبلغاً أكبر من صفر'),
  spentAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'اختاري تاريخاً صحيحاً'),
  category: z.enum(['food', 'transport', 'shopping', 'other']),
});

type FormValues = z.infer<typeof commitmentFormSchema>;
type ExpenseFormValues = z.infer<typeof expenseFormSchema>;
type CommitmentDisplayEntry = {
  type: 'commitment';
  key: string;
  commitment: Commitment;
  dueDate: string;
  isCurrentCycle: boolean;
  isPaid: boolean;
};
type ExpenseDisplayEntry = {
  type: 'expense';
  key: string;
  expense: Expense;
};
type JamiyyaDisplayEntry = {
  type: 'jamiyya';
  key: string;
  jamiyya: Jamiyya;
};
type DisplayEntry = CommitmentDisplayEntry | ExpenseDisplayEntry | JamiyyaDisplayEntry;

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
  const currentYear = todayKey().slice(0, 4);
  const dateYear = date.slice(0, 4);
  return new Intl.DateTimeFormat('ar-KW', {
    day: 'numeric',
    month: 'long',
    ...(dateYear !== currentYear ? { year: 'numeric' } : {}),
  }).format(new Date(`${date}T00:00:00`));
}

function buildOccurrenceDate(year: number, month: number, day: number) {
  const clampedDay = Math.min(Math.max(day, 1), 28);
  return `${year}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

function occurrencesInDateRange(
  commitment: Commitment,
  fromDate: string,
  toDate: string,
): CommitmentDisplayEntry[] {
  const baseDueDate = dueDateForDisplay(commitment);
  if (!fromDate && !toDate) {
    return [{
      type: 'commitment',
      key: commitment.id,
      commitment,
      dueDate: baseDueDate,
      isCurrentCycle: true,
      isPaid: Boolean(commitment.isPaid),
    }];
  }

  if (fromDate && toDate && fromDate > toDate) return [];

  if (commitment.frequency === 'one-time') {
    const matchesFrom = !fromDate || commitment.dueDate >= fromDate;
    const matchesTo = !toDate || commitment.dueDate <= toDate;
    if (!matchesFrom || !matchesTo) return [];
    return [{
      type: 'commitment',
      key: `${commitment.id}-${commitment.dueDate}`,
      commitment,
      dueDate: commitment.dueDate,
      isCurrentCycle: true,
      isPaid: Boolean(commitment.isPaid),
    }];
  }

  const paymentDay = Math.min(Math.max(Number(commitment.dueDate.slice(-2)) || 1, 1), 28);
  const today = todayKey();
  const [todayYear, todayMonth] = today.split('-').map(Number);
  const [baseYear, baseMonth] = baseDueDate.split('-').map(Number);

  let startYear: number;
  let startMonth: number;
  let endYear: number;
  let endMonth: number;

  if (fromDate && toDate) {
    [startYear, startMonth] = fromDate.split('-').map(Number);
    [endYear, endMonth] = toDate.split('-').map(Number);
  } else if (fromDate) {
    const [fy, fm] = fromDate.split('-').map(Number);
    const sameMonthCandidate = buildOccurrenceDate(fy, fm, paymentDay);
    if (sameMonthCandidate >= fromDate) {
      startYear = fy;
      startMonth = fm;
    } else {
      const next = new Date(Date.UTC(fy, fm, 1));
      startYear = next.getUTCFullYear();
      startMonth = next.getUTCMonth() + 1;
    }
    endYear = startYear;
    endMonth = startMonth;
  } else {
    const [ty, tm] = toDate.split('-').map(Number);
    const todayTotal = todayYear * 12 + todayMonth;
    const toTotal = ty * 12 + tm;
    if (toTotal < todayTotal) {
      startYear = ty;
      startMonth = tm;
    } else {
      startYear = todayYear;
      startMonth = todayMonth;
    }
    endYear = ty;
    endMonth = tm;
  }

  const entries: CommitmentDisplayEntry[] = [];
  const startTotal = startYear * 12 + (startMonth - 1);
  const endTotal = Math.min(endYear * 12 + (endMonth - 1), startTotal + 59);

  for (let monthIndex = startTotal; monthIndex <= endTotal; monthIndex += 1) {
    const y = Math.floor(monthIndex / 12);
    const m = (monthIndex % 12) + 1;
    const occDate = buildOccurrenceDate(y, m, paymentDay);
    if (fromDate && occDate < fromDate) continue;
    if (toDate && occDate > toDate) continue;

    if (
      commitment.kind === 'installment' &&
      commitment.remainingInstallments != null &&
      commitment.remainingInstallments > 0
    ) {
      const offsetFromBase = (y - baseYear) * 12 + (m - baseMonth);
      if (offsetFromBase >= commitment.remainingInstallments) continue;
    }

    const isCurrentCycle = occDate === commitment.dueDate || occDate === baseDueDate;
    const isPaid = Boolean(commitment.isPaid && occDate === commitment.dueDate);
    entries.push({
      type: 'commitment',
      key: `${commitment.id}-${occDate}`,
      commitment,
      dueDate: occDate,
      isCurrentCycle,
      isPaid,
    });
  }

  return entries;
}

export function MizanCommitmentsPage(props: Props) {
  const {
    mode, loading, commitments, expenses, jamiyya, profile, onAddCommitment, onUpdateCommitment,
    onDeleteCommitment, onToggleCommitmentPaid, onAddExpense, onOpenAuth, onAuthSubmit,
    authPending = false, authError = null,
  } = props;
  const [filter, setFilter] = useState<Filter>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showDateFilter, setShowDateFilter] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<Commitment | null>(null);
  const [expandedEntryKey, setExpandedEntryKey] = useState<string | null>(null);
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
    defaultValues: { name: '', amount: 0, spentAt: todayKey(), category: 'food' },
  });
  const selectedKind = form.watch('kind');
  const hasDateFilter = Boolean(fromDate || toDate);
  const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);

  useEffect(() => {
    if (!showAddMenu) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(event.target as Node)) {
        setShowAddMenu(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowAddMenu(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showAddMenu]);

  const monthlyTotal = useMemo(
    () => commitments.filter((item) => item.frequency === 'monthly').reduce((sum, item) => sum + item.amount, 0),
    [commitments],
  );
  const filteredEntries = useMemo(() => commitments
    .filter((item) => !(item.kind === 'jamiyya' && jamiyya))
    .filter((item) => filter === 'all' || item.kind === filter)
    .flatMap((item) => occurrencesInDateRange(item, fromDate, toDate))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
  [commitments, filter, fromDate, toDate, jamiyya]);
  const filteredExpenses = useMemo<ExpenseDisplayEntry[]>(() => {
    if ((filter !== 'all' && filter !== 'expense') || invalidDateRange) return [];
    return expenses
      .filter((expense) => (!fromDate || expense.spentAt >= fromDate) && (!toDate || expense.spentAt <= toDate))
      .map((expense) => ({ type: 'expense', key: `expense-${expense.id}`, expense }));
  }, [expenses, filter, fromDate, toDate, invalidDateRange]);
  const jamiyyaEntry = useMemo<JamiyyaDisplayEntry[]>(() => {
    if (!jamiyya || (filter !== 'all' && filter !== 'jamiyya') || invalidDateRange) return [];
    if ((fromDate && jamiyya.nextPaymentDate < fromDate) || (toDate && jamiyya.nextPaymentDate > toDate)) return [];
    return [{ type: 'jamiyya', key: 'jamiyya-summary', jamiyya }];
  }, [jamiyya, filter, fromDate, toDate, invalidDateRange]);
  const displayEntries = useMemo<DisplayEntry[]>(() => [
    ...filteredEntries,
    ...filteredExpenses,
    ...jamiyyaEntry,
  ].sort((a, b) => {
    const dateFor = (entry: DisplayEntry) => entry.type === 'commitment'
      ? entry.dueDate
      : entry.type === 'expense'
        ? entry.expense.spentAt
        : entry.jamiyya.nextPaymentDate;
    return dateFor(a).localeCompare(dateFor(b));
  }), [filteredEntries, filteredExpenses, jamiyyaEntry]);

  useEffect(() => {
    setExpandedEntryKey(null);
  }, [filter, fromDate, toDate]);

  const resetFilters = () => {
    setFromDate('');
    setToDate('');
    setFilter('all');
  };

  const openCreate = () => {
    setShowAddMenu(false);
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

  const openPersonalExpense = () => {
    setShowAddMenu(false);
    expenseForm.reset({
      name: '',
      amount: 0,
      spentAt: todayKey(),
      category: 'food',
    });
    setShowExpenseForm(true);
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
        name: values.name.trim() || `مصروف ${expenseCategoryLabels[values.category]}`,
        amount: values.amount,
        spentAt: values.spentAt,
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
          <Link href="/jamiyya">الجمعية</Link>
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
          <h1>التزاماتي</h1>
        </div>
        <div className="commitments-add-wrap" ref={addMenuRef}>
          <button
            type="button"
            className="commitments-add"
            onClick={() => setShowAddMenu((open) => !open)}
            aria-expanded={showAddMenu}
            aria-haspopup="menu"
            data-testid="button-add-commitment-page"
          >
            <Plus size={18} /> إضافة <ChevronDown size={15} />
          </button>
          {showAddMenu && (
            <div className="commitments-add-menu" role="menu" aria-label="خيارات الإضافة">
              <button type="button" role="menuitem" onClick={openCreate} data-testid="menu-add-commitment">
                <span className="commitments-add-menu-icon"><CreditCard size={16} /></span>
                <span><strong>التزام شهري</strong></span>
              </button>
              <button type="button" role="menuitem" onClick={openPersonalExpense} data-testid="menu-add-personal-expense">
                <span className="commitments-add-menu-icon expense"><Wallet size={16} /></span>
                <span><strong>مصروف شخصي</strong></span>
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="commitments-total-inline" aria-label="إجمالي الالتزامات الشهرية">
        <span>إجمالي الالتزامات الشهرية</span>
        <strong>{money(monthlyTotal)} <small>د.ك</small></strong>
      </section>

      <div className="commitments-toolbar">
        <div className="commitments-filters" role="group" aria-label="تصفية الالتزامات">
          {([
            ['all', 'الكل'],
            ['subscription', 'اشتراكات'],
            ['jamiyya', 'جمعيات'],
            ['installment', 'أقساط'],
            ['expense', 'مصروف شخصي'],
          ] as const).map(([value, label]) => <button
            key={value}
            type="button"
            className={filter === value ? 'active' : ''}
            aria-pressed={filter === value}
            onClick={() => {
              setFilter(value);
              setExpandedEntryKey(null);
            }}
          >{label}</button>)}
        </div>
        <div className="commitments-count-controls">
          <span className="commitments-count">
            {displayEntries.length} {hasDateFilter ? 'نتائج' : 'عناصر'}
          </span>
          <button
            type="button"
            className={`commitments-date-toggle${hasDateFilter ? ' has-filter' : ''}`}
            aria-label={showDateFilter ? 'إخفاء فلتر التاريخ' : 'إظهار فلتر التاريخ'}
            aria-expanded={showDateFilter}
            aria-controls="commitments-date-filter"
            onClick={() => setShowDateFilter((visible) => !visible)}
            data-testid="button-toggle-date-filter"
          >
            <Filter size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        id="commitments-date-filter"
        className="commitments-date-bar"
        role="group"
          aria-label={filter === 'expense' ? 'فلتر التاريخ حسب تاريخ المصروف' : 'فلتر التاريخ حسب موعد الاستحقاق'}
        hidden={!showDateFilter}
      >
        <label className="commitments-date-field">
          <span>من تاريخ</span>
          <input
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            data-testid="input-filter-from-date"
          />
        </label>
        <label className="commitments-date-field">
          <span>إلى تاريخ</span>
          <input
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            data-testid="input-filter-to-date"
          />
        </label>
        <button
          type="button"
          className="commitments-date-reset"
          onClick={resetFilters}
          disabled={!hasDateFilter && filter === 'all'}
          data-testid="button-reset-filters"
        >
          <RotateCcw size={14} /> إعادة تعيين
        </button>
      </div>

      {loading ? <div className="commitments-loading" role="status">جارٍ تحميل التزاماتك…</div> : displayEntries.length ? (
        <section className="commitments-list" aria-label="قائمة الالتزامات">
          {displayEntries.map((entry) => {
            if (entry.type === 'jamiyya') {
              const item = entry.jamiyya;
              return <article className="commitment-entry is-jamiyya" key={entry.key} data-testid="row-jamiyya-summary">
                <Link
                  href="/jamiyya"
                  className="commitment-row-trigger"
                  data-testid="link-jamiyya-summary-row"
                  aria-label={`فتح جمعية ${item.title}`}
                >
                  <span className="commitment-entry-main">
                    <span className="commitment-type">جمعية</span>
                    <strong>{item.title}</strong>
                  </span>
                  <strong className="commitment-entry-amount">{money(item.contributionAmount)} <small>د.ك</small></strong>
                  <span className="commitment-status">{`دورك الشهر ${item.turnNumber}`}</span>
                </Link>
              </article>;
            }
            if (entry.type === 'expense') {
              const item = entry.expense;
              const isExpanded = expandedEntryKey === entry.key;
              const detailsId = `expense-details-${item.id}`;
              const categoryLabel = item.category
                ? expenseCategoryLabels[item.category as keyof typeof expenseCategoryLabels] ?? item.category
                : null;
              return <article className={`commitment-entry is-expense${isExpanded ? ' is-open' : ''}`} key={entry.key} data-testid={`expense-row-${item.id}`}>
                <button
                  type="button"
                  className="commitment-row-trigger"
                  aria-expanded={isExpanded}
                  aria-controls={detailsId}
                  onClick={() => setExpandedEntryKey(isExpanded ? null : entry.key)}
                  data-testid={`button-expand-expense-${item.id}`}
                >
                  <span className="commitment-entry-main">
                    <span className="commitment-type">مصروف شخصي</span>
                    <strong>{item.name}</strong>
                  </span>
                  <strong className="commitment-entry-amount">{money(item.amount)} <small>د.ك</small></strong>
                  <span className="commitment-status is-paid">تم الصرف</span>
                </button>
                {isExpanded && <div className="commitment-expanded" id={detailsId} data-testid={`expense-details-${item.id}`}>
                  <span><CalendarDays size={15} /> {dateLabel(item.spentAt)}</span>
                  {categoryLabel && <span>{categoryLabel}</span>}
                </div>}
              </article>;
            }
            const { commitment: item, dueDate, isCurrentCycle, isPaid } = entry;
            const days = daysUntil(dueDate);
            const status = isPaid ? 'تم الدفع' : days >= 0 && days <= 3 ? 'قريب خلال 3 أيام' : 'قادم';
            const isExpanded = expandedEntryKey === entry.key;
            const detailsId = `commitment-details-${entry.key}`;
            return <article className={`commitment-entry${isExpanded ? ' is-open' : ''}`} key={entry.key} data-testid={`commitment-card-${item.id}`}>
              <button
                type="button"
                className="commitment-row-trigger"
                aria-expanded={isExpanded}
                aria-controls={detailsId}
                onClick={() => setExpandedEntryKey(isExpanded ? null : entry.key)}
                data-testid={`button-expand-commitment-${item.id}`}
              >
                <span className="commitment-entry-main">
                  <span className="commitment-type">{kindLabels[item.kind]}</span>
                  <strong>{item.name}</strong>
                </span>
                <strong className="commitment-entry-amount">{money(item.amount)} <small>د.ك</small></strong>
                <span className={`commitment-status${isPaid ? ' is-paid' : days >= 0 && days <= 3 ? ' is-soon' : ''}`} aria-label={`الحالة: ${status}`}>
                  {isPaid && <Check size={14} />}{status}
                </span>
              </button>
              {isExpanded && <div className="commitment-expanded" id={detailsId} data-testid={`details-commitment-${item.id}`}>
                <div className="commitment-expanded-info">
                  <span><CalendarDays size={15} /> يوم الدفع {Number(item.dueDate.slice(-2))}</span>
                  {item.remainingInstallments != null && <span>{item.remainingInstallments} شهراً متبقياً</span>}
                  <span>{dateLabel(dueDate)}</span>
                </div>
                <div className="commitment-card-actions">
                  {item.isSample ? <span className="commitment-sample">بيانات تجريبية</span> : <>
                    <button type="button" onClick={() => openEdit(item)} aria-label={`تعديل ${item.name}`} data-testid={`button-edit-commitment-${item.id}`}><Pencil size={15} /> تعديل</button>
                    <button type="button" className="danger" onClick={() => void remove(item)} disabled={busyId === item.id} aria-label={`حذف ${item.name}`} data-testid={`button-delete-commitment-${item.id}`}><Trash2 size={15} /> حذف</button>
                    {isCurrentCycle && (
                      <button type="button" className={`mark-paid${isPaid ? ' done' : ''}`} onClick={() => void markPaid(item)} disabled={isPaid || busyId === item.id} data-testid={`button-mark-paid-${item.id}`}>
                        <Check size={15} /> {isPaid ? 'تم الدفع' : busyId === item.id ? 'جارٍ التحديث…' : 'تسجيل الدفع'}
                      </button>
                    )}
                  </>}
                </div>
              </div>}
            </article>;
          })}
        </section>
      ) : <section className="commitments-empty">
        <span className="commitments-empty-icon"><CalendarDays /></span>
        <h2>
          {invalidDateRange
            ? 'نطاق التاريخ غير صالح'
            : hasDateFilter
              ? filter === 'expense' ? 'لا توجد مصاريف شخصية في هذه الفترة' : 'لا توجد التزامات مستحقة في هذه الفترة'
              : filter === 'all'
                ? 'لا توجد التزامات حتى الآن'
                : filter === 'expense'
                  ? 'لا توجد مصاريف شخصية'
                  : 'لا توجد التزامات في هذه الفئة'}
        </h2>
        {hasDateFilter || filter !== 'all' ? (
          <button type="button" className="commitments-add" onClick={resetFilters}>
            <RotateCcw size={16} /> إعادة تعيين الفلتر
          </button>
        ) : (
          <button type="button" className="commitments-add" onClick={openCreate}><Plus size={17} /> أضيفي أول التزام</button>
        )}
      </section>}
    </div>

    {showForm && <div className="mizan-dialog-backdrop" onClick={() => !saving && setShowForm(false)}>
      <section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="commitment-form-title" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="mizan-dialog-x" onClick={() => setShowForm(false)} disabled={saving} aria-label="إغلاق">×</button>
        <h2 id="commitment-form-title">{editing ? 'تعديل الالتزام' : 'إضافة التزام'}</h2>
        <Form {...form}><form className="mizan-form" onSubmit={form.handleSubmit(save)}>
          <FormField control={form.control} name="name" render={({ field }) => <FormItem><FormLabel>اسم الالتزام</FormLabel><FormControl><Input {...field} autoFocus maxLength={80} /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row">
            <FormField control={form.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ الشهري · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="paymentDay" render={({ field }) => <FormItem><FormLabel>يوم الدفع · ١ إلى ٢٨</FormLabel><FormControl><Input {...field} type="number" min="1" max="28" step="1" inputMode="numeric" /></FormControl><FormMessage /></FormItem>} />
          </div>
          <FormField control={form.control} name="kind" render={({ field }) => <FormItem><FormLabel>النوع</FormLabel><Select onValueChange={(value) => {
            if (value === 'expense') {
              setShowForm(false);
              openPersonalExpense();
              return;
            }
            field.onChange(value);
          }} value={field.value}><FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="subscription">اشتراك</SelectItem><SelectItem value="expense">مصروف شخصي</SelectItem>{editing?.kind === 'jamiyya' && <SelectItem value="jamiyya">جمعية مسجلة سابقاً</SelectItem>}<SelectItem value="installment">قسط</SelectItem></SelectContent></Select><FormMessage /></FormItem>} />
          {selectedKind === 'installment' && <FormField control={form.control} name="remainingInstallments" render={({ field }) => <FormItem><FormLabel>الأشهر المتبقية</FormLabel><FormControl><Input {...field} value={field.value ?? ''} type="number" min="1" max="360" step="1" inputMode="numeric" /></FormControl><FormMessage /></FormItem>} />}
          <div className="mizan-dialog-actions"><button type="button" className="mizan-cancel" onClick={() => setShowForm(false)} disabled={saving}>إلغاء</button><Button type="submit" className="mizan-check" disabled={saving}>{saving ? 'جارٍ الحفظ…' : editing ? 'حفظ التعديل' : 'حفظ الالتزام'}</Button></div>
        </form></Form>
      </section>
    </div>}

    {showExpenseForm && <div className="mizan-dialog-backdrop" onClick={() => !saving && setShowExpenseForm(false)}>
      <section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="expense-form-title" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="mizan-dialog-x" onClick={() => setShowExpenseForm(false)} disabled={saving} aria-label="إغلاق">×</button>
        <h2 id="expense-form-title">إضافة مصروف شخصي</h2>
        <Form {...expenseForm}><form className="mizan-form" onSubmit={expenseForm.handleSubmit(saveExpense)}>
          <FormField control={expenseForm.control} name="name" render={({ field }) => <FormItem><FormLabel>اسم المصروف</FormLabel><FormControl><Input {...field} autoFocus maxLength={80} data-testid="input-personal-expense-name" /></FormControl><FormMessage /></FormItem>} />
          <div className="mizan-form-row">
            <FormField control={expenseForm.control} name="amount" render={({ field }) => <FormItem><FormLabel>المبلغ · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" step="0.01" inputMode="decimal" data-testid="input-personal-expense-amount" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={expenseForm.control} name="spentAt" render={({ field }) => <FormItem><FormLabel>التاريخ</FormLabel><FormControl><Input {...field} type="date" data-testid="input-personal-expense-date" /></FormControl><FormMessage /></FormItem>} />
          </div>
          <FormField control={expenseForm.control} name="category" render={({ field }) => <FormItem><FormLabel>التصنيف</FormLabel><Select onValueChange={field.onChange} value={field.value}><FormControl><SelectTrigger data-testid="select-personal-expense-category"><SelectValue /></SelectTrigger></FormControl><SelectContent><SelectItem value="food">أكل</SelectItem><SelectItem value="transport">مواصلات</SelectItem><SelectItem value="shopping">تسوق</SelectItem><SelectItem value="other">أخرى</SelectItem></SelectContent></Select><FormMessage /></FormItem>} />
          <div className="mizan-dialog-actions"><button type="button" className="mizan-cancel" onClick={() => setShowExpenseForm(false)} disabled={saving}>إلغاء</button><Button type="submit" className="mizan-check" disabled={saving} data-testid="button-save-personal-expense">{saving ? 'جارٍ الحفظ…' : 'حفظ المصروف'}</Button></div>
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
