import { useMemo, useState } from 'react';

type DetailKind = 'commitments' | 'expenses';
type Entry = { id: string; name: string; amount: number; commitmentId?: string };

const commitments: Entry[] = [
  { id: 'rent', name: 'إيجار السكن', amount: 150 },
  { id: 'jamiyya', name: 'جمعية الأصدقاء', amount: 50 },
  { id: 'phone', name: 'قسط الجوال', amount: 18 },
  { id: 'netflix', name: 'Netflix', amount: 3.6 },
  { id: 'gym', name: 'اشتراك النادي', amount: 23.4 },
];
const recordedExpenses: Entry[] = [
  { id: 'netflix-payment', name: 'Netflix', amount: 3.6, commitmentId: 'netflix' },
  { id: 'phone-payment', name: 'قسط الجوال', amount: 18, commitmentId: 'phone' },
  { id: 'groceries', name: 'مشتريات المنزل', amount: 92 },
  { id: 'transport', name: 'المواصلات', amount: 28.4 },
  { id: 'dining', name: 'المطاعم', amount: 38 },
];
const paymentData = [
  { id: 'phone', name: 'قسط الجوال', amount: 18, date: '2026-12-12', icon: 'phone' },
  { id: 'internet', name: 'فاتورة الإنترنت', amount: 12.5, date: '2026-12-14', icon: 'internet' },
  { id: 'netflix', name: 'Netflix', amount: 3.6, date: '2026-12-17', icon: 'play' },
  { id: 'jamiyya', name: 'جمعية الأصدقاء', amount: 50, date: '2026-12-22', icon: 'people' },
];
const formatKwd = (amount: number) =>
  new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 2 }).format(amount);

