import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Link } from 'wouter';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, CalendarDays, Check, ChevronLeft, CirclePlus, HandCoins,
  LockKeyhole, Plus, ShieldCheck, Users, X,
} from 'lucide-react';
import {
  getGetMizanJamiyyaDetailQueryKey,
  getGetMizanJamiyyaInvitationsQueryKey,
  getGetMizanJamiyyasQueryKey,
  useCreateMizanJamiyyaGroup,
  useCreateMizanJamiyyaMember,
  useGetMizanJamiyyaDetail,
  useGetMizanJamiyyaInvitations,
  useGetMizanJamiyyas,
  useInviteMizanJamiyyaMember,
  useRespondMizanJamiyyaInvitation,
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
  | { type: 'invite' }
  | { type: 'edit'; member: MizanJamiyyaMember }
  | null;

const currentMonth = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const firstOfMonth = (month: string) => `${month}-01`;
const nextMonth = (month: string) => {
  const date = new Date(`${month}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};
const formatMoney = (amount: number) => new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 2 }).format(amount);
const formatMonth = (month: string) => new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric' }).format(new Date(`${month.slice(0, 7)}-01T00:00:00`));
const errorText = (error: unknown) => error instanceof Error ? error.message : 'تعذر إكمال العملية. حاولي مرة أخرى.';
const monthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'اختاري شهراً صحيحاً');
const groupSchema = z.object({
  title: z.string().trim().min(2, 'اكتبي اسم الجمعية').max(80, 'اسم الجمعية طويل جداً'),
  monthlyContribution: z.coerce.number().positive('أدخلي مبلغاً أكبر من صفر').max(1_000_000, 'المبلغ أكبر من الحد المسموح'),
  startsOn: monthSchema,
});
const memberSchema = z.object({
  displayName: z.string().trim().min(1, 'اكتبي اسم العضو').max(80, 'الاسم طويل جداً'),
  payoutMonth: monthSchema,
});
const inviteSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,23}$/, 'استخدمي ٣ إلى ٢٤ حرفاً إنجليزياً أو رقماً أو الرموز . _ -'),
  payoutMonth: monthSchema,
});
const editSchema = memberSchema.extend({ role: z.enum(['organizer', 'member']) });
type GroupValues = z.infer<typeof groupSchema>;
type MemberValues = z.infer<typeof memberSchema>;
type InviteValues = z.infer<typeof inviteSchema>;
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
    defaultValues: { title: '', monthlyContribution: 0, startsOn: currentMonth() },
  });
  const memberForm = useForm<MemberValues>({
    resolver: zod4Resolver(memberSchema),
    defaultValues: { displayName: '', payoutMonth: currentMonth() },
  });
  const inviteForm = useForm<InviteValues>({
    resolver: zod4Resolver(inviteSchema),
    defaultValues: { username: '', payoutMonth: currentMonth() },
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
    queryClient.removeQueries({ queryKey: getGetMizanJamiyyaInvitationsQueryKey() });
    queryClient.removeQueries({ predicate: (query) => String(query.queryKey[0] ?? '').includes('/api/mizan/jamiyyas/') });
    setSelectedId('');
  }, [userId, queryClient]);

  const groupsQuery = useGetMizanJamiyyas({
    query: { enabled: canLoad, queryKey: [...getGetMizanJamiyyasQueryKey(), userKey] },
  });
  const invitationsQuery = useGetMizanJamiyyaInvitations({
    query: { enabled: canLoad, queryKey: [...getGetMizanJamiyyaInvitationsQueryKey(), userKey] },
  });
  const groups = groupsQuery.data ?? [];
  const selected = groups.find((group) => group.id === selectedId) ?? groups[0];
  const minimumMonth = selected?.startsOn.slice(0, 7) ?? currentMonth();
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
  const invalidateInvites = () => queryClient.invalidateQueries({ queryKey: getGetMizanJamiyyaInvitationsQueryKey() });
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
  const inviteMember = useInviteMizanJamiyyaMember();
  const respondInvite = useRespondMizanJamiyyaInvitation();
  const setPayment = useSetMizanJamiyyaPayment();
  const busy = createGroup.isPending || createMember.isPending || updateMember.isPending || inviteMember.isPending || respondInvite.isPending || setPayment.isPending;
  const incoming = (invitationsQuery.data?.incoming ?? []).filter((request) => request.status === 'pending');
  const outgoing = (invitationsQuery.data?.outgoing ?? []).filter((request) => request.status === 'pending');

  const openGroupDialog = () => {
    groupForm.reset({ title: '', monthlyContribution: 0, startsOn: currentMonth() });
    setActionError('');
    setDialog({ type: 'group' });
  };
  const openMemberDialog = () => {
    memberForm.reset({ displayName: '', payoutMonth: nextAvailablePayoutMonth() });
    setActionError('');
    setDialog({ type: 'member' });
  };
  const openInviteDialog = () => {
    inviteForm.reset({ username: '', payoutMonth: nextAvailablePayoutMonth() });
    setActionError('');
    setDialog({ type: 'invite' });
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
        },
      });
      await invalidateGroups();
      setSelectedId(created.id);
      groupForm.reset({ title: '', monthlyContribution: 0, startsOn: currentMonth() });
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

  const submitInvite = async (values: InviteValues) => {
    if (!selected || !selected.canManage) return;
    setActionError('');
    try {
      await inviteMember.mutateAsync({
        groupId: selected.id,
        data: { username: values.username.trim().toLowerCase(), payoutMonth: firstOfMonth(values.payoutMonth) },
      });
      await Promise.all([invalidateInvites(), invalidateDetail(selected.id), invalidateGroups()]);
      inviteForm.reset({ username: '', payoutMonth: nextAvailablePayoutMonth() });
      setDialog(null);
      onMutationSuccess('أُرسل طلب الانضمام. لن يُحتسب الشخص عضواً مرتبطاً قبل موافقته.');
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

  const respond = async (requestId: string, accept: boolean) => {
    try {
      const request = await respondInvite.mutateAsync({ requestId, data: { accept } });
      await Promise.all([invalidateInvites(), invalidateGroups(), invalidateDetail(request.groupId)]);
      onMutationSuccess(accept ? 'تم قبول الدعوة وإضافة الجمعية إلى قائمتك.' : 'تم رفض الدعوة.');
    } catch (error) { setActionError(errorText(error)); }
  };

  const activeMembers = useMemo(() => detail?.members.filter((member) => member.status === 'active') ?? [], [detail]);
  const expectedPayout = selected ? selected.monthlyContribution * activeMembers.length : 0;
  const pendingAny = busy;

  if (!canLoad) return <main className="mizan mj-page" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <JamiyyaHeader />
      <section className="mj-guest">
        <span className="mj-guest-mark"><LockKeyhole /></span>
        <span className="mizan-kicker">خصوصية وموافقة</span>
        <h1>الجمعيات للأشخاص الذين تعرفينهم</h1>
        <p>سجّلي الدخول لإدارة مجموعات الادخار، وتوزيع الأدوار، ومتابعة حالة المساهمات. لا تتم أي تحويلات مالية من ميزان.</p>
        <Link href="/account" onClick={() => onOpenAuth('login')} className="mj-primary" data-testid="link-jamiyya-login">تسجيل الدخول <ArrowLeft size={17} /></Link>
        <small>طلبات الانضمام لا تصبح عضوية مرتبطة إلا بعد موافقة صاحب الدعوة.</small>
      </section>
    </div>
  </main>;

  return <main className="mizan mj-page" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <JamiyyaHeader />
      <section className="mj-intro">
        <div><span className="mizan-kicker">ترتيب واضح، باتفاق الجميع</span><h1>جمعياتك</h1><p>خطّطي للأدوار والمساهمات مع أشخاص تعرفينهم، من دون تحويلات أو تذكيرات.</p></div>
        <button className="mj-primary" type="button" onClick={openGroupDialog} data-testid="button-create-jamiyya"><Plus size={18} /> جمعية جديدة</button>
      </section>

      {notice && <div className="mj-notice" role="status" data-testid="status-jamiyya-success"><Check size={17} />{notice}<button type="button" onClick={() => setNotice('')} aria-label="إغلاق" data-testid="button-dismiss-success"><X size={15} /></button></div>}
      {actionError && <div className="mj-error" role="alert" data-testid="status-jamiyya-action-error">{actionError}<button type="button" onClick={() => setActionError('')} aria-label="إغلاق" data-testid="button-dismiss-error"><X size={15} /></button></div>}

      <section className="mj-invites" aria-labelledby="mj-invites-title">
        <div className="mj-section-heading"><div><span className="mj-kicker">بموافقة صريحة</span><h2 id="mj-invites-title">طلبات الانضمام</h2></div><span className="mj-count" data-testid="text-invitation-count">{incoming.length + outgoing.length}</span></div>
        {invitationsQuery.isLoading ? <div className="mj-invite-skeleton"><i /><i /></div> : invitationsQuery.isError ? <div className="mj-inline-error" role="alert">تعذر تحميل الدعوات.<button type="button" onClick={() => void invitationsQuery.refetch()} data-testid="button-retry-invitations">إعادة المحاولة</button></div> : (incoming.length || outgoing.length) ? <div className="mj-invitation-list">
          {incoming.map((request) => <article className="mj-invitation" key={request.id} data-testid={`invitation-incoming-${request.id}`}>
            <div className="mj-invite-icon"><Users size={18} /></div><div className="mj-invite-copy"><strong>{request.groupTitle}</strong><span>دعوة من {request.inviterName} · {formatMoney(request.monthlyContribution)} د.ك شهرياً</span><small>لن تُربط عضويتك إلا بعد قبولك.</small></div>
            <div className="mj-invite-actions"><button type="button" onClick={() => void respond(request.id, true)} disabled={pendingAny} data-testid={`button-accept-invitation-${request.id}`}>قبول</button><button type="button" className="mj-subtle-action" onClick={() => void respond(request.id, false)} disabled={pendingAny} data-testid={`button-decline-invitation-${request.id}`}>رفض</button></div>
          </article>)}
          {outgoing.map((request) => <article className="mj-invitation" key={request.id} data-testid={`invitation-outgoing-${request.id}`}>
            <div className="mj-invite-icon pending"><CalendarDays size={18} /></div><div className="mj-invite-copy"><strong>{request.groupTitle}</strong><span>بانتظار موافقة {request.targetUsername}</span><small>دعوة معلّقة · لم يُضف كعضو بعد</small></div><span className="mj-status pending">بانتظار الرد</span>
          </article>)}
        </div> : <p className="mj-invite-empty" data-testid="status-no-invitations">لا توجد دعوات معلّقة حالياً.</p>}
      </section>

      {groupsQuery.isLoading ? <section className="mj-list-skeleton" role="status" aria-label="جارٍ تحميل الجمعيات" data-testid="status-jamiyya-loading"><i /><i /><i /></section> : groupsQuery.isError ? <section className="mj-state-card mj-state-error" role="alert" data-testid="status-jamiyya-error"><ShieldCheck /><h2>تعذر تحميل جمعياتك</h2><p>تحققي من اتصالك ثم أعيدي المحاولة.</p><button type="button" onClick={() => void groupsQuery.refetch()} data-testid="button-retry-groups">إعادة المحاولة</button></section> : groups.length === 0 ? <section className="mj-state-card mj-empty" data-testid="status-jamiyya-empty"><span className="mj-empty-icon"><HandCoins /></span><span className="mj-kicker">ابدئي بخطة مشتركة</span><h2>ما عندك جمعيات حتى الآن</h2><p>أنشئي مجموعة، ثم أضيفي أسماء الأعضاء أو أرسلي دعوات لحسابات يعرفونها.</p><button className="mj-primary" type="button" onClick={openGroupDialog} data-testid="button-create-first-jamiyya"><CirclePlus size={18} /> إنشاء أول جمعية</button></section> : <div className="mj-layout">
        <aside className="mj-groups" aria-label="قائمة الجمعيات">
          <div className="mj-section-heading"><div><span className="mj-kicker">مساحتك المشتركة</span><h2>المجموعات</h2></div><span className="mj-count">{groups.length}</span></div>
          <div className="mj-group-list">
            {groups.map((group: MizanJamiyyaGroup, index) => <button key={group.id} type="button" className={`mj-group-card${selected?.id === group.id ? ' selected' : ''}`} onClick={() => setSelectedId(group.id)} aria-pressed={selected?.id === group.id} data-testid={`button-select-group-${group.id}`}>
              <span className="mj-group-index">{String(index + 1).padStart(2, '0')}</span><span className="mj-group-main"><strong>{group.title}</strong><small><Users size={13} /> {group.memberCount} أعضاء نشطون</small></span><ChevronLeft size={17} />
              <span className="mj-group-footer">{formatMoney(group.monthlyContribution)} د.ك <span>مساهمة شهرية</span></span>
            </button>)}
          </div>
          <div className="mj-privacy-note"><LockKeyhole size={15} /><span>البيانات المعروضة تقتصر على الأسماء، الأدوار، والمساهمات المتفق عليها.</span></div>
        </aside>

        {selected && <section className="mj-detail" aria-labelledby="mj-group-title">
          {detailQuery.isLoading ? <div className="mj-detail-skeleton" role="status" aria-label="جارٍ تحميل تفاصيل الجمعية" data-testid="status-detail-loading"><i /><i /><i /><i /></div> : detailQuery.isError ? <div className="mj-state-card mj-state-error" role="alert" data-testid="status-detail-error"><h2>تعذر تحميل تفاصيل الجمعية</h2><p>قد يكون الاتصال مؤقتاً. أعيدي المحاولة.</p><button type="button" onClick={() => void detailQuery.refetch()} data-testid="button-retry-detail">إعادة المحاولة</button></div> : detail ? <>
            <div className="mj-detail-top">
              <div><span className="mj-kicker">{selected.canManage ? 'لديك صلاحية إدارة المجموعة' : 'عضوة في المجموعة'}</span><h2 id="mj-group-title">{selected.title}</h2><p>بدأت في {new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric' }).format(new Date(`${selected.startsOn.slice(0, 7)}-01T00:00:00`))} · المنسقة {selected.ownerName}</p></div>
          <label className="mj-month-label"><span>شهر المتابعة</span><input type="month" min={minimumMonth} value={activeMonth} onChange={(event) => setMonth(event.target.value || minimumMonth)} data-testid="input-cycle-month" /></label>
            </div>
            <div className="mj-metrics">
              <article className="mj-payout"><span>مبلغ الاستلام المتوقع</span><strong>{formatMoney(expectedPayout)} <small>د.ك</small></strong><p>{formatMoney(selected.monthlyContribution)} × {activeMembers.length} أعضاء نشطون</p></article>
              <article><span>تم تحصيله · {formatMonth(activeMonth)}</span><strong>{formatMoney(detail.collectedAmount)} <small>د.ك</small></strong><div className="mj-meter"><i style={{ width: `${Math.min(100, detail.collectedAmount / Math.max(detail.collectedAmount + detail.remainingAmount, 1) * 100)}%` }} /></div></article>
              <article><span>المتبقي للتحصيل</span><strong>{formatMoney(detail.remainingAmount)} <small>د.ك</small></strong><p>تسجيل الحالة للمتابعة فقط</p></article>
            </div>
            <div className="mj-disclosure" role="note"><ShieldCheck size={16} /><span>مبلغ الاستلام المتوقع يساوي المساهمة الشهرية مضروبة في عدد الأعضاء النشطين. الدعوات المعلّقة لا تدخل في الحساب حتى قبولها وربط الحساب.</span></div>

            <section className="mj-members" aria-labelledby="mj-members-title">
              <div className="mj-section-heading"><div><span className="mj-kicker">{activeMembers.length} أشخاص مرتبطون أو مسجلون</span><h3 id="mj-members-title">الأعضاء والدفعات</h3></div>{selected.canManage && <div className="mj-add-actions"><button type="button" onClick={openMemberDialog} data-testid="button-add-member"><Plus size={15} /> إضافة اسم</button><button type="button" className="outline" onClick={openInviteDialog} data-testid="button-invite-member"><Users size={15} /> دعوة حساب</button></div>}</div>
              <div className="mj-member-head"><span>العضو</span><span>دور الاستلام</span><span>مساهمة {formatMonth(activeMonth)}</span></div>
              {detail.members.length ? <div className="mj-member-list">{detail.members.map((member) => {
                const payment = detail.payments.find((item) => item.memberId === member.id);
                const notDue = payment?.status === 'not_due';
                const payoutDate = member.payoutMonth ? formatMonth(member.payoutMonth) : 'غير محدد';
                return <article className={`mj-member-row${member.status === 'invited' ? ' invited' : ''}`} key={member.id} data-testid={`row-member-${member.id}`}>
                   <div className="mj-member-identity"><span className="mj-avatar">{member.displayName.trim().slice(0, 1) || 'م'}</span><span><strong>{member.displayName}</strong><small>{member.status === 'invited' ? 'بانتظار الموافقة' : `${member.role === 'organizer' ? 'منسقة' : 'عضوة'} · ${member.linkedAccount ? 'حساب ميزان مرتبط' : 'اسم يدوي'}`}</small></span></div>
                  <span className="mj-payout-month"><span>{payoutDate}</span>{member.status === 'active' && <small>{formatMoney(member.payoutAmount)} د.ك للمستلم</small>}</span>
                   <div className="mj-payment-cell"><span className={`mj-status ${member.status === 'invited' || notDue ? 'pending' : payment?.status === 'paid' ? 'paid' : 'unpaid'}`} data-testid={`status-payment-${member.id}`}>{member.status === 'invited' ? 'بانتظار القبول' : notDue ? `تبدأ المشاركة ${formatMonth(member.joinedOn)}` : payment?.status === 'paid' ? 'مدفوعة' : 'غير مدفوعة'}</span><strong>{member.status === 'active' && !notDue ? <>{formatMoney(payment?.amount ?? 0)} <small>د.ك</small></> : '—'}</strong></div>
                  {selected.canManage && <div className="mj-row-actions">
                     {member.status === 'active' && !notDue && <button type="button" className={payment?.status === 'paid' ? 'undo' : ''} onClick={() => void changePayment(member.id, payment?.status !== 'paid')} disabled={pendingAny} data-testid={`button-payment-${member.id}`}>{payment?.status === 'paid' ? 'إعادة لغير مدفوعة' : 'تسجيل مدفوعة'}</button>}
                    <button type="button" className="mj-edit-member" onClick={() => openEditDialog(member)} data-testid={`button-edit-member-${member.id}`}>تعديل</button>
                  </div>}
                </article>;
              })}</div> : <div className="mj-member-empty"><Users /><strong>لم تتم إضافة أعضاء بعد</strong><span>أضيفي الأسماء أو أرسلي دعوة باسم مستخدم.</span></div>}
              <p className="mj-manager-note">تعديل الأدوار وشهر الاستلام وحالة المساهمة متاح للمنسقات فقط. لا تتم معالجة المدفوعات أو التحويلات داخل ميزان.</p>
            </section>
          </> : null}
        </section>}
      </div>}
      <footer className="mj-footer"><ShieldCheck size={15} /><span>ميزان مساحة للتخطيط المالي، وليس خدمة تحويل أموال.</span><Link href="/">العودة إلى الرئيسية <ChevronLeft size={14} /></Link></footer>
    </div>

    {dialog && <div className="mj-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setDialog(null); }}>
      <section className="mj-dialog" role="dialog" aria-modal="true" aria-labelledby="mj-dialog-title">
        <button type="button" className="mj-dialog-close" onClick={() => setDialog(null)} aria-label="إغلاق" disabled={busy} data-testid="button-close-jamiyya-dialog"><X size={18} /></button>
        {dialog.type === 'group' && <><span className="mj-kicker">مجموعة جديدة</span><h2 id="mj-dialog-title">إنشاء جمعية</h2><p>أنشئي المساحة أولاً، ثم أضيفي أسماء الأعضاء أو أرسلي دعواتهم.</p><Form {...groupForm}><form onSubmit={groupForm.handleSubmit(submitGroup)} className="mj-form">
          <FormField control={groupForm.control} name="title" render={({ field }) => <FormItem><FormLabel>اسم الجمعية</FormLabel><FormControl><Input {...field} maxLength={80} placeholder="مثال: جمعية العائلة" data-testid="input-group-title" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="monthlyContribution" render={({ field }) => <FormItem><FormLabel>المساهمة الشهرية · د.ك</FormLabel><FormControl><Input {...field} type="number" min="0.01" max="1000000" step="0.01" inputMode="decimal" data-testid="input-group-contribution" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={groupForm.control} name="startsOn" render={({ field }) => <FormItem><FormLabel>شهر البداية</FormLabel><FormControl><Input {...field} type="month" data-testid="input-group-start-month" /></FormControl><FormMessage /></FormItem>} />
           <p className="mj-form-hint">المبلغ المتوقع للاستلام سيُحسب من المساهمة الشهرية وعدد الأعضاء النشطين، ويُخصص شهر قبض واحد لكل عضو.</p><DialogActions onCancel={() => setDialog(null)} pending={createGroup.isPending} testId="button-save-group" label="إنشاء الجمعية" />
        </form></Form></>}
        {dialog.type === 'member' && selected && <><span className="mj-kicker">عضو غير مرتبط</span><h2 id="mj-dialog-title">إضافة اسم للمجموعة</h2><p>أضيفي شخصاً تعرفينه. لن يرتبط بحساب حتى ينضم بموافقته.</p><Form {...memberForm}><form onSubmit={memberForm.handleSubmit(submitMember)} className="mj-form">
          <FormField control={memberForm.control} name="displayName" render={({ field }) => <FormItem><FormLabel>اسم العرض</FormLabel><FormControl><Input {...field} maxLength={80} data-testid="input-member-name" /></FormControl><FormMessage /></FormItem>} />
           <FormField control={memberForm.control} name="payoutMonth" render={({ field }) => <FormItem><FormLabel>شهر الاستلام</FormLabel><FormControl><Input {...field} type="month" min={minimumMonth} data-testid="input-member-payout-month" /></FormControl><FormMessage /></FormItem>} />
          <DialogActions onCancel={() => setDialog(null)} pending={createMember.isPending} testId="button-save-member" label="إضافة العضو" />
        </form></Form></>}
        {dialog.type === 'invite' && selected && <><span className="mj-kicker">دعوة حساب ميزان</span><h2 id="mj-dialog-title">إرسال دعوة</h2><p>الدعوة باسم المستخدم فقط. لا تشاركي بريداً أو معلومات مالية أخرى.</p><Form {...inviteForm}><form onSubmit={inviteForm.handleSubmit(submitInvite)} className="mj-form">
          <FormField control={inviteForm.control} name="username" render={({ field }) => <FormItem><FormLabel>اسم المستخدم</FormLabel><FormControl><Input {...field} autoComplete="off" maxLength={24} data-testid="input-invite-username" /></FormControl><FormMessage /></FormItem>} />
           <FormField control={inviteForm.control} name="payoutMonth" render={({ field }) => <FormItem><FormLabel>شهر الاستلام</FormLabel><FormControl><Input {...field} type="month" min={minimumMonth} data-testid="input-invite-payout-month" /></FormControl><FormMessage /></FormItem>} />
           <p className="mj-form-hint">يبقى الطلب معلّقاً ولا يدخل الشخص في عدد الأعضاء أو مبلغ الاستلام حتى يقبل. يحجز شهر قبض واحد لهذا الطلب.</p><DialogActions onCancel={() => setDialog(null)} pending={inviteMember.isPending} testId="button-send-invitation" label="إرسال الدعوة" />
        </form></Form></>}
        {dialog.type === 'edit' && <><span className="mj-kicker">إدارة العضوية</span><h2 id="mj-dialog-title">تعديل بيانات العضو</h2><p>تغييرات الأدوار وشهر الاستلام مرئية لمنسقات المجموعة.</p><Form {...editForm}><form onSubmit={editForm.handleSubmit(submitEdit)} className="mj-form">
          <FormField control={editForm.control} name="displayName" render={({ field }) => <FormItem><FormLabel>اسم العرض</FormLabel><FormControl><Input {...field} maxLength={80} data-testid="input-edit-member-name" /></FormControl><FormMessage /></FormItem>} />
          <FormField control={editForm.control} name="role" render={({ field }) => <FormItem><FormLabel>الدور</FormLabel><FormControl><select {...field} data-testid="select-member-role"><option value="member">عضوة</option><option value="organizer">منسقة</option></select></FormControl><FormMessage /></FormItem>} />
           <FormField control={editForm.control} name="payoutMonth" render={({ field }) => <FormItem><FormLabel>شهر الاستلام</FormLabel><FormControl><Input {...field} type="month" min={minimumMonth} data-testid="input-edit-payout-month" /></FormControl><FormMessage /></FormItem>} />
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
