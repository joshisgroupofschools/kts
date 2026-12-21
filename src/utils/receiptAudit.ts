import type { PaymentTransaction } from '../types';

export const getDuplicateReceiptGroups = (transactions: PaymentTransaction[]) => {
  const groups = new Map<string, PaymentTransaction[]>();
  transactions.forEach((transaction) => {
    const receiptNo = String(transaction.receiptNo ?? '').trim();
    if (!receiptNo) return;
    groups.set(receiptNo, [...(groups.get(receiptNo) || []), transaction]);
  });
  return Array.from(groups.entries())
    .filter(([, entries]) => entries.length > 1)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
};