function BrandMark({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M16 4v21M9 26h14M11 8h10M16 5l-2 3h4l-2-3Z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
    <path d="m9 9-5 8h10L9 9Zm14 0-5 8h10l-5-8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
    <path d="M4 17c.5 2.5 2.3 3.8 5 3.8s4.5-1.3 5-3.8m4 0c.5 2.5 2.3 3.8 5 3.8s4.5-1.3 5-3.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
  </svg>;
}

function PaymentIcon({ name }: { name: string }) {
  if (name === 'phone') return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10 6h4m-3 12h2"/></svg>;
  if (name === 'internet') return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 9a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0m-9 3a4 4 0 0 1 6 0m-3 4h.01"/></svg>;
  if (name === 'play') return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="m10 9 5 3-5 3V9Z"/></svg>;
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.3-3 2.1-4.5 5.5-4.5M16 8v8m-3-2 3 2 3-2"/></svg>;
}

export function MizanHome() {
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [purchaseAmount, setPurchaseAmount] = useState('');
  const [decision, setDecision] = useState<'yes' | 'no' | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<DetailKind | null>(null);
  const commitmentsTotal = useMemo(() => commitments.reduce((sum, item) => sum + item.amount, 0), []);
  const expenseDetails = useMemo(() => {
    const sources = new Set<string>();
    return recordedExpenses.filter((item) => {
      const source = item.commitmentId ?? item.id;
      if (sources.has(source)) return false;
      sources.add(source);
      return true;
    });
  }, []);
  const expensesTotal = useMemo(() => expenseDetails.reduce((sum, item) => sum + item.amount, 0), [expenseDetails]);
  const previousMonthExpenses = 210;
  const monthlySaving = previousMonthExpenses - expensesTotal;
  const monthlySavingPercent = Math.round((monthlySaving / previousMonthExpenses) * 100);
  const payments = useMemo(() => paymentData.map((payment) => {
    const reference = new Date('2026-12-14T00:00:00');
    const daysRemaining = Math.round((new Date(`${payment.date}T00:00:00`).getTime() - reference.getTime()) / 86_400_000);
    return { ...payment, daysRemaining,
      status: daysRemaining < 0 ? 'متأخرة' : daysRemaining === 0 ? 'مستحقة اليوم' : 'قادمة',
      remaining: daysRemaining < 0 ? `متأخرة منذ ${Math.abs(daysRemaining)} يوم` : daysRemaining === 0 ? 'اليوم' : `متبقي ${daysRemaining} أيام`,
    };
  }).sort((a, b) => a.date.localeCompare(b.date)), []);
  const dateLabel = (date: string) => new Intl.DateTimeFormat('ar-KW', { day: 'numeric', month: 'long' }).format(new Date(`${date}T00:00:00`));

  return <main className="mizan" dir="rtl" lang="ar">
    <div className="mizan-shell">
      <div className="mizan-topbar">
        <header className="mizan-header">
          <div className="mizan-brand"><BrandMark className="mizan-mark"/><span>ميزان</span></div>
          <div className="mizan-tools" aria-label="أدوات الحساب">
            <div className="mizan-iconbtn" aria-label="الإشعارات — معاينة فقط">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg><i className="mizan-dot"/>
            </div>
            <div className="mizan-iconbtn" aria-label="الملف الشخصي — معاينة فقط">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c.7-3.2 2.9-5 6.5-5s5.8 1.8 6.5 5"/></svg>
            </div>
          </div>
        </header>
        <nav className="mizan-nav-capsule" aria-label="التنقل الرئيسي">
          <a href="#greeting-title" aria-current="page">الرئيسية</a>
          <a href="#mizan-overview-title">التزاماتي</a>
          <a href="#mizan-upcoming-title">الدفعات</a>
        </nav>
      </div>
      <section className="mizan-greeting" aria-labelledby="greeting-title">
        <h1 id="greeting-title">أهلاً سارة</h1>
        <p>يومك جميل، وهذه صورة أموالك لهذا الشهر.</p>
      </section>
      <section className="mizan-balance" aria-label="المتبقي هذا الشهر">
        <span className="mizan-period">ديسمبر ٢٠٢٦</span>
        <div className="mizan-eyebrow">المتبقي هذا الشهر</div>
        <div className="mizan-amount" data-testid="text-remaining-balance">٤٢٨<small>د.ك</small></div>
        <div className="mizan-balance-note">بعد الالتزامات والمصاريف المسجلة</div>
        <div className="mizan-balance-foot"><BrandMark/><span>ميزانك واضح، وخطوتك أهدأ</span></div>
      </section>
      <div className="mizan-columns">
        <section className="mizan-overview" aria-labelledby="mizan-overview-title">
          <div className="mizan-section-head"><h2 id="mizan-overview-title">نظرة شاملة على أموالك الخارجة</h2></div>
          <div className="mizan-outgoing-grid">
            <button className="mizan-summary-card" type="button" onClick={() => setSelectedDetails('commitments')} aria-label="عرض تفاصيل التزاماتي" data-testid="button-commitments-details">
              <span className="mizan-summary-top"><span className="mizan-summary-title">التزاماتي</span><span className="mizan-summary-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 7h16M6 4h12M7 7v12m10-12v12M5 19h14M9 11h6m-6 4h6"/></svg></span></span>
              <div className="mizan-summary-value" data-testid="text-commitments-total">{formatKwd(commitmentsTotal)}<small>د.ك</small></div>
              <div className="mizan-summary-caption">مبالغ متوقعة شهرياً</div>
              <svg className="mizan-summary-open" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m7 4 6 6-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
            <button className="mizan-summary-card" type="button" onClick={() => setSelectedDetails('expenses')} aria-label="عرض تفاصيل مصاريفي" data-testid="button-expenses-details">
              <span className="mizan-summary-top"><span className="mizan-summary-title">مصاريفي</span><span className="mizan-summary-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 19V5m0 14h16M8 15l3-4 3 2 5-7"/></svg></span></span>
              <div className="mizan-summary-value" data-testid="text-expenses-total">{formatKwd(expensesTotal)}<small>د.ك</small></div>
              <div className="mizan-summary-caption">مبالغ فعلية</div>
              <svg className="mizan-summary-open" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m7 4 6 6-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </div>
          <div className="mizan-chart-card" role="img" aria-label={`مقارنة الالتزامات ${formatKwd(commitmentsTotal)} دينار والمصاريف ${formatKwd(expensesTotal)} دينار`}>
            <h3 className="mizan-chart-title">مقارنة هذا الشهر</h3>
            <div className="mizan-chart-row"><div className="mizan-chart-labels"><span>الالتزامات المتوقعة</span><strong>{formatKwd(commitmentsTotal)} د.ك</strong></div><div className="mizan-chart-track"><div className="mizan-chart-fill" style={{ width: `${commitmentsTotal / Math.max(commitmentsTotal, expensesTotal) * 100}%` }}/></div></div>
            <div className="mizan-chart-row"><div className="mizan-chart-labels"><span>المصاريف الفعلية</span><strong>{formatKwd(expensesTotal)} د.ك</strong></div><div className="mizan-chart-track"><div className="mizan-chart-fill expenses" style={{ width: `${expensesTotal / Math.max(commitmentsTotal, expensesTotal) * 100}%` }}/></div></div>
            <p className="mizan-chart-note">الدفعة المسجلة كمصروف تُحتسب مرة واحدة ضمن المصاريف الفعلية.</p>
          </div>
        </section>
        <section className="mizan-upcoming" aria-labelledby="mizan-upcoming-title">
          <div className="mizan-section-head"><h2 id="mizan-upcoming-title">الدفعات القادمة</h2><span className="mizan-viewall">مرتبة حسب الموعد</span></div>
          <div className="mizan-payment-list">
            {payments.map((payment) => {
              const stateClass = payment.daysRemaining < 0 ? 'late' : payment.daysRemaining === 0 ? 'today' : payment.daysRemaining <= 3 ? 'soon' : '';
              return <article className={`mizan-payment ${stateClass}`} key={payment.id} data-testid={`payment-${payment.id}`}>
                <div className="mizan-payment-icon" aria-hidden="true"><PaymentIcon name={payment.icon}/></div>
                <div className="mizan-payment-main"><strong>{payment.name}</strong><span>{dateLabel(payment.date)} · {payment.remaining}</span></div>
                <div className="mizan-payment-end"><strong className="mizan-payment-amount">{formatKwd(payment.amount)} د.ك</strong><span className="mizan-status">{payment.status}</span></div>
              </article>;
            })}
          </div>
          <button className="mizan-cta" type="button" onClick={() => { setDecision(null); setPurchaseAmount(''); setDecisionOpen(true); }} data-testid="button-purchase-check">
            <span className="mizan-cta-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 7h8M8 11h2m4 0h2m-8 4h2m4 0h2m-8 3h2"/></svg>هل أقدر أشتري؟</span>
            <svg className="mizan-cta-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
          </button>
          <div className="mizan-footnote"><svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5 13 3v4.2c0 3.1-2 5.5-5 7.3-3-1.8-5-4.2-5-7.3V3l5-1.5Z" stroke="currentColor" strokeWidth="1.1"/><path d="m5.5 7.8 1.6 1.6 3.4-3.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"/></svg><span>قراراتك المالية، على راحتك</span></div>
        </section>
      </div>
      <section className="mizan-monthly-card" aria-labelledby="mizan-monthly-title">
        <div className="mizan-monthly-heading">
          <div>
            <h2 id="mizan-monthly-title">مقارنة شهرية</h2>
            <p>مصاريفك الفعلية هذا الشهر مقارنة بالشهر الماضي</p>
          </div>
          <span className="mizan-monthly-change">انخفاض {monthlySavingPercent}%</span>
        </div>
        <div className="mizan-monthly-bars" role="img" aria-label={`مصاريف ديسمبر ${formatKwd(expensesTotal)} دينار، ومصاريف نوفمبر ${formatKwd(previousMonthExpenses)} دينار`}>
          <div className="mizan-monthly-row">
            <div className="mizan-monthly-label"><span>ديسمبر ٢٠٢٦ · هذا الشهر</span><strong>{formatKwd(expensesTotal)} د.ك</strong></div>
            <div className="mizan-chart-track"><div className="mizan-chart-fill mizan-month-current" style={{ width: `${expensesTotal / previousMonthExpenses * 100}%` }}/></div>
          </div>
          <div className="mizan-monthly-row">
            <div className="mizan-monthly-label"><span>نوفمبر ٢٠٢٦ · الشهر الماضي</span><strong>{formatKwd(previousMonthExpenses)} د.ك</strong></div>
            <div className="mizan-chart-track"><div className="mizan-chart-fill mizan-month-previous" style={{ width: "100%" }}/></div>
          </div>
        </div>
        <p className="mizan-monthly-note">وفّرتِ {formatKwd(monthlySaving)} د.ك مقارنة بالشهر الماضي.</p>
      </section>
    </div>
    {decisionOpen && <div className="mizan-dialog-backdrop" onClick={() => setDecisionOpen(false)}>
      <section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="mizan-decision-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="mizan-decision-title">خلّينا نحسبها سوا</h2><p>كم سعر الشيء اللي تفكرين تشترينه؟</p>
        <label className="sr-only" htmlFor="purchase-amount">المبلغ بالدينار الكويتي</label>
        <input id="purchase-amount" className="mizan-dialog-input" type="number" inputMode="decimal" min="0" placeholder="المبلغ بالدينار الكويتي" value={purchaseAmount} onChange={(event) => { setPurchaseAmount(event.target.value); setDecision(null); }} data-testid="input-purchase-amount"/>
        {decision && <p className={`mizan-result${decision === 'no' ? ' no' : ''}`} role="status">{decision === 'yes' ? 'إيه، يناسب المتبقي لهذا الشهر.' : 'الأفضل تنتظرين شوي وتحافظين على توازنك.'}</p>}
        <div className="mizan-dialog-actions"><button type="button" className="mizan-cancel" onClick={() => setDecisionOpen(false)}>رجوع</button><button type="button" className="mizan-check" onClick={() => { if (purchaseAmount && Number(purchaseAmount) > 0) setDecision(Number(purchaseAmount) <= 428 ? 'yes' : 'no'); }}>احسبيها</button></div>
      </section>
    </div>}
    {selectedDetails && <div className="mizan-dialog-backdrop" onClick={() => setSelectedDetails(null)}>
      <section className="mizan-dialog" role="dialog" aria-modal="true" aria-labelledby="mizan-details-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="mizan-details-title">{selectedDetails === 'commitments' ? 'تفاصيل التزاماتك' : 'تفاصيل مصاريفك'}</h2>
        <p>{selectedDetails === 'commitments' ? 'المبالغ المتوقعة لهذا الشهر' : 'المبالغ الفعلية المسجلة هذا الشهر'}</p>
        {(selectedDetails === 'commitments' ? commitments : expenseDetails).map((item) => <div className="mizan-detail-line" key={item.id}><span>{item.name}</span><strong>{formatKwd(item.amount)} د.ك</strong></div>)}
        <button type="button" className="mizan-details-close" onClick={() => setSelectedDetails(null)}>تم</button>
      </section>
    </div>}
  </main>;
}
