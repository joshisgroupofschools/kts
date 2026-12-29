import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Lock, MessageCircle, MessageSquare, Printer, Search } from 'lucide-react';
import type { DayCloseRecord, PaymentTransaction, SchoolProfile, Student, StudentFinancialSummary } from '../types';
import { countWorkingDaysExcludingSundays, getCollectionDeadlineTenth, getKolkataToday } from '../utils/dateUtils';
import { compareOfficialInstallmentOrder, getShortInstallmentName, getSmsHref, normalizePhoneNumber } from '../utils/installmentFormatter';
import { formatCurrency, formatDate, getNextMultipleOfFiveDate } from '../utils/numberToWords';
import { cashPart, onlinePart } from '../utils/analyticsEngine';

interface ReceiptsPageProps {
  startDate: string;
  transactions: PaymentTransaction[];
  students: Student[];
  studentSummaries: Record<string, StudentFinancialSummary>;
  schoolProfile: SchoolProfile;
  dayCloseRecords: Record<string, DayCloseRecord>;
  onCloseDay: (record: DayCloseRecord) => Promise<void>;
  onReopenDay: (date: string) => Promise<void>;
  onUpdateSlip: (transactionId: string, slipGiven: boolean, permissionDate?: string) => Promise<void>;
  onOpenReceipt: (transaction: PaymentTransaction) => void;
  onCancelReceipt: (transactionId: string, reason: string) => Promise<void>;
  readOnly: boolean;
  /** False for a school that keeps no slip or card record. */
  givesSlips: boolean;
  isDataCurrent: boolean;
}

/** Up to this much due, the child still gets the ID card. */
const ID_CARD_LIMIT = 1000;

function confirmationText(tx: PaymentTransaction, balance: number, balanceDate: string): string {
  const lines = [`Dear Parent, we have received a fee payment of ₹${Number(tx.amount || 0).toLocaleString('en-IN')} for ${tx.studentName} (${tx.studentClass}).`, '', `Receipt No.: ${tx.receiptNo}`, `Payment Mode: ${tx.paymentMode}`];
  if (tx.paymentMode === 'UPI' && tx.referenceNo) lines.push(`UPI reference (last 5 digits): ${tx.referenceNo}`);
  lines.push(`Balance Due till ${formatDate(balanceDate)}: ₹${Number(balance || 0).toLocaleString('en-IN')}`, '', 'Thank you.');
  return lines.join('\n');
}

const iconButton = 'inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40';

