import React, { useMemo } from 'react';
import type { PaymentTransaction } from '../types';
import { formatCurrency, formatDate } from '../utils/numberToWords';
import { getDuplicateReceiptGroups } from '../utils/receiptAudit';

export const FlaggedReceiptsView: React.FC<{ transactions: PaymentTransaction[]; currencySymbol: string }> = ({ transactions, currencySymbol }) => {
  const groups = useMemo(() => getDuplicateReceiptGroups(transactions), [transactions]);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <p className="border-b border-slate-200 px-4 py-3 text-sm text-slate-600">These receipt numbers are on more than one payment, mostly brothers and sisters who paid together. Each child has their own amount.</p>
      {!groups.length ? <p className="p-8 text-center text-sm text-slate-500">No receipt number is used twice.</p> : (
        <ul className="divide-y divide-slate-200">{groups.map(([receiptNo, entries]) => (
          <li key={receiptNo} className="grid gap-2 px-4 py-3 sm:grid-cols-[180px_1fr]">
            <div><div className="font-bold">Receipt {receiptNo}</div><div className="text-sm text-slate-500">Total {formatCurrency(entries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0), currencySymbol)}</div></div>
            <div className="space-y-1">{entries.map((entry) => <div key={entry.id} className="grid grid-cols-[1fr_auto] gap-x-4 text-sm sm:grid-cols-[1fr_110px_110px_80px]"><span className="font-semibold">{entry.studentName} <span className="font-normal text-slate-500">{entry.studentClass} · {entry.studentRollNo}</span></span><span className="hidden text-slate-600 sm:block">{formatDate(String(entry.date).split(' ')[0])}</span><span className="hidden text-slate-600 sm:block">{entry.paymentMode}</span><span className="text-right font-bold tabular-nums">{formatCurrency(entry.amount, currencySymbol)}</span></div>)}</div>
          </li>))}</ul>)}
    </section>
  );
};
