import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useLocation } from 'wouter';
import { Bell, UserRound } from 'lucide-react';
import { useSendMizanAssistantMessage } from '@workspace/api-client-react';
import type { useMizanController } from '../hooks/use-mizan-controller';
import MizanAiAssistant, {
  type MizanAiContext,
  type MizanAiMessage,
  type MizanAiProposedEntry,
} from './MizanAiAssistant';

type MizanController = ReturnType<typeof useMizanController>;
type AssistantControls = { open: boolean; openAssistant: () => void };
type ConversationState = {
  userId: string | null;
  open: boolean;
  messages: MizanAiMessage[];
  error: string | null;
};

const AssistantControlsContext = createContext<AssistantControls | null>(null);
const emptyConversation = (userId: string | null): ConversationState => ({
  userId,
  open: false,
  messages: [],
  error: null,
});

export function useMizanAssistantControls() {
  const controls = useContext(AssistantControlsContext);
  if (!controls) throw new Error('Assistant controls are unavailable outside the Mizan app.');
  return controls;
}

export function MizanGlobalAssistant({
  controller,
  children,
}: {
  controller: MizanController;
  children: ReactNode;
}) {
  const userId = controller.mode === 'authenticated' ? controller.userId : null;
  const accountUsername = controller.profile?.username?.trim().replace(/^@/, '') || '';
  const accountLabel = accountUsername ? `@${accountUsername}` : 'حسابي';
  const [location, setLocation] = useLocation();
  const activeUserId = useRef(userId);
  activeUserId.current = userId;
  const [storedConversation, setStoredConversation] = useState(() => emptyConversation(userId));
  const conversation = storedConversation.userId === userId
    ? storedConversation
    : emptyConversation(userId);
  const assistantMutation = useSendMizanAssistantMessage();
  const previousUserId = useRef(userId);

  const updateConversation = useCallback((
    targetUserId: string,
    update: (current: ConversationState) => ConversationState,
  ) => {
    if (activeUserId.current !== targetUserId) return;
    setStoredConversation((current) => {
      const base = current.userId === targetUserId ? current : emptyConversation(targetUserId);
      return update(base);
    });
  }, []);

  useEffect(() => {
    if (previousUserId.current === userId) return;
    previousUserId.current = userId;
    setStoredConversation(emptyConversation(userId));
    assistantMutation.reset();
  }, [assistantMutation.reset, userId]);

  const monthKey = new Date().toISOString().slice(0, 7);
  const monthlyCommitments = controller.commitments.filter((item) =>
    item.frequency === 'monthly' || item.dueDate.slice(0, 7) === monthKey,
  );
  const currentMonthExpenses = controller.expenses.filter((item) =>
    item.spentAt.slice(0, 7) === monthKey,
  );
  const expensesTotal = currentMonthExpenses.reduce((sum, item) => sum + item.amount, 0);
  const linkedPaidAmount = monthlyCommitments.reduce((sum, commitment) => {
    const linkedExpenses = currentMonthExpenses
      .filter((expense) =>
        expense.commitmentId === commitment.id &&
        (expense.isLinkedPaidInstallment === true || (controller.mode === 'guest' && commitment.isPaid)),
      )
      .reduce((expenseSum, expense) => expenseSum + expense.amount, 0);
    return sum + Math.min(commitment.amount, linkedExpenses);
  }, 0);
  const commitmentsTotal = Math.max(
    0,
    monthlyCommitments.reduce((sum, item) => sum + item.amount, 0) - linkedPaidAmount,
  );
  const hasSalary = controller.profile?.salary != null && controller.profile.salary > 0;
  const displayName = controller.profile?.displayName?.trim() || controller.profile?.username?.trim() || '';
  const assistantContext: MizanAiContext = {
    displayName: displayName || null,
    salary: hasSalary ? (controller.profile?.salary ?? null) : null,
    remaining: hasSalary && controller.profile?.salary != null
      ? controller.profile.salary - commitmentsTotal - expensesTotal
      : null,
    commitmentsTotal,
    expensesTotal,
    linkedPaidAmount: 0,
    expensesCount: currentMonthExpenses.length,
    upcomingCommitments: controller.commitments
      .slice()
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 5)
      .map(({ name, amount, dueDate, kind, frequency }) => ({
        name,
        amount,
        dueDate,
        kind,
        frequency,
      })),
    isSampleData: Boolean(
      controller.profile?.isSample ||
      controller.jamiyya?.isSample ||
      controller.commitments.some((item) => item.isSample) ||
      controller.expenses.some((item) => item.isSample),
    ),
  };

  const openAssistant = useCallback(() => {
    if (!activeUserId.current) return;
    updateConversation(activeUserId.current, (current) => ({
      ...current,
      open: true,
      error: null,
    }));
  }, [updateConversation]);

  const setAssistantOpen = (open: boolean) => {
    if (!activeUserId.current) return;
    updateConversation(activeUserId.current, (current) => ({ ...current, open }));
  };

  const sendAssistantMessage = (message: string) => {
    const requestUserId = activeUserId.current;
    if (!requestUserId) return;
    const history = conversation.messages.slice(-10).map(({ role, content }) => ({ role, content }));
    updateConversation(requestUserId, (current) => ({
      ...current,
      error: null,
      messages: [...current.messages, { id: crypto.randomUUID(), role: 'user', content: message }],
    }));
    assistantMutation.mutate(
      { data: { message, history, context: assistantContext } },
      {
        onSuccess: (response) => {
          updateConversation(requestUserId, (current) => ({
            ...current,
            messages: [...current.messages, {
              id: crypto.randomUUID(),
              role: 'assistant',
              content: response.reply,
              assessment: response.assessment ? {
                verdictLabel: response.assessment.verdictLabel,
                amount: response.assessment.amount,
                remainingAfter: response.assessment.remainingAfter,
              } : undefined,
              proposedEntry: response.proposedEntry ? {
                entryType: response.proposedEntry.entryType,
                name: response.proposedEntry.name,
                amount: response.proposedEntry.amount,
                kind: response.proposedEntry.kind,
                category: response.proposedEntry.category ?? null,
                dueDate: response.proposedEntry.dueDate,
                frequency: response.proposedEntry.frequency,
                remainingInstallments: response.proposedEntry.remainingInstallments ?? null,
                alreadyPaid: response.proposedEntry.alreadyPaid ?? false,
              } : undefined,
              proposalStatus: response.proposedEntry ? 'pending' : undefined,
            }],
          }));
        },
        onError: (error) => {
          const apiError = error as { data?: { error?: string } };
          updateConversation(requestUserId, (current) => ({
            ...current,
            error: apiError.data?.error ?? 'تعذّر إرسال الرسالة. حاولي مرة أخرى بعد قليل.',
          }));
        },
      },
    );
  };

  const confirmAssistantProposal = async (
    messageId: string,
    entry: MizanAiProposedEntry,
  ): Promise<boolean> => {
    const requestUserId = activeUserId.current;
    if (!requestUserId) return false;
    const existingMatch = controller.commitments.find(
      (item) => !item.isSample && item.name.trim().toLowerCase() === entry.name.trim().toLowerCase(),
    );

    let saved = false;
    if (entry.alreadyPaid && existingMatch && controller.onToggleCommitmentPaid) {
      if (!existingMatch.isPaid) {
        const result = await controller.onToggleCommitmentPaid(existingMatch);
        saved = result !== false;
      } else {
        saved = true;
      }
    } else if (entry.entryType === 'commitment') {
      const result = await controller.onAddCommitment({
        name: entry.name,
        kind: entry.kind,
        amount: entry.amount,
        dueDate: entry.dueDate,
        frequency: entry.frequency,
        remainingInstallments: entry.remainingInstallments ?? null,
        category: entry.category ?? null,
        isPaid: Boolean(entry.alreadyPaid),
        isSample: false,
      });
      saved = result !== false;
    } else {
      const result = await controller.onAddExpense({
        name: entry.name,
        amount: entry.amount,
        spentAt: entry.dueDate,
        category: entry.category ?? null,
        commitmentId: existingMatch ? existingMatch.id : null,
        isSample: false,
      });
      saved = result !== false;
    }

    if (saved) {
      updateConversation(requestUserId, (current) => ({
        ...current,
        messages: current.messages.map((message) =>
          message.id === messageId
            ? { ...message, proposalStatus: 'saved', savedAs: entry.entryType }
            : message,
        ),
      }));
    }
    return saved;
  };

  const cancelAssistantProposal = (messageId: string) => {
    const requestUserId = activeUserId.current;
    if (!requestUserId) return;
    updateConversation(requestUserId, (current) => ({
      ...current,
      messages: current.messages.map((message) =>
        message.id === messageId ? { ...message, proposalStatus: 'cancelled' } : message,
      ),
    }));
  };

  const controls = useMemo(
    () => ({ open: conversation.open, openAssistant }),
    [conversation.open, openAssistant],
  );
  const scrollToUpcoming = () => {
    const scroll = () => document.getElementById('mizan-upcoming')?.scrollIntoView({ behavior: 'smooth' });
    if (location === '/') {
      scroll();
      return;
    }
    setLocation('/');
    window.requestAnimationFrame(() => window.requestAnimationFrame(scroll));
  };
  return (
    <AssistantControlsContext.Provider value={controls}>
      <div className={`mizan-app-shell${userId ? ' has-global-assistant' : ''}`}>
        <div className="mizan-global-navigation">
          <div className="mizan-global-navigation-inner">
              <Link href="/" className="mizan-global-brand" aria-label="ميزان، الرئيسية" data-testid="link-global-brand">
                <img src={`${import.meta.env.BASE_URL}mizan-logo.png`} alt="" />
                <span>ميزان</span>
              </Link>
            <nav className="mizan-global-navigation-tabs" aria-label="التنقل الرئيسي">
              <Link href="/" aria-current={location === '/' ? 'page' : undefined} data-testid="link-home">الرئيسية</Link>
              <Link href="/commitments" aria-current={location === '/commitments' ? 'page' : undefined} data-testid="link-commitments">التزاماتي</Link>
              <Link href="/jamiyya" aria-current={location === '/jamiyya' ? 'page' : undefined} data-testid="link-jamiyya">الجمعية</Link>
                <span className="mizan-global-coming-soon" aria-label="التقارير، قريباً" aria-disabled="true" data-testid="nav-reports-soon">
                  <span>التقارير</span><small>قريباً</small>
                </span>
            </nav>
              <div className="mizan-global-actions" aria-label="أدوات الحساب">
                <button type="button" className="mizan-global-action" aria-label="الدفعات القادمة" onClick={scrollToUpcoming} data-testid="button-global-notifications">
                  <Bell aria-hidden="true" /><i aria-hidden="true" />
                  <span>التنبيهات</span>
                </button>
                <Link
                  href="/account"
                  className="mizan-global-action mizan-global-account-action"
                  aria-label={userId ? accountLabel : 'تسجيل الدخول'}
                  title={userId ? accountLabel : undefined}
                  data-testid="link-global-account"
                >
                  <UserRound aria-hidden="true" />
                  <span>{userId ? accountLabel : 'دخول'}</span>
                </Link>
              </div>
          </div>
        </div>
        <div className="mizan-global-navigation-spacer" aria-hidden="true" />
        {children}
        {userId && (
          <MizanAiAssistant
            key={userId}
            open={conversation.open}
            onOpenChange={setAssistantOpen}
            messages={conversation.messages}
            pending={assistantMutation.isPending}
            error={conversation.error}
            context={assistantContext}
            onSend={sendAssistantMessage}
            onConfirmProposal={confirmAssistantProposal}
            onCancelProposal={cancelAssistantProposal}
          />
        )}
      </div>
    </AssistantControlsContext.Provider>
  );
}