/** A typed date changes at every key, so it is saved only after the typing stops. */
const PermissionDate: React.FC<{ value: string; from: string; disabled: boolean; onSave: (date: string) => void }> = ({ value, from, disabled, onSave }) => {
  const [text, setText] = useState(value), timer = useRef(0), save = useRef(onSave);
  save.current = onSave;
  useEffect(() => { setText(value); }, [value]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const change = (next: string) => {
    setText(next); window.clearTimeout(timer.current);
    if (next >= from && next < '2100' && next !== value) timer.current = window.setTimeout(() => save.current(next), 1200);
  };
  return <input type="date" aria-label="Permission till" min={from} disabled={disabled} value={text} onChange={(event) => change(event.target.value)} className="min-h-10 w-[140px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold" />;
};

export const ReceiptsPage: React.FC<ReceiptsPageProps> = ({ startDate, transactions, students, studentSummaries, schoolProfile, dayCloseRecords, onCloseDay, onReopenDay, onUpdateSlip, onOpenReceipt, onCancelReceipt, readOnly, givesSlips, isDataCurrent }) => {
  const symbol = schoolProfile?.currencySymbol || '₹';
  const [fromDate, setFromDate] = useState(startDate);
  const [toDate, setToDate] = useState(startDate);
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<'ALL' | 'Cash' | 'UPI' | 'Link Payment' | 'Other'>('ALL');
  const [onlyPending, setOnlyPending] = useState(false);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState<PaymentTransaction | null>(null);
  const [reason, setReason] = useState('');
  const today = getKolkataToday();
  useEffect(() => { setFromDate(startDate); setToDate(startDate); }, [startDate]);

  const start = fromDate <= toDate ? fromDate : toDate;
  const end = fromDate <= toDate ? toDate : fromDate;
  const oneDay = start === end;
  const money = (value: number) => formatCurrency(value, symbol);
  const studentById = useMemo(() => new Map(students.map((student) => [student.id, student])), [students]);

  const rows = useMemo(() => transactions
    .filter((tx) => { const day = String(tx.date || '').slice(0, 10); return !tx.isCancelled && day >= start && day <= end; })
    .map((tx) => {
      const dueNow = (studentSummaries[tx.studentId]?.installments || []).reduce((sum, item) => sum + (item.dueDate <= end ? Math.max(0, item.balanceAmount) : 0), 0);
      return { tx, dueNow, student: studentById.get(tx.studentId), needsDate: dueNow > ID_CARD_LIMIT, done: !givesSlips || dueNow <= 0.01 || tx.permissionUpdated === true || (dueNow <= ID_CARD_LIMIT && tx.slipGiven === true) };
    })
    .sort((a, b) => b.tx.date.localeCompare(a.tx.date) || String(b.tx.receiptNo).localeCompare(String(a.tx.receiptNo), undefined, { numeric: true })), [transactions, start, end, studentSummaries, studentById, givesSlips]);

  const pending = rows.filter((row) => !row.done).length;
  const totals = rows.reduce((sum, { tx }) => ({ all: sum.all + Number(tx.amount || 0), cash: sum.cash + cashPart(tx), online: sum.online + onlinePart(tx) }), { all: 0, cash: 0, online: 0 });
  const other = Math.max(0, totals.all - totals.cash - totals.online);

  // One day: dues divided by the working days left until the 10th.
  const target = useMemo(() => {
    const dueOn = (date: string) => Object.values(studentSummaries).reduce((sum, summary) => summary.student.isActive === false ? sum : sum + summary.installments.reduce((all, item) => all + (item.balanceAmount > 0 && item.dueDate <= date ? item.balanceAmount : 0), 0), 0);
    let sum = 0;
    const cursor = new Date(`${start}T00:00:00Z`), last = new Date(`${end}T00:00:00Z`);
    for (let days = 0; cursor <= last && days < 400; days++, cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      if (cursor.getUTCDay() === 0 && !oneDay) continue;
      const day = cursor.toISOString().slice(0, 10);
      sum += Math.ceil(dueOn(day) / Math.max(1, countWorkingDaysExcludingSundays(cursor, new Date(`${getCollectionDeadlineTenth(day)}T00:00:00Z`))));
    }
    return sum;
  }, [studentSummaries, start, end, oneDay]);

  const query = search.trim().toLowerCase();
  const shown = rows.filter(({ tx, done }) => (!onlyPending || !done)
    && (mode === 'ALL' || (mode === 'Other' ? !['Cash', 'UPI', 'Link Payment'].includes(tx.paymentMode) : tx.paymentMode === mode))
    && (!query || [tx.studentName, tx.studentRollNo, tx.studentClass, tx.receiptNo, tx.referenceNo].some((value) => String(value || '').toLowerCase().includes(query))));

  const closeKey = oneDay ? start : `${start}_to_${end}`;
  const closed = dayCloseRecords[closeKey];
  const run = async (key: string, action: () => Promise<void>) => {
    if (saving) return;
    setSaving(key); setError('');
    try { await action(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'This was not saved. Please try again.'); } finally { setSaving(''); }
  };
  const closeDay = () => run('close', () => onCloseDay({
    date: closeKey, closedAt: new Date().toISOString(), closedBy: 'Accounts', target, totalAchieved: totals.all,
    achievedPercent: target > 0 ? Math.min(999, (totals.all / target) * 100) : 0, cashTotal: totals.cash, upiTotal: totals.online, otherTotal: other,
    totalReceiptsCount: rows.length, notes: `Closed with ${rows.length} receipts.`,
  }));

  return (
    <div id="page-todays-receipts" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-xl font-extrabold tracking-tight">Receipts</h1><p className="text-sm text-slate-500">{oneDay ? formatDate(start) : `${formatDate(start)} to ${formatDate(end)}`}{closed ? ' · day closed' : ''}</p></div>
        <div className="no-print flex flex-wrap items-end gap-2">
          <label className="field-label w-[150px]">From<input type="date" max={today} value={fromDate} onChange={(event) => { if (!event.target.value) return; const both = fromDate === toDate; setFromDate(event.target.value); if (both) setToDate(event.target.value); }} className="field-input" /></label>
          <label className="field-label w-[150px]">To<input type="date" max={today} value={toDate} onChange={(event) => { if (event.target.value) setToDate(event.target.value); }} className="field-input" /></label>
          <button type="button" onClick={() => window.print()} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Printer className="h-4 w-4" />Print list</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 lg:grid-cols-4">
        {([['Received', totals.all, `${rows.length} receipt${rows.length === 1 ? '' : 's'}`], ['Cash', totals.cash, ''], ['Online', totals.online, other > 0 ? `Other ${money(other)}` : ''], [oneDay ? 'Target for the day' : 'Target for these days', target, target > 0 ? `${Math.round((totals.all / target) * 100)}% done` : '']] as [string, number, string][]).map(([label, value, note], index) => (
          <div key={label} className="work-card" style={{ '--edge': ['#009b68', '#7a5bb8', '#2f6fc0', '#e0912d'][index] } as React.CSSProperties}><strong>{label}</strong><b className="block">{money(value)}</b>{note && <small>{note}</small>}</div>
        ))}
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{error}</div>}

      <section className="rounded-2xl border border-slate-200 bg-white">
        <div className="no-print flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
          <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input type="search" aria-label="Search receipts" placeholder="Name, class or receipt no" value={search} onChange={(event) => setSearch(event.target.value)} className="field-input" style={{ paddingLeft: '2.25rem' }} /></div>
          <select aria-label="Payment mode" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)} className="min-h-10 cursor-pointer rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-700"><option value="ALL">Cash and online</option><option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Link Payment">Online link</option><option value="Other">Other</option></select>
          {!readOnly && givesSlips && <button type="button" aria-pressed={onlyPending} onClick={() => setOnlyPending((value) => !value)} className={`min-h-10 cursor-pointer rounded-lg border px-3 text-sm font-semibold ${onlyPending ? 'border-amber-600 bg-amber-100 text-amber-950' : 'border-slate-300 bg-white text-slate-700'}`}>Slip or card pending ({pending})</button>}
          {!readOnly && <div className="ml-auto">{closed
            ? <button type="button" disabled={!!saving || !isDataCurrent} onClick={() => run('close', () => onReopenDay(closeKey))} className="min-h-10 cursor-pointer rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 disabled:opacity-50">{saving === 'close' ? 'Opening…' : 'Open this day again'}</button>
            : <button type="button" disabled={!!saving || !isDataCurrent || !rows.length || pending > 0} title={pending > 0 ? 'Mark every slip or card first' : undefined} onClick={() => void closeDay()} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-500"><Lock className="h-4 w-4" />{saving === 'close' ? 'Closing…' : oneDay ? 'Close the day' : 'Close these days'}</button>}</div>}
        </div>

        {!shown.length ? <p className="px-4 py-12 text-center text-sm text-slate-500">{rows.length ? 'No receipt matches what you chose above.' : 'No receipts on this date.'}</p> : (
          <ul className="divide-y divide-slate-200">
            {shown.map(({ tx, dueNow, student, needsDate, done }) => {
              const permissionDate = tx.permissionDate || (student?.permissionExpiresAt && student.permissionExpiresAt >= today ? student.permissionExpiresAt : '') || getNextMultipleOfFiveDate(end >= today ? end : today);
              const allocated = (tx.allocations || []).reduce((sum, item) => sum + Number(item.allocatedAmount || 0), 0);
              const message = confirmationText(tx, dueNow, end), phone = normalizePhoneNumber(student?.phone), sms = getSmsHref(student?.phone, message);
              const busy = saving === tx.id, locked = !!saving || !isDataCurrent;
              const choice = (given: boolean, label: string) => {
                const active = given ? tx.slipGiven === true : tx.permissionUpdated === true && !tx.slipGiven;
                return <button type="button" disabled={locked} aria-pressed={active} onClick={() => run(tx.id, () => onUpdateSlip(tx.id, given, needsDate ? permissionDate : undefined))} className={`min-h-10 cursor-pointer rounded-lg border px-3 text-sm font-semibold disabled:cursor-default ${active ? given ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-700 bg-slate-700 text-white' : 'border-slate-300 bg-white text-slate-700 disabled:opacity-50'}`}>{label}</button>;
              };
              return (
                <li key={tx.id} className={`grid gap-x-5 gap-y-2.5 px-4 py-3.5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.3fr)_minmax(0,1.5fr)_auto] md:items-center ${!readOnly && !done ? 'bg-amber-50/60' : ''}`}>
                  <div className="flex items-start justify-between gap-3 md:block">
                    <div className="min-w-0"><div className="font-bold">{tx.studentName}</div><div className="text-sm text-slate-500">{tx.studentClass}{tx.studentRollNo ? ` · ${tx.studentRollNo}` : ''}</div></div>
                    <div className="shrink-0 text-right md:mt-1 md:text-left"><span className="text-base font-extrabold tabular-nums text-emerald-800">{money(tx.amount)}</span> <span className="text-sm text-slate-500">{tx.paymentMode === 'Link Payment' ? 'Online' : tx.paymentMode}{tx.referenceNo ? ` ${tx.referenceNo}` : ''}</span></div>
                  </div>
                  <div className="text-sm text-slate-600"><div className="font-semibold text-slate-800">{tx.receiptNo} · {oneDay ? tx.date.split(' ')[1] || '' : formatDate(tx.date.split(' ')[0])}</div>
                    {[...(tx.allocations || [])].sort(compareOfficialInstallmentOrder).map((item, index) => <div key={index} className="flex justify-between gap-2"><span className="min-w-0 truncate">{getShortInstallmentName(item.headName, item.installmentNumber, item.totalInstallments, item.dueDate)}</span><span className="tabular-nums">{money(item.allocatedAmount)}</span></div>)}
                    {tx.amount - allocated > 0.01 && <div>Not split by month: {money(tx.amount - allocated)}</div>}
                  </div>
                  <div className="text-sm"><div className={dueNow > 0 ? 'font-semibold text-rose-800' : 'font-semibold text-emerald-800'}>{dueNow > 0 ? `${money(dueNow)} still due` : 'Nothing due now'}</div>
                    {!readOnly && dueNow > 0.01 && <div className="no-print mt-1.5 flex flex-wrap items-center gap-2">
                      {needsDate && <PermissionDate from={tx.date.slice(0, 10)} disabled={locked} value={permissionDate} onSave={(next) => void run(tx.id, () => onUpdateSlip(tx.id, tx.slipGiven === true, next))} />}
                      {givesSlips && <>{choice(true, needsDate ? 'Slip given' : 'ID card given')}{choice(false, 'Not given')}</>}{busy && <span className="text-slate-500">Saving…</span>}
                    </div>}
                  </div>
                  <div className="no-print flex gap-1.5 md:justify-end">
                    <button type="button" onClick={() => onOpenReceipt(tx)} title="Open and print receipt" aria-label="Open and print receipt" className={iconButton}><Printer className="h-4 w-4" /></button>
                    {phone && <a href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" title="Send on WhatsApp" aria-label="Send on WhatsApp" className={iconButton}><MessageCircle className="h-4 w-4 text-emerald-700" /></a>}
                    {sms && <a href={sms} title="Send SMS" aria-label="Send SMS" className={iconButton}><MessageSquare className="h-4 w-4" /></a>}
                    {!readOnly && <button type="button" disabled={locked} onClick={() => { setCancelling(tx); setReason(''); }} title="Cancel receipt" aria-label="Cancel receipt" className={iconButton}><Ban className="h-4 w-4 text-rose-700" /></button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {cancelling && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="cancel-receipt-title">
          <form className="w-full max-w-md rounded-2xl bg-white p-5" onSubmit={(event) => { event.preventDefault(); const tx = cancelling; if (!reason.trim()) return; setCancelling(null); void run(tx.id, () => onCancelReceipt(tx.id, reason.trim())); }}>
            <h2 id="cancel-receipt-title" className="text-lg font-bold">Cancel receipt {cancelling.receiptNo}?</h2>
            <p className="mt-1 text-sm text-slate-600">{cancelling.studentName} · {money(cancelling.amount)}. The amount goes back to the student's dues. The receipt stays in the records as cancelled.</p>
            <label className="field-label mt-4">Reason<input autoFocus required value={reason} onChange={(event) => setReason(event.target.value)} className="field-input" /></label>
            <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setCancelling(null)} className="min-h-10 cursor-pointer rounded-lg px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100">Keep it</button><button type="submit" disabled={!reason.trim()} className="min-h-10 cursor-pointer rounded-lg bg-rose-700 px-4 text-sm font-bold text-white disabled:opacity-40">Cancel receipt</button></div>
          </form>
        </div>
      )}
    </div>
  );
};
