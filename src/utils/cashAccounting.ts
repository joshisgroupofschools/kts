import { CashExpense, CashHandover, PaymentTransaction } from '../types';

export const CASH_CLOSING_START_DATE = '2026-11-15';

export interface DailyCashBalance {
  date: string;
  opening: number;
  received: number;
  expenses: number;
  joshiHandover: number;
  rajeshHandover: number;
  closing: number;
}

function dateSequence(startDate: string, endDate: string): string[] {
  if (endDate < startDate) return [];
  const dates: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

/** Derive closing cash from receipts and editable source entries on every render. */
export function buildDailyCashBalances(
  transactions: PaymentTransaction[],
  expenses: CashExpense[],
  handovers: CashHandover[],
  endDate: string,
  startDate = CASH_CLOSING_START_DATE,
): DailyCashBalance[] {
  const receiptTotals = new Map<string, number>();
  transactions.forEach((transaction) => {
    const date = String(transaction.date || '').slice(0, 10);
    if (transaction.paymentMode !== 'Cash' || transaction.isCancelled || date < startDate || date > endDate) return;
    receiptTotals.set(date, (receiptTotals.get(date) || 0) + Number(transaction.amount || 0));
  });

  const expenseTotals = new Map<string, number>();
  expenses.forEach((expense) => {
    if (expense.date < startDate || expense.date > endDate) return;
    expenseTotals.set(expense.date, (expenseTotals.get(expense.date) || 0) + Number(expense.amount || 0));
  });

  const joshiTotals = new Map<string, number>();
  const rajeshTotals = new Map<string, number>();
  handovers.forEach((handover) => {
    if (handover.date < startDate || handover.date > endDate) return;
    const totals = handover.recipient === 'Mr. Joshi' ? joshiTotals : rajeshTotals;
    totals.set(handover.date, (totals.get(handover.date) || 0) + Number(handover.amount || 0));
  });

  let opening = 0;
  return dateSequence(startDate, endDate).map((date) => {
    const received = receiptTotals.get(date) || 0;
    const expensesForDay = expenseTotals.get(date) || 0;
    const joshiHandover = joshiTotals.get(date) || 0;
    const rajeshHandover = rajeshTotals.get(date) || 0;
    const closing = opening + received - expensesForDay - joshiHandover - rajeshHandover;
    const row = { date, opening, received, expenses: expensesForDay, joshiHandover, rajeshHandover, closing };
    opening = closing;
    return row;
  });
}
