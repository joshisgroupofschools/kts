import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Printer, Plus, Wallet, ReceiptText, X } from 'lucide-react';
import { CashEntryType, CashExpense, CashExpenseHead, CashHandover, CashHandoverChannel, CashHandoverRecipient, PaymentTransaction } from '../types';
import { buildCashPeriodSummary, CASH_CLOSING_START_DATE, CASH_HANDOVER_START_DATE, getCashBalanceAgainstDate, isCashCancelled, PRIOR_JOSHI_HANDOVER, PRIOR_RAJESH_HANDOVER } from '../utils/cashAccounting';
import { formatCurrency, numberToWords } from '../utils/numberToWords';

type ExpenseDraft = Omit<CashExpense, 'voucherNo' | 'createdAt' | 'updatedAt'>;
type HandoverDraft = Omit<CashHandover, 'createdAt' | 'updatedAt'>;
const RECIPIENTS: CashHandoverRecipient[] = ['Mr. Joshi', 'Mr. Rajesh'];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const money = (value: number, symbol: string) => formatCurrency(value, symbol);
const amountWords = (amount: number) => {
  const paiseTotal = Math.round(Number(amount || 0) * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  return `${numberToWords(rupees)}${paise ? ` and ${numberToWords(paise).replace(/ Rupees Only$/, '')} Paise` : ''}`;
};
const shortDate = (value: string) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const inputClass = 'min-h-9 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100';
const buttonClass = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50';

export function CashExpensesPage({ expenses, expenseHeads, currencySymbol, schoolName, schoolPhone, asOfDate, isSheetsConnected, onSave, onCancel, onAddExpenseHead, onBack, readOnly = false }: {
  expenses: CashExpense[]; expenseHeads: string[]; currencySymbol: string; schoolName: string; schoolPhone: string; asOfDate: string; isSheetsConnected: boolean;
  onSave: (expense: ExpenseDraft) => Promise<CashExpense>; onCancel: (expenseId: string) => Promise<void>; onAddExpenseHead: (head: string) => Promise<void>; onBack: () => void; readOnly?: boolean;
}) {
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [entryType, setEntryType] = useState<CashEntryType>('EXPENSE');
  const [paidTo, setPaidTo] = useState('');
  const [head, setHead] = useState<CashExpenseHead>('Maintenance');
  const [remarks, setRemarks] = useState('');
  const [newHead, setNewHead] = useState('');
  const [headBusy, setHeadBusy] = useState(false);
  const [showHeads, setShowHeads] = useState(false);
  const [expenseSort, setExpenseSort] = useState<{field:string; direction:'asc'|'desc'}>({field:'date',direction:'desc'});
  const [from, setFrom] = useState(CASH_CLOSING_START_DATE);
  const [to, setTo] = useState(asOfDate);
  const [filterHead, setFilterHead] = useState('ALL');
  const [filterType, setFilterType] = useState<'ALL' | CashEntryType>('ALL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saveAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  useEffect(() => setTo(asOfDate), [asOfDate]);
  const periodEntries = expenses.filter((item) => !isCashCancelled(item) && item.date >= CASH_CLOSING_START_DATE && item.date <= asOfDate);
  const periodExpenses = periodEntries.filter((item) => (item.entryType || 'EXPENSE') !== 'GAIN');
  const total = periodExpenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const totalGains = periodEntries.filter((item) => item.entryType === 'GAIN').reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const categoryTotals = expenseHeads.map((expenseHead) => ({
    expenseHead,
    total: periodExpenses.filter((item) => item.expenseHead === expenseHead).reduce((sum, item) => sum + Number(item.amount || 0), 0),
  }));
  const filtered = expenses.filter((item) => item.date >= from && item.date <= to && (filterHead === 'ALL' || item.expenseHead === filterHead) && (filterType === 'ALL' || (item.entryType || 'EXPENSE') === filterType)).sort((a,b) => {
    const left = String(a[expenseSort.field as keyof CashExpense] ?? '').toLocaleLowerCase();
    const right = String(b[expenseSort.field as keyof CashExpense] ?? '').toLocaleLowerCase();
    const result = expenseSort.field === 'amount' ? Number(a.amount)-Number(b.amount) : left.localeCompare(right, undefined, {numeric:true});
    return (expenseSort.direction === 'asc' ? result : -result) || b.date.localeCompare(a.date);
  });
  const toggleExpenseSort = (field:string) => setExpenseSort(current => ({field,direction:current.field===field&&current.direction==='asc'?'desc':'asc'}));
  const printVoucher = (expense: CashExpense) => printVoucherCopies({
    schoolName, schoolPhone, currencySymbol, title: expense.entryType === 'GAIN' ? 'MISCELLANEOUS CASH GAIN VOUCHER' : 'CASH EXPENSE VOUCHER', voucherNo: expense.voucherNo,
    date: expense.date, rows: [[expense.entryType === 'GAIN' ? 'Received From' : 'Paid To', expense.paidTo], [expense.entryType === 'GAIN' ? 'Gain Head' : 'Expense Head', expense.expenseHead], ['Entry Type', expense.entryType === 'GAIN' ? 'Miscellaneous Cash Gain' : 'Cash Expense'], ['Remarks', expense.remarks]],
    amount: expense.amount, amountWords: amountWords(expense.amount), leftSignature: 'AUTHORISED SIGNATORY', rightSignature: 'RECEIVER SIGNATURE',
  });
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!isSheetsConnected || busy) return;
    const value = Number(amount);
    if (!date || !Number.isFinite(value) || value <= 0 || !paidTo.trim() || !head.trim() || !remarks.trim()) return;
    const draft = { date, amount: value, paidTo: paidTo.trim(), expenseHead: head, remarks: remarks.trim(), entryType };
    const fingerprint = JSON.stringify(draft);
    if (!saveAttempt.current || saveAttempt.current.fingerprint !== fingerprint) {
      saveAttempt.current = { fingerprint, id: crypto.randomUUID() };
    }
    setBusy(true);
    try {
      const expense = await onSave({ id: saveAttempt.current.id, ...draft });
      saveAttempt.current = null;
      setAmount(''); setPaidTo(''); setRemarks(''); setEntryType('EXPENSE'); setHead('Maintenance'); printVoucher(expense);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save expense.');
    } finally { setBusy(false); }
  }
  async function addExpenseHead(event: React.FormEvent) {
    event.preventDefault();
    const normalized = newHead.trim().replace(/\s+/g, ' ');
    if (!normalized || expenseHeads.some((item) => item.toLocaleLowerCase() === normalized.toLocaleLowerCase())) return;
    setHeadBusy(true);
    try { await onAddExpenseHead(normalized); setHead(normalized); setNewHead(''); setShowHeads(false); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to add expense head.'); }
    finally { setHeadBusy(false); }
  }
  async function cancelExpense(expense: CashExpense) {
    if (isCashCancelled(expense) || !window.confirm(`Cancel voucher ${expense.voucherNo}? It will remain in the register and be excluded from cash totals.`)) return;
    try { await onCancel(expense.id); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to cancel voucher.'); }
  }
  return <section className="cash-page space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700">← Back</button><h1 className="text-xl font-bold text-slate-900">Cash Expenses</h1><p className="text-sm text-slate-500">Record and print cash expense or gain vouchers.</p></div><div className="grid grid-cols-2 gap-2"><div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-3"><div className="text-xs font-bold uppercase tracking-wide text-rose-700">Total Cash Expenses</div><div className="text-2xl font-bold text-rose-800">{money(total, currencySymbol)}</div></div><div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3"><div className="text-xs font-bold uppercase tracking-wide text-emerald-700">Misc. Cash Gains</div><div className="text-2xl font-bold text-emerald-800">{money(totalGains, currencySymbol)}</div></div></div></div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{categoryTotals.map(({expenseHead,total:headTotal})=><div key={expenseHead} className="rounded-lg border border-slate-200 bg-white px-4 py-3"><div className="text-xs font-semibold text-slate-500">{expenseHead}</div><div className="mt-1 font-bold tabular-nums text-slate-800">{money(headTotal,currencySymbol)}</div></div>)}</div>
    {!isSheetsConnected && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Cash expense entries are read-only until the updated Cash module is deployed and connected.</div>}
    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    {!readOnly && <div className="flex justify-end"><button type="button" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={()=>setShowHeads(true)}><Plus className="h-4 w-4"/>Expense Heads</button></div>}
    {!readOnly && showHeads && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="expense-head-title"><form onSubmit={addExpenseHead} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl"><div className="mb-4 flex items-start justify-between"><div><h2 id="expense-head-title" className="font-bold text-slate-900">Expense Heads</h2><p className="text-xs text-slate-500">Add a shared category for future expenses.</p></div><button type="button" aria-label="Close" onClick={()=>setShowHeads(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5"/></button></div><div className="mb-4 flex flex-wrap gap-2">{expenseHeads.map(item=><span key={item} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{item}</span>)}</div><label className="mb-4 flex flex-col gap-1 text-xs font-semibold text-slate-600">New expense head<input className={inputClass} value={newHead} onChange={(e)=>setNewHead(e.target.value)} maxLength={60} required/></label><div className="flex justify-end gap-2"><button type="button" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700" onClick={()=>setShowHeads(false)}>Close</button><button className={buttonClass} disabled={!isSheetsConnected||headBusy}><Plus className="h-4 w-4"/>{headBusy?'Adding…':'Add Expense Head'}</button></div></form></div>}
    {!readOnly && (    <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="mb-3 flex items-center gap-2 font-bold text-slate-800"><Plus className="h-4 w-4 text-emerald-600"/>{entryType === 'GAIN' ? 'Add Cash Gain' : 'Add Expense'}</h2><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Voucher Type<select className={inputClass} value={entryType} onChange={(e)=>{const next=e.target.value as CashEntryType;setEntryType(next);if(next==='GAIN')setHead('Miscellaneous');}}><option value="EXPENSE">Expense</option><option value="GAIN">Gain</option></select></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Date<input type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={date} onChange={(e)=>setDate(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Amount<input type="number" min="0.01" step="0.01" className={inputClass} value={amount} onChange={(e)=>setAmount(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">{entryType === 'GAIN' ? 'Received From' : 'Paid To'}<input className={inputClass} value={paidTo} onChange={(e)=>setPaidTo(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">{entryType === 'GAIN' ? 'Gain Head' : 'Expense Head'}<select className={inputClass} value={head} onChange={(e)=>setHead(e.target.value)} required>{expenseHeads.map((item)=><option key={item}>{item}</option>)}</select></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Remarks<input className={inputClass} value={remarks} onChange={(e)=>setRemarks(e.target.value)} required/></label></div><div className="mt-3 flex justify-end"><button className={buttonClass} disabled={!isSheetsConnected || busy}><ReceiptText className="h-4 w-4"/>{busy?'Saving…':'Save & Print Voucher'}</button></div></form>)}
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">Cash Voucher Register</h2><p className="text-xs text-slate-500">Cancelled vouchers remain visible and are excluded from totals.</p></div><div className="flex flex-wrap gap-2"><input type="date" className={inputClass} value={from} onChange={(e)=>setFrom(e.target.value)}/><input type="date" className={inputClass} value={to} onChange={(e)=>setTo(e.target.value)}/><select aria-label="Voucher type filter" className={inputClass} value={filterType} onChange={(e)=>setFilterType(e.target.value as 'ALL' | CashEntryType)}><option value="ALL">All types</option><option value="EXPENSE">Expenses</option><option value="GAIN">Gains</option></select><select aria-label="Category filter" className={inputClass} value={filterHead} onChange={(e)=>setFilterHead(e.target.value)}><option value="ALL">All categories</option>{expenseHeads.map((item)=><option key={item}>{item}</option>)}</select></div></div><div className="overflow-x-auto"><table className="min-w-[1050px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{[['Date','date'],['Voucher No.','voucherNo'],['Type','entryType'],['Paid To / From','paidTo'],['Category','expenseHead'],['Remarks','remarks'],['Amount','amount']].map(([label,field])=><th key={field} className="px-3 py-2"><button type="button" onClick={()=>toggleExpenseSort(field)} className="cursor-pointer hover:text-emerald-700">{label}{expenseSort.field===field&&<span className="ml-1 text-emerald-600">{expenseSort.direction==='asc'?'\u2191':'\u2193'}</span>}</button></th>)}<th className="px-3 py-2">{readOnly ? 'Status' : 'Action'}</th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((expense)=>{const cancelled=isCashCancelled(expense);const gain=expense.entryType==='GAIN';return <tr key={expense.id} className={cancelled?'bg-rose-50/70 text-slate-600':'hover:bg-slate-50'}><td className="px-3 py-2">{shortDate(expense.date)}</td><td className="px-3 py-2 font-mono font-semibold">{expense.voucherNo}</td><td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${gain?'bg-emerald-50 text-emerald-700':'bg-rose-50 text-rose-700'}`}>{gain?'Gain':'Expense'}</span></td><td className="px-3 py-2">{expense.paidTo}</td><td className="px-3 py-2">{expense.expenseHead}</td><td className="px-3 py-2">{expense.remarks||'—'}</td><td className={`px-3 py-2 text-right font-bold tabular-nums ${gain?'text-emerald-700':'text-rose-700'}`}>{gain?'+ ':''}{money(expense.amount,currencySymbol)}</td><td className="px-3 py-2">{readOnly ? <span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${cancelled?'bg-rose-100 text-rose-700':'bg-emerald-50 text-emerald-700'}`}>{cancelled?'Cancelled':'Active'}</span> : <div className="flex items-center gap-2"><button type="button" className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold" onClick={()=>printVoucher(expense)}><Printer className="h-3.5 w-3.5"/>Print</button>{cancelled?<span className="rounded-full bg-rose-100 px-2 py-1 text-[10px] font-bold uppercase text-rose-700">Cancelled</span>:!readOnly&&<button type="button" disabled={!isSheetsConnected} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50" onClick={()=>void cancelExpense(expense)}><Ban className="h-3.5 w-3.5"/>Cancel</button>}</div>}</td></tr>;})}{filtered.length===0&&<tr><td colSpan={8} className="p-8 text-center text-sm text-slate-500">No vouchers match these filters.</td></tr>}</tbody><tfoot className="bg-slate-50 font-bold"><tr><td colSpan={6} className="px-3 py-2 text-right">Filtered active net</td><td className="px-3 py-2 text-right">{money(filtered.filter(item=>!isCashCancelled(item)).reduce((sum,item)=>sum+(item.entryType==='GAIN'?1:-1)*Number(item.amount||0),0),currencySymbol)}</td><td/></tr></tfoot></table></div></div>
  </section>;
}

export function CashClosingPage({ transactions, expenses, handovers, currencySymbol, schoolName, schoolPhone, asOfDate, isSheetsConnected, onSaveHandover, onCancelHandover, onBack }: {
  transactions: PaymentTransaction[]; expenses: CashExpense[]; handovers: CashHandover[]; currencySymbol: string; schoolName: string; schoolPhone: string; asOfDate: string; isSheetsConnected: boolean;
  onSaveHandover: (handover: HandoverDraft) => Promise<void>; onCancelHandover: (handoverId: string) => Promise<void>; onBack: () => void;
}) {
  const [fromDate, setFromDate] = useState(asOfDate);
  const [toDate, setToDate] = useState(asOfDate);
  const [loadedRange, setLoadedRange] = useState({ from: asOfDate, to: asOfDate });
  const [error, setError] = useState('');
  const [historyFrom, setHistoryFrom] = useState(CASH_CLOSING_START_DATE);
  const [historyTo, setHistoryTo] = useState(asOfDate);
  const [historyChannel, setHistoryChannel] = useState('ALL');
  const [historyRecipient, setHistoryRecipient] = useState('ALL');
  const [historyStatus, setHistoryStatus] = useState('ALL');
  const [cancellingId, setCancellingId] = useState('');
  const [cashRecipient, setCashRecipient] = useState<CashHandoverRecipient>('Mr. Rajesh');
  const [onlineRecipient, setOnlineRecipient] = useState<CashHandoverRecipient>('Mr. Joshi');
  const [cashAmount, setCashAmount] = useState('');
  const [onlineAmount, setOnlineAmount] = useState('');
  const [cashHandoverDate, setCashHandoverDate] = useState(asOfDate);
  const [onlineHandoverDate, setOnlineHandoverDate] = useState(asOfDate);
  const [savingChannel, setSavingChannel] = useState<CashHandoverChannel | null>(null);
  useEffect(() => { setFromDate(asOfDate); setToDate(asOfDate); setLoadedRange({ from: asOfDate, to: asOfDate }); setHistoryTo(asOfDate); }, [asOfDate]);

  const cash = useMemo(() => buildCashPeriodSummary(transactions, expenses, handovers, loadedRange.from, loadedRange.to, 'Cash'), [transactions, expenses, handovers, loadedRange]);
  const online = useMemo(() => buildCashPeriodSummary(transactions, expenses, handovers, loadedRange.from, loadedRange.to, 'Online'), [transactions, expenses, handovers, loadedRange]);
  const laterTakenByRecipient = useMemo(() => handovers.reduce((totals, item) => {
    if (isCashCancelled(item) || item.date < CASH_CLOSING_START_DATE || item.date > loadedRange.to) return totals;
    if (item.recipient === 'Mr. Joshi') totals.joshi += Number(item.amount || 0);
    if (item.recipient === 'Mr. Rajesh') totals.rajesh += Number(item.amount || 0);
    return totals;
  }, { joshi: 0, rajesh: 0 }), [handovers, loadedRange.to]);

  const sortedHistory = useMemo(() => {
    const ordered = handovers.slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.id.localeCompare(b.id));
    const used = new Set<number>();
    ordered.forEach((item) => { const match = String(item.voucherNo || '').match(/^HND-(\d+)$/i); if (match) used.add(Number(match[1])); });
    let next = 1;
    const numbered = ordered.map((item) => {
      if (item.voucherNo) return item;
      while (used.has(next)) next++;
      const voucherNo = 'HND-' + String(next).padStart(3, '0'); used.add(next++);
      return { ...item, voucherNo };
    });
    return numbered.filter((item) => item.date >= historyFrom && item.date <= historyTo && (historyChannel === 'ALL' || (item.channel || 'Cash') === historyChannel) && (historyRecipient === 'ALL' || item.recipient === historyRecipient) && (historyStatus === 'ALL' || (historyStatus === 'CANCELLED' ? isCashCancelled(item) : !isCashCancelled(item))));
  }, [handovers, historyFrom, historyTo, historyChannel, historyRecipient, historyStatus]);

  function loadPeriod(event: React.FormEvent) {
    event.preventDefault();
    if (!fromDate || !toDate || fromDate < CASH_CLOSING_START_DATE || toDate < fromDate) {
      setError('Choose a valid date range starting from 14 November 2026.');
      return;
    }
    setLoadedRange({ from: fromDate, to: toDate });
    setCashHandoverDate((date) => date < CASH_HANDOVER_START_DATE ? CASH_HANDOVER_START_DATE : date);
    setOnlineHandoverDate((date) => date < CASH_HANDOVER_START_DATE ? CASH_HANDOVER_START_DATE : date);
    setError('');
  }

  async function savePeriodHandover(channel: CashHandoverChannel, handoverDate: string) {
    const amount = Number(channel === 'Cash' ? cashAmount : onlineAmount);
    if (!isSheetsConnected || !Number.isFinite(amount) || amount <= 0) return;
    if (handoverDate < CASH_HANDOVER_START_DATE) {
      setError('Choose a handover date on or after 16 November 2026.');
      return;
    }
    setSavingChannel(channel);
    try {
      await onSaveHandover({ id: crypto.randomUUID(), date: handoverDate, againstDate: handoverDate, channel, recipient: channel === 'Cash' ? cashRecipient : onlineRecipient, amount, remarks: 'Handover against period ' + shortDate(loadedRange.from) + ' to ' + shortDate(loadedRange.to) + '; handed over on ' + shortDate(handoverDate) + '.' });
      if (channel === 'Cash') setCashAmount(''); else setOnlineAmount('');
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save handover.');
    } finally {
      setSavingChannel(null);
    }
  }

  async function cancelHandover(item: CashHandover) {
    if (!window.confirm('Cancel handover ' + (item.voucherNo || displayHandoverNo(item, handovers)) + '? It will remain in history and be excluded from balances.')) return;
    setCancellingId(item.id);
    try { await onCancelHandover(item.id); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to cancel handover.'); }
    finally { setCancellingId(''); }
  }

  const periodCard = (label: string, value: number, currency: string, detail?: string, negative = false) => (
    <article key={label} className={'rounded-xl border bg-white p-4 shadow-sm ' + (negative ? 'border-rose-300' : 'border-slate-200')}>
      <div className="text-xs font-semibold text-slate-500">{label}</div>
      <div className={'mt-1 text-xl font-bold tabular-nums ' + (negative ? 'text-rose-700' : 'text-slate-900')}>{money(value, currency)}</div>
      {detail && <div className="mt-1 text-[11px] text-slate-500">{detail}</div>}
    </article>
  );

  const totalTakenCard = (recipient: 'Mr. Joshi' | 'Mr. Rajesh', prior: number, later: number) => (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Taken by {recipient}</div>
      <div className="mt-2 flex justify-between gap-3 text-xs text-slate-600"><span>1 May–13 Nov</span><span className="font-semibold tabular-nums">{money(prior, currencySymbol)}</span></div>
      <div className="mt-1 flex justify-between gap-3 text-xs text-slate-600"><span>14 Nov–{shortDate(loadedRange.to)}</span><span className="font-semibold tabular-nums">{money(later, currencySymbol)}</span></div>
      <div className="mt-2 flex justify-between gap-3 border-t border-slate-100 pt-2 text-sm font-bold text-slate-900"><span>Total taken</span><span className="tabular-nums">{money(prior + later, currencySymbol)}</span></div>
    </article>
  );

  function channelSummary(channel: CashHandoverChannel, summary: ReturnType<typeof buildCashPeriodSummary>, amount: string, setAmount: (value: string) => void, recipient: CashHandoverRecipient, setRecipient: (value: string) => void, handoverDate: string, setHandoverDate: (value: string) => void) {
    const balanceOnHandoverDate = getCashBalanceAgainstDate(transactions, expenses, handovers, handoverDate, channel);
    const previewHandovers = Number(amount) > 0 && handoverDate ? [...handovers, { id: 'handover-preview', date: handoverDate, againstDate: handoverDate, channel, recipient, amount: Number(amount), createdAt: '', updatedAt: '' }] : handovers;
    const projectedClosing = buildCashPeriodSummary(transactions, expenses, previewHandovers, loadedRange.from, loadedRange.to, channel).closing;
    const isCash = channel === 'Cash';
    return <section className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3"><div><h2 className="font-bold text-slate-900">{channel} Closing</h2><p className="text-xs text-slate-500">{shortDate(loadedRange.from)} to {shortDate(loadedRange.to)}</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">Opening {money(summary.opening, currencySymbol)}</span></div>
      <div className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3 xl:grid-cols-4">
        {periodCard('Opening Balance', summary.opening, currencySymbol)}
        {periodCard('Fees Received', summary.feesReceived, currencySymbol)}
        {isCash && periodCard('Misc. Cash Gains', summary.miscGains, currencySymbol)}
        {periodCard(isCash ? 'Cash Received Total' : 'Online Received Total', summary.opening + summary.received, currencySymbol, isCash ? 'Opening + fees + miscellaneous cash gains' : 'Opening + online fee payments')}
        {periodCard('Expenses', summary.expenses, currencySymbol)}
        {periodCard('Already Handed Over', summary.handover, currencySymbol)}
        {periodCard('Available Before New Handover', summary.closing, currencySymbol, undefined, summary.closing < 0)}
        {periodCard('Closing After This Handover', projectedClosing, currencySymbol, 'Preview uses the selected handover date', projectedClosing < 0)}
      </div>
      <div className="grid grid-cols-1 gap-3 border-t border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600">Handover To<select className={inputClass + ' w-full min-w-0'} value={recipient} onChange={(event) => setRecipient(event.target.value as CashHandoverRecipient)}>{RECIPIENTS.map((person) => <option key={person}>{person}</option>)}</select></label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600">Date of Handover<input type="date" min={CASH_HANDOVER_START_DATE} className={inputClass + ' w-full min-w-0'} value={handoverDate} onChange={(event) => setHandoverDate(event.target.value)} required/></label>
        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600">Amount to Handover<input type="number" min="0.01" step="0.01" className={inputClass + ' w-full min-w-0'} value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Enter amount"/><span className="text-[11px] font-medium text-slate-500">Balance on {shortDate(handoverDate)}: {money(balanceOnHandoverDate, currencySymbol)} · Negative closing balances are allowed and included in totals.</span></label>
        <button type="button" className={buttonClass + ' w-full sm:justify-self-end xl:w-auto'} disabled={!isSheetsConnected || savingChannel !== null || !handoverDate || handoverDate < CASH_HANDOVER_START_DATE || !Number(amount)} onClick={() => void savePeriodHandover(channel, handoverDate)}><Wallet className="h-4 w-4"/>{savingChannel === channel ? 'Saving...' : 'Save Handover'}</button>
      </div>
    </section>;
  }

  return <section className="cash-page space-y-4">
    <div><button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700">Back</button><h1 className="text-xl font-bold text-slate-900">Accounts Closing</h1><p className="text-sm text-slate-500">Choose dates to see the accountant opening balance, money received, expenses, handovers and closing balance.</p><p className="text-xs font-semibold text-slate-600">Starting balance on 14 Nov 2026: Cash ₹3,155 · Online ₹0</p></div>
    {!isSheetsConnected && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Handover saving is unavailable until the cash module is connected. Loaded balances are read-only.</div>}
    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    <form onSubmit={loadPeriod} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end"><label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600">From Date<input type="date" min={CASH_CLOSING_START_DATE} max={toDate} className={inputClass + ' w-full min-w-0'} value={fromDate} onChange={(event) => setFromDate(event.target.value)} required/></label><label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600">To Date<input type="date" min={fromDate || CASH_CLOSING_START_DATE} className={inputClass + ' w-full min-w-0'} value={toDate} onChange={(event) => setToDate(event.target.value)} required/></label><button className={buttonClass + ' w-full sm:col-span-2 lg:col-span-1 lg:w-auto'}><ReceiptText className="h-4 w-4"/>Load Closing</button></form>
    <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">Opening balance is carried forward from the day before the selected period. Cash received includes fee collections and miscellaneous cash gains. Online shows online fee collections.</div>
    <section aria-label="Accounts totals" className="grid grid-cols-1 gap-3 md:grid-cols-3">
      {totalTakenCard('Mr. Rajesh', PRIOR_RAJESH_HANDOVER, laterTakenByRecipient.rajesh)}
      {totalTakenCard('Mr. Joshi', PRIOR_JOSHI_HANDOVER, laterTakenByRecipient.joshi)}
      <article className={'rounded-xl border bg-white p-4 shadow-sm ' + (cash.closing + online.closing < 0 ? 'border-rose-300' : 'border-slate-200')}>
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cash-in-School · as of {shortDate(loadedRange.to)}</div>
        <div className={'mt-2 text-xl font-bold tabular-nums ' + (cash.closing + online.closing < 0 ? 'text-rose-700' : 'text-slate-900')}>{money(cash.closing + online.closing, currencySymbol)}</div>
        <div className="mt-2 flex justify-between gap-3 text-xs text-slate-600"><span>Cash in hand</span><span className="font-semibold tabular-nums">{money(cash.closing, currencySymbol)}</span></div>
        <div className="mt-1 flex justify-between gap-3 text-xs text-slate-600"><span>Online balance</span><span className="font-semibold tabular-nums">{money(online.closing, currencySymbol)}</span></div>
      </article>
    </section>
    {channelSummary('Cash', cash, cashAmount, setCashAmount, cashRecipient, setCashRecipient, cashHandoverDate, setCashHandoverDate)}
    {channelSummary('Online', online, onlineAmount, setOnlineAmount, onlineRecipient, setOnlineRecipient, onlineHandoverDate, setOnlineHandoverDate)}
    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">Prior handovers from 1 May to 13 November 2026 are historical totals and are outside the new closing period: Mr. Joshi {money(PRIOR_JOSHI_HANDOVER, currencySymbol)}; Mr. Rajesh {money(PRIOR_RAJESH_HANDOVER, currencySymbol)}.</div>
    <HandoverHistory handovers={sortedHistory} allHandovers={handovers} currencySymbol={currencySymbol} schoolName={schoolName} schoolPhone={schoolPhone} onDateFilter={(from, to) => { setHistoryFrom(from); setHistoryTo(to); }} historyFrom={historyFrom} historyTo={historyTo} historyChannel={historyChannel} onChannelChange={setHistoryChannel} historyRecipient={historyRecipient} onRecipientChange={setHistoryRecipient} historyStatus={historyStatus} onStatusChange={setHistoryStatus} isSheetsConnected={isSheetsConnected} cancellingId={cancellingId} onCancel={(item) => void cancelHandover(item)}/>
  </section>;
}

function HandoverHistory({handovers,allHandovers,currencySymbol,schoolName,schoolPhone,onDateFilter,historyFrom,historyTo,historyChannel,onChannelChange,historyRecipient,onRecipientChange,historyStatus,onStatusChange,isSheetsConnected,cancellingId,onCancel}:{handovers:CashHandover[];allHandovers:CashHandover[];currencySymbol:string;schoolName:string;schoolPhone:string;onDateFilter:(from:string,to:string)=>void;historyFrom:string;historyTo:string;historyChannel:string;onChannelChange:(value:string)=>void;historyRecipient:string;onRecipientChange:(value:string)=>void;historyStatus:string;onStatusChange:(value:string)=>void;isSheetsConnected:boolean;cancellingId:string;onCancel:(item:CashHandover)=>void}){
  return <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">Handover History</h2><p className="text-xs text-slate-500">Cash and online handovers; cancelled records remain visible and are excluded from balances.</p></div><div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 xl:w-auto xl:grid-cols-5"><input aria-label="From date" type="date" className={inputClass + ' w-full min-w-0'} value={historyFrom} onChange={(e)=>onDateFilter(e.target.value,historyTo)}/><input aria-label="To date" type="date" className={inputClass + ' w-full min-w-0'} value={historyTo} onChange={(e)=>onDateFilter(historyFrom,e.target.value)}/><select aria-label="Channel filter" className={inputClass + ' w-full min-w-0'} value={historyChannel} onChange={e=>onChannelChange(e.target.value)}><option value="ALL">All channels</option><option>Cash</option><option>Online</option></select><select aria-label="Recipient filter" className={inputClass + ' w-full min-w-0'} value={historyRecipient} onChange={e=>onRecipientChange(e.target.value)}><option value="ALL">All recipients</option>{RECIPIENTS.map(person=><option key={person}>{person}</option>)}</select><select aria-label="Status filter" className={inputClass + ' w-full min-w-0'} value={historyStatus} onChange={e=>onStatusChange(e.target.value)}><option value="ACTIVE">Active</option><option value="CANCELLED">Cancelled</option><option value="ALL">All statuses</option></select></div></div><div className="overflow-x-auto"><table className="min-w-[1120px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{['Handed Over On','Voucher No.','Channel','Against Date','Recipient','Amount','Remarks','Status','Action'].map(label=><th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{handovers.map(item=>{const isCancelled=isCashCancelled(item);const voucherNo=item.voucherNo||displayHandoverNo(item,allHandovers);const remarks=item.remarks||`Handover amount against ${shortDate(item.againstDate||item.date)}; handed over on ${shortDate(item.date)}.`;return <tr key={item.id} className={isCancelled?'bg-rose-50/70 text-slate-600':'hover:bg-slate-50'}><td className="px-3 py-2">{shortDate(item.date)}</td><td className="px-3 py-2 font-mono font-semibold">{voucherNo}</td><td className="px-3 py-2">{item.channel||'Cash'}</td><td className="px-3 py-2">{shortDate(item.againstDate||item.date)}</td><td className="px-3 py-2">{item.recipient}</td><td className="px-3 py-2 text-right font-bold tabular-nums">{money(item.amount,currencySymbol)}</td><td className="max-w-[280px] whitespace-normal px-3 py-2">{remarks}</td><td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${isCancelled?'bg-rose-100 text-rose-700':'bg-emerald-50 text-emerald-700'}`}>{isCancelled?'Cancelled':'Active'}</span></td><td className="px-3 py-2"><div className="flex items-center gap-2"><button type="button" className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold" onClick={()=>printVoucherCopies({schoolName,schoolPhone,currencySymbol,title:`${item.channel||'Cash'} HANDOVER VOUCHER`,voucherNo,date:item.date,rows:[['Recipient',item.recipient],['Channel',item.channel||'Cash'],['Against Date',shortDate(item.againstDate||item.date)],['Handed Over On',shortDate(item.date)],['Remarks',remarks]],amount:item.amount,amountWords:amountWords(item.amount),leftSignature:'AUTHORISING SIGNATORY',rightSignature:'RECEIVED BY'})}><Printer className="h-3.5 w-3.5"/>Print</button>{!isCancelled&&<button type="button" disabled={!isSheetsConnected||cancellingId===item.id} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50" onClick={()=>onCancel(item)}><Ban className="h-3.5 w-3.5"/>{cancellingId===item.id?'Cancelling':'Cancel'}</button>}</div></td></tr>;})}{handovers.length===0&&<tr><td colSpan={9} className="p-8 text-center text-sm text-slate-500">No handovers match these filters.</td></tr>}</tbody></table></div></div>;
}

function displayHandoverNo(item:CashHandover,all:CashHandover[]){
  const ordered=all.slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.createdAt||'').localeCompare(String(b.createdAt||''))||a.id.localeCompare(b.id));
  const used=new Set(ordered.map(row=>Number(String(row.voucherNo||'').match(/^HND-(\d+)$/i)?.[1]||0)).filter(Boolean));
  let next=1;
  for(const row of ordered){if(row.voucherNo)continue;while(used.has(next))next++;if(row.id===item.id)return `HND-${String(next).padStart(3,'0')}`;used.add(next++);}
  return 'HND-001';
}

function printVoucherCopies({schoolName,schoolPhone,currencySymbol,title,voucherNo,date,rows,amount,amountWords:words,leftSignature,rightSignature}:{schoolName:string;schoolPhone:string;currencySymbol:string;title:string;voucherNo:string;date:string;rows:[string,string][];amount:number;amountWords:string;leftSignature:string;rightSignature:string}){
  const copies=['OFFICE COPY','RECEIVER COPY'].map(copy=>`<article class="voucher"><header><div class="school"><div><h1>${escapeHtml(schoolName||'KAKATIYA SCHOOL BODUPPAL')}</h1><p>Boduppal, Hyderabad &middot; Phone: ${escapeHtml(schoolPhone||'')}</p></div><strong>${copy}</strong></div><div class="title">${escapeHtml(title)}</div></header><div class="meta"><div><span>Voucher No:</span><b>${escapeHtml(voucherNo)}</b></div><div><span>Date:</span><b>${escapeHtml(shortDate(date))}</b></div></div><table><thead><tr><th>#</th><th>PARTICULARS</th><th>DETAILS</th></tr></thead><tbody>${rows.map(([label,value],index)=>`<tr><td>${index+1}</td><th>${escapeHtml(label)}</th><td>${escapeHtml(value||'&mdash;')}</td></tr>`).join('')}<tr class="total"><td colspan="2">TOTAL AMOUNT</td><td>${escapeHtml(money(amount,currencySymbol))}</td></tr></tbody></table><div class="words"><b>Amount in Words:</b> <i>${escapeHtml(words)}</i></div><div class="summary"><span>PAYMENT VOUCHER</span><b>${escapeHtml(money(amount,currencySymbol))}</b><span>${escapeHtml(title)}</span></div><footer><span>${escapeHtml(leftSignature)}</span><span>${escapeHtml(rightSignature)}</span></footer></article>`).join('');
  const frame=document.createElement('iframe');frame.setAttribute('title',title);frame.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';document.body.appendChild(frame);const doc=frame.contentDocument;const win=frame.contentWindow;if(!doc||!win){frame.remove();return;}
  doc.open();doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(voucherNo)}</title><style>@page{size:A4 landscape;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;width:297mm;height:210mm;overflow:hidden;background:#fff;color:#000;font:11.5px/1.25 Arial,sans-serif}.voucher-grid{position:absolute;left:6mm;top:6mm;width:285mm;height:198mm;padding:3mm;display:grid;grid-template-columns:1fr 1fr;gap:3mm}.voucher{height:192mm;min-width:0;border:2px solid #000;border-radius:4px;padding:5mm;display:flex;flex-direction:column;overflow:hidden;break-inside:avoid}header{border-bottom:2px solid #000;padding-bottom:2.5mm;margin-bottom:2.5mm}.school{display:flex;justify-content:space-between;align-items:flex-start;gap:3mm}.school h1{margin:0;font-size:17px;line-height:1.15;font-weight:900;text-transform:uppercase}.school p{margin:1mm 0 0;font-size:10px;color:#374151}.school strong{flex-shrink:0;border:1px solid #000;background:#f3f4f6;padding:1mm 2mm;font-size:10px}.title{margin-top:2.5mm;text-align:center;font-size:12px;font-weight:900;letter-spacing:.08em}.meta{display:grid;grid-template-columns:1fr 1fr;border:1px solid #000;margin-bottom:2.5mm}.meta div{display:flex;justify-content:space-between;gap:2mm;padding:1.5mm 2mm}.meta div+div{border-left:1px solid #000}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #000;padding:2mm;text-align:left;vertical-align:top}thead th{background:#f3f4f6;font-weight:800;text-transform:uppercase}.total td{border-top:2px solid #000;background:#f3f4f6;font-weight:900;font-size:13px}.total td:last-child{text-align:right}.words{border:1px dashed #000;background:#f9fafb;padding:2.5mm;margin-top:2.5mm;font-size:10px}.summary{display:flex;align-items:center;justify-content:space-between;border:1px solid #000;margin-top:3mm;padding:2mm 3mm;font-size:9px;font-weight:800}.summary b{font-size:14px}footer{display:flex;justify-content:space-between;gap:8mm;margin-top:auto;padding:17mm 1mm 0}footer span{width:44%;border-top:2px solid #000;padding-top:1.5mm;text-align:center;font-size:10px;font-weight:800}@media print{html,body{width:297mm!important;height:210mm!important;min-height:210mm!important;max-height:210mm!important;margin:0!important}.voucher-grid{width:285mm!important;height:198mm!important;left:6mm!important;top:6mm!important}}</style></head><body><main class="voucher-grid">${copies}</main></body></html>`);doc.close();win.addEventListener('afterprint',()=>frame.remove(),{once:true});window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{win.focus();win.print();}));window.setTimeout(()=>frame.remove(),120000);
}

function escapeHtml(value:string){return value.replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]||char));}
