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
  getGetMizanJamiyyaDetailQueryKey,
  getGetMizanJamiyyasQueryKey,
  useCreateMizanJamiyyaGroup,
  useCreateMizanJamiyyaMember,
  useGetMizanJamiyyaDetail,
  useGetMizanJamiyyas,
  useSetMizanJamiyyaPayment,
  useUpdateMizanJamiyyaMember,
} from '@workspace/api-client-react';
import type { MizanJamiyyaGroup, MizanJamiyyaMember } from '@workspace/api-client-react';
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

type DialogState =
  | { type: 'group' }
  | { type: 'member' }
  | { type: 'edit'; member: MizanJamiyyaMember }
  | null;

const currentMonth = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const currentDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const firstOfMonth = (month: string) => `${month}-01`;
const nextMonth = (month: string) => {
  const date = new Date(`${month}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};
const formatMoney = (amount: number) => new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 2 }).format(amount);
const formatMonth = (month: string) => new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric' }).format(new Date(`${month.slice(0, 7)}-01T00:00:00`));
const formatDate = (date: string) => new Intl.DateTimeFormat('ar-KW', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00`));
const stageLabel = (stage: string) => stage === 'completed' ? 'مكتملة' : stage === 'paused' ? 'متوقفة' : 'مستمرة';
const errorText = (error: unknown) => error instanceof Error ? error.message : 'تعذر إكمال العملية. حاولي مرة أخرى.';
const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'اختاري شهراً صحيحاً');
const groupSchema = z.object({
  title: z.string().trim().min(2, 'اكتبي اسم الجمعية').max(80, 'اسم الجمعية طويل جداً'),
  monthlyContribution: z.coerce.number().positive('أدخلي مبلغاً أكبر من صفر').max(1_000_000, 'المبلغ أكبر من الحد المسموح'),
  startsOn: monthSchema,
  turnNumber: z.coerce.number().int().min(1, 'رقم الدور يبدأ من 1').max(600, 'رقم الدور أكبر من الحد المسموح'),
  stage: z.enum(['ongoing', 'completed', 'paused']),
  payoutAmount: z.coerce.number().min(0, 'لا يمكن أن يكون مبلغ الاستلام سالباً').max(1_000_000, 'المبلغ أكبر من الحد المسموح'),
  nextPaymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'اختاري موعداً صحيحاً'),
  completedPayments: z.coerce.number().int().min(0, 'لا يمكن أن يكون عدد الدفعات سالباً').max(600, 'العدد أكبر من الحد المسموح'),
  totalPayments: z.coerce.number().int().min(1, 'إجمالي الدفعات يجب أن يكون واحداً على الأقل').max(600, 'العدد أكبر من الحد المسموح'),
}).refine((values) => values.completedPayments <= values.totalPayments, {
  path: ['completedPayments'],
  message: 'الدفعات المكتملة لا تتجاوز إجمالي الدفعات',
}).refine((values) => values.turnNumber <= values.totalPayments, {
  path: ['turnNumber'],
  message: 'رقم الدور لا يتجاوز إجمالي الدفعات',
}).refine((values) => values.nextPaymentDate >= firstOfMonth(values.startsOn), {
  path: ['nextPaymentDate'],
  message: 'موعد الدفعة لا يسبق بداية الجمعية',
});
const memberSchema = z.object({
  displayName: z.string().trim().min(1, 'اكتبي اسم العضو').max(80, 'الاسم طويل جداً'),
  payoutMonth: monthSchema,
});
const editSchema = memberSchema.extend({ role: z.enum(['organizer', 'member']) });
type GroupValues = z.infer<typeof groupSchema>;
type MemberValues = z.infer<typeof memberSchema>;
type EditValues = z.infer<typeof editSchema>;

