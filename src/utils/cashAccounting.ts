import { CashExpense, CashHandover, CashHandoverChannel, PaymentTransaction } from '../types';
import { cashPart } from './analyticsEngine';

export const CASH_CLOSING_START_DATE = '2026-11-14';
export const CASH_HANDOVER_START_DATE = '2026-11-16';
export const CASH_OPENING_BALANCE = 3155;
export const DEFAULT_CASH_EXPENSE_HEADS = ['Maintenance', 'Stationery', 'Transport', 'Miscellaneous'];
export const PRIOR_HANDOVER_START_DATE = '2026-05-01';
export const PRIOR_HANDOVER_END_DATE = '2026-11-13';
export const PRIOR_JOSHI_HANDOVER = 3_397_875;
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
    if (transaction.isCancelled || date < startDate || date > endDate) return;
    // One receipt can be paid partly in cash and partly online.
    const cash = cashPart(transaction);
    const part = channel === 'Cash' ? cash : Number(transaction.amount || 0) - cash;
    if (part) receiptTotals.set(date, (receiptTotals.get(date) || 0) + part);
  });

  const gainTotals = new Map<string, number>();
  expenses.forEach((entry) => {
    const date = String(entry.date || '').slice(0, 10);
    if (entry.entryType !== 'GAIN' || (entry.channel || 'Cash') !== channel || isCashCancelled(entry) || date < startDate || date > endDate) return;
    gainTotals.set(date, (gainTotals.get(date) || 0) + Number(entry.amount || 0));
  });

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
  expenses: number;
  handover: number;
  closing: number;
}

/** One period of the daily balances: what it began with, what came and went, what is left. */
export function summarizeCashDays(rows: DailyCashBalance[], fromDate: string, toDate: string): CashPeriodSummary {
  const period = rows.filter((row) => row.date >= fromDate && row.date <= toDate);
  const sum = (field: 'feesReceived' | 'miscGains' | 'expenses' | 'handover') => period.reduce((total, row) => total + row[field], 0);
  return {
    opening: period[0]?.opening ?? 0,
    feesReceived: sum('feesReceived'),
    miscGains: sum('miscGains'),
    expenses: sum('expenses'),
    handover: sum('handover'),
    closing: period[period.length - 1]?.closing ?? 0,
  };
}

export type CashAccountType = 'GAIN' | 'EXPENSE' | 'HANDOVER';

/** Fee-free money received, money spent and handovers, read as one kind of entry. */
export interface CashAccountEntry {
  id: string;
  type: CashAccountType;
  voucherNo: string;
  date: string;
  channel: CashHandoverChannel;
  person: string;
  head: string;
  remarks: string;
  amount: number;
  cancelled: boolean;
  /** Dated before the register began, so the starting balance already includes it. */
  beforeStart: boolean;
  createdAt: string;
}

export function buildCashAccountEntries(expenses: CashExpense[], handovers: CashHandover[]): CashAccountEntry[] {
  // Handovers saved before voucher numbers existed take the free numbers in date order.
  const ordered = handovers.slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.id.localeCompare(b.id));
  const used = new Set(ordered.map((item) => Number(String(item.voucherNo || '').match(/^HND-(\d+)$/i)?.[1] || 0)));
  let next = 1;
  const given = ordered.map((item): CashAccountEntry => {
    let voucherNo = item.voucherNo || '';
    if (!voucherNo) { while (used.has(next)) next++; used.add(next); voucherNo = `HND-${String(next).padStart(3, '0')}`; }
    return { id: item.id, type: 'HANDOVER', voucherNo, date: item.date, channel: item.channel || 'Cash', person: item.recipient, head: '', remarks: item.remarks || '', amount: Number(item.amount || 0), cancelled: isCashCancelled(item), beforeStart: item.date < CASH_CLOSING_START_DATE, createdAt: String(item.createdAt || '') };
  });
  const rest = expenses.map((item): CashAccountEntry => ({ id: item.id, type: item.entryType === 'GAIN' ? 'GAIN' : 'EXPENSE', voucherNo: item.voucherNo, date: item.date, channel: item.entryType === 'GAIN' && item.channel === 'Online' ? 'Online' : 'Cash', person: item.paidTo, head: item.expenseHead, remarks: item.remarks || '', amount: Number(item.amount || 0), cancelled: isCashCancelled(item), beforeStart: item.date < CASH_CLOSING_START_DATE, createdAt: String(item.createdAt || '') }));
  return [...given, ...rest].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}
