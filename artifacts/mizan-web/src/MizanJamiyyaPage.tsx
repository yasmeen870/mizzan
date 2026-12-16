import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Check, ChevronLeft, CirclePlus, HandCoins,
  LockKeyhole, Plus, ShieldCheck, X,
} from 'lucide-react';
import {
  getGetMizanDataQueryKey,
  useGetMizanData,
  useSaveMizanJamiyya,
} from '@workspace/api-client-react';
import type { MizanJamiyyaRecord } from '@workspace/api-client-react';
import type { Jamiyya } from './MizanHome';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { zod4Resolver } from '@/lib/zod-resolver';
import './MizanJamiyyaPage.css';

type Props = {
  mode: 'guest' | 'authenticated';
  userId: string | null;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onJamiyyaSaved: (jamiyya: Jamiyya) => void;
};

type JamiyyaFormValues = z.infer<typeof jamiyyaFormSchema>;

const currentMonth = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const currentDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const firstOfMonth = (month: string) => `${month}-01`;
const formatMoney = (amount: number) => new Intl.NumberFormat('ar-KW-u-nu-latn', { maximumFractionDigits: 2 }).format(amount);
const formatMonth = (date: string) => new Intl.DateTimeFormat('ar-KW-u-nu-latn', { month: 'long', year: 'numeric' }).format(new Date(`${date.slice(0, 7)}-01T00:00:00`));
const formatDate = (date: string) => new Intl.DateTimeFormat('ar-KW-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00`));
const memberPayoutDate = (jamiyya: MizanJamiyyaRecord, memberIndex: number) => {
  const [year, month] = jamiyya.startsOn.slice(0, 7).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + memberIndex, 1));
  const paymentDay = Number(jamiyya.nextPaymentDate.slice(8, 10)) || 1;
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(paymentDay, lastDay));
  return date.toISOString().slice(0, 10);
};
const errorText = (error: unknown) => error instanceof Error ? error.message : 'تعذر إكمال العملية. حاولي مرة أخرى.';
const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'اختاري شهراً صحيحاً');

const jamiyyaFormSchema = z.object({
  title: z.string().trim().min(2, 'اكتبي اسم الجمعية').max(80, 'اسم الجمعية طويل جداً'),
  phaseLabel: z.string().trim().min(2, 'اختاري المرحلة').max(80, 'اسم المرحلة طويل جداً'),
  turnNumber: z.coerce.number().int().min(1, 'رقم الدور يبدأ من 1').max(600, 'رقم الدور أكبر من الحد المسموح'),
  payoutAmount: z.coerce.number().min(0, 'لا يمكن أن يكون مبلغ الاستلام سالباً').max(1_000_000, 'المبلغ أكبر من الحد المسموح'),
  contributionAmount: z.coerce.number().min(0, 'لا يمكن أن تكون المساهمة سالبة').max(1_000_000, 'المبلغ أكبر من الحد المسموح'),
  startsOn: monthSchema,
  nextPaymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'اختاري موعداً صحيحاً'),
  completedPayments: z.coerce.number().int().min(0, 'لا يمكن أن يكون عدد الدفعات سالباً').max(600, 'العدد أكبر من الحد المسموح'),
  totalPayments: z.coerce.number().int().min(1, 'إجمالي الدفعات يجب أن يكون واحداً على الأقل').max(600, 'العدد أكبر من الحد المسموح'),
  memberNamesText: z.string().max(8500, 'قائمة الأسماء طويلة جداً'),
}).superRefine((values, context) => {
  if (values.completedPayments > values.totalPayments) {
    context.addIssue({ code: 'custom', path: ['completedPayments'], message: 'الدفعات المكتملة لا تتجاوز إجمالي الدفعات' });
  }
  if (values.turnNumber > values.totalPayments) {
    context.addIssue({ code: 'custom', path: ['turnNumber'], message: 'رقم الدور لا يتجاوز إجمالي الدفعات' });
  }
  if (values.nextPaymentDate < firstOfMonth(values.startsOn)) {
    context.addIssue({ code: 'custom', path: ['nextPaymentDate'], message: 'موعد الدفعة لا يسبق بداية الجمعية' });
  }
  const names = values.memberNamesText.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
  if (names.length > 100) {
    context.addIssue({ code: 'custom', path: ['memberNamesText'], message: 'يمكن إضافة 100 اسم كحد أقصى' });
  }
  if (names.some((name) => name.length > 80)) {
    context.addIssue({ code: 'custom', path: ['memberNamesText'], message: 'يجب ألا يتجاوز الاسم 80 حرفاً' });
  }
});

const emptyValues = (): JamiyyaFormValues => ({
  title: '',
  phaseLabel: 'مستمرة',
  turnNumber: 1,
  payoutAmount: 0,
  contributionAmount: 0,
  startsOn: currentMonth(),
  nextPaymentDate: currentDate(),
  completedPayments: 0,
  totalPayments: 10,
  memberNamesText: '',
});

