import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowUp, Check, CircleHelp, LoaderCircle, MessageCircle, Pencil, ShieldCheck, Sparkles, X } from 'lucide-react';
import './MizanAiAssistant.css';
import { useMizanTypewriter } from './useMizanTypewriter';

export type MizanAiProposedEntry = {
  entryType: 'commitment' | 'expense';
  name: string;
  amount: number;
  kind: 'subscription' | 'jamiyya' | 'installment';
  category?: string | null;
  dueDate: string;
  frequency: 'monthly' | 'one-time';
  remainingInstallments?: number | null;
  alreadyPaid?: boolean;
};

export type MizanAiMessage = {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  assessment?: {
    verdictLabel: string;
    amount: number;
    remainingAfter: number;
  };
  proposedEntry?: MizanAiProposedEntry;
  proposalStatus?: 'pending' | 'saved' | 'cancelled';
  savedAs?: 'commitment' | 'expense';
};

export type MizanAiContext = {
  displayName?: string | null;
  salary: number | null;
  remaining: number | null;
  commitmentsTotal: number;
  expensesTotal: number;
  linkedPaidAmount: number;
  expensesCount: number;
  upcomingCommitments: Array<{
    name: string;
    amount: number;
    dueDate: string;
    kind: 'subscription' | 'jamiyya' | 'installment';
    frequency: 'monthly' | 'one-time';
  }>;
  isSampleData: boolean;
};

export type MizanAiAssistantProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  messages: MizanAiMessage[];
  pending: boolean;
  error: string | null;
  context: MizanAiContext;
  onSend: (message: string) => void;
  onConfirmProposal?: (messageId: string, entry: MizanAiProposedEntry) => Promise<boolean>;
  onCancelProposal?: (messageId: string) => void;
};

const money = (value: number) =>
  new Intl.NumberFormat('ar-KW-u-nu-latn', { maximumFractionDigits: 2 }).format(value);

const quickQuestions = [
  { label: 'أقدر أشتري شيء جديد؟', message: 'أفكر في شراء شيء جديد، هل يناسب ميزانيتي؟' },
  { label: 'كيف أرتب مصاريفي؟', message: 'ساعدني أراجع مصاريفي المسجلة وأرتبها.' },
  { label: 'وش التزاماتي القريبة؟', message: 'وش أقرب الالتزامات المسجلة عندي؟' },
];

