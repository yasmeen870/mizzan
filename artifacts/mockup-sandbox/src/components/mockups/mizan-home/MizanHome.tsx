import { useState } from "react";

export function MizanHome() {
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [purchaseAmount, setPurchaseAmount] = useState("");
  const [decision, setDecision] = useState<"yes" | "no" | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<"commitments" | "expenses" | null>(null);
  const commitments = [
    { id: "rent", name: "إيجار السكن", amount: 150 },
    { id: "jamiyya", name: "جمعية الأصدقاء", amount: 50 },
    { id: "phone", name: "قسط الجوال", amount: 18 },
    { id: "netflix", name: "Netflix", amount: 3.6 },
    { id: "gym", name: "اشتراك النادي", amount: 23.4 },
  ];
  const recordedExpenses = [
    { id: "netflix-payment", name: "Netflix", amount: 3.6, commitmentId: "netflix" },
    { id: "phone-payment", name: "قسط الجوال", amount: 18, commitmentId: "phone" },
    { id: "groceries", name: "مشتريات المنزل", amount: 92 },
    { id: "transport", name: "المواصلات", amount: 28.4 },
    { id: "dining", name: "المطاعم", amount: 38 },
  ];
  const commitmentsTotal = commitments.reduce((total, item) => total + item.amount, 0);
  const countedExpenseSources = new Set<string>();
  const uniqueRecordedExpenses = recordedExpenses.filter((item) => {
    const source = item.commitmentId ?? item.id;
    if (countedExpenseSources.has(source)) return false;
    countedExpenseSources.add(source);
    return true;
  });
  const expensesTotal = uniqueRecordedExpenses.reduce((total, item) => total + item.amount, 0);
  const formatKwd = (amount: number) =>
    new Intl.NumberFormat("ar-KW", { maximumFractionDigits: 2 }).format(amount);
  const paymentReferenceDate = new Date("2026-12-14T00:00:00");
  const payments = [
    { id: "phone", name: "قسط الجوال", amount: 18, date: "2026-12-12", icon: "phone" },
    { id: "internet", name: "فاتورة الإنترنت", amount: 12.5, date: "2026-12-14", icon: "internet" },
    { id: "netflix", name: "Netflix", amount: 3.6, date: "2026-12-17", icon: "play" },
    { id: "jamiyya", name: "جمعية الأصدقاء", amount: 50, date: "2026-12-22", icon: "people" },
  ]
    .map((payment) => {
      const daysRemaining = Math.round(
        (new Date(`${payment.date}T00:00:00`).getTime() - paymentReferenceDate.getTime()) /
          86_400_000,
      );
      return {
        ...payment,
        daysRemaining,
        status: daysRemaining < 0 ? "متأخرة" : daysRemaining === 0 ? "مستحقة اليوم" : "قادمة",
        remaining:
          daysRemaining < 0
            ? `متأخرة منذ ${Math.abs(daysRemaining)} يوم`
            : daysRemaining === 0
              ? "اليوم"
              : `متبقي ${daysRemaining} أيام`,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const expenseDetails = uniqueRecordedExpenses;

  return (
    <main className="mizan" dir="rtl" lang="ar">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      <style>{`
        .mizan {
          --sage: #7A9E7E; --olive: #3D5A40; --cream: #FAF7F0;
          --gold: #C9A24B; --terra: #B66F5B;
          box-sizing: border-box; width: 100%; max-width: 1180px; min-height: 100dvh;
          margin: 0 auto; padding: 28px 36px 44px; background: var(--cream); color: var(--olive);
          font-family: 'Tajawal', sans-serif; direction: rtl; overflow: hidden;
        }
        .mizan * { box-sizing: border-box; }
        .mizan-header { display:flex; align-items:center; justify-content:space-between; height:36px; }
        .mizan-brand { display:flex; align-items:center; gap:9px; font-size:19px; font-weight:800; letter-spacing:-.35px;color:var(--olive);visibility:visible; }
        .mizan-mark { width:28px;height:28px;color:var(--sage); }
        .mizan-tools { display:flex; align-items:center; gap:12px; }
        .mizan-iconbtn { display:grid; place-items:center; width:34px;height:34px;border:1px solid rgba(61,90,64,.12);border-radius:50%;background:rgba(250,247,240,.72);color:var(--olive);position:relative; }
        .mizan-iconbtn svg { width:17px;height:17px;stroke-width:1.7; }
        .mizan-dot { position:absolute;top:7px;right:8px;width:5px;height:5px;border-radius:50%;background:var(--terra); }
        .mizan-greeting { margin:23px 0 16px;color:var(--olive);visibility:visible; }
        .mizan-greeting h1 { margin:0 0 3px;font-size:23px;line-height:1.25;font-weight:700;letter-spacing:-.35px; }
        .mizan-greeting p { margin:0;color:rgba(61,90,64,.67);font-size:13px;font-weight:500; }
        .mizan-balance { position:relative; height:205px; padding:20px 20px 18px; border-radius:22px; overflow:hidden;
          background:linear-gradient(145deg, rgba(122,158,126,.20) 0%, rgba(122,158,126,.34) 100%); box-shadow:0 8px 22px rgba(61,90,64,.08); }
        .mizan-balance:after { content:""; position:absolute; inset:auto -26px -82px auto;width:230px;height:230px;border:1px solid rgba(61,90,64,.09);border-radius:50%; }
        .mizan-balance:before { content:"";position:absolute;inset:auto -3px -107px auto;width:230px;height:230px;border:1px solid rgba(61,90,64,.07);border-radius:50%; }
        .mizan-eyebrow { position:relative; z-index:1; font-size:14px;font-weight:600;color:rgba(61,90,64,.78); }
        .mizan-period { position:absolute;left:17px;top:16px;z-index:1;padding:5px 10px;border:1px solid rgba(61,90,64,.13);border-radius:20px;font-size:10px;font-weight:500;color:rgba(61,90,64,.66); }
        .mizan-amount { direction:ltr;text-align:right;position:relative;z-index:1;margin-top:9px;font-size:38px;line-height:1.05;font-weight:800;letter-spacing:-1.2px;color:var(--olive); }
        .mizan-amount small { font-size:17px;letter-spacing:0;font-weight:700;margin-right:5px; }
        .mizan-balance-note { margin-top:7px;position:relative;z-index:1;font-size:12px;font-weight:500;color:rgba(61,90,64,.7); }
        .mizan-balance-foot { position:absolute;bottom:16px;right:20px;z-index:1;display:flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--olive); }
        .mizan-balance-foot svg { width:14px;height:14px; }
        .mizan-section-head { display:flex;align-items:center;justify-content:space-between;margin:23px 1px 10px; }
        .mizan-section-head h2 { margin:0;font-size:16px;font-weight:700;letter-spacing:-.15px; }
        .mizan-viewall { border:0;background:none;color:var(--sage);font:600 11px 'Tajawal',sans-serif;padding:4px 0; }
        .mizan-overview { margin-top:22px; }
        .mizan-overview .mizan-section-head { margin-top:0; }
        .mizan-outgoing-grid { display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px; }
        .mizan-summary-card { position:relative;width:100%;min-height:116px;padding:15px 16px 14px;border:1px solid rgba(61,90,64,.08);border-radius:17px;background:rgba(255,255,255,.48);color:var(--olive);text-align:right;box-shadow:0 4px 14px rgba(61,90,64,.045);font-family:'Tajawal',sans-serif;cursor:pointer;transition:transform .18s ease,box-shadow .18s ease; }
        .mizan-summary-card:hover { transform:translateY(-2px);box-shadow:0 8px 18px rgba(61,90,64,.09); }
        .mizan-summary-top { display:flex;align-items:center;justify-content:space-between;gap:8px; }
        .mizan-summary-title { font-size:13px;font-weight:700; }
        .mizan-summary-icon { display:grid;place-items:center;width:27px;height:27px;border-radius:9px;background:rgba(122,158,126,.16);color:var(--sage); }
        .mizan-summary-icon svg { width:15px;height:15px; }
        .mizan-summary-value { margin-top:9px;font-size:24px;line-height:1;font-weight:800;letter-spacing:-.5px;direction:ltr;text-align:right; }
        .mizan-summary-value small { margin-right:4px;font-size:12px;font-weight:700;letter-spacing:0; }
        .mizan-summary-caption { margin-top:6px;color:rgba(61,90,64,.62);font-size:10px;font-weight:500; }
        .mizan-summary-open { position:absolute;left:13px;bottom:14px;width:13px;height:13px;color:rgba(61,90,64,.48); }
        .mizan-chart-card { margin-top:11px;padding:15px 16px 13px;border-radius:17px;background:rgba(122,158,126,.09); }
        .mizan-chart-title { margin:0 0 13px;font-size:12px;font-weight:700; }
        .mizan-chart-row + .mizan-chart-row { margin-top:11px; }
        .mizan-chart-labels { display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:10px;font-weight:600; }
        .mizan-chart-labels strong { font-size:11px;font-weight:700;direction:ltr; }
        .mizan-chart-track { height:7px;border-radius:8px;background:rgba(61,90,64,.10);overflow:hidden; }
        .mizan-chart-fill { height:100%;border-radius:inherit;background:var(--sage); }
        .mizan-chart-fill.expenses { background:var(--gold); }
        .mizan-chart-note { margin:11px 0 0;color:rgba(61,90,64,.63);font-size:10px;line-height:1.55;font-weight:500; }
        .mizan-payment-list { display:flex;flex-direction:column;gap:8px; }
        .mizan-payment { min-height:76px;padding:11px 12px;display:flex;align-items:center;gap:10px;border-radius:15px;background:rgba(255,255,255,.52);box-shadow:0 3px 12px rgba(61,90,64,.045);border:1px solid rgba(61,90,64,.045); }
        .mizan-payment-icon { flex:0 0 36px;width:36px;height:36px;display:grid;place-items:center;border-radius:12px;background:rgba(122,158,126,.14);color:var(--sage); }
        .mizan-payment-icon svg { width:17px;height:17px;stroke-width:1.75; }
        .mizan-payment-main { flex:1;min-width:0; }
        .mizan-payment-main strong { display:block;font-size:12px;line-height:1.35;font-weight:700; }
        .mizan-payment-main span { display:block;margin-top:3px;font-size:10px;font-weight:500;color:rgba(61,90,64,.62); }
        .mizan-payment-end { min-width:88px;text-align:left;white-space:nowrap; }
        .mizan-payment-amount { display:block;font-size:12px;font-weight:700;direction:ltr; }
        .mizan-status { display:inline-flex;align-items:center;gap:4px;margin-top:4px;color:var(--sage);font-size:9px;font-weight:700; }
        .mizan-status:before { content:"";width:5px;height:5px;border-radius:50%;background:currentColor; }
        .mizan-payment.soon .mizan-payment-icon,.mizan-payment.today .mizan-payment-icon,.mizan-payment.late .mizan-payment-icon { background:rgba(182,111,91,.12);color:var(--terra); }
        .mizan-payment.soon .mizan-status,.mizan-payment.today .mizan-status,.mizan-payment.late .mizan-status { color:var(--terra); }
        .mizan-payment.late { border-color:rgba(182,111,91,.18); }
        .mizan-cta { width:100%;height:54px;margin-top:18px;padding:0 18px;border:0;border-radius:16px;background:var(--gold);color:var(--olive);display:flex;align-items:center;justify-content:space-between;box-shadow:0 7px 15px rgba(157,119,42,.17);font:700 15px 'Tajawal',sans-serif;transition:transform .18s ease,opacity .18s ease; }
        .mizan-cta:active { transform:translateY(1px);opacity:.92; }
        .mizan-cta-label { display:flex;align-items:center;gap:10px; }
        .mizan-cta-label svg { width:19px;height:19px;stroke-width:1.8; }
        .mizan-cta-arrow { width:17px;height:17px;opacity:.85; }
        .mizan-footnote { display:flex;justify-content:center;align-items:center;gap:6px;margin-top:13px;font-size:10px;font-weight:500;color:rgba(61,90,64,.52); }
        .mizan-footnote svg { width:12px;height:12px; }
        .mizan-decision-backdrop { position:fixed;inset:0;z-index:10;display:grid;place-items:end center;padding:16px;background:rgba(61,90,64,.28); }
        .mizan-decision-sheet { width:min(100%,390px);padding:22px 20px 20px;border-radius:22px;background:var(--cream);box-shadow:0 16px 50px rgba(61,90,64,.18); }
        .mizan-decision-sheet h2 { margin:0 0 5px;font-size:19px; }
        .mizan-decision-sheet p { margin:0 0 16px;font-size:12px;color:rgba(61,90,64,.68); }
        .mizan-decision-input { width:100%;height:48px;padding:0 13px;border:1px solid rgba(61,90,64,.2);border-radius:12px;background:rgba(250,247,240,.8);color:var(--olive);font:600 15px 'Tajawal',sans-serif;outline-color:var(--sage); }
        .mizan-decision-actions { display:flex;gap:9px;margin-top:14px; }
        .mizan-decision-actions button { flex:1;height:44px;border:0;border-radius:12px;font:700 13px 'Tajawal',sans-serif; }
        .mizan-cancel { background:rgba(122,158,126,.17);color:var(--olive); }
        .mizan-check { background:var(--gold);color:var(--cream); }
        .mizan-result { margin:13px 0 0!important;padding:10px 12px;border-radius:11px;background:rgba(122,158,126,.17);color:var(--olive)!important;font-weight:700; }
        .mizan-result.no { background:rgba(182,111,91,.12);color:var(--terra)!important; }
        .mizan-details-backdrop { position:fixed;inset:0;z-index:12;display:grid;place-items:end center;padding:16px;background:rgba(61,90,64,.28); }
        .mizan-details-sheet { width:min(100%,480px);padding:20px;border-radius:22px;background:var(--cream);box-shadow:0 16px 50px rgba(61,90,64,.18); }
        .mizan-details-sheet h2 { margin:0 0 4px;font-size:18px; }
        .mizan-details-sheet > p { margin:0 0 14px;font-size:11px;color:rgba(61,90,64,.62); }
        .mizan-detail-line { display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid rgba(61,90,64,.09);font-size:12px;font-weight:600; }
        .mizan-detail-line strong { direction:ltr;white-space:nowrap; }
        .mizan-details-close { width:100%;height:43px;margin-top:14px;border:0;border-radius:12px;background:var(--olive);color:var(--cream);font:700 13px 'Tajawal',sans-serif; }
        @media (min-width: 760px) {
          .mizan-header { height:42px; }
          .mizan-brand { font-size:22px; }
          .mizan-mark { width:32px;height:32px; }
          .mizan-greeting { margin-top:28px; }
          .mizan-greeting h1 { font-size:28px; }
          .mizan-greeting p { font-size:14px; }
          .mizan-balance { height:225px;padding:24px 26px; }
          .mizan-amount { font-size:44px; }
          .mizan-overview { max-width:820px; }
          .mizan-summary-card { min-height:132px;padding:18px 20px; }
          .mizan-summary-title { font-size:15px; }
          .mizan-summary-value { font-size:29px; }
          .mizan-summary-caption { font-size:12px; }
          .mizan-chart-card { padding:18px 20px; }
          .mizan-chart-title { font-size:14px; }
          .mizan-chart-labels,.mizan-chart-note { font-size:12px; }
          .mizan-payment-list { display:grid;grid-template-columns:repeat(2,minmax(0,1fr)); }
          .mizan-payment { min-height:84px;padding:14px 16px; }
          .mizan-payment-main strong,.mizan-payment-amount { font-size:14px; }
          .mizan-payment-main span { font-size:11px; }
          .mizan-status { font-size:10px; }
          .mizan-cta { max-width:460px;height:58px;font-size:16px; }
        }
        @media (max-width: 520px) {
          .mizan { padding:20px 21px 30px; }
          .mizan-section-head { margin-top:19px; }
          .mizan-outgoing-grid { grid-template-columns:1fr;gap:9px; }
          .mizan-summary-card { min-height:99px;padding:12px 14px; }
          .mizan-summary-top { justify-content:flex-start; }
          .mizan-summary-icon { position:absolute;left:13px;top:12px; }
          .mizan-summary-value { margin-top:7px;font-size:22px; }
          .mizan-summary-caption { margin-top:4px; }
          .mizan-summary-open { left:16px;bottom:15px; }
          .mizan-chart-card { margin-top:9px; }
          .mizan-payment-end { min-width:82px; }
        }
        @media (max-width:360px) {
          .mizan { padding:16px 16px 22px; }
          .mizan-balance { height:193px; }
          .mizan-amount { font-size:34px; }
          .mizan-payment { gap:8px;padding-inline:9px; }
          .mizan-payment-end { min-width:76px; }
        }
      `}</style>
      <header className="mizan-header">
        <div className="mizan-brand">
          <svg className="mizan-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <path d="M16 4v21M9 26h14M11 8h10M16 5l-2 3h4l-2-3Z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
            <path d="m9 9-5 8h10L9 9Zm14 0-5 8h10l-5-8Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
            <path d="M4 17c.5 2.5 2.3 3.8 5 3.8s4.5-1.3 5-3.8m4 0c.5 2.5 2.3 3.8 5 3.8s4.5-1.3 5-3.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
          </svg>
          <span>ميزان</span>
        </div>
        <div className="mizan-tools">
          <div className="mizan-iconbtn" aria-label="الإشعارات">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg><i className="mizan-dot"/>
          </div>
          <div className="mizan-iconbtn" aria-label="الملف الشخصي">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c.7-3.2 2.9-5 6.5-5s5.8 1.8 6.5 5"/></svg>
          </div>
        </div>
      </header>
      <section className="mizan-greeting">
        <h1>أهلاً سارة</h1>
        <p>يومك جميل، وهذه صورة أموالك لهذا الشهر.</p>
      </section>
      <section className="mizan-balance" aria-label="المتبقي هذا الشهر">
        <span className="mizan-period">ديسمبر ٢٠٢٦</span>
        <div className="mizan-eyebrow">المتبقي هذا الشهر</div>
        <div className="mizan-amount">٤٢٨<small>د.ك</small></div>
        <div className="mizan-balance-note">بعد الالتزامات والمصاريف المسجلة</div>
        <div className="mizan-balance-foot">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.5v13M5 17.5h10M6.5 5.5h7M7 6 3.5 12h7L7 6Zm6 0-3.5 6h7L13 6Z" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/></svg>
          <span>ميزانك واضح، وخطوتك أهدأ</span>
        </div>
      </section>
      <section className="mizan-overview" aria-labelledby="mizan-overview-title">
        <div className="mizan-section-head">
          <h2 id="mizan-overview-title">نظرة شاملة على أموالك الخارجة</h2>
        </div>
        <div className="mizan-outgoing-grid">
          <button className="mizan-summary-card" onClick={() => setSelectedDetails("commitments")} aria-label="عرض تفاصيل التزاماتي">
            <span className="mizan-summary-top">
              <span className="mizan-summary-title">التزاماتي</span>
              <span className="mizan-summary-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 7h16M6 4h12M7 7v12m10-12v12M5 19h14M9 11h6m-6 4h6"/></svg>
              </span>
            </span>
            <div className="mizan-summary-value">{formatKwd(commitmentsTotal)}<small>د.ك</small></div>
            <div className="mizan-summary-caption">مبالغ متوقعة شهرياً</div>
            <svg className="mizan-summary-open" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m7 4 6 6-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
          <button className="mizan-summary-card" onClick={() => setSelectedDetails("expenses")} aria-label="عرض تفاصيل مصاريفي">
            <span className="mizan-summary-top">
              <span className="mizan-summary-title">مصاريفي</span>
              <span className="mizan-summary-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 19V5m0 14h16M8 15l3-4 3 2 5-7"/></svg>
              </span>
            </span>
            <div className="mizan-summary-value">{formatKwd(expensesTotal)}<small>د.ك</small></div>
            <div className="mizan-summary-caption">مبالغ فعلية</div>
            <svg className="mizan-summary-open" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m7 4 6 6-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
        </div>
        <div className="mizan-chart-card" role="img" aria-label={`مقارنة الالتزامات ${formatKwd(commitmentsTotal)} دينار والمصاريف ${formatKwd(expensesTotal)} دينار`}>
          <h3 className="mizan-chart-title">مقارنة هذا الشهر</h3>
          <div className="mizan-chart-row">
            <div className="mizan-chart-labels"><span>الالتزامات المتوقعة</span><strong>{formatKwd(commitmentsTotal)} د.ك</strong></div>
            <div className="mizan-chart-track"><div className="mizan-chart-fill" style={{ width: `${(commitmentsTotal / Math.max(commitmentsTotal, expensesTotal)) * 100}%` }}/></div>
          </div>
          <div className="mizan-chart-row">
            <div className="mizan-chart-labels"><span>المصاريف الفعلية</span><strong>{formatKwd(expensesTotal)} د.ك</strong></div>
            <div className="mizan-chart-track"><div className="mizan-chart-fill expenses" style={{ width: `${(expensesTotal / Math.max(commitmentsTotal, expensesTotal)) * 100}%` }}/></div>
          </div>
          <p className="mizan-chart-note">الدفعة المسجلة كمصروف تُحتسب مرة واحدة ضمن المصاريف الفعلية.</p>
        </div>
      </section>
      <section aria-labelledby="mizan-upcoming">
        <div className="mizan-section-head">
          <h2 id="mizan-upcoming">الدفعات القادمة</h2>
          <span className="mizan-viewall">مرتبة حسب الموعد</span>
        </div>
        <div className="mizan-payment-list">
          {payments.map((payment) => {
            const stateClass = payment.daysRemaining < 0 ? "late" : payment.daysRemaining === 0 ? "today" : payment.daysRemaining <= 3 ? "soon" : "";
            const dateLabel = new Intl.DateTimeFormat("ar-KW", { day: "numeric", month: "long" }).format(new Date(`${payment.date}T00:00:00`));
            return (
              <article className={`mizan-payment ${stateClass}`} key={payment.id}>
                <div className="mizan-payment-icon" aria-hidden="true">
                  {payment.icon === "phone" ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10 6h4m-3 12h2"/></svg>
                  ) : payment.icon === "internet" ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M3 9a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0m-9 3a4 4 0 0 1 6 0m-3 4h.01"/></svg>
                  ) : payment.icon === "play" ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="m10 9 5 3-5 3V9Z"/></svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.3-3 2.1-4.5 5.5-4.5M16 8v8m-3-2 3 2 3-2"/></svg>
                  )}
                </div>
                <div className="mizan-payment-main">
                  <strong>{payment.name}</strong>
                  <span>{dateLabel} · {payment.remaining}</span>
                </div>
                <div className="mizan-payment-end">
                  <strong className="mizan-payment-amount">{formatKwd(payment.amount)} د.ك</strong>
                  <span className="mizan-status">{payment.status}</span>
                </div>
              </article>
            );
          })}
        </div>
      </section>
      <button className="mizan-cta" onClick={() => { setDecision(null); setPurchaseAmount(""); setDecisionOpen(true); }}>
        <span className="mizan-cta-label">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 7h8M8 11h2m4 0h2m-8 4h2m4 0h2m-8 3h2"/></svg>
          هل أقدر أشتري؟
        </span>
        <svg className="mizan-cta-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
      </button>
      <div className="mizan-footnote">
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5 13 3v4.2c0 3.1-2 5.5-5 7.3-3-1.8-5-4.2-5-7.3V3l5-1.5Z" stroke="currentColor" strokeWidth="1.1"/><path d="m5.5 7.8 1.6 1.6 3.4-3.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"/></svg>
        <span>قراراتك المالية، على راحتك</span>
      </div>
      {decisionOpen && (
        <div className="mizan-decision-backdrop" onClick={() => setDecisionOpen(false)}>
          <section className="mizan-decision-sheet" role="dialog" aria-modal="true" aria-labelledby="mizan-decision-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="mizan-decision-title">خلّينا نحسبها سوا</h2>
            <p>كم سعر الشيء اللي تفكرين تشترينه؟</p>
            <input className="mizan-decision-input" type="number" inputMode="decimal" min="0" placeholder="المبلغ بالدينار الكويتي" value={purchaseAmount} onChange={(event) => { setPurchaseAmount(event.target.value); setDecision(null); }} />
            {decision && <p className={`mizan-result${decision === "no" ? " no" : ""}`}>{decision === "yes" ? "إيه، يناسب المتبقي لهذا الشهر." : "الأفضل تنتظرين شوي وتحافظين على توازنك."}</p>}
            <div className="mizan-decision-actions">
              <button className="mizan-cancel" onClick={() => setDecisionOpen(false)}>رجوع</button>
              <button className="mizan-check" onClick={() => { if (purchaseAmount && Number(purchaseAmount) > 0) setDecision(Number(purchaseAmount) <= 428 ? "yes" : "no"); }}>احسبيها</button>
            </div>
          </section>
        </div>
      )}
      {selectedDetails && (
        <div className="mizan-details-backdrop" onClick={() => setSelectedDetails(null)}>
          <section className="mizan-details-sheet" role="dialog" aria-modal="true" aria-labelledby="mizan-details-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="mizan-details-title">{selectedDetails === "commitments" ? "تفاصيل التزاماتك" : "تفاصيل مصاريفك"}</h2>
            <p>{selectedDetails === "commitments" ? "المبالغ المتوقعة لهذا الشهر" : "المبالغ الفعلية المسجلة هذا الشهر"}</p>
            {(selectedDetails === "commitments" ? commitments : expenseDetails).map((item) => (
              <div className="mizan-detail-line" key={item.id}>
                <span>{item.name}</span><strong>{formatKwd(item.amount)} د.ك</strong>
              </div>
            ))}
            <button className="mizan-details-close" onClick={() => setSelectedDetails(null)}>تم</button>
          </section>
        </div>
      )}
    </main>
  );
}
