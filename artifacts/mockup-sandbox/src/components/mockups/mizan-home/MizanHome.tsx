import { useState } from "react";

export function MizanHome() {
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [purchaseAmount, setPurchaseAmount] = useState("");
  const [decision, setDecision] = useState<"yes" | "no" | null>(null);
  const commitments = [
    { name: "Netflix", detail: "اشتراك شهري", date: "١٨ ديسمبر", amount: "٣٫٦٠ د.ك", soon: true },
    { name: "جمعية الأصدقاء", detail: "مساهمة شهرية", date: "٢٢ ديسمبر", amount: "٥٠ د.ك", soon: false },
    { name: "قسط الجوال", detail: "القسط الشهري", date: "٢٨ ديسمبر", amount: "١٨ د.ك", soon: false },
  ];

  return (
    <main className="mizan" dir="rtl" lang="ar">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      <style>{`
        .mizan {
          --sage: #7A9E7E; --olive: #3D5A40; --cream: #FAF7F0;
          --gold: #C9A24B; --terra: #B66F5B;
          box-sizing: border-box; width: 100%; min-height: 100dvh;
          padding: 20px 21px 26px; background: var(--cream); color: var(--olive);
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
        .mizan-list { display:flex;flex-direction:column;gap:8px; }
        .mizan-row { min-height:65px;padding:10px 12px;display:flex;align-items:center;gap:11px;border-radius:15px;background:rgba(250,247,240,.88);box-shadow:0 3px 12px rgba(61,90,64,.045); }
        .mizan-row-icon { flex:0 0 36px;width:36px;height:36px;display:grid;place-items:center;border-radius:12px;background:rgba(122,158,126,.14);color:var(--sage); }
        .mizan-row-icon svg { width:17px;height:17px;stroke-width:1.75; }
        .mizan-row.soon .mizan-row-icon { background:rgba(182,111,91,.13);color:var(--terra); }
        .mizan-row-main { flex:1;min-width:0; }
        .mizan-row-main strong { display:block;font-size:13px;line-height:1.35;font-weight:700; }
        .mizan-row-main span { display:block;margin-top:2px;font-size:10px;font-weight:500;color:rgba(61,90,64,.58); }
        .mizan-row-end { text-align:left;white-space:nowrap; }
        .mizan-row-end strong { display:block;font-size:13px;font-weight:700;direction:ltr; }
        .mizan-row-end span { display:inline-block;margin-top:3px;font-size:10px;font-weight:600;color:rgba(61,90,64,.55); }
        .mizan-row.soon .mizan-row-end span { color:var(--terra); }
        .mizan-cta { width:100%;height:54px;margin-top:18px;padding:0 18px;border:0;border-radius:16px;background:var(--gold);color:#fffaf0;display:flex;align-items:center;justify-content:space-between;box-shadow:0 7px 15px rgba(157,119,42,.17);font:700 15px 'Tajawal',sans-serif;transition:transform .18s ease,opacity .18s ease; }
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
        @media (max-width:360px) {
          .mizan { padding:16px 16px 22px; }
          .mizan-balance { height:193px; }
          .mizan-amount { font-size:34px; }
          .mizan-row { gap:8px;padding-inline:9px; }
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
      <section aria-labelledby="mizan-upcoming">
        <div className="mizan-section-head">
          <h2 id="mizan-upcoming">التزاماتك القادمة</h2>
          <span className="mizan-viewall">عرض الكل</span>
        </div>
        <div className="mizan-list">
          {commitments.map((item, index) => (
            <article className={`mizan-row${item.soon ? " soon" : ""}`} key={item.name}>
              <div className="mizan-row-icon" aria-hidden="true">
                {index === 0 ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="m10 9 5 3-5 3V9Z"/></svg>
                ) : index === 1 ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.3-3 2.1-4.5 5.5-4.5M16 8v8m-3-2 3 2 3-2"/></svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10 6h4m-3 12h2"/></svg>
                )}
              </div>
              <div className="mizan-row-main">
                <strong>{item.name}</strong>
                <span>{item.detail}</span>
              </div>
              <div className="mizan-row-end">
                <strong>{item.amount}</strong>
                <span>{item.date}</span>
              </div>
            </article>
          ))}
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
    </main>
  );
}