export function MizanAiAssistant({
  open,
  onOpenChange,
  messages,
  pending,
  error,
  context,
  onSend,
  onConfirmProposal,
  onCancelProposal,
}: MizanAiAssistantProps) {
  const [value, setValue] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(open);
  const { text: composerPrompt, reducedMotion } = useMizanTypewriter(open && !inputFocused && value.length === 0);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      if (!window.matchMedia('(min-width: 1024px)').matches) return undefined;
      const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
    if (wasOpenRef.current) launcherRef.current?.focus({ preventScroll: true });
    wasOpenRef.current = false;
    return undefined;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
  }, [messages, pending, open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onOpenChange, open]);

  const send = () => {
    const message = value.trim();
    if (!message || pending) return;
    onSend(message);
    setValue('');
    if (inputRef.current) inputRef.current.style.height = '';
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div className={`mizan-ai-root${open ? ' is-open' : ''}`} dir="rtl" lang="ar">
      {!open && (
        <button
          ref={launcherRef}
          className="mizan-ai-launcher"
          type="button"
          aria-label="فتح المستشار الذكي"
          aria-expanded={false}
          aria-controls="mizan-ai-dialog"
          onClick={() => onOpenChange(true)}
          data-testid="button-ai-assistant"
        >
          <MessageCircle aria-hidden="true" />
          <span>المستشار الذكي</span>
        </button>
      )}

      {open && (
          <section
            id="mizan-ai-dialog"
            className="mizan-ai-panel"
            aria-labelledby="mizan-ai-title"
            data-testid="dialog-ai-assistant"
          >
            <header className="mizan-ai-header">
              <div className="mizan-ai-heading">
                <span className="mizan-ai-mark"><ScaleMark /></span>
                <div>
                  <span className="mizan-ai-eyebrow">مساحتك المالية</span>
                  <h2 id="mizan-ai-title">المستشار الذكي</h2>
                  <span className="mizan-ai-presence"><i /> اكتب سؤالك بالطريقة اللي تريحك</span>
                </div>
              </div>
              <button
                className="mizan-ai-close"
                type="button"
                aria-label="إغلاق المحادثة"
                onClick={() => onOpenChange(false)}
                data-testid="button-ai-close"
              >
                <X aria-hidden="true" />
              </button>
            </header>

            <div className="mizan-ai-panel-body">
              <div className="mizan-ai-context" data-testid="status-ai-context">
                <div className="mizan-ai-context-title"><span>ملخص هذا الشهر</span><ShieldCheck aria-hidden="true" /></div>
                <div className="mizan-ai-context-grid">
                  <ContextValue label="الراتب" value={context.salary == null ? 'غير محدد' : `${money(context.salary)} د.ك`} />
                  <ContextValue label="الالتزامات" value={`${money(context.commitmentsTotal)} د.ك`} />
                  <ContextValue label="المصاريف" value={`${money(context.expensesTotal)} د.ك`} />
                  <ContextValue label="المتبقي" value={context.remaining == null ? 'غير محدد' : `${money(context.remaining)} د.ك`} />
                </div>
                {context.expensesCount === 0 && (
                  <p className="mizan-ai-context-note" data-testid="status-ai-expenses-note">
                    لا توجد مصاريف مسجلة حتى الآن؛ أخبر المستشار بأي مصروف لم تضفه.
                  </p>
                )}
                {context.isSampleData && (
                  <p className="mizan-ai-sample" role="note" data-testid="status-ai-sample-data">
                    <Sparkles aria-hidden="true" /> الأرقام المعروضة بيانات تجريبية.
                  </p>
                )}
              </div>

              {messages.length === 0 && (
                <div className="mizan-ai-quick" aria-label="أسئلة سريعة">
                  {quickQuestions.map((question, index) => (
                    <button
                      key={question.label}
                      type="button"
                      disabled={pending}
                      onClick={() => onSend(question.message)}
                      data-testid={`button-ai-quick-${index}`}
                    >
                      <CircleHelp aria-hidden="true" />
                      {question.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="mizan-ai-messages" ref={listRef} aria-live="polite" aria-relevant="additions text" data-testid="list-ai-messages">
                {messages.length === 0 && !pending && !error && (
                  <div className="mizan-ai-welcome" data-testid="status-ai-empty">
                    <strong>ابدأ من هنا</strong>
                    <p>اسأل عن قرار مالي أو اختر سؤالاً سريعاً. اكتب باللهجة التي تريحك.</p>
                  </div>
                )}
                {messages.map((message) => (
                  <article
                    className={`mizan-ai-message ${message.role}`}
                    key={message.id}
                    data-testid={`message-ai-${message.id}`}
                  >
                    {message.role === 'assistant' && <span className="mizan-ai-message-mark"><ScaleMark /></span>}
                    <div className="mizan-ai-bubble">
                      <p>{message.content}</p>
                      {message.assessment && (
                        <div className="mizan-ai-assessment" data-testid={`status-ai-assessment-${message.id}`}>
                          <div><Check aria-hidden="true" /><strong>{message.assessment.verdictLabel}</strong></div>
                          <span>قيمة الشراء <b>{money(message.assessment.amount)} د.ك</b></span>
                          <span>المتبقي بعدها <b>{money(message.assessment.remainingAfter)} د.ك</b></span>
                        </div>
                      )}
                      {message.proposedEntry && (
                        <ProposalCard
                          messageId={message.id}
                          entry={message.proposedEntry}
                          status={message.proposalStatus ?? 'pending'}
                          savedAs={message.savedAs}
                          onConfirm={onConfirmProposal}
                          onCancel={onCancelProposal}
                        />
                      )}
                    </div>
                  </article>
                ))}
                {pending && (
                  <div className="mizan-ai-pending" role="status" data-testid="status-ai-pending">
                    <span className="mizan-ai-typing"><i /><i /><i /></span>
                    <span>المستشار يكتب</span>
                    <LoaderCircle aria-hidden="true" />
                  </div>
                )}
                {error && (
                  <div className="mizan-ai-error" role="alert" data-testid="status-ai-error">
                    <span className="mizan-ai-error-mark">!</span>
                    <span>{error}</span>
                  </div>
                )}
              </div>
            </div>

            <footer className="mizan-ai-footer">
              <div className="mizan-ai-mobile-balance" data-testid="status-ai-mobile-balance">
                <span>المتبقي هذا الشهر</span>
                <strong>{context.remaining == null ? 'غير محدد' : `${money(context.remaining)} د.ك`}</strong>
              </div>
              <form className="mizan-ai-composer" onSubmit={handleSubmit} data-testid="form-ai-message">
                <div className="mizan-ai-composer-field">
                  <textarea
                    ref={inputRef}
                    value={value}
                    rows={1}
                    maxLength={1200}
                    aria-label="اسأل المستشار الذكي"
                    onFocus={() => setInputFocused(true)}
                    onBlur={() => setInputFocused(false)}
                    onChange={(event) => {
                      setValue(event.target.value);
                      event.target.style.height = 'auto';
                      event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
                    }}
                    onKeyDown={handleKeyDown}
                    data-testid="input-ai-message"
                  />
                  {!value && !inputFocused && composerPrompt && (
                    <span className="mizan-ai-composer-prompt" aria-hidden="true">
                      {composerPrompt}<span className={`mizan-ai-caret${reducedMotion ? ' is-static' : ''}`}>|</span>
                    </span>
                  )}
                </div>
                <button
                  className="mizan-ai-send"
                  type="submit"
                  disabled={!value.trim() || pending}
                  aria-label="إرسال الرسالة"
                  data-testid="button-ai-send"
                >
                  <ArrowUp aria-hidden="true" />
                </button>
                <span className="mizan-ai-hint">Enter للإرسال · Shift + Enter لسطر جديد</span>
              </form>
            </footer>
          </section>
      )}
    </div>
  );
}

function ContextValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="mizan-ai-context-value" data-testid={`text-ai-context-${label}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function ScaleMark() {
  return <span className="mizan-ai-scale-mark" aria-hidden="true">م</span>;
}

const kindLabels: Record<MizanAiProposedEntry['kind'], string> = {
  installment: 'قسط',
  subscription: 'اشتراك',
  jamiyya: 'جمعية',
};

function ProposalCard({
  messageId,
  entry,
  status,
  savedAs,
  onConfirm,
  onCancel,
}: {
  messageId: string;
  entry: MizanAiProposedEntry;
  status: 'pending' | 'saved' | 'cancelled';
  savedAs?: 'commitment' | 'expense';
  onConfirm?: (messageId: string, entry: MizanAiProposedEntry) => Promise<boolean>;
  onCancel?: (messageId: string) => void;
}) {
  const [draft, setDraft] = useState<MizanAiProposedEntry>(entry);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  if (status === 'saved') {
    return (
      <div className="mizan-ai-proposal is-saved" data-testid="status-ai-proposal-saved">
        <Check aria-hidden="true" />
        <span>
          تم الحفظ في {(savedAs ?? draft.entryType) === 'commitment' ? 'التزاماتك' : 'مصاريفك'} ({draft.name} · {money(draft.amount)} د.ك)
        </span>
      </div>
    );
  }

  if (status === 'cancelled') {
    return (
      <div className="mizan-ai-proposal is-cancelled" data-testid="status-ai-proposal-cancelled">
        <X aria-hidden="true" />
        <span>تم إلغاء الإضافة — لم يُحفظ أي قيد.</span>
      </div>
    );
  }

  const handleConfirm = async () => {
    if (!onConfirm || saving) return;
    if (!draft.name.trim() || !Number.isFinite(draft.amount) || draft.amount <= 0) return;
    setSaving(true);
    try {
      await onConfirm(messageId, { ...draft, name: draft.name.trim() });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mizan-ai-proposal" data-testid="card-ai-proposal">
      <div className="mizan-ai-proposal-head">
        <strong>معاينة قبل الحفظ</strong>
        <span>{draft.entryType === 'commitment' ? 'التزام متكرر' : 'مصروف فعلي'}</span>
      </div>

      {editing ? (
        <div className="mizan-ai-proposal-edit">
          <label>
            <span>الاسم</span>
            <input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              data-testid="input-proposal-name"
            />
          </label>
          <div className="mizan-ai-proposal-edit-row">
            <label>
              <span>المبلغ (د.ك)</span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={draft.amount}
                onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })}
                data-testid="input-proposal-amount"
              />
            </label>
            <label>
              <span>التاريخ</span>
              <input
                type="date"
                value={draft.dueDate}
                onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })}
                data-testid="input-proposal-date"
              />
            </label>
          </div>
          {draft.entryType === 'commitment' ? (
            <div className="mizan-ai-proposal-edit-row">
              <label>
                <span>النوع</span>
                <select
                  value={draft.kind}
                  onChange={(e) => setDraft({ ...draft, kind: e.target.value as MizanAiProposedEntry['kind'] })}
                >
                  <option value="installment">قسط</option>
                  <option value="subscription">اشتراك</option>
                  <option value="jamiyya">جمعية</option>
                </select>
              </label>
              <label>
                <span>الأقساط المتبقية</span>
                <input
                  type="number"
                  min="1"
                  max="360"
                  placeholder="اختياري"
                  value={draft.remainingInstallments ?? ''}
                  onChange={(e) => setDraft({ ...draft, remainingInstallments: e.target.value ? Number(e.target.value) : null })}
                />
              </label>
            </div>
          ) : (
            <label>
              <span>التصنيف</span>
              <input
                type="text"
                placeholder="طعام، مواصلات، تسوق..."
                value={draft.category ?? ''}
                onChange={(e) => setDraft({ ...draft, category: e.target.value || null })}
              />
            </label>
          )}
          <button type="button" className="mizan-ai-proposal-done-edit" onClick={() => setEditing(false)}>
            تم التعديل
          </button>
        </div>
      ) : (
        <div className="mizan-ai-proposal-rows">
          <div><span>الاسم</span><b>{draft.name}</b></div>
          <div><span>المبلغ</span><b>{money(draft.amount)} د.ك</b></div>
          <div>
            <span>{draft.entryType === 'commitment' ? 'النوع' : 'التصنيف'}</span>
            <b>{draft.entryType === 'commitment' ? kindLabels[draft.kind] : (draft.category || 'عام')}</b>
          </div>
          <div><span>{draft.entryType === 'commitment' ? 'موعد الدفع' : 'تاريخ الصرف'}</span><b>{draft.dueDate}</b></div>
          <div><span>التكرار</span><b>{draft.frequency === 'monthly' ? 'شهري' : 'مرة واحدة'}</b></div>
          {draft.remainingInstallments != null && (
            <div><span>الأقساط المتبقية</span><b>{draft.remainingInstallments} قسط</b></div>
          )}
        </div>
      )}

      <div className="mizan-ai-proposal-dest" role="group" aria-label="اختر مكان الإضافة">
        <button
          type="button"
          className={draft.entryType === 'commitment' ? 'active' : ''}
          onClick={() => setDraft({ ...draft, entryType: 'commitment', frequency: 'monthly' })}
          data-testid="button-proposal-as-commitment"
        >
          إضافة إلى التزاماتي
        </button>
        <button
          type="button"
          className={draft.entryType === 'expense' ? 'active' : ''}
          onClick={() => setDraft({ ...draft, entryType: 'expense', frequency: 'one-time' })}
          data-testid="button-proposal-as-expense"
        >
          إضافة إلى مصاريفي
        </button>
      </div>

      <div className="mizan-ai-proposal-actions">
        <button
          type="button"
          className="mizan-ai-proposal-confirm"
          disabled={saving}
          onClick={handleConfirm}
          data-testid="button-ai-confirm-entry"
        >
          {saving ? <LoaderCircle className="mizan-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
          <span>تأكيد الحفظ</span>
        </button>
        <button
          type="button"
          className="mizan-ai-proposal-edit-btn"
          disabled={saving}
          onClick={() => setEditing((v) => !v)}
          data-testid="button-ai-edit-entry"
        >
          <Pencil aria-hidden="true" />
          <span>{editing ? 'معاينة' : 'تعديل'}</span>
        </button>
        <button
          type="button"
          className="mizan-ai-proposal-cancel"
          disabled={saving}
          onClick={() => onCancel?.(messageId)}
          data-testid="button-ai-cancel-entry"
        >
          إلغاء
        </button>
      </div>
    </div>
  );
}

export default MizanAiAssistant;
