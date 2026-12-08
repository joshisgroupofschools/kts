import { CashExpense, CashHandover, CashHandoverChannel, PaymentTransaction } from '../types';

export const CASH_CLOSING_START_DATE = '2026-11-14';
export const CASH_HANDOVER_START_DATE = '2026-11-16';
export const CASH_OPENING_BALANCE = 3155;
export const DEFAULT_CASH_EXPENSE_HEADS = ['Maintenance', 'Stationery', 'Transport', 'Miscellaneous'];
export const PRIOR_HANDOVER_START_DATE = '2026-05-01';
export const PRIOR_HANDOVER_END_DATE = '2026-11-13';
export const PRIOR_JOSHI_HANDOVER = 3_417_875;
export const PRIOR_RAJESH_HANDOVER = 1_284_443;

export function isCashCancelled(entry: { isCancelled?: unknown; isDeleted?: unknown }): boolean {
  const isTrue = (value: unknown) => value === true || String(value).toLowerCase() === 'true';
  return isTrue(entry.isCancelled) || isTrue(entry.isDeleted);
}

export interface DailyCashBalance {
  date: string;
  opening: number;
  received: number;
  feesReceived: number;
  miscGains: number;
  expenses: number;
  cashInHand: number;
  handover: number;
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

/** Derive each channel's daily closing balance directly from receipts and handovers. */
export function buildDailyCashBalances(
  transactions: PaymentTransaction[],
  expenses: CashExpense[],
  handovers: CashHandover[],
  endDate: string,
  channel: CashHandoverChannel = 'Cash',
  startDate = CASH_CLOSING_START_DATE,
): DailyCashBalance[] {
  const receiptTotals = new Map<string, number>();
  transactions.forEach((transaction) => {
    const date = String(transaction.date || '').slice(0, 10);
    const receiptChannel: CashHandoverChannel = transaction.paymentMode === 'Cash' ? 'Cash' : 'Online';
    if (receiptChannel !== channel || transaction.isCancelled || date < startDate || date > endDate) return;
    receiptTotals.set(date, (receiptTotals.get(date) || 0) + Number(transaction.amount || 0));
  });

  const gainTotals = new Map<string, number>();
  if (channel === 'Cash') {
    expenses.forEach((entry) => {
      const date = String(entry.date || '').slice(0, 10);
      if ((entry.entryType || 'EXPENSE') !== 'GAIN' || isCashCancelled(entry) || date < startDate || date > endDate) return;
      gainTotals.set(date, (gainTotals.get(date) || 0) + Number(entry.amount || 0));
    });
  }

  const expenseTotals = new Map<string, number>();
  if (channel === 'Cash') {
    expenses.forEach((expense) => {
      if ((expense.entryType || 'EXPENSE') === 'GAIN' || isCashCancelled(expense) || expense.date < startDate || expense.date > endDate) return;
      expenseTotals.set(expense.date, (expenseTotals.get(expense.date) || 0) + Number(expense.amount || 0));
    });
  }

  const joshiTotals = new Map<string, number>();
  const rajeshTotals = new Map<string, number>();
  handovers.forEach((handover) => {
    // Older records predate the channel field and belong to the cash register.
    const handoverChannel = handover.channel || 'Cash';
    if (isCashCancelled(handover) || handoverChannel !== channel || handover.date < startDate || handover.date > endDate) return;
    const totals = handover.recipient === 'Mr. Joshi' ? joshiTotals : rajeshTotals;
    totals.set(handover.date, (totals.get(handover.date) || 0) + Number(handover.amount || 0));
  });

  let opening = channel === 'Cash' ? CASH_OPENING_BALANCE : 0;
  return dateSequence(startDate, endDate).map((date) => {
    const feesReceived = receiptTotals.get(date) || 0;
    const miscGains = gainTotals.get(date) || 0;
    const received = feesReceived + miscGains;
    const expensesForDay = expenseTotals.get(date) || 0;
    const joshiHandover = joshiTotals.get(date) || 0;
    const rajeshHandover = rajeshTotals.get(date) || 0;
    const cashInHand = opening + received - expensesForDay;
    const handover = joshiHandover + rajeshHandover;
    const closing = cashInHand - handover;
    const row = { date, opening, received, feesReceived, miscGains, expenses: expensesForDay, cashInHand, handover, joshiHandover, rajeshHandover, closing };
    opening = closing;
    return row;
  });
}

export interface CashPeriodSummary {
  opening: number;
  feesReceived: number;
  miscGains: number;
  received: number;
  expenses: number;
  handover: number;
  closing: number;
}

/** Summarize a selected period, carrying forward the balance before its first day. */
export function buildCashPeriodSummary(
  transactions: PaymentTransaction[],
  expenses: CashExpense[],
  handovers: CashHandover[],
  fromDate: string,
  toDate: string,
  channel: CashHandoverChannel,
): CashPeriodSummary {
  if (!fromDate || !toDate || fromDate > toDate || toDate < CASH_CLOSING_START_DATE) {
    return { opening: 0, feesReceived: 0, miscGains: 0, received: 0, expenses: 0, handover: 0, closing: 0 };
  }
  const rows = buildDailyCashBalances(transactions, expenses, handovers, toDate, channel);
  const opening = rows.find((row) => row.date === fromDate)?.opening ?? 0;
  const feesReceived = transactions.reduce((sum, transaction) => {
    const date = String(transaction.date || '').slice(0, 10);
    const transactionChannel: CashHandoverChannel = transaction.paymentMode === 'Cash' ? 'Cash' : 'Online';
    return sum + (!transaction.isCancelled && transactionChannel === channel && date >= fromDate && date <= toDate ? Number(transaction.amount || 0) : 0);
  }, 0);
  const miscGains = channel === 'Cash' ? expenses.reduce((sum, entry) =>
    sum + ((entry.entryType || 'EXPENSE') === 'GAIN' && !isCashCancelled(entry) && entry.date >= fromDate && entry.date <= toDate ? Number(entry.amount || 0) : 0), 0) : 0;
  const periodExpenses = channel === 'Cash' ? expenses.reduce((sum, entry) =>
    sum + ((entry.entryType || 'EXPENSE') !== 'GAIN' && !isCashCancelled(entry) && entry.date >= fromDate && entry.date <= toDate ? Number(entry.amount || 0) : 0), 0) : 0;
  const handover = handovers.reduce((sum, entry) => {
    const entryChannel = entry.channel || 'Cash';
    return sum + (!isCashCancelled(entry) && entryChannel === channel && entry.date >= fromDate && entry.date <= toDate ? Number(entry.amount || 0) : 0);
  }, 0);
  const received = feesReceived + miscGains;
  return { opening, feesReceived, miscGains, received, expenses: periodExpenses, handover, closing: opening + received - periodExpenses - handover };
}

/** Cash available for a handover allocated to one collection date.
 * Later physical handovers already allocated against that date reserve the funds;
 * handovers made on or before that date are already reflected in its closing.
 */
export function getCashAvailableAgainstDate(
  transactions: PaymentTransaction[],
  expenses: CashExpense[],
  handovers: CashHandover[],
  againstDate: string,
  channel: CashHandoverChannel,
  excludeHandoverId?: string,
): number {
  const consideredHandovers = excludeHandoverId ? handovers.filter((handover) => handover.id !== excludeHandoverId) : handovers;
  const rows = buildDailyCashBalances(transactions, expenses, consideredHandovers, againstDate, channel);
  const closingOnDate = rows[rows.length - 1]?.closing || 0;
  const reservedByLaterHandovers = consideredHandovers.reduce((total, handover) => {
    const handoverChannel = handover.channel || 'Cash';
    const handoverAgainstDate = handover.againstDate || handover.date;
    if (
      isCashCancelled(handover) || handoverChannel !== channel ||
      handoverAgainstDate !== againstDate || handover.date <= againstDate
    ) return total;
    return total + Number(handover.amount || 0);
  }, 0);
  return Math.max(0, closingOnDate - reservedByLaterHandovers);
}
