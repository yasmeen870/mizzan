import type { Commitment, Expense } from '../MizanHome';

export type GuestData = {
  salary: number | null;
  commitments: Commitment[];
  expenses: Expense[];
};

const storageKey = 'mizan.guest-data.v1';

export const emptyGuestData = (): GuestData => ({
  salary: null,
  commitments: [],
  expenses: [],
});

function isMoney(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function normalizeCommitments(value: unknown): Commitment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate): Commitment[] => {
    if (!candidate || typeof candidate !== 'object') return [];
    const row = candidate as Record<string, unknown>;
    if (
      typeof row.id !== 'string' ||
      typeof row.name !== 'string' ||
      !isMoney(row.amount) ||
      typeof row.dueDate !== 'string' ||
      !['subscription', 'jamiyya', 'installment'].includes(String(row.kind)) ||
      !['monthly', 'one-time'].includes(String(row.frequency))
    ) {
      return [];
    }
    return [{
      id: row.id,
      name: row.name.slice(0, 80),
      amount: row.amount,
      dueDate: row.dueDate,
      kind: row.kind as Commitment['kind'],
      frequency: row.frequency as Commitment['frequency'],
      isSample: false,
    }];
  });
}

function normalizeExpenses(value: unknown): Expense[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate): Expense[] => {
    if (!candidate || typeof candidate !== 'object') return [];
    const row = candidate as Record<string, unknown>;
    if (
      typeof row.id !== 'string' ||
      typeof row.name !== 'string' ||
      !isMoney(row.amount) ||
      typeof row.spentAt !== 'string' ||
      !(row.commitmentId === null || typeof row.commitmentId === 'string') ||
      !(row.category === null || typeof row.category === 'string')
    ) {
      return [];
    }
    return [{
      id: row.id,
      name: row.name.slice(0, 80),
      amount: row.amount,
      spentAt: row.spentAt,
      category: typeof row.category === 'string' ? row.category.slice(0, 80) : null,
      commitmentId: typeof row.commitmentId === 'string' ? row.commitmentId : null,
      isSample: false,
    }];
  });
}

export function readGuestData(): GuestData {
  if (typeof window === 'undefined') return emptyGuestData();
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return emptyGuestData();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyGuestData();
    const data = parsed as Record<string, unknown>;
    return {
      salary: isMoney(data.salary) ? data.salary : null,
      commitments: normalizeCommitments(data.commitments),
      expenses: normalizeExpenses(data.expenses),
    };
  } catch {
    return emptyGuestData();
  }
}

export function writeGuestData(data: GuestData): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearGuestData(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}
