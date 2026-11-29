import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, Printer, Plus, Wallet, ReceiptText, X } from 'lucide-react';
import { CashExpense, CashExpenseHead, CashHandover, CashHandoverChannel, CashHandoverRecipient, PaymentTransaction } from '../types';
import { buildDailyCashBalances, CASH_CLOSING_START_DATE, getCashAvailableAgainstDate, isCashCancelled, PRIOR_HANDOVER_END_DATE, PRIOR_HANDOVER_START_DATE, PRIOR_JOSHI_HANDOVER, PRIOR_RAJESH_HANDOVER } from '../utils/cashAccounting';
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

export function CashExpensesPage({ expenses, expenseHeads, currencySymbol, schoolName, schoolPhone, asOfDate, isSheetsConnected, onSave, onCancel, onAddExpenseHead, onBack }: {
  expenses: CashExpense[]; expenseHeads: string[]; currencySymbol: string; schoolName: string; schoolPhone: string; asOfDate: string; isSheetsConnected: boolean;
  onSave: (expense: ExpenseDraft) => Promise<CashExpense>; onCancel: (expenseId: string) => Promise<void>; onAddExpenseHead: (head: string) => Promise<void>; onBack: () => void;
}) {
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saveAttempt = useRef<{ fingerprint: string; id: string } | null>(null);
  useEffect(() => setTo(asOfDate), [asOfDate]);
  const periodExpenses = expenses.filter((item) => !isCashCancelled(item) && item.date >= CASH_CLOSING_START_DATE && item.date <= asOfDate);
  const total = periodExpenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const categoryTotals = expenseHeads.map((expenseHead) => ({
    expenseHead,
    total: periodExpenses.filter((item) => item.expenseHead === expenseHead).reduce((sum, item) => sum + Number(item.amount || 0), 0),
  }));
  const filtered = expenses.filter((item) => item.date >= from && item.date <= to && (filterHead === 'ALL' || item.expenseHead === filterHead)).sort((a,b) => {
    const left = String(a[expenseSort.field as keyof CashExpense] ?? '').toLocaleLowerCase();
    const right = String(b[expenseSort.field as keyof CashExpense] ?? '').toLocaleLowerCase();
    const result = expenseSort.field === 'amount' ? Number(a.amount)-Number(b.amount) : left.localeCompare(right, undefined, {numeric:true});
    return (expenseSort.direction === 'asc' ? result : -result) || b.date.localeCompare(a.date);
  });
  const toggleExpenseSort = (field:string) => setExpenseSort(current => ({field,direction:current.field===field&&current.direction==='asc'?'desc':'asc'}));
  const printVoucher = (expense: CashExpense) => printVoucherCopies({
    schoolName, schoolPhone, currencySymbol, title: 'CASH EXPENSE VOUCHER', voucherNo: expense.voucherNo,
    date: expense.date, rows: [['Paid To', expense.paidTo], ['Expense Head', expense.expenseHead], ['Remarks', expense.remarks]],
    amount: expense.amount, amountWords: amountWords(expense.amount), leftSignature: 'AUTHORISED SIGNATORY', rightSignature: 'RECEIVER SIGNATURE',
  });
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!isSheetsConnected || busy) return;
    const value = Number(amount);
    if (!date || !Number.isFinite(value) || value <= 0 || !paidTo.trim() || !head.trim() || !remarks.trim()) return;
    const draft = { date, amount: value, paidTo: paidTo.trim(), expenseHead: head, remarks: remarks.trim() };
    const fingerprint = JSON.stringify(draft);
    if (!saveAttempt.current || saveAttempt.current.fingerprint !== fingerprint) {
      saveAttempt.current = { fingerprint, id: crypto.randomUUID() };
    }
    setBusy(true);
    try {
      const expense = await onSave({ id: saveAttempt.current.id, ...draft });
      saveAttempt.current = null;
      setAmount(''); setPaidTo(''); setRemarks(''); printVoucher(expense);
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
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to cancel expense.'); }
  }
  return <section className="cash-page space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700">← Back</button><h1 className="text-xl font-bold text-slate-900">Cash Expenses</h1><p className="text-sm text-slate-500">Record and print cash expense vouchers.</p></div><div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3"><div className="text-xs font-bold uppercase tracking-wide text-emerald-700">Total Cash Expenses</div><div className="text-2xl font-bold text-emerald-800">{money(total, currencySymbol)}</div><div className="text-xs text-slate-500">Since {shortDate(CASH_CLOSING_START_DATE)} to {shortDate(asOfDate)}</div></div></div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{categoryTotals.map(({expenseHead,total:headTotal})=><div key={expenseHead} className="rounded-lg border border-slate-200 bg-white px-4 py-3"><div className="text-xs font-semibold text-slate-500">{expenseHead}</div><div className="mt-1 font-bold tabular-nums text-slate-800">{money(headTotal,currencySymbol)}</div></div>)}</div>
    {!isSheetsConnected && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Cash expense entries are read-only until the updated Cash module is deployed and connected.</div>}
    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    <div className="flex justify-end"><button type="button" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={()=>setShowHeads(true)}><Plus className="h-4 w-4"/>Expense Heads</button></div>
    {showHeads && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="expense-head-title"><form onSubmit={addExpenseHead} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl"><div className="mb-4 flex items-start justify-between"><div><h2 id="expense-head-title" className="font-bold text-slate-900">Expense Heads</h2><p className="text-xs text-slate-500">Add a shared category for future expenses.</p></div><button type="button" aria-label="Close" onClick={()=>setShowHeads(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5"/></button></div><div className="mb-4 flex flex-wrap gap-2">{expenseHeads.map(item=><span key={item} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{item}</span>)}</div><label className="mb-4 flex flex-col gap-1 text-xs font-semibold text-slate-600">New expense head<input className={inputClass} value={newHead} onChange={(e)=>setNewHead(e.target.value)} maxLength={60} required/></label><div className="flex justify-end gap-2"><button type="button" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700" onClick={()=>setShowHeads(false)}>Close</button><button className={buttonClass} disabled={!isSheetsConnected||headBusy}><Plus className="h-4 w-4"/>{headBusy?'Adding…':'Add Expense Head'}</button></div></form></div>}
    <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="mb-3 flex items-center gap-2 font-bold text-slate-800"><Plus className="h-4 w-4 text-emerald-600"/>Add Expense</h2><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Date<input type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={date} onChange={(e)=>setDate(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Amount<input type="number" min="0.01" step="0.01" className={inputClass} value={amount} onChange={(e)=>setAmount(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Paid To<input className={inputClass} value={paidTo} onChange={(e)=>setPaidTo(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Expense Head<select className={inputClass} value={head} onChange={(e)=>setHead(e.target.value)} required>{expenseHeads.map((item)=><option key={item}>{item}</option>)}</select></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Remarks<input className={inputClass} value={remarks} onChange={(e)=>setRemarks(e.target.value)} required/></label></div><div className="mt-3 flex justify-end"><button className={buttonClass} disabled={!isSheetsConnected || busy}><ReceiptText className="h-4 w-4"/>{busy?'Saving…':'Save & Print Expense Voucher'}</button></div></form>
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">Expense Register</h2><p className="text-xs text-slate-500">Cancelled vouchers remain in this register and are excluded from cash totals.</p></div><div className="flex flex-wrap gap-2"><input type="date" className={inputClass} value={from} onChange={(e)=>setFrom(e.target.value)}/><input type="date" className={inputClass} value={to} onChange={(e)=>setTo(e.target.value)}/><select className={inputClass} value={filterHead} onChange={(e)=>setFilterHead(e.target.value)}><option value="ALL">All expense heads</option>{expenseHeads.map((item)=><option key={item}>{item}</option>)}</select></div></div><div className="overflow-x-auto"><table className="min-w-[930px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{[['Date','date'],['Voucher No.','voucherNo'],['Paid To','paidTo'],['Expense Head','expenseHead'],['Remarks','remarks'],['Amount','amount']].map(([label,field])=><th key={field} className="px-3 py-2"><button type="button" onClick={()=>toggleExpenseSort(field)} className="cursor-pointer hover:text-emerald-700">{label}{expenseSort.field===field&&<span className="ml-1 text-emerald-600">{expenseSort.direction==='asc'?'\u2191':'\u2193'}</span>}</button></th>)}<th className="px-3 py-2">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((expense)=>{const cancelled=isCashCancelled(expense);return <tr key={expense.id} className={cancelled?'bg-rose-50/70 text-slate-600':'hover:bg-slate-50'}><td className="px-3 py-2">{shortDate(expense.date)}</td><td className="px-3 py-2 font-mono font-semibold">{expense.voucherNo}</td><td className="px-3 py-2">{expense.paidTo}</td><td className="px-3 py-2">{expense.expenseHead}</td><td className="px-3 py-2">{expense.remarks||'—'}</td><td className="px-3 py-2 text-right font-bold tabular-nums">{money(expense.amount,currencySymbol)}</td><td className="px-3 py-2"><div className="flex items-center gap-2"><button type="button" className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold" onClick={()=>printVoucher(expense)}><Printer className="h-3.5 w-3.5"/>Print</button>{cancelled?<span className="rounded-full bg-rose-100 px-2 py-1 text-[10px] font-bold uppercase text-rose-700">Cancelled</span>:<button type="button" disabled={!isSheetsConnected} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50" onClick={()=>void cancelExpense(expense)}><Ban className="h-3.5 w-3.5"/>Cancel</button>}</div></td></tr>;})}{filtered.length===0&&<tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No expenses match these filters.</td></tr>}</tbody><tfoot className="bg-slate-50 font-bold"><tr><td colSpan={5} className="px-3 py-2 text-right">Filtered active total</td><td className="px-3 py-2 text-right">{money(filtered.filter(item=>!isCashCancelled(item)).reduce((sum,item)=>sum+Number(item.amount||0),0),currencySymbol)}</td><td/></tr></tfoot></table></div></div>
  </section>;
}

export function CashClosingPage({ transactions, expenses, handovers, currencySymbol, schoolName, schoolPhone, asOfDate, isSheetsConnected, onSaveHandover, onCancelHandover, onBack }: {
  transactions: PaymentTransaction[]; expenses: CashExpense[]; handovers: CashHandover[]; currencySymbol: string; schoolName:string; schoolPhone:string; asOfDate: string; isSheetsConnected: boolean;
  onSaveHandover: (handover:HandoverDraft)=>Promise<void>; onCancelHandover:(handoverId:string)=>Promise<void>; onBack:()=>void;
}) {
  const [endDate,setEndDate]=useState(asOfDate);
  const [error,setError]=useState('');
  const [tableSort,setTableSort]=useState<Record<CashHandoverChannel,{field:string;direction:'asc'|'desc'}>>({Cash:{field:'date',direction:'desc'},Online:{field:'date',direction:'desc'}});
  const [historyFrom,setHistoryFrom]=useState(CASH_CLOSING_START_DATE);
  const [historyTo,setHistoryTo]=useState(asOfDate);
  const [historyChannel,setHistoryChannel]=useState('ALL');
  const [historyRecipient,setHistoryRecipient]=useState('ALL');
  const [historyStatus,setHistoryStatus]=useState('ALL');
  const [cancellingId,setCancellingId]=useState('');
  useEffect(()=>{setEndDate(asOfDate);setHistoryTo(asOfDate);},[asOfDate]);
  const cashRows=useMemo(()=>buildDailyCashBalances(transactions,expenses,handovers,endDate,'Cash'),[transactions,expenses,handovers,endDate]);
  const onlineRows=useMemo(()=>buildDailyCashBalances(transactions,expenses,handovers,endDate,'Online'),[transactions,expenses,handovers,endDate]);
  const summarize=(rows:ReturnType<typeof buildDailyCashBalances>)=>rows.reduce((acc,row)=>({received:acc.received+row.received,expenses:acc.expenses+row.expenses,joshi:acc.joshi+row.joshiHandover,rajesh:acc.rajesh+row.rajeshHandover}),{received:0,expenses:0,joshi:0,rajesh:0});
  const cashTotals=useMemo(()=>summarize(cashRows),[cashRows]);
  const onlineTotals=useMemo(()=>summarize(onlineRows),[onlineRows]);
  const cashBalance=cashRows[cashRows.length-1]?.closing||0;
  const onlineBalance=onlineRows[onlineRows.length-1]?.closing||0;
  const currentCashHandovers=cashTotals.joshi+cashTotals.rajesh;
  const onlineHandoverTotal=onlineTotals.joshi+onlineTotals.rajesh;
  const currentJoshiTotal=cashTotals.joshi+onlineTotals.joshi;
  const currentRajeshTotal=cashTotals.rajesh+onlineTotals.rajesh;
  const totalJoshiHanded=PRIOR_JOSHI_HANDOVER+currentJoshiTotal;
  const totalRajeshHanded=PRIOR_RAJESH_HANDOVER+currentRajeshTotal;
  const totalBalance=cashBalance+onlineBalance;
  const overallocatedHandoverIds=useMemo(()=>{
    const ids=new Set<string>();
    handovers.forEach(item=>{
      if(isCashCancelled(item))return;
      const channel=item.channel||'Cash';
      const availableBeforeThisHandover=getCashAvailableAgainstDate(transactions,expenses,handovers,item.againstDate||item.date,channel,item.id);
      if(Number(item.amount)>availableBeforeThisHandover+0.005)ids.add(item.id);
    });
    return ids;
  },[transactions,expenses,handovers]);
  const sortRows=(rows:ReturnType<typeof buildDailyCashBalances>,channel:CashHandoverChannel)=>rows.slice().sort((a,b)=>{
    const {field,direction}=tableSort[channel];
    const result=field==='date'?a.date.localeCompare(b.date):Number(a[field as keyof typeof a])-Number(b[field as keyof typeof b]);
    return (direction==='asc'?result:-result)||b.date.localeCompare(a.date);
  });
  const toggleTableSort=(channel:CashHandoverChannel,field:string)=>setTableSort(current=>({...current,[channel]:{field,direction:current[channel].field===field&&current[channel].direction==='asc'?'desc':'asc'}}));
  const availableFor=(channel:CashHandoverChannel,date:string)=>{
    const rows=buildDailyCashBalances(transactions,expenses,handovers,date,channel);
    return Math.max(0,rows[rows.length-1]?.closing||0);
  };
  async function cancelHandover(item:CashHandover){
    if(!window.confirm(`Cancel handover ${item.voucherNo||displayHandoverNo(item,handovers)}? It will be excluded from closing balances and kept in history.`))return;
    setCancellingId(item.id);
    try{await onCancelHandover(item.id);setError('');}
    catch(reason){setError(reason instanceof Error?reason.message:'Unable to cancel handover.');}
    finally{setCancellingId('');}
  }
  const card=(label:string,value:number,color:string,detail?:string)=>({label,value,color,detail});
  const cashCards=[card('Cash Received',cashTotals.received,'text-emerald-700'),card('Cash Expenses',cashTotals.expenses,'text-rose-700'),card('Cash Handovers',currentCashHandovers,'text-blue-700'),card('Cash Balance',cashBalance,cashBalance<0?'text-rose-700':'text-slate-900'),card('Cash to Mr. Joshi',cashTotals.joshi,'text-indigo-700'),card('Cash to Mr. Rajesh',cashTotals.rajesh,'text-violet-700')];
  const onlineCards=[card('Online Received',onlineTotals.received,'text-emerald-700'),card('Online Handovers',onlineHandoverTotal,'text-blue-700'),card('Online Balance',onlineBalance,onlineBalance<0?'text-rose-700':'text-slate-900'),card('Online to Mr. Joshi',onlineTotals.joshi,'text-indigo-700'),card('Online to Mr. Rajesh',onlineTotals.rajesh,'text-violet-700')];
  const totalCards=[card('Total Received',cashTotals.received+onlineTotals.received,'text-emerald-700'),card('Total Expenses',cashTotals.expenses,'text-rose-700'),card('Total Handovers',currentCashHandovers+onlineHandoverTotal,'text-blue-700'),card('Current Total Balance',totalBalance,totalBalance<0?'text-rose-700':'text-slate-900'),card('Total to Mr. Joshi',totalJoshiHanded,'text-indigo-700',`Includes ${shortDate(PRIOR_HANDOVER_START_DATE)} to ${shortDate(PRIOR_HANDOVER_END_DATE)}: ${money(PRIOR_JOSHI_HANDOVER,currencySymbol)}`),card('Total to Mr. Rajesh',totalRajeshHanded,'text-violet-700',`Includes ${shortDate(PRIOR_HANDOVER_START_DATE)} to ${shortDate(PRIOR_HANDOVER_END_DATE)}: ${money(PRIOR_RAJESH_HANDOVER,currencySymbol)}`)];
  const sortedHistory=useMemo(()=>{
    const ordered=handovers.slice().sort((a,b)=>a.date.localeCompare(b.date)||String(a.createdAt||'').localeCompare(String(b.createdAt||''))||a.id.localeCompare(b.id));
    const used=new Set<number>();
    ordered.forEach(item=>{const match=String(item.voucherNo||'').match(/^HND-(\d+)$/i);if(match)used.add(Number(match[1]));});
    let next=1;
    const numbered=ordered.map(item=>{
      if(item.voucherNo)return item;
      while(used.has(next))next++;
      const voucherNo=`HND-${String(next).padStart(3,'0')}`;used.add(next++);
      return {...item,voucherNo};
    });
    return numbered.filter(item=>item.date>=historyFrom&&item.date<=historyTo&&(historyChannel==='ALL'||(item.channel||'Cash')===historyChannel)&&(historyRecipient==='ALL'||item.recipient===historyRecipient)&&(historyStatus==='ALL'||(historyStatus==='CANCELLED'?isCashCancelled(item):!isCashCancelled(item))));
  },[handovers,historyFrom,historyTo,historyChannel,historyRecipient,historyStatus]);
  return <section className="cash-page space-y-4"><div><button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700">? Back</button><h1 className="text-xl font-bold text-slate-900">Accounts Closing</h1><p className="text-sm text-slate-500">Daily cash received, expenses and handovers. Opening balance on {shortDate(CASH_CLOSING_START_DATE)} is zero.</p></div>
    {!isSheetsConnected&&<div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Cash entries are read-only until the updated Cash module is deployed and connected. Cash received and closing figures are still calculated from the current records.</div>}
    {error&&<div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    <SummaryCards title="Cash" cards={cashCards} currencySymbol={currencySymbol}/>
    <HandoverForm channel="Cash" defaultRecipient="Mr. Rajesh" transactions={transactions} expenses={expenses} handovers={handovers} currencySymbol={currencySymbol} isSheetsConnected={isSheetsConnected} onSave={onSaveHandover} onError={setError}/>
    <DailyCashRegister title="Daily Cash Closing Register" rows={sortRows(cashRows,'Cash')} currencySymbol={currencySymbol} sort={tableSort.Cash} onSort={(field)=>toggleTableSort('Cash',field)} onEndDateChange={setEndDate} endDate={endDate}/>
    <div className="border-t border-slate-200 pt-5"><h2 className="mb-3 text-lg font-bold text-slate-900">Online Closing</h2><p className="mb-4 text-sm text-slate-500">All non-cash fee payments are included as online receipts.</p>
      <SummaryCards title="Online" cards={onlineCards} currencySymbol={currencySymbol}/>
      <HandoverForm channel="Online" defaultRecipient="Mr. Joshi" transactions={transactions} expenses={expenses} handovers={handovers} currencySymbol={currencySymbol} isSheetsConnected={isSheetsConnected} onSave={onSaveHandover} onError={setError}/>
      <DailyCashRegister title="Daily Online Closing Register" rows={sortRows(onlineRows,'Online')} currencySymbol={currencySymbol} sort={tableSort.Online} onSort={(field)=>toggleTableSort('Online',field)} onEndDateChange={setEndDate} endDate={endDate}/>
    </div>
    <div className="border-t border-slate-200 pt-5"><SummaryCards title="Total" cards={totalCards} currencySymbol={currencySymbol} note={`Prior handovers from ${shortDate(PRIOR_HANDOVER_START_DATE)} to ${shortDate(PRIOR_HANDOVER_END_DATE)} are included in the two recipient totals above.`}/></div>
    <HandoverHistory handovers={sortedHistory} allHandovers={handovers} overallocatedIds={overallocatedHandoverIds} currencySymbol={currencySymbol} schoolName={schoolName} schoolPhone={schoolPhone} onDateFilter={(from,to)=>{setHistoryFrom(from);setHistoryTo(to);}} historyFrom={historyFrom} historyTo={historyTo} historyChannel={historyChannel} onChannelChange={setHistoryChannel} historyRecipient={historyRecipient} onRecipientChange={setHistoryRecipient} historyStatus={historyStatus} onStatusChange={setHistoryStatus} isSheetsConnected={isSheetsConnected} cancellingId={cancellingId} onCancel={(item)=>void cancelHandover(item)}/>
  </section>;
}

function SummaryCards({title,cards,currencySymbol,note}:{title:string;cards:{label:string;value:number;color:string;detail?:string}[];currencySymbol:string;note?:string}){
  return <section className="mb-4"><div className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-bold uppercase tracking-wide text-slate-700">{title} Summary</h2>{note&&<p className="text-xs text-slate-500">{note}</p>}</div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">{cards.map((item)=><article key={item.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-semibold text-slate-500">{item.label}</div><div className={`mt-1 text-xl font-bold tabular-nums ${item.color}`}>{money(item.value,currencySymbol)}</div>{item.detail&&<div className="mt-1 text-[10px] leading-tight text-slate-500">{item.detail}</div>}</article>)}</div></section>;
}

function HandoverForm({channel,defaultRecipient,transactions,expenses,handovers,currencySymbol,isSheetsConnected,onSave,onError}:{channel:CashHandoverChannel;defaultRecipient:CashHandoverRecipient;transactions:PaymentTransaction[];expenses:CashExpense[];handovers:CashHandover[];currencySymbol:string;isSheetsConnected:boolean;onSave:(handover:HandoverDraft)=>Promise<void>;onError:(message:string)=>void}){
  const [date,setDate]=useState(today());
  const [againstDate,setAgainstDate]=useState(today());
  const [recipient,setRecipient]=useState<CashHandoverRecipient>(defaultRecipient);
  const [amount,setAmount]=useState('');
  const [busy,setBusy]=useState(false);
  const saveAttempt=useRef<{fingerprint:string;id:string}|null>(null);
  const rows=useMemo(()=>buildDailyCashBalances(transactions,expenses,handovers,date,channel),[transactions,expenses,handovers,date,channel]);
  const availableOnHandoverDate=Math.max(0,rows[rows.length-1]?.closing||0);
  const availableAgainstDate=useMemo(()=>getCashAvailableAgainstDate(transactions,expenses,handovers,againstDate,channel),[transactions,expenses,handovers,againstDate,channel]);
  const available=Math.min(availableOnHandoverDate,availableAgainstDate);
  const numericAmount=Number(amount);
  const overAvailable=numericAmount>available+0.005;
  async function submit(event:React.FormEvent){event.preventDefault();if(!isSheetsConnected||busy||!date||!againstDate||!Number.isFinite(numericAmount)||numericAmount<=0)return;if(overAvailable){onError(`The ${channel.toLowerCase()} handover cannot exceed the available ${money(available,currencySymbol)}.`);return;}const fingerprint=JSON.stringify({date,againstDate,recipient,channel,amount:numericAmount});if(!saveAttempt.current||saveAttempt.current.fingerprint!==fingerprint)saveAttempt.current={fingerprint,id:crypto.randomUUID()};setBusy(true);try{const remarks=`Handover amount against ${shortDate(againstDate)}; handed over on ${shortDate(date)}.`;await onSave({id:saveAttempt.current.id,date,againstDate,recipient,channel,amount:numericAmount,remarks});saveAttempt.current=null;setAmount('');onError('');}catch(reason){onError(reason instanceof Error?reason.message:'Unable to save handover.');}finally{setBusy(false);}}
  return <form onSubmit={submit} className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="mr-auto"><h3 className="font-bold text-slate-800">Add {channel} Handover</h3><p className="text-xs text-slate-500">Record when the money was handed over and the collection date it is against.</p><p className="mt-1 text-xs font-bold text-emerald-700">Available against {shortDate(againstDate)}: {money(availableAgainstDate,currencySymbol)}</p><p className="text-xs text-slate-500">Available on {shortDate(date)}: {money(availableOnHandoverDate,currencySymbol)}</p>{overAvailable&&<p role="alert" className="mt-1 text-xs font-semibold text-rose-700">Amount exceeds the available balance for the Against Date or Handover Date.</p>}</div><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Handed Over On<input type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={date} onChange={(e)=>{setDate(e.target.value);if(againstDate>e.target.value)setAgainstDate(e.target.value);}} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Against Date<input type="date" min={CASH_CLOSING_START_DATE} max={date} className={inputClass} value={againstDate} onChange={(e)=>setAgainstDate(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Recipient<select className={inputClass} value={recipient} onChange={(e)=>setRecipient(e.target.value as CashHandoverRecipient)}>{RECIPIENTS.map((item)=><option key={item}>{item}</option>)}</select></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Amount<input type="number" min="0.01" max={available} step="0.01" className={`${inputClass} ${overAvailable?'border-rose-400':''}`} value={amount} onChange={(e)=>setAmount(e.target.value)} required/></label><button className={buttonClass} disabled={!isSheetsConnected||busy||overAvailable||available<=0}><Wallet className="h-4 w-4"/>{busy?'Saving':'Add Handover'}</button></form>;
}

function DailyCashRegister({title,rows,currencySymbol,sort,onSort,onEndDateChange,endDate}:{title:string;rows:ReturnType<typeof buildDailyCashBalances>;currencySymbol:string;sort:{field:string;direction:'asc'|'desc'};onSort:(field:string)=>void;onEndDateChange:(value:string)=>void;endDate:string}){
  const headers:[string,string][]=[['Date','date'],['Opening','opening'],['Received','received'],['Expenses','expenses'],['Cash-in-hand','cashInHand'],['Handover','handover'],['Mr. Rajesh','rajeshHandover'],['Mr. Joshi','joshiHandover'],['Closing','closing']];
  return <div className="mb-5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">{title}</h2><p className="text-xs text-slate-500">Closing = opening + received - expenses - handover</p></div><label className="flex items-center gap-2 text-xs font-semibold text-slate-600">Through date<input type="date" className={inputClass} value={endDate} min={CASH_CLOSING_START_DATE} onChange={(e)=>onEndDateChange(e.target.value)}/></label></div><div className="overflow-x-auto"><table className="min-w-[1160px] w-full text-right text-sm tabular-nums"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{headers.map(([label,field],i)=><th key={field} aria-sort={sort.field===field?(sort.direction==='asc'?'ascending':'descending'):'none'} className={`px-3 py-2 ${i===0?'text-left':''}`}><button type="button" onClick={()=>onSort(field)} className="cursor-pointer select-none hover:text-emerald-700">{label}{sort.field===field&&<span className="ml-1 font-bold text-emerald-600">{sort.direction==='asc'?'\u2191':'\u2193'}</span>}</button></th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row)=><tr key={row.date} className="hover:bg-slate-50"><td className="px-3 py-2 text-left font-semibold">{shortDate(row.date)}</td><td className="px-3 py-2">{money(row.opening,currencySymbol)}</td><td className="px-3 py-2 text-emerald-700">{money(row.received,currencySymbol)}</td><td className="px-3 py-2 text-rose-700">{money(row.expenses,currencySymbol)}</td><td className={`px-3 py-2 ${row.cashInHand<0?'bg-rose-50 text-rose-700 font-bold':''}`}>{money(row.cashInHand,currencySymbol)}</td><td className="px-3 py-2">{money(row.handover,currencySymbol)}</td><td className="px-3 py-2">{money(row.rajeshHandover,currencySymbol)}</td><td className="px-3 py-2">{money(row.joshiHandover,currencySymbol)}</td><td className={`px-3 py-2 font-bold ${row.closing<0?'bg-rose-50 text-rose-700':'text-slate-900'}`}>{money(row.closing,currencySymbol)}</td></tr>)}{rows.length===0&&<tr><td colSpan={9} className="p-8 text-center text-slate-500">Select 14 November 2026 or later.</td></tr>}</tbody></table></div></div>;
}

function HandoverHistory({handovers,allHandovers,overallocatedIds,currencySymbol,schoolName,schoolPhone,onDateFilter,historyFrom,historyTo,historyChannel,onChannelChange,historyRecipient,onRecipientChange,historyStatus,onStatusChange,isSheetsConnected,cancellingId,onCancel}:{handovers:CashHandover[];allHandovers:CashHandover[];overallocatedIds:Set<string>;currencySymbol:string;schoolName:string;schoolPhone:string;onDateFilter:(from:string,to:string)=>void;historyFrom:string;historyTo:string;historyChannel:string;onChannelChange:(value:string)=>void;historyRecipient:string;onRecipientChange:(value:string)=>void;historyStatus:string;onStatusChange:(value:string)=>void;isSheetsConnected:boolean;cancellingId:string;onCancel:(item:CashHandover)=>void}){
  return <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">Handover History</h2><p className="text-xs text-slate-500">Cash and online handovers; cancelled records remain visible and are excluded from balances. Over-allocated legacy entries are flagged.</p></div><div className="flex flex-wrap gap-2"><input aria-label="From date" type="date" className={inputClass} value={historyFrom} onChange={(e)=>onDateFilter(e.target.value,historyTo)}/><input aria-label="To date" type="date" className={inputClass} value={historyTo} onChange={(e)=>onDateFilter(historyFrom,e.target.value)}/><select aria-label="Channel filter" className={inputClass} value={historyChannel} onChange={e=>onChannelChange(e.target.value)}><option value="ALL">All channels</option><option>Cash</option><option>Online</option></select><select aria-label="Recipient filter" className={inputClass} value={historyRecipient} onChange={e=>onRecipientChange(e.target.value)}><option value="ALL">All recipients</option>{RECIPIENTS.map(person=><option key={person}>{person}</option>)}</select><select aria-label="Status filter" className={inputClass} value={historyStatus} onChange={e=>onStatusChange(e.target.value)}><option value="ACTIVE">Active</option><option value="CANCELLED">Cancelled</option><option value="ALL">All statuses</option></select></div></div><div className="overflow-x-auto"><table className="min-w-[1120px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{['Handed Over On','Voucher No.','Channel','Against Date','Recipient','Amount','Remarks','Status','Action'].map(label=><th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{handovers.map(item=>{const isCancelled=isCashCancelled(item);const overallocated=overallocatedIds.has(item.id);const voucherNo=item.voucherNo||displayHandoverNo(item,allHandovers);const remarks=item.remarks||`Handover amount against ${shortDate(item.againstDate||item.date)}; handed over on ${shortDate(item.date)}.`;return <tr key={item.id} className={isCancelled?'bg-rose-50/70 text-slate-600':overallocated?'bg-amber-50/70':'hover:bg-slate-50'}><td className="px-3 py-2">{shortDate(item.date)}</td><td className="px-3 py-2 font-mono font-semibold">{voucherNo}</td><td className="px-3 py-2">{item.channel||'Cash'}</td><td className="px-3 py-2">{shortDate(item.againstDate||item.date)}</td><td className="px-3 py-2">{item.recipient}</td><td className="px-3 py-2 text-right font-bold tabular-nums">{money(item.amount,currencySymbol)}</td><td className="max-w-[280px] whitespace-normal px-3 py-2">{remarks}</td><td className="px-3 py-2"><span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${isCancelled?'bg-rose-100 text-rose-700':overallocated?'bg-amber-100 text-amber-800':'bg-emerald-50 text-emerald-700'}`}>{isCancelled?'Cancelled':overallocated?'Over Against-Date Balance':'Active'}</span></td><td className="px-3 py-2"><div className="flex items-center gap-2"><button type="button" className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold" onClick={()=>printVoucherCopies({schoolName,schoolPhone,currencySymbol,title:`${item.channel||'Cash'} HANDOVER VOUCHER`,voucherNo,date:item.date,rows:[['Recipient',item.recipient],['Channel',item.channel||'Cash'],['Against Date',shortDate(item.againstDate||item.date)],['Handed Over On',shortDate(item.date)],['Remarks',remarks]],amount:item.amount,amountWords:amountWords(item.amount),leftSignature:'AUTHORISING SIGNATORY',rightSignature:'RECEIVED BY'})}><Printer className="h-3.5 w-3.5"/>Print</button>{!isCancelled&&<button type="button" disabled={!isSheetsConnected||cancellingId===item.id} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50" onClick={()=>onCancel(item)}><Ban className="h-3.5 w-3.5"/>{cancellingId===item.id?'Cancelling':'Cancel'}</button>}</div></td></tr>;})}{handovers.length===0&&<tr><td colSpan={9} className="p-8 text-center text-sm text-slate-500">No handovers match these filters.</td></tr>}</tbody></table></div></div>;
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
