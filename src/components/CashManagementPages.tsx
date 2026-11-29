import React, { useEffect, useMemo, useState } from 'react';
import { Printer, Plus, Wallet, ReceiptText } from 'lucide-react';
import { CashExpense, CashExpenseHead, CashHandover, CashHandoverRecipient, PaymentTransaction } from '../types';
import { buildDailyCashBalances, CASH_CLOSING_START_DATE } from '../utils/cashAccounting';
import { formatCurrency, numberToWords } from '../utils/numberToWords';

type ExpenseDraft = Omit<CashExpense, 'voucherNo' | 'createdAt' | 'updatedAt'>;
type HandoverDraft = Omit<CashHandover, 'createdAt' | 'updatedAt'>;
const HEADS: CashExpenseHead[] = ['Maintenance', 'Stationery', 'Transport', 'Miscellaneous'];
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

export function CashExpensesPage({ expenses, currencySymbol, schoolName, schoolPhone, asOfDate, isSheetsConnected, onSave, onUpdate, onBack }: {
  expenses: CashExpense[]; currencySymbol: string; schoolName: string; schoolPhone: string; asOfDate: string; isSheetsConnected: boolean;
  onSave: (expense: ExpenseDraft) => Promise<CashExpense>; onUpdate: (expense: CashExpense) => Promise<void>; onBack: () => void;
}) {
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [head, setHead] = useState<CashExpenseHead>('Maintenance');
  const [remarks, setRemarks] = useState('');
  const [from, setFrom] = useState(CASH_CLOSING_START_DATE);
  const [to, setTo] = useState(asOfDate);
  const [filterHead, setFilterHead] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setTo(asOfDate), [asOfDate]);
  const periodExpenses = expenses.filter((item) => item.date >= CASH_CLOSING_START_DATE && item.date <= asOfDate);
  const total = periodExpenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const categoryTotals = HEADS.map((expenseHead) => ({
    expenseHead,
    total: periodExpenses.filter((item) => item.expenseHead === expenseHead).reduce((sum, item) => sum + Number(item.amount || 0), 0),
  }));
  const filtered = expenses.filter((item) => item.date >= from && item.date <= to && (filterHead === 'ALL' || item.expenseHead === filterHead)).sort((a,b) => b.date.localeCompare(a.date) || b.voucherNo.localeCompare(a.voucherNo));
  const printVoucher = (expense: CashExpense) => {
    const host = document.getElementById('cash-expense-print-root');
    if (!host) return;
    host.innerHTML = `<div class="cash-voucher-grid">${['OFFICE COPY','RECEIVER COPY'].map((copy) => `<article class="cash-voucher"><header><div class="cash-voucher-school"><div><h2>${escapeHtml(schoolName || 'KAKATIYA SCHOOL BODUPPAL')}</h2><p>Boduppal, Hyderabad · Phone: ${escapeHtml(schoolPhone || '98480xxxxx')}</p></div><strong>${copy}</strong></div><div class="cash-voucher-title">CASH EXPENSE VOUCHER</div></header><div class="cash-voucher-meta"><div><span>Voucher No:</span> <b>${escapeHtml(expense.voucherNo)}</b></div><div><span>Date:</span> <b>${shortDate(expense.date)}</b></div></div><table><tbody><tr><th>Paid To</th><td>${escapeHtml(expense.paidTo)}</td></tr><tr><th>Expense Head</th><td>${escapeHtml(expense.expenseHead)}</td></tr><tr><th>Remarks</th><td>${escapeHtml(expense.remarks || '—')}</td></tr><tr class="cash-voucher-total"><th>Amount</th><td>${money(expense.amount, currencySymbol)}</td></tr></tbody></table><div class="cash-words"><b>Amount in Words:</b> <i>${escapeHtml(amountWords(expense.amount))}</i></div><footer><span>Authorized Signature</span><span>Receiver Signature</span></footer></article>`).join('')}</div>`;
    window.print();
  };
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!isSheetsConnected || busy) return;
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || !paidTo.trim()) return;
    setBusy(true);
    try {
      const expense = await onSave({ id: crypto.randomUUID(), date, amount: value, paidTo: paidTo.trim(), expenseHead: head, remarks: remarks.trim() });
      setAmount(''); setPaidTo(''); setRemarks(''); printVoucher(expense);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save expense.');
    } finally { setBusy(false); }
  }
  async function editExpense(expense: CashExpense, key: 'date'|'amount'|'paidTo'|'expenseHead'|'remarks', value: string) {
    if (!isSheetsConnected) return;
    try {
      const nextValue = key === 'amount' ? Number(value) : value;
      if (key === 'amount' && (typeof nextValue !== 'number' || !Number.isFinite(nextValue) || nextValue <= 0)) return;
      await onUpdate({ ...expense, [key]: nextValue });
      setError('');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to update expense.'); }
  }
  return <section className="cash-page space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><button onClick={onBack} className="mb-2 text-sm font-semibold text-emerald-700">← Back to Student Ledger</button><h1 className="text-xl font-bold text-slate-900">Cash Expenses</h1><p className="text-sm text-slate-500">Record and print cash expense vouchers.</p></div><div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3"><div className="text-xs font-bold uppercase tracking-wide text-emerald-700">Total Cash Expenses</div><div className="text-2xl font-bold text-emerald-800">{money(total, currencySymbol)}</div><div className="text-xs text-slate-500">Since {shortDate(CASH_CLOSING_START_DATE)} to {shortDate(asOfDate)}</div></div></div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{categoryTotals.map(({expenseHead,total:headTotal})=><div key={expenseHead} className="rounded-lg border border-slate-200 bg-white px-4 py-3"><div className="text-xs font-semibold text-slate-500">{expenseHead}</div><div className="mt-1 font-bold tabular-nums text-slate-800">{money(headTotal,currencySymbol)}</div></div>)}</div>
    {!isSheetsConnected && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Cash expense entries are read-only until the updated Cash module is deployed and connected.</div>}
    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="mb-3 flex items-center gap-2 font-bold text-slate-800"><Plus className="h-4 w-4 text-emerald-600"/>Add Expense</h2><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Date<input type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={date} onChange={(e)=>setDate(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Amount<input type="number" min="0.01" step="0.01" className={inputClass} value={amount} onChange={(e)=>setAmount(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Paid To<input className={inputClass} value={paidTo} onChange={(e)=>setPaidTo(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Expense Head<select className={inputClass} value={head} onChange={(e)=>setHead(e.target.value as CashExpenseHead)}>{HEADS.map((item)=><option key={item}>{item}</option>)}</select></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Remarks<input className={inputClass} value={remarks} onChange={(e)=>setRemarks(e.target.value)}/></label></div><div className="mt-3 flex justify-end"><button className={buttonClass} disabled={!isSheetsConnected || busy}><ReceiptText className="h-4 w-4"/>{busy?'Saving…':'Save & Print Expense Voucher'}</button></div></form>
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">Expense Register</h2><p className="text-xs text-slate-500">Changes recalculate the cash closing balance.</p></div><div className="flex flex-wrap gap-2"><input type="date" className={inputClass} value={from} onChange={(e)=>setFrom(e.target.value)}/><input type="date" className={inputClass} value={to} onChange={(e)=>setTo(e.target.value)}/><select className={inputClass} value={filterHead} onChange={(e)=>setFilterHead(e.target.value)}><option value="ALL">All expense heads</option>{HEADS.map((item)=><option key={item}>{item}</option>)}</select></div></div><div className="overflow-x-auto"><table className="min-w-[930px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{['Date','Voucher No.','Paid To','Expense Head','Remarks','Amount','Action'].map((label)=><th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((expense)=><tr key={expense.id} className="hover:bg-slate-50"><td className="px-3 py-2"><ExpenseTextInput value={expense.date} disabled={!isSheetsConnected} label="Expense date" type="date" onSave={(value)=>editExpense(expense,'date',value)}/></td><td className="px-3 py-2 font-mono font-semibold">{expense.voucherNo}</td><td className="px-3 py-2"><ExpenseTextInput value={expense.paidTo} disabled={!isSheetsConnected} label="Paid to" onSave={(value)=>editExpense(expense,'paidTo',value)}/></td><td className="px-3 py-2"><select aria-label="Expense head" className={`${inputClass} min-h-8 px-2`} value={expense.expenseHead} disabled={!isSheetsConnected} onChange={(e)=>void editExpense(expense,'expenseHead',e.target.value)}>{HEADS.map((item)=><option key={item}>{item}</option>)}</select></td><td className="px-3 py-2"><ExpenseTextInput value={expense.remarks} disabled={!isSheetsConnected} label="Remarks" onSave={(value)=>editExpense(expense,'remarks',value)}/></td><td className="px-3 py-2 text-right font-bold tabular-nums"><ExpenseTextInput value={String(expense.amount)} disabled={!isSheetsConnected} label="Amount" type="number" onSave={(value)=>editExpense(expense,'amount',value)}/></td><td className="px-3 py-2"><button type="button" className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold" onClick={()=>printVoucher(expense)}><Printer className="h-3.5 w-3.5"/>Print</button></td></tr>)}{filtered.length===0&&<tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No expenses match these filters.</td></tr>}</tbody><tfoot className="bg-slate-50 font-bold"><tr><td colSpan={5} className="px-3 py-2 text-right">Filtered total</td><td className="px-3 py-2 text-right">{money(filtered.reduce((sum,item)=>sum+Number(item.amount||0),0),currencySymbol)}</td><td/></tr></tfoot></table></div></div><div id="cash-expense-print-root" className="hidden"/>
  </section>;
}

export function CashClosingPage({ transactions, expenses, handovers, currencySymbol, asOfDate, isSheetsConnected, onSaveHandover, onUpdateHandover, onBack }: {
  transactions: PaymentTransaction[]; expenses: CashExpense[]; handovers: CashHandover[]; currencySymbol: string; asOfDate: string; isSheetsConnected: boolean;
  onSaveHandover: (handover:HandoverDraft)=>Promise<void>; onUpdateHandover:(handover:CashHandover)=>Promise<void>; onBack:()=>void;
}) {
  const [date,setDate]=useState(today()); const [recipient,setRecipient]=useState<CashHandoverRecipient>('Mr. Joshi'); const [amount,setAmount]=useState(''); const [endDate,setEndDate]=useState(asOfDate); const [busy,setBusy]=useState(false); const [error,setError]=useState('');
  useEffect(()=>setEndDate(asOfDate),[asOfDate]);
  const rows=useMemo(()=>buildDailyCashBalances(transactions,expenses,handovers,endDate),[transactions,expenses,handovers,endDate]);
  const totals=useMemo(()=>rows.reduce((acc,row)=>({received:acc.received+row.received,expenses:acc.expenses+row.expenses,joshi:acc.joshi+row.joshiHandover,rajesh:acc.rajesh+row.rajeshHandover}),{received:0,expenses:0,joshi:0,rajesh:0}),[rows]);
  const balance=rows[rows.length-1]?.closing||0; const handoverTotal=totals.joshi+totals.rajesh;
  async function saveHandoverEdit(handover:CashHandover){try{await onUpdateHandover(handover);setError('');}catch(reason){setError(reason instanceof Error?reason.message:'Unable to update handover.');}}
  async function submit(e:React.FormEvent){e.preventDefault();if(!isSheetsConnected||busy||Number(amount)<=0)return;setBusy(true);try{await onSaveHandover({id:crypto.randomUUID(),date,recipient,amount:Number(amount)});setAmount('');setError('');}catch(reason){setError(reason instanceof Error?reason.message:'Unable to save handover.');}finally{setBusy(false);}}
  const cards=[['Total Cash Received',totals.received,'text-emerald-700'],['Total Cash Expenses',totals.expenses,'text-rose-700'],['Total Cash Handover',handoverTotal,'text-blue-700'],['Current Cash Balance',balance,balance<0?'text-rose-700':'text-slate-900'],['Handed Over to Mr. Joshi',totals.joshi,'text-indigo-700'],['Handed Over to Mr. Rajesh',totals.rajesh,'text-violet-700']] as const;
  return <section className="cash-page space-y-4"><div><button onClick={onBack} className="mb-2 text-sm font-semibold text-emerald-700">← Back to Student Ledger</button><h1 className="text-xl font-bold text-slate-900">Cash Closing</h1><p className="text-sm text-slate-500">Daily cash received, expenses and handovers. Opening balance on {shortDate(CASH_CLOSING_START_DATE)} is zero.</p></div>
    {!isSheetsConnected&&<div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Cash entries are read-only until the updated Cash module is deployed and connected. Cash received and closing figures are still calculated from the current records.</div>}
    {error&&<div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">{cards.map(([label,value,color])=><article key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-semibold text-slate-500">{label}</div><div className={`mt-1 text-xl font-bold tabular-nums ${color}`}>{money(value,currencySymbol)}</div></article>)}</div>
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="mr-auto"><h2 className="font-bold text-slate-800">Add Cash Handover</h2><p className="text-xs text-slate-500">More than one handover can be entered per day.</p></div><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Date<input type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={date} onChange={(e)=>setDate(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Recipient<select className={inputClass} value={recipient} onChange={(e)=>setRecipient(e.target.value as CashHandoverRecipient)}>{RECIPIENTS.map((item)=><option key={item}>{item}</option>)}</select></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Amount<input type="number" min="0.01" step="0.01" className={inputClass} value={amount} onChange={(e)=>setAmount(e.target.value)} required/></label><button className={buttonClass} disabled={!isSheetsConnected||busy}><Wallet className="h-4 w-4"/>{busy?'Saving…':'Add Handover'}</button></form>
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">Daily Cash Closing Register</h2><p className="text-xs text-slate-500">Closing = opening + cash received − expenses − handovers</p></div><label className="flex items-center gap-2 text-xs font-semibold text-slate-600">Through date<input type="date" className={inputClass} value={endDate} min={CASH_CLOSING_START_DATE} onChange={(e)=>setEndDate(e.target.value)}/></label></div><div className="overflow-x-auto"><table className="min-w-[900px] w-full text-right text-sm tabular-nums"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{['Date','Opening','Received','Expenses','Mr. Joshi','Mr. Rajesh','Closing'].map((label,i)=><th key={label} className={`px-3 py-2 ${i===0?'text-left':''}`}>{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows.slice().reverse().map((row)=><tr key={row.date} className="hover:bg-slate-50"><td className="px-3 py-2 text-left font-semibold">{shortDate(row.date)}</td><td className="px-3 py-2">{money(row.opening,currencySymbol)}</td><td className="px-3 py-2 text-emerald-700">{money(row.received,currencySymbol)}</td><td className="px-3 py-2 text-rose-700">{money(row.expenses,currencySymbol)}</td><HandoverCell recipient="Mr. Joshi" date={row.date} value={row.joshiHandover} handovers={handovers} editable={isSheetsConnected} onUpdate={saveHandoverEdit} symbol={currencySymbol}/><HandoverCell recipient="Mr. Rajesh" date={row.date} value={row.rajeshHandover} handovers={handovers} editable={isSheetsConnected} onUpdate={saveHandoverEdit} symbol={currencySymbol}/><td className={`px-3 py-2 font-bold ${row.closing<0?'bg-rose-50 text-rose-700':'text-slate-900'}`}>{money(row.closing,currencySymbol)}</td></tr>)}{rows.length===0&&<tr><td colSpan={7} className="p-8 text-center text-slate-500">Select 15 November 2026 or later.</td></tr>}</tbody></table></div></div>
  </section>;
}

function HandoverCell({recipient,date,value,handovers,editable,onUpdate,symbol}:{recipient:CashHandoverRecipient;date:string;value:number;handovers:CashHandover[];editable:boolean;onUpdate:(handover:CashHandover)=>Promise<void>;symbol:string}){
  const matching=handovers.filter((item)=>item.date===date&&item.recipient===recipient);
  return <td className="px-3 py-2"><div className="flex min-w-28 flex-col items-end gap-1">{matching.map((item)=><div key={item.id}><HandoverEditEntry item={item} editable={editable} onUpdate={onUpdate}/></div>)}{matching.length===0&&<span className="text-slate-400">{money(value,symbol)}</span>}</div></td>;
}

function HandoverEditEntry({item,editable,onUpdate}:{item:CashHandover;editable:boolean;onUpdate:(handover:CashHandover)=>Promise<void>}){
  const [date,setDate]=useState(item.date); const [recipient,setRecipient]=useState(item.recipient); const [amount,setAmount]=useState(String(item.amount));
  useEffect(()=>{setDate(item.date);setRecipient(item.recipient);setAmount(String(item.amount));},[item.date,item.recipient,item.amount]);
  const save=()=>{const nextAmount=Number(amount);if(!date||!Number.isFinite(nextAmount)||nextAmount<=0)return;if(date!==item.date||recipient!==item.recipient||nextAmount!==item.amount)void onUpdate({...item,date,recipient,amount:nextAmount});};
  return <div className="flex items-center gap-1"><input aria-label="Handover date" type="date" min={CASH_CLOSING_START_DATE} disabled={!editable} className="w-[7.5rem] rounded border border-slate-200 bg-white px-1 py-1 text-[11px]" value={date} onChange={(e)=>setDate(e.target.value)} onBlur={save}/><select aria-label="Handover recipient" disabled={!editable} className="w-[6.2rem] rounded border border-slate-200 bg-white px-1 py-1 text-[11px]" value={recipient} onChange={(e)=>setRecipient(e.target.value as CashHandoverRecipient)} onBlur={save}>{RECIPIENTS.map((person)=><option key={person}>{person}</option>)}</select><input aria-label={`${item.recipient} handover amount`} type="number" min="0.01" step="0.01" disabled={!editable} className="w-24 rounded border border-transparent bg-transparent px-1 py-0.5 text-right hover:border-slate-300 focus:border-emerald-500 focus:bg-white" value={amount} onChange={(e)=>setAmount(e.target.value)} onBlur={save}/></div>;
}

function ExpenseTextInput({value,disabled,label,type='text',onSave}:{value:string;disabled:boolean;label:string;type?:string;onSave:(value:string)=>Promise<void>}){
  const [draft,setDraft]=useState(value);
  useEffect(()=>setDraft(value),[value]);
  return <input aria-label={label} type={type} min={type==='number'?0.01:undefined} step={type==='number'?'0.01':undefined} className={`${inputClass} min-h-8 w-full px-2`} value={draft} disabled={disabled} onChange={(e)=>setDraft(e.target.value)} onBlur={()=>{if(draft!==value)void onSave(draft);}}/>;
}

function escapeHtml(value:string){return value.replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]||char));}