const valuesFromRecord = (record: MizanJamiyyaRecord): JamiyyaFormValues => ({
  title: record.title,
  phaseLabel: record.phaseLabel,
  turnNumber: record.turnNumber,
  payoutAmount: record.payoutAmount,
  contributionAmount: record.contributionAmount,
  startsOn: record.startsOn.slice(0, 7),
  nextPaymentDate: record.nextPaymentDate,
  completedPayments: record.completedPayments,
  totalPayments: record.totalPayments,
  memberNamesText: record.memberNames.join('\n'),
});

export function MizanJamiyyaPage({ mode, userId, onOpenAuth, onJamiyyaSaved }: Props) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selectedJamiyyaId, setSelectedJamiyyaId] = useState<string | null>(null);
  const [editingJamiyyaId, setEditingJamiyyaId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const canLoad = mode === 'authenticated' && Boolean(userId);
  const userKey = userId ?? 'guest';
  const previousUserId = useRef(userId);
  const form = useForm<JamiyyaFormValues>({
    resolver: zod4Resolver(jamiyyaFormSchema),
    defaultValues: emptyValues(),
  });
  const dataQuery = useGetMizanData({
    query: { enabled: canLoad, queryKey: [...getGetMizanDataQueryKey(), userKey] },
  });
  const jamiyyas = dataQuery.data?.jamiyyas ?? (dataQuery.data?.jamiyya ? [dataQuery.data.jamiyya] : []);
  const jamiyya = jamiyyas.find((item) => item.id === selectedJamiyyaId) ?? jamiyyas[0] ?? null;
  const editingJamiyya = jamiyyas.find((item) => item.id === editingJamiyyaId) ?? null;
  const saveJamiyya = useSaveMizanJamiyya();

  useEffect(() => {
    if (previousUserId.current === userId) return;
    previousUserId.current = userId;
    queryClient.removeQueries({ queryKey: getGetMizanDataQueryKey() });
  }, [userId, queryClient]);

  const openForm = (record: MizanJamiyyaRecord | null = jamiyya) => {
    setEditingJamiyyaId(record?.id ?? null);
    form.reset(record ? valuesFromRecord(record) : emptyValues());
    setActionError('');
    setDialogOpen(true);
  };

  const openMemberNamesForm = () => {
    openForm(jamiyya);
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLTextAreaElement>('[data-testid="input-member-names"]')?.focus();
    });
  };

  const dismissNotice = () => setNotice('');

  const submitForm = async (values: JamiyyaFormValues) => {
    if (!canLoad) return;
    setActionError('');
    const memberNames = values.memberNamesText
      .split(/\r?\n/)
      .map((name) => name.trim())
      .filter(Boolean);
    try {
      const savedJamiyya = await saveJamiyya.mutateAsync({
        data: {
          ...(editingJamiyyaId ? { id: editingJamiyyaId } : {}),
          title: values.title.trim(),
          phaseLabel: values.phaseLabel.trim(),
          turnNumber: values.turnNumber,
          payoutAmount: values.payoutAmount,
          contributionAmount: values.contributionAmount,
          startsOn: firstOfMonth(values.startsOn),
          nextPaymentDate: values.nextPaymentDate,
          completedPayments: values.completedPayments,
          totalPayments: values.totalPayments,
          memberNames,
        },
      });
      setSelectedJamiyyaId(savedJamiyya.id);
      setEditingJamiyyaId(null);
      onJamiyyaSaved(savedJamiyya);
      await queryClient.invalidateQueries({ queryKey: getGetMizanDataQueryKey() });
      setDialogOpen(false);
      setNotice('تم حفظ ملخص الجمعية وأسماء الأعضاء.');
      window.setTimeout(dismissNotice, 4200);
    } catch (error) {
      setActionError(errorText(error));
    }
  };

  if (!canLoad) return <main className="mizan mj-page" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <section className="mj-guest">
        <span className="mj-guest-mark"><LockKeyhole /></span>
        <h1>جمعيتي</h1>
        <Link href="/account" onClick={() => onOpenAuth('login')} className="mj-primary" data-testid="link-jamiyya-login">تسجيل الدخول <ArrowLeft size={17} /></Link>
      </section>
    </div>
  </main>;

  return <main className="mizan mj-page" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <section className="mj-intro">
        <div>
          <h1>جمعيتي</h1>
        </div>
        <div className="mj-intro-actions">
          <button className="mj-primary" type="button" onClick={() => openForm(jamiyya)} data-testid="button-edit-jamiyya">
            {jamiyya ? <><Plus size={17} /> تعديل الملخص</> : <><CirclePlus size={17} /> إضافة جمعية</>}
          </button>
          {jamiyyas.length > 0 && <button className="mj-neutral-action" type="button" onClick={() => openForm(null)} data-testid="button-new-jamiyya">
            <CirclePlus size={17} /> جمعية جديدة
          </button>}
        </div>
      </section>

      {notice && <div className="mj-notice" role="status" data-testid="status-jamiyya-success"><Check size={17} />{notice}<button type="button" onClick={dismissNotice} aria-label="إغلاق" data-testid="button-dismiss-success"><X size={15} /></button></div>}
      {actionError && !dialogOpen && <div className="mj-error" role="alert" data-testid="status-jamiyya-action-error">{actionError}<button type="button" onClick={() => setActionError('')} aria-label="إغلاق" data-testid="button-dismiss-error"><X size={15} /></button></div>}

      {dataQuery.isLoading ? <section className="mj-list-skeleton" role="status" aria-label="جارٍ تحميل ملخص الجمعية" data-testid="status-jamiyya-loading"><i /><i /><i /></section>
        : dataQuery.isError ? <section className="mj-state-card mj-state-error" role="alert" data-testid="status-jamiyya-error"><ShieldCheck /><h2>تعذر تحميل ملخص الجمعية</h2><button type="button" onClick={() => void dataQuery.refetch()} data-testid="button-retry-jamiyya">إعادة المحاولة</button></section>
          : jamiyyas.length === 0 ? <section className="mj-state-card mj-empty" data-testid="status-jamiyya-empty">
            <span className="mj-empty-icon"><HandCoins /></span>
            <h2>لا يوجد ملخص جمعية محفوظ</h2>
            <button className="mj-primary" type="button" onClick={() => openForm(null)} data-testid="button-create-first-jamiyya"><CirclePlus size={18} /> إنشاء الملخص</button>
          </section>
             : <div className="mj-summary-list">
               {jamiyyas.map((item, index) => <button className="mj-summary-card" type="button" key={item.id} onClick={() => { setSelectedJamiyyaId(item.id); setDetailsOpen(true); }} data-testid={index === 0 ? 'card-jamiyya-summary' : `card-jamiyya-summary-${item.id}`}>
                 <span className="mj-summary-heading"><strong>{item.title}</strong><span>{item.phaseLabel} · {formatMonth(item.startsOn)}</span></span>
                 <span className="mj-summary-contribution"><strong>{formatMoney(item.contributionAmount)}</strong><small>د.ك / شهرياً</small></span>
                 <span className="mj-summary-turn">دورك الشهر {item.turnNumber}</span>
                 <span className="mj-summary-date">{formatDate(item.nextPaymentDate)}</span>
                 <span className="mj-segments" aria-label={`${item.memberNames.length} أعضاء`} data-testid={index === 0 ? 'status-jamiyya-progress' : `status-jamiyya-progress-${item.id}`}>
                   {item.memberNames.map((_, memberIndex) => <i key={memberIndex} className={memberIndex + 1 === item.turnNumber ? 'turn' : memberIndex < item.completedPayments ? 'paid' : ''} />)}
                 </span>
               </button>)}
             </div>}

      <footer className="mj-footer"><Link href="/">العودة إلى الرئيسية <ChevronLeft size={14} /></Link></footer>
    </div>

    {detailsOpen && jamiyya && <div className="mj-panel-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetailsOpen(false); }}>
      <section className="mj-details-panel" role="dialog" aria-modal="true" aria-labelledby="mj-summary-title" data-testid="panel-jamiyya-details">
        <div className="mj-panel-actions">
          <button className="mj-secondary-action" type="button" onClick={() => { setDetailsOpen(false); openForm(); }} data-testid="button-edit-saved-jamiyya">تعديل البيانات</button>
          <button className="mj-outline-action" type="button" onClick={() => { setDetailsOpen(false); openMemberNamesForm(); }} data-testid="button-edit-member-names">تعديل الأسماء</button>
          <button className="mj-panel-close" type="button" onClick={() => setDetailsOpen(false)} aria-label="إغلاق التفاصيل" data-testid="button-close-jamiyya-details"><X size={18} /></button>
        </div>
        <div className="mj-panel-title">
          <h2 id="mj-summary-title">{jamiyya.title}</h2>
          <p>{jamiyya.phaseLabel} · {formatMonth(jamiyya.startsOn)}</p>
        </div>
        <div className="mj-panel-values">
          <div><span>المساهمة</span><strong>{formatMoney(jamiyya.contributionAmount)} <small>د.ك</small></strong></div>
          <div><span>مبلغ الاستلام</span><strong>{formatMoney(jamiyya.payoutAmount)} <small>د.ك</small></strong></div>
          <div><span>الدفعة القادمة</span><strong>{formatDate(jamiyya.nextPaymentDate)}</strong></div>
        </div>
        <h3 className="mj-panel-members-title">أعضاء الجمعية</h3>
        <ol className="mj-name-list" aria-label="أعضاء الجمعية">
          {jamiyya.memberNames.map((name, index) => <li key={`${name}-${index}`} className={index + 1 === jamiyya.turnNumber ? 'is-turn' : ''} data-testid={`row-jamiyya-member-${index}`}>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <div className="mj-name-details"><strong>{name}</strong><small>موعد الاستلام · {formatDate(memberPayoutDate(jamiyya, index))}</small></div>
          </li>)}
        </ol>
      </section>
    </div>}

    {dialogOpen && <div className="mj-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saveJamiyya.isPending) setDialogOpen(false); }}>
      <section className="mj-dialog mj-dialog-group" role="dialog" aria-modal="true" aria-labelledby="mj-dialog-title">
        <button type="button" className="mj-dialog-close" onClick={() => setDialogOpen(false)} aria-label="إغلاق" disabled={saveJamiyya.isPending} data-testid="button-close-jamiyya-dialog"><X size={18} /></button>
         <span className="mj-kicker">{editingJamiyyaId ? 'تحديث البيانات' : 'جمعية جديدة'}</span>
         <h2 id="mj-dialog-title">{editingJamiyyaId ? 'تعديل ملخص الجمعية' : 'إنشاء ملخص الجمعية'}</h2>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submitForm)} className="mj-form mj-form-grid">
            <FormField control={form.control} name="title" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>اسم الجمعية</FormLabel><FormControl><Input {...field} maxLength={80} data-testid="input-group-title" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="turnNumber" render={({ field }) => <FormItem><FormLabel>رقم دورك</FormLabel><FormControl><Input {...field} type="number" min="1" max="600" step="1" inputMode="numeric" data-testid="input-group-turn-number" /></FormControl><FormMessage /></FormItem>} />
             <FormField control={form.control} name="phaseLabel" render={({ field }) => <FormItem><FormLabel>المرحلة</FormLabel><FormControl><select {...field} data-testid="select-group-stage"><option value="مستمرة">مستمرة</option><option value="مكتملة">مكتملة</option><option value="متوقفة">متوقفة</option>{editingJamiyya && !['مستمرة', 'مكتملة', 'متوقفة'].includes(editingJamiyya.phaseLabel) && <option value={editingJamiyya.phaseLabel}>{editingJamiyya.phaseLabel}</option>}</select></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="contributionAmount" render={({ field }) => <FormItem><FormLabel>المساهمة الشهرية · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0" max="1000000" step="0.01" inputMode="decimal" data-testid="input-group-contribution" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="payoutAmount" render={({ field }) => <FormItem><FormLabel>مبلغ الاستلام · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0" max="1000000" step="0.01" inputMode="decimal" data-testid="input-group-payout-amount" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="nextPaymentDate" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>موعد الدفعة القادمة</FormLabel><FormControl><Input {...field} type="date" min={`${form.watch('startsOn')}-01`} data-testid="input-group-next-payment-date" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="completedPayments" render={({ field }) => <FormItem><FormLabel>دفعات مكتملة</FormLabel><FormControl><Input {...field} type="number" min="0" max="600" step="1" inputMode="numeric" data-testid="input-group-completed-payments" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="totalPayments" render={({ field }) => <FormItem><FormLabel>إجمالي الدفعات</FormLabel><FormControl><Input {...field} type="number" min="1" max="600" step="1" inputMode="numeric" data-testid="input-group-total-payments" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="startsOn" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>شهر بداية الجمعية</FormLabel><FormControl><Input {...field} type="month" data-testid="input-group-start-month" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="memberNamesText" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>أسماء أعضاء الجمعية</FormLabel><FormControl><textarea {...field} rows={6} maxLength={8500} data-testid="input-member-names" /></FormControl><FormMessage /></FormItem>} />
            {actionError && <p className="mj-dialog-error mj-form-span-all" role="alert" data-testid="status-dialog-error">{actionError}</p>}
             <div className="mj-form-span-all"><DialogActions onCancel={() => setDialogOpen(false)} pending={saveJamiyya.isPending} testId="button-save-group" label={editingJamiyyaId ? 'حفظ التعديلات' : 'إنشاء الجمعية'} /></div>
          </form>
        </Form>
      </section>
    </div>}
  </main>;
}

function DialogActions({ onCancel, pending, testId, label }: { onCancel: () => void; pending: boolean; testId: string; label: string }) {
  return <div className="mj-dialog-actions"><Button type="button" variant="outline" onClick={onCancel} disabled={pending} data-testid={`${testId}-cancel`}>إلغاء</Button><Button type="submit" disabled={pending} data-testid={testId}>{pending ? 'جارٍ الحفظ…' : label}</Button></div>;
}
