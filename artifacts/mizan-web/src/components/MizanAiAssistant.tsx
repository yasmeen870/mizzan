import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowUp, Check, CircleHelp, LoaderCircle, MessageCircle, ShieldCheck, Sparkles, X } from 'lucide-react';
import './MizanAiAssistant.css';

export type MizanAiMessage = {
  id: string;
  role: 'assistant' | 'user';
  content: string;
  assessment?: {
    verdictLabel: string;
    amount: number;
    remainingAfter: number;
  };
};

export type MizanAiContext = {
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
};

const money = (value: number) =>
  new Intl.NumberFormat('ar-KW', { maximumFractionDigits: 2 }).format(value);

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
}: MizanAiAssistantProps) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(open);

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
    <div className="mizan-ai-root" dir="rtl" lang="ar">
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
                <textarea
                  ref={inputRef}
                  value={value}
                  rows={1}
                  maxLength={1200}
                  placeholder="اكتب سؤالك باللهجة اللي تريحك..."
                  aria-label="رسالتك للمستشار الذكي"
                  onChange={(event) => {
                    setValue(event.target.value);
                    event.target.style.height = 'auto';
                    event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
                  }}
                  onKeyDown={handleKeyDown}
                  data-testid="input-ai-message"
                />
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

export default MizanAiAssistant;
