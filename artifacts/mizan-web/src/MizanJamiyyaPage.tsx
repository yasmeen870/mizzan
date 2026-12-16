import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Check, ChevronLeft, CirclePlus, HandCoins,
  LockKeyhole, Plus, ShieldCheck, Users, X,
} from 'lucide-react';
import {
  getGetMizanDataQueryKey,
  useGetMizanData,
  useSaveMizanJamiyya,
} from '@workspace/api-client-react';
import type { MizanJamiyyaRecord } from '@workspace/api-client-react';
import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { zod4Resolver } from '@/lib/zod-resolver';
import './MizanJamiyyaPage.css';

type Props = {
  mode: 'guest' | 'authenticated';
  userId: string | null;
  onOpenAuth: (mode?: 'login' | 'register') => void;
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
const formatMoney = (amount: number) => new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 2 }).format(amount);
const formatMonth = (date: string) => new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric' }).format(new Date(`${date.slice(0, 7)}-01T00:00:00`));
const formatDate = (date: string) => new Intl.DateTimeFormat('ar-KW', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00`));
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

export function MizanJamiyyaPage({ mode, userId, onOpenAuth }: Props) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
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
  const jamiyya = dataQuery.data?.jamiyya ?? null;
  const saveJamiyya = useSaveMizanJamiyya();

  useEffect(() => {
    if (previousUserId.current === userId) return;
    previousUserId.current = userId;
    queryClient.removeQueries({ queryKey: getGetMizanDataQueryKey() });
  }, [userId, queryClient]);

  const openForm = () => {
    form.reset(jamiyya ? valuesFromRecord(jamiyya) : emptyValues());
    setActionError('');
    setDialogOpen(true);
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
      await saveJamiyya.mutateAsync({
        data: {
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
      <JamiyyaHeader />
      <section className="mj-guest">
        <span className="mj-guest-mark"><LockKeyhole /></span>
        <span className="mizan-kicker">بياناتك خاصة</span>
        <h1>رتّبي جمعية واحدة بسهولة</h1>
        <p>سجّلي الدخول لحفظ ملخص الجمعية وأسماء أعضائها. الأسماء لا ترتبط بحسابات أخرى.</p>
        <Link href="/account" onClick={() => onOpenAuth('login')} className="mj-primary" data-testid="link-jamiyya-login">تسجيل الدخول <ArrowLeft size={17} /></Link>
        <small>لا تتم تحويلات مالية داخل ميزان.</small>
      </section>
    </div>
  </main>;

  return <main className="mizan mj-page" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <JamiyyaHeader />
      <section className="mj-intro">
        <div>
          <span className="mizan-kicker">ملخص خاص بحسابك</span>
          <h1>جمعيتي</h1>
          <p>احفظي بيانات الجمعية واكتبي أسماء أعضائها، اسماً في كل سطر.</p>
        </div>
        <button className="mj-primary" type="button" onClick={openForm} data-testid="button-edit-jamiyya">
          {jamiyya ? <><Plus size={17} /> تعديل الملخص</> : <><CirclePlus size={17} /> إضافة جمعية</>}
        </button>
      </section>

      {notice && <div className="mj-notice" role="status" data-testid="status-jamiyya-success"><Check size={17} />{notice}<button type="button" onClick={dismissNotice} aria-label="إغلاق" data-testid="button-dismiss-success"><X size={15} /></button></div>}
      {actionError && !dialogOpen && <div className="mj-error" role="alert" data-testid="status-jamiyya-action-error">{actionError}<button type="button" onClick={() => setActionError('')} aria-label="إغلاق" data-testid="button-dismiss-error"><X size={15} /></button></div>}

      {dataQuery.isLoading ? <section className="mj-list-skeleton" role="status" aria-label="جارٍ تحميل ملخص الجمعية" data-testid="status-jamiyya-loading"><i /><i /><i /></section>
        : dataQuery.isError ? <section className="mj-state-card mj-state-error" role="alert" data-testid="status-jamiyya-error"><ShieldCheck /><h2>تعذر تحميل ملخص الجمعية</h2><p>تحققي من اتصالك ثم أعيدي المحاولة.</p><button type="button" onClick={() => void dataQuery.refetch()} data-testid="button-retry-jamiyya">إعادة المحاولة</button></section>
          : !jamiyya ? <section className="mj-state-card mj-empty" data-testid="status-jamiyya-empty">
            <span className="mj-empty-icon"><HandCoins /></span>
            <span className="mj-kicker">ابدئي بخطوة بسيطة</span>
            <h2>لا يوجد ملخص جمعية محفوظ</h2>
            <p>أدخلي بيانات الجمعية وأسماء الأعضاء يدوياً. يمكنك تعديلها لاحقاً.</p>
            <button className="mj-primary" type="button" onClick={openForm} data-testid="button-create-first-jamiyya"><CirclePlus size={18} /> إنشاء الملخص</button>
          </section>
            : <section className="mj-detail mj-summary" aria-labelledby="mj-summary-title">
              <div className="mj-detail-top">
                <div><span className="mj-kicker">{jamiyya.phaseLabel}</span><h2 id="mj-summary-title">{jamiyya.title}</h2><p>بداية الجمعية: {formatMonth(jamiyya.startsOn)}</p></div>
                <button className="mj-secondary-action" type="button" onClick={openForm} data-testid="button-edit-saved-jamiyya">تعديل البيانات</button>
              </div>
              <div className="mj-metrics">
                <article><span>المساهمة الشهرية</span><strong>{formatMoney(jamiyya.contributionAmount)} <small>د.ك</small></strong></article>
                <article className="mj-payout"><span>مبلغ الاستلام المسجل</span><strong>{formatMoney(jamiyya.payoutAmount)} <small>د.ك</small></strong><p>الدور {jamiyya.turnNumber}</p></article>
                <article><span>موعد الدفعة القادمة</span><strong className="mj-date-value">{formatDate(jamiyya.nextPaymentDate)}</strong></article>
              </div>
              <div className="mj-group-summary" aria-label="ملخص الدفعات">
                <article><span>المرحلة</span><strong>{jamiyya.phaseLabel}</strong></article>
                <article><span>شهر البداية</span><strong>{formatMonth(jamiyya.startsOn)}</strong></article>
                <article><span>الدفعات المكتملة</span><strong>{jamiyya.completedPayments} من {jamiyya.totalPayments}</strong></article>
              </div>
              <div className="mj-disclosure" role="note"><ShieldCheck size={16} /><span>هذا ملخص الجمعية وأسماء أعضائها فقط. لا يسجل حالة الدفع لكل عضو، ولا ترتبط الأسماء بحسابات ميزان.</span></div>
              <section className="mj-members" aria-labelledby="mj-members-title">
                <div className="mj-section-heading"><div><span className="mj-kicker">{jamiyya.memberNames.length} أسماء</span><h3 id="mj-members-title">أعضاء الجمعية</h3></div><button className="mj-outline-action" type="button" onClick={openForm} data-testid="button-edit-member-names"><Users size={15} /> تعديل الأسماء</button></div>
                {jamiyya.memberNames.length > 0 ? <ol className="mj-name-list">{jamiyya.memberNames.map((name, index) => <li key={`${name}-${index}`}><span>{String(index + 1).padStart(2, '0')}</span><strong>{name}</strong></li>)}</ol>
                  : <div className="mj-member-empty"><Users /><strong>لم تتم إضافة أسماء بعد</strong><span>اختاري تعديل البيانات واكتبي اسماً في كل سطر.</span></div>}
              </section>
            </section>}

      <footer className="mj-footer"><ShieldCheck size={15} /><span>ميزان مساحة للتخطيط المالي، وليس خدمة تحويل أموال.</span><Link href="/">العودة إلى الرئيسية <ChevronLeft size={14} /></Link></footer>
    </div>

    {dialogOpen && <div className="mj-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saveJamiyya.isPending) setDialogOpen(false); }}>
      <section className="mj-dialog mj-dialog-group" role="dialog" aria-modal="true" aria-labelledby="mj-dialog-title">
        <button type="button" className="mj-dialog-close" onClick={() => setDialogOpen(false)} aria-label="إغلاق" disabled={saveJamiyya.isPending} data-testid="button-close-jamiyya-dialog"><X size={18} /></button>
        <span className="mj-kicker">{jamiyya ? 'تحديث البيانات' : 'جمعية جديدة'}</span>
        <h2 id="mj-dialog-title">{jamiyya ? 'تعديل ملخص الجمعية' : 'إنشاء ملخص الجمعية'}</h2>
        <p>أدخلي بيانات الجمعية وأسماء أعضائها يدوياً.</p>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submitForm)} className="mj-form mj-form-grid">
            <FormField control={form.control} name="title" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>اسم الجمعية</FormLabel><FormControl><Input {...field} maxLength={80} placeholder="مثال: جمعية العائلة" data-testid="input-group-title" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="turnNumber" render={({ field }) => <FormItem><FormLabel>رقم دورك</FormLabel><FormControl><Input {...field} type="number" min="1" max="600" step="1" inputMode="numeric" data-testid="input-group-turn-number" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="phaseLabel" render={({ field }) => <FormItem><FormLabel>المرحلة</FormLabel><FormControl><select {...field} data-testid="select-group-stage"><option value="مستمرة">مستمرة</option><option value="مكتملة">مكتملة</option><option value="متوقفة">متوقفة</option>{jamiyya && !['مستمرة', 'مكتملة', 'متوقفة'].includes(jamiyya.phaseLabel) && <option value={jamiyya.phaseLabel}>{jamiyya.phaseLabel}</option>}</select></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="contributionAmount" render={({ field }) => <FormItem><FormLabel>المساهمة الشهرية · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0" max="1000000" step="0.01" inputMode="decimal" data-testid="input-group-contribution" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="payoutAmount" render={({ field }) => <FormItem><FormLabel>مبلغ الاستلام · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0" max="1000000" step="0.01" inputMode="decimal" data-testid="input-group-payout-amount" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="nextPaymentDate" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>موعد الدفعة القادمة</FormLabel><FormControl><Input {...field} type="date" min={`${form.watch('startsOn')}-01`} data-testid="input-group-next-payment-date" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="completedPayments" render={({ field }) => <FormItem><FormLabel>دفعات مكتملة</FormLabel><FormControl><Input {...field} type="number" min="0" max="600" step="1" inputMode="numeric" data-testid="input-group-completed-payments" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="totalPayments" render={({ field }) => <FormItem><FormLabel>إجمالي الدفعات</FormLabel><FormControl><Input {...field} type="number" min="1" max="600" step="1" inputMode="numeric" data-testid="input-group-total-payments" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="startsOn" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>شهر بداية الجمعية</FormLabel><FormControl><Input {...field} type="month" data-testid="input-group-start-month" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={form.control} name="memberNamesText" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>أسماء أعضاء الجمعية</FormLabel><FormControl><textarea {...field} rows={6} maxLength={8500} placeholder={'اكتبي اسماً في كل سطر\nمثال:\nنورة\nسارة'} data-testid="input-member-names" /></FormControl><span className="mj-textarea-help">حتى 100 اسم، بدون أسماء مستخدمين أو دعوات.</span><FormMessage /></FormItem>} />
            <div className="mj-form-hint mj-form-span-all">هذه البيانات تحفظ كملخص واحد خاص بحسابك في جدول mizan_jamiyyah.</div>
            {actionError && <p className="mj-dialog-error mj-form-span-all" role="alert" data-testid="status-dialog-error">{actionError}</p>}
            <div className="mj-form-span-all"><DialogActions onCancel={() => setDialogOpen(false)} pending={saveJamiyya.isPending} testId="button-save-group" label={jamiyya ? 'حفظ التعديلات' : 'إنشاء الجمعية'} /></div>
          </form>
        </Form>
      </section>
    </div>}
  </main>;
}

function JamiyyaHeader() {
  return <header className="mj-header"><Link href="/" className="mj-brand" data-testid="link-brand-home"><img src={`${import.meta.env.BASE_URL}mizan-logo.png`} alt="" /><span>ميزان</span></Link><nav aria-label="التنقل الرئيسي"><Link href="/" data-testid="link-jamiyya-home">الرئيسية</Link><Link href="/commitments" data-testid="link-jamiyya-commitments">التزاماتي</Link><Link href="/jamiyya" aria-current="page" data-testid="link-jamiyya-self">جمعياتي</Link></nav><Link href="/account" className="mj-account" data-testid="link-jamiyya-account">حسابي <ArrowLeft size={15} /></Link></header>;
}

function DialogActions({ onCancel, pending, testId, label }: { onCancel: () => void; pending: boolean; testId: string; label: string }) {
  return <div className="mj-dialog-actions"><Button type="button" variant="outline" onClick={onCancel} disabled={pending} data-testid={`${testId}-cancel`}>إلغاء</Button><Button type="submit" disabled={pending} data-testid={testId}>{pending ? 'جارٍ الحفظ…' : label}</Button></div>;
}