export function MizanJamiyyaPage({ mode, userId, onOpenAuth }: Props) {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(currentMonth);
  const [selectedId, setSelectedId] = useState('');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const groupForm = useForm<GroupValues>({
    resolver: zod4Resolver(groupSchema),
    defaultValues: {
      title: '',
      monthlyContribution: 0,
      startsOn: currentMonth(),
      turnNumber: 1,
      stage: 'ongoing',
      payoutAmount: 0,
      nextPaymentDate: currentDate(),
      completedPayments: 0,
      totalPayments: 10,
    },
  });
  const memberForm = useForm<MemberValues>({
    resolver: zod4Resolver(memberSchema),
    defaultValues: { displayName: '', payoutMonth: currentMonth() },
  });
  const editForm = useForm<EditValues>({
    resolver: zod4Resolver(editSchema),
    defaultValues: { displayName: '', role: 'member', payoutMonth: currentMonth() },
  });
  const canLoad = mode === 'authenticated' && Boolean(userId);
  const userKey = userId ?? 'guest';
  const previousUserId = useRef(userId);

  useEffect(() => {
    if (previousUserId.current === userId) return;
    previousUserId.current = userId;
    queryClient.removeQueries({ queryKey: getGetMizanJamiyyasQueryKey() });
    queryClient.removeQueries({ predicate: (query) => String(query.queryKey[0] ?? '').includes('/api/mizan/jamiyyas/') });
    setSelectedId('');
  }, [userId, queryClient]);

  const groupsQuery = useGetMizanJamiyyas({
    query: { enabled: canLoad, queryKey: [...getGetMizanJamiyyasQueryKey(), userKey] },
  });
  const groups = groupsQuery.data ?? [];
  const selected = groups.find((group) => group.id === selectedId) ?? groups[0];
  const minimumMonth = selected?.startsOn.slice(0, 7) ?? currentMonth();
  const memberMinimumMonth = minimumMonth > currentMonth() ? minimumMonth : currentMonth();
  const activeMonth = month < minimumMonth ? minimumMonth : month;
  useEffect(() => {
    if (selected && month < minimumMonth) setMonth(minimumMonth);
  }, [selected?.id, minimumMonth, month]);
  const detailKey = selected
    ? [...getGetMizanJamiyyaDetailQueryKey(selected.id, firstOfMonth(activeMonth)), userKey]
    : [...getGetMizanJamiyyaDetailQueryKey('', firstOfMonth(activeMonth)), userKey];
  const detailQuery = useGetMizanJamiyyaDetail(
    selected?.id ?? '',
    firstOfMonth(activeMonth),
    { query: { enabled: canLoad && Boolean(selected), queryKey: detailKey } },
  );
  const detail = detailQuery.data;
  const nextAvailablePayoutMonth = () => {
    const occupied = new Set(
      (detail?.members ?? [])
        .map((member) => member.payoutMonth?.slice(0, 7))
        .filter((value): value is string => Boolean(value)),
    );
    let candidate = minimumMonth > currentMonth() ? minimumMonth : currentMonth();
    for (let attempts = 0; attempts < 120 && occupied.has(candidate); attempts += 1) {
      candidate = nextMonth(candidate);
    }
    return candidate;
  };

  const invalidateGroups = () => queryClient.invalidateQueries({ queryKey: getGetMizanJamiyyasQueryKey() });
  const invalidateDetail = (groupId: string) => queryClient.invalidateQueries({
    predicate: (query) => query.queryKey.includes(groupId) && String(query.queryKey[0] ?? '').includes('/api/mizan/jamiyyas/'),
  });
  const onMutationSuccess = (message: string) => {
    setNotice(message);
    setActionError('');
    window.setTimeout(() => setNotice(''), 4200);
  };
  const createGroup = useCreateMizanJamiyyaGroup();
  const createMember = useCreateMizanJamiyyaMember();
  const updateMember = useUpdateMizanJamiyyaMember();
  const setPayment = useSetMizanJamiyyaPayment();
  const busy = createGroup.isPending || createMember.isPending || updateMember.isPending || setPayment.isPending;

  const openGroupDialog = () => {
    groupForm.reset({
      title: '',
      monthlyContribution: 0,
      startsOn: currentMonth(),
      turnNumber: 1,
      stage: 'ongoing',
      payoutAmount: 0,
      nextPaymentDate: currentDate(),
      completedPayments: 0,
      totalPayments: 10,
    });
    setActionError('');
    setDialog({ type: 'group' });
  };
  const openMemberDialog = () => {
    memberForm.reset({ displayName: '', payoutMonth: nextAvailablePayoutMonth() });
    setActionError('');
    setDialog({ type: 'member' });
  };
  const openEditDialog = (member: MizanJamiyyaMember) => {
    editForm.reset({
      displayName: member.displayName,
      role: member.role,
      payoutMonth: (member.payoutMonth ?? firstOfMonth(activeMonth)).slice(0, 7),
    });
    setActionError('');
    setDialog({ type: 'edit', member });
  };

  const submitGroup = async (values: GroupValues) => {
    if (!canLoad) return;
    setActionError('');
    try {
      const created = await createGroup.mutateAsync({
        data: {
          title: values.title.trim(),
          monthlyContribution: values.monthlyContribution,
          startsOn: firstOfMonth(values.startsOn),
          turnNumber: values.turnNumber,
          stage: values.stage,
          payoutAmount: values.payoutAmount,
          nextPaymentDate: values.nextPaymentDate,
          completedPayments: values.completedPayments,
          totalPayments: values.totalPayments,
        },
      });
      await invalidateGroups();
      setSelectedId(created.id);
      groupForm.reset({
        title: '',
        monthlyContribution: 0,
        startsOn: currentMonth(),
        turnNumber: 1,
        stage: 'ongoing',
        payoutAmount: 0,
        nextPaymentDate: currentDate(),
        completedPayments: 0,
        totalPayments: 10,
      });
      setDialog(null);
      onMutationSuccess('تم إنشاء الجمعية. يمكنك الآن إضافة الأعضاء.');
    } catch (error) { setActionError(errorText(error)); }
  };

  const submitMember = async (values: MemberValues) => {
    if (!selected || !selected.canManage) return;
    setActionError('');
    try {
      await createMember.mutateAsync({
        groupId: selected.id,
        data: { displayName: values.displayName.trim(), payoutMonth: firstOfMonth(values.payoutMonth) },
      });
      await Promise.all([invalidateGroups(), invalidateDetail(selected.id)]);
      memberForm.reset({ displayName: '', payoutMonth: nextAvailablePayoutMonth() });
      setDialog(null);
      onMutationSuccess('تمت إضافة العضو.');
    } catch (error) { setActionError(errorText(error)); }
  };

  const submitEdit = async (values: EditValues) => {
    if (!selected || !selected.canManage || dialog?.type !== 'edit') return;
    setActionError('');
    try {
      await updateMember.mutateAsync({
        groupId: selected.id,
        memberId: dialog.member.id,
        data: {
          displayName: values.displayName.trim(),
          role: values.role,
          payoutMonth: firstOfMonth(values.payoutMonth),
        },
      });
      await Promise.all([invalidateGroups(), invalidateDetail(selected.id)]);
       editForm.reset({ displayName: '', role: 'member', payoutMonth: activeMonth });
      setDialog(null);
      onMutationSuccess('تم تحديث بيانات العضو.');
    } catch (error) { setActionError(errorText(error)); }
  };

  const changePayment = async (memberId: string, paid: boolean) => {
    if (!selected?.canManage || !detail) return;
    setActionError('');
    try {
      await setPayment.mutateAsync({
        groupId: selected.id,
        memberId,
        data: { cycleMonth: firstOfMonth(activeMonth), paid },
      });
      await Promise.all([invalidateDetail(selected.id), invalidateGroups()]);
      onMutationSuccess(paid ? 'تم تحديث الحالة إلى مدفوع.' : 'تم تحديث الحالة إلى غير مدفوع.');
    } catch (error) { setActionError(errorText(error)); }
  };

  const members = detail?.members ?? [];
  const expectedPayout = selected?.payoutAmount ?? 0;
  const pendingAny = busy;

  if (!canLoad) return <main className="mizan mj-page" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <JamiyyaHeader />
      <section className="mj-guest">
        <span className="mj-guest-mark"><LockKeyhole /></span>
        <span className="mizan-kicker">بياناتك خاصة</span>
        <h1>رتّبي جمعيتك بسهولة</h1>
        <p>سجّلي الدخول لإضافة الأسماء وترتيب أشهر القبض ومتابعة الدفعات. الأسماء لا ترتبط بحسابات أخرى.</p>
        <Link href="/account" onClick={() => onOpenAuth('login')} className="mj-primary" data-testid="link-jamiyya-login">تسجيل الدخول <ArrowLeft size={17} /></Link>
        <small>لا تتم تحويلات مالية داخل ميزان.</small>
      </section>
    </div>
  </main>;

  return <main className="mizan mj-page" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <JamiyyaHeader />
      <section className="mj-intro">
         <div><span className="mizan-kicker">إدخال بسيط بالأسماء</span><h1>جمعياتك</h1><p>أضيفي أسماء الأعضاء وحددي مبلغ الاشتراك وشهر القبض، ثم تابعي حالة الدفع.</p></div>
        <button className="mj-primary" type="button" onClick={openGroupDialog} data-testid="button-create-jamiyya"><Plus size={18} /> جمعية جديدة</button>
      </section>

      {notice && <div className="mj-notice" role="status" data-testid="status-jamiyya-success"><Check size={17} />{notice}<button type="button" onClick={() => setNotice('')} aria-label="إغلاق" data-testid="button-dismiss-success"><X size={15} /></button></div>}
      {actionError && <div className="mj-error" role="alert" data-testid="status-jamiyya-action-error">{actionError}<button type="button" onClick={() => setActionError('')} aria-label="إغلاق" data-testid="button-dismiss-error"><X size={15} /></button></div>}

      {groupsQuery.isLoading ? <section className="mj-list-skeleton" role="status" aria-label="جارٍ تحميل الجمعيات" data-testid="status-jamiyya-loading"><i /><i /><i /></section> : groupsQuery.isError ? <section className="mj-state-card mj-state-error" role="alert" data-testid="status-jamiyya-error"><ShieldCheck /><h2>تعذر تحميل جمعياتك</h2><p>تحققي من اتصالك ثم أعيدي المحاولة.</p><button type="button" onClick={() => void groupsQuery.refetch()} data-testid="button-retry-groups">إعادة المحاولة</button></section> : groups.length === 0 ? <section className="mj-state-card mj-empty" data-testid="status-jamiyya-empty"><span className="mj-empty-icon"><HandCoins /></span><span className="mj-kicker">ابدئي بخطوة بسيطة</span><h2>ما عندك جمعيات حتى الآن</h2><p>أنشئي جمعية ثم أضيفي أسماء الأعضاء وحددي أشهر القبض.</p><button className="mj-primary" type="button" onClick={openGroupDialog} data-testid="button-create-first-jamiyya"><CirclePlus size={18} /> إنشاء أول جمعية</button></section> : <div className="mj-layout">
        <aside className="mj-groups" aria-label="قائمة الجمعيات">
          <div className="mj-section-heading"><div><span className="mj-kicker">سجلاتك الخاصة</span><h2>الجمعيات</h2></div><span className="mj-count">{groups.length}</span></div>
          <div className="mj-group-list">
            {groups.map((group: MizanJamiyyaGroup, index) => <button key={group.id} type="button" className={`mj-group-card${selected?.id === group.id ? ' selected' : ''}`} onClick={() => setSelectedId(group.id)} aria-pressed={selected?.id === group.id} data-testid={`button-select-group-${group.id}`}>
               <span className="mj-group-index">{String(index + 1).padStart(2, '0')}</span><span className="mj-group-main"><strong>{group.title}</strong><small><Users size={13} /> {group.memberCount} أعضاء</small></span><ChevronLeft size={17} />
               <span className="mj-group-footer">{formatMoney(group.monthlyContribution)} د.ك <span>مساهمة · {stageLabel(group.stage)}</span></span>
            </button>)}
          </div>
          <div className="mj-privacy-note"><LockKeyhole size={15} /><span>البيانات المعروضة تقتصر على الأسماء، الأدوار، والمساهمات المتفق عليها.</span></div>
        </aside>

        {selected && <section className="mj-detail" aria-labelledby="mj-group-title">
          {detailQuery.isLoading ? <div className="mj-detail-skeleton" role="status" aria-label="جارٍ تحميل تفاصيل الجمعية" data-testid="status-detail-loading"><i /><i /><i /><i /></div> : detailQuery.isError ? <div className="mj-state-card mj-state-error" role="alert" data-testid="status-detail-error"><h2>تعذر تحميل تفاصيل الجمعية</h2><p>قد يكون الاتصال مؤقتاً. أعيدي المحاولة.</p><button type="button" onClick={() => void detailQuery.refetch()} data-testid="button-retry-detail">إعادة المحاولة</button></div> : detail ? <>
            <div className="mj-detail-top">
              <div><span className="mj-kicker">جمعيتك الخاصة</span><h2 id="mj-group-title">{selected.title}</h2><p>بدأت في {new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric' }).format(new Date(`${selected.startsOn.slice(0, 7)}-01T00:00:00`))} · المنسقة {selected.ownerName}</p></div>
          <label className="mj-month-label"><span>شهر المتابعة</span><input type="month" min={minimumMonth} value={activeMonth} onChange={(event) => setMonth(event.target.value || minimumMonth)} data-testid="input-cycle-month" /></label>
            </div>
            <div className="mj-metrics">
              <article className="mj-payout"><span>مبلغ الاستلام المسجل · دورك {selected.turnNumber}</span><strong>{formatMoney(expectedPayout)} <small>د.ك</small></strong><p>{formatMoney(selected.monthlyContribution)} مساهمة شهرية</p></article>
              <article><span>تم تحصيله · {formatMonth(activeMonth)}</span><strong>{formatMoney(detail.collectedAmount)} <small>د.ك</small></strong><div className="mj-meter"><i style={{ width: `${Math.min(100, detail.collectedAmount / Math.max(detail.collectedAmount + detail.remainingAmount, 1) * 100)}%` }} /></div></article>
              <article><span>المتبقي للتحصيل</span><strong>{formatMoney(detail.remainingAmount)} <small>د.ك</small></strong><p>تسجيل الحالة للمتابعة فقط</p></article>
            </div>
            <div className="mj-group-summary" aria-label="ملخص الجمعية">
              <article><span>المرحلة</span><strong>{stageLabel(selected.stage)}</strong></article>
              <article><span>موعد الدفعة القادمة</span><strong>{formatDate(selected.nextPaymentDate)}</strong></article>
              <article><span>الدفعات المكتملة</span><strong>{selected.completedPayments} من {selected.totalPayments}</strong></article>
            </div>
            <div className="mj-disclosure" role="note"><ShieldCheck size={16} /><span>الأرقام الملخصة أعلاه تُحفظ كما أدخلتيها. أما حالات دفع الأعضاء فتُتابع لكل شهر من الجدول. لا ترتبط الأسماء بحسابات ميزان ولا تنفذ الصفحة تحويلات.</span></div>

            <section className="mj-members" aria-labelledby="mj-members-title">
              <div className="mj-section-heading"><div><span className="mj-kicker">{members.length} أعضاء</span><h3 id="mj-members-title">الأعضاء والدفعات</h3></div>{selected.canManage && <div className="mj-add-actions"><button type="button" onClick={openMemberDialog} data-testid="button-add-member"><Plus size={15} /> إضافة عضو</button></div>}</div>
              <div className="mj-member-head"><span>العضو</span><span>دور الاستلام</span><span>مساهمة {formatMonth(activeMonth)}</span></div>
              {detail.members.length ? <div className="mj-member-list">{detail.members.map((member) => {
                const payment = detail.payments.find((item) => item.memberId === member.id);
                const notDue = payment?.status === 'not_due';
                const payoutDate = member.payoutMonth ? formatMonth(member.payoutMonth) : 'غير محدد';
                return <article className="mj-member-row" key={member.id} data-testid={`row-member-${member.id}`}>
                   <div className="mj-member-identity"><span className="mj-avatar">{member.displayName.trim().slice(0, 1) || 'م'}</span><span><strong>{member.displayName}</strong><small>{member.role === 'organizer' ? 'منسقة' : 'عضوة'}</small></span></div>
                  <span className="mj-payout-month"><span>{payoutDate}</span><small>{formatMoney(member.payoutAmount)} د.ك للمستلم</small></span>
                   <div className="mj-payment-cell"><span className={`mj-status ${notDue ? 'pending' : payment?.status === 'paid' ? 'paid' : 'unpaid'}`} data-testid={`status-payment-${member.id}`}>{notDue ? `تبدأ المشاركة ${formatMonth(member.joinedOn)}` : payment?.status === 'paid' ? 'مدفوعة' : 'غير مدفوعة'}</span><strong>{!notDue ? <>{formatMoney(payment?.amount ?? 0)} <small>د.ك</small></> : '—'}</strong></div>
                  {selected.canManage && <div className="mj-row-actions">
                     {!notDue && <button type="button" className={payment?.status === 'paid' ? 'undo' : ''} onClick={() => void changePayment(member.id, payment?.status !== 'paid')} disabled={pendingAny} data-testid={`button-payment-${member.id}`}>{payment?.status === 'paid' ? 'إعادة لغير مدفوعة' : 'تسجيل مدفوعة'}</button>}
                    <button type="button" className="mj-edit-member" onClick={() => openEditDialog(member)} data-testid={`button-edit-member-${member.id}`}>تعديل</button>
                  </div>}
                </article>;
              })}</div> : <div className="mj-member-empty"><Users /><strong>لم تتم إضافة أعضاء بعد</strong><span>أضيفي الاسم وشهر القبض لكل عضو.</span></div>}
              <p className="mj-manager-note">إدارة البيانات متاحة لصاحبة الجمعية فقط. الأدوار للتنظيم داخل القائمة، ولا تمنح دخولاً لحساب آخر.</p>
            </section>
          </> : null}
        </section>}
      </div>}
      <footer className="mj-footer"><ShieldCheck size={15} /><span>ميزان مساحة للتخطيط المالي، وليس خدمة تحويل أموال.</span><Link href="/">العودة إلى الرئيسية <ChevronLeft size={14} /></Link></footer>
    </div>

    {dialog && <div className="mj-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setDialog(null); }}>
      <section className={`mj-dialog${dialog.type === 'group' ? ' mj-dialog-group' : ''}`} role="dialog" aria-modal="true" aria-labelledby="mj-dialog-title">
        <button type="button" className="mj-dialog-close" onClick={() => setDialog(null)} aria-label="إغلاق" disabled={busy} data-testid="button-close-jamiyya-dialog"><X size={18} /></button>
        {dialog.type === 'group' && <><span className="mj-kicker">مجموعة جديدة</span><h2 id="mj-dialog-title">إنشاء جمعية</h2><p>أدخلي الأرقام الأساسية لمتابعة دورك ومساهماتك.</p><Form {...groupForm}><form onSubmit={groupForm.handleSubmit(submitGroup)} className="mj-form mj-form-grid">
          <FormField control={groupForm.control} name="title" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>اسم الجمعية</FormLabel><FormControl><Input {...field} maxLength={80} placeholder="مثال: جمعية العائلة" data-testid="input-group-title" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="turnNumber" render={({ field }) => <FormItem><FormLabel>رقم دورك</FormLabel><FormControl><Input {...field} type="number" min="1" max="600" step="1" inputMode="numeric" data-testid="input-group-turn-number" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="stage" render={({ field }) => <FormItem><FormLabel>المرحلة</FormLabel><FormControl><select {...field} data-testid="select-group-stage"><option value="ongoing">مستمرة</option><option value="completed">مكتملة</option><option value="paused">متوقفة</option></select></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="monthlyContribution" render={({ field }) => <FormItem><FormLabel>المساهمة الشهرية · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" max="1000000" step="0.01" inputMode="decimal" data-testid="input-group-contribution" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="payoutAmount" render={({ field }) => <FormItem><FormLabel>مبلغ الاستلام · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0" max="1000000" step="0.01" inputMode="decimal" data-testid="input-group-payout-amount" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="nextPaymentDate" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>موعد الدفعة القادمة</FormLabel><FormControl><Input {...field} type="date" min={`${groupForm.watch('startsOn')}-01`} data-testid="input-group-next-payment-date" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="completedPayments" render={({ field }) => <FormItem><FormLabel>دفعات مكتملة</FormLabel><FormControl><Input {...field} type="number" min="0" max="600" step="1" inputMode="numeric" data-testid="input-group-completed-payments" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="totalPayments" render={({ field }) => <FormItem><FormLabel>إجمالي الدفعات</FormLabel><FormControl><Input {...field} type="number" min="1" max="600" step="1" inputMode="numeric" data-testid="input-group-total-payments" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="startsOn" render={({ field }) => <FormItem className="mj-form-span-all"><FormLabel>شهر بداية الجمعية</FormLabel><FormControl><Input {...field} type="month" data-testid="input-group-start-month" /></FormControl><FormMessage /></FormItem>} />
           <p className="mj-form-hint mj-form-span-all">يُستخدم رقم دورك لترتيب شهر قبضك. يمكنك متابعة حالة كل دفعة لكل عضو بعد إنشاء الجمعية.</p><div className="mj-form-span-all"><DialogActions onCancel={() => setDialog(null)} pending={createGroup.isPending} testId="button-save-group" label="إنشاء الجمعية" /></div>
        </form></Form></>}
         {dialog.type === 'member' && selected && <><span className="mj-kicker">بيانات العضو</span><h2 id="mj-dialog-title">إضافة عضو</h2><p>اكتبي الاسم وحددي شهر استلامه. لا حاجة لاسم مستخدم.</p><Form {...memberForm}><form onSubmit={memberForm.handleSubmit(submitMember)} className="mj-form">
           <FormField control={memberForm.control} name="displayName" render={({ field }) => <FormItem><FormLabel>اسم العضو</FormLabel><FormControl><Input {...field} maxLength={80} placeholder="اكتبي الاسم" data-testid="input-member-name" /></FormControl><FormMessage /></FormItem>} />
            <FormField control={memberForm.control} name="payoutMonth" render={({ field }) => <FormItem><FormLabel>شهر القبض</FormLabel><FormControl><Input {...field} type="month" min={memberMinimumMonth} data-testid="input-member-payout-month" /></FormControl><FormMessage /></FormItem>} />
          <DialogActions onCancel={() => setDialog(null)} pending={createMember.isPending} testId="button-save-member" label="إضافة العضو" />
        </form></Form></>}
         {dialog.type === 'edit' && <><span className="mj-kicker">تعديل البيانات</span><h2 id="mj-dialog-title">تعديل العضو</h2><p>الدور يوضح ترتيب المسؤوليات داخل الجمعية فقط.</p><Form {...editForm}><form onSubmit={editForm.handleSubmit(submitEdit)} className="mj-form">
          <FormField control={editForm.control} name="displayName" render={({ field }) => <FormItem><FormLabel>اسم العرض</FormLabel><FormControl><Input {...field} maxLength={80} data-testid="input-edit-member-name" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={editForm.control} name="role" render={({ field }) => <FormItem><FormLabel>الدور</FormLabel><FormControl><select {...field} data-testid="select-member-role"><option value="member">عضوة</option><option value="organizer">منسقة</option></select></FormControl><FormMessage /></FormItem>} />
            <FormField control={editForm.control} name="payoutMonth" render={({ field }) => <FormItem><FormLabel>شهر القبض</FormLabel><FormControl><Input {...field} type="month" min={dialog.type === 'edit' ? dialog.member.joinedOn.slice(0, 7) : minimumMonth} data-testid="input-edit-payout-month" /></FormControl><FormMessage /></FormItem>} />
          <DialogActions onCancel={() => setDialog(null)} pending={updateMember.isPending} testId="button-save-member-edit" label="حفظ التعديلات" />
        </form></Form></>}
        {actionError && <p className="mj-dialog-error" role="alert" data-testid="status-dialog-error">{actionError}</p>}
      </section>
    </div>}
  </main>;
}

function JamiyyaHeader() {
  return <header className="mj-header"><Link href="/" className="mj-brand" data-testid="link-brand-home"><img src={`${import.meta.env.BASE_URL}mizan-logo.png`} alt="" /><span>ميزان</span></Link><nav aria-label="التنقل الرئيسي"><Link href="/" data-testid="link-jamiyya-home">الرئيسية</Link><Link href="/commitments" data-testid="link-jamiyya-commitments">التزاماتي</Link><Link href="/jamiyya" aria-current="page" data-testid="link-jamiyya-self">جمعياتي</Link></nav><Link href="/account" className="mj-account" data-testid="link-jamiyya-account">حسابي <ArrowLeft size={15} /></Link></header>;
}

function DialogActions({ onCancel, pending, testId, label }: { onCancel: () => void; pending: boolean; testId: string; label: string }) {
  return <div className="mj-dialog-actions"><button type="button" onClick={onCancel} disabled={pending} data-testid={`${testId}-cancel`}>إلغاء</button><button type="submit" disabled={pending} data-testid={testId}>{pending ? 'جارٍ الحفظ…' : label}</button></div>;
}
