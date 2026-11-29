import React, { useEffect, useMemo, useState } from 'react';
import { Printer, Plus, Wallet, ReceiptText, Trash2 } from 'lucide-react';
import { CashExpense, CashExpenseHead, CashHandover, CashHandoverChannel, CashHandoverRecipient, PaymentTransaction } from '../types';
import { buildDailyCashBalances, CASH_CLOSING_START_DATE, PRIOR_HANDOVER_END_DATE, PRIOR_HANDOVER_START_DATE, PRIOR_JOSHI_HANDOVER, PRIOR_RAJESH_HANDOVER } from '../utils/cashAccounting';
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

export function CashExpensesPage({ expenses, expenseHeads, currencySymbol, schoolName, schoolPhone, asOfDate, isSheetsConnected, onSave, onDelete, onAddExpenseHead, onBack }: {
  expenses: CashExpense[]; expenseHeads: string[]; currencySymbol: string; schoolName: string; schoolPhone: string; asOfDate: string; isSheetsConnected: boolean;
  onSave: (expense: ExpenseDraft) => Promise<CashExpense>; onDelete: (expenseId: string) => Promise<void>; onAddExpenseHead: (head: string) => Promise<void>; onBack: () => void;
}) {
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [head, setHead] = useState<CashExpenseHead>('Maintenance');
  const [remarks, setRemarks] = useState('');
  const [newHead, setNewHead] = useState('');
  const [headBusy, setHeadBusy] = useState(false);
  const [from, setFrom] = useState(CASH_CLOSING_START_DATE);
  const [to, setTo] = useState(asOfDate);
  const [filterHead, setFilterHead] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setTo(asOfDate), [asOfDate]);
  const periodExpenses = expenses.filter((item) => !item.isDeleted && item.date >= CASH_CLOSING_START_DATE && item.date <= asOfDate);
  const total = periodExpenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const categoryTotals = expenseHeads.map((expenseHead) => ({
    expenseHead,
    total: periodExpenses.filter((item) => item.expenseHead === expenseHead).reduce((sum, item) => sum + Number(item.amount || 0), 0),
  }));
  const filtered = expenses.filter((item) => !item.isDeleted && item.date >= from && item.date <= to && (filterHead === 'ALL' || item.expenseHead === filterHead)).sort((a,b) => b.date.localeCompare(a.date) || b.voucherNo.localeCompare(a.voucherNo));
  const printVoucher = (expense: CashExpense) => {
    const copies = ['OFFICE COPY', 'RECEIVER COPY'].map((copy) => `<article class="voucher"><header><div class="school"><div><h1>${escapeHtml(schoolName || 'KAKATIYA SCHOOL BODUPPAL')}</h1><p>Boduppal, Hyderabad · Phone: ${escapeHtml(schoolPhone || '98480xxxxx')}</p></div><strong>${copy}</strong></div><div class="title">CASH EXPENSE VOUCHER</div></header><div class="meta"><div><span>Voucher No:</span> <b>${escapeHtml(expense.voucherNo)}</b></div><div><span>Date:</span> <b>${escapeHtml(shortDate(expense.date))}</b></div></div><table><tbody><tr><th>Paid To</th><td>${escapeHtml(expense.paidTo)}</td></tr><tr><th>Expense Head</th><td>${escapeHtml(expense.expenseHead)}</td></tr><tr><th>Remarks</th><td>${escapeHtml(expense.remarks || '—')}</td></tr><tr class="total"><th>Amount</th><td>${escapeHtml(money(expense.amount, currencySymbol))}</td></tr></tbody></table><div class="words"><b>Amount in Words:</b> <i>${escapeHtml(amountWords(expense.amount))}</i></div><footer><span>Authorized Signature</span><span>Receiver Signature</span></footer></article>`).join('');
    const printFrame = document.createElement('iframe');
    printFrame.setAttribute('title', `Expense voucher ${expense.voucherNo}`);
    printFrame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(printFrame);
    const printDocument = printFrame.contentDocument;
    const printWindow = printFrame.contentWindow;
    if (!printDocument || !printWindow) {
      printFrame.remove();
      setError('Expense saved, but the print window could not be opened. Use Print in the register to try again.');
      return;
    }
    printDocument.open();
    printDocument.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(expense.voucherNo)}</title><style>
      @page{size:A4 landscape;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;width:297mm;height:210mm;overflow:hidden;background:#fff;color:#000;font:11.5px/1.25 Arial,sans-serif}
      .voucher-grid{position:absolute;left:6mm;top:6mm;width:285mm;height:198mm;padding:3mm;display:grid;grid-template-columns:1fr 1fr;gap:3mm}
      .voucher{height:192mm;min-width:0;border:2px solid #000;border-radius:4px;padding:5mm;display:flex;flex-direction:column;overflow:hidden;break-inside:avoid}
      header{border-bottom:2px solid #000;padding-bottom:2.5mm;margin-bottom:2.5mm}.school{display:flex;justify-content:space-between;align-items:flex-start;gap:3mm}.school h1{margin:0;font-size:17px;line-height:1.15;font-weight:900;text-transform:uppercase}.school p{margin:1mm 0 0;font-size:10px;color:#374151}.school strong{flex-shrink:0;border:1px solid #000;background:#f3f4f6;padding:1mm 2mm;font-size:10px;text-transform:uppercase}.title{margin-top:2.5mm;text-align:center;font-size:12px;font-weight:900;letter-spacing:.08em}
      .meta{display:grid;grid-template-columns:1fr 1fr;border:1px solid #000;margin-bottom:2.5mm}.meta div{padding:1.5mm 2mm}.meta div+div{border-left:1px solid #000}.meta span{color:#4b5563;font-weight:600}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #000;padding:2mm;text-align:left;vertical-align:top}th{width:31%;background:#f3f4f6;font-weight:800}.total th,.total td{border-top:2px solid #000;background:#f3f4f6;font-weight:900;font-size:13px}.total td{text-align:right}.words{border:1px dashed #000;background:#f9fafb;padding:2.5mm;margin-top:2.5mm;font-size:10px}footer{display:flex;justify-content:space-between;gap:8mm;margin-top:auto;padding:17mm 1mm 0}footer span{width:44%;border-top:2px solid #000;padding-top:1.5mm;text-align:center;font-size:10px;font-weight:800}
      @media print{html,body{width:297mm!important;height:210mm!important;margin:0!important}.voucher-grid{width:285mm!important;height:198mm!important;left:6mm!important;top:6mm!important}}
    </style></head><body><main class="voucher-grid">${copies}</main></body></html>`);
    printDocument.close();
    printWindow.addEventListener('afterprint', () => printFrame.remove(), { once: true });
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      printWindow.focus();
      printWindow.print();
    }));
    window.setTimeout(() => printFrame.remove(), 120_000);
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
  async function addExpenseHead(event: React.FormEvent) {
    event.preventDefault();
    const normalized = newHead.trim().replace(/\s+/g, ' ');
    if (!normalized || expenseHeads.some((item) => item.toLocaleLowerCase() === normalized.toLocaleLowerCase())) return;
    setHeadBusy(true);
    try { await onAddExpenseHead(normalized); setHead(normalized); setNewHead(''); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to add expense head.'); }
    finally { setHeadBusy(false); }
  }
  async function deleteExpense(expense: CashExpense) {
    if (!window.confirm(`Delete voucher ${expense.voucherNo}? It will be removed from the register and cash totals.`)) return;
    try { await onDelete(expense.id); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to delete expense.'); }
  }
  return <section className="cash-page space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><button onClick={onBack} className="mb-2 text-sm font-semibold text-emerald-700">← Back to Student Ledger</button><h1 className="text-xl font-bold text-slate-900">Cash Expenses</h1><p className="text-sm text-slate-500">Record and print cash expense vouchers.</p></div><div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3"><div className="text-xs font-bold uppercase tracking-wide text-emerald-700">Total Cash Expenses</div><div className="text-2xl font-bold text-emerald-800">{money(total, currencySymbol)}</div><div className="text-xs text-slate-500">Since {shortDate(CASH_CLOSING_START_DATE)} to {shortDate(asOfDate)}</div></div></div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{categoryTotals.map(({expenseHead,total:headTotal})=><div key={expenseHead} className="rounded-lg border border-slate-200 bg-white px-4 py-3"><div className="text-xs font-semibold text-slate-500">{expenseHead}</div><div className="mt-1 font-bold tabular-nums text-slate-800">{money(headTotal,currencySymbol)}</div></div>)}</div>
    {!isSheetsConnected && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Cash expense entries are read-only until the updated Cash module is deployed and connected.</div>}
    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    <form onSubmit={addExpenseHead} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="mr-auto"><h2 className="font-bold text-slate-800">Expense Heads</h2><p className="text-xs text-slate-500">Add a shared category for future expenses.</p></div><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">New expense head<input className={inputClass} value={newHead} onChange={(e)=>setNewHead(e.target.value)} maxLength={60} required/></label><button className={buttonClass} disabled={!isSheetsConnected||headBusy}><Plus className="h-4 w-4"/>{headBusy?'Adding…':'Add Expense Head'}</button></form>
    <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="mb-3 flex items-center gap-2 font-bold text-slate-800"><Plus className="h-4 w-4 text-emerald-600"/>Add Expense</h2><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Date<input type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={date} onChange={(e)=>setDate(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Amount<input type="number" min="0.01" step="0.01" className={inputClass} value={amount} onChange={(e)=>setAmount(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Paid To<input className={inputClass} value={paidTo} onChange={(e)=>setPaidTo(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Expense Head<select className={inputClass} value={head} onChange={(e)=>setHead(e.target.value)}>{expenseHeads.map((item)=><option key={item}>{item}</option>)}</select></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 sm:col-span-2">Remarks<input className={inputClass} value={remarks} onChange={(e)=>setRemarks(e.target.value)}/></label></div><div className="mt-3 flex justify-end"><button className={buttonClass} disabled={!isSheetsConnected || busy}><ReceiptText className="h-4 w-4"/>{busy?'Saving…':'Save & Print Expense Voucher'}</button></div></form>
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">Expense Register</h2><p className="text-xs text-slate-500">Saved vouchers are final. Delete a voucher to remove it from cash totals.</p></div><div className="flex flex-wrap gap-2"><input type="date" className={inputClass} value={from} onChange={(e)=>setFrom(e.target.value)}/><input type="date" className={inputClass} value={to} onChange={(e)=>setTo(e.target.value)}/><select className={inputClass} value={filterHead} onChange={(e)=>setFilterHead(e.target.value)}><option value="ALL">All expense heads</option>{expenseHeads.map((item)=><option key={item}>{item}</option>)}</select></div></div><div className="overflow-x-auto"><table className="min-w-[930px] w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{['Date','Voucher No.','Paid To','Expense Head','Remarks','Amount','Action'].map((label)=><th key={label} className="px-3 py-2">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{filtered.map((expense)=><tr key={expense.id} className="hover:bg-slate-50"><td className="px-3 py-2">{shortDate(expense.date)}</td><td className="px-3 py-2 font-mono font-semibold">{expense.voucherNo}</td><td className="px-3 py-2">{expense.paidTo}</td><td className="px-3 py-2">{expense.expenseHead}</td><td className="px-3 py-2">{expense.remarks||'—'}</td><td className="px-3 py-2 text-right font-bold tabular-nums">{money(expense.amount,currencySymbol)}</td><td className="px-3 py-2"><div className="flex items-center gap-2"><button type="button" className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold" onClick={()=>printVoucher(expense)}><Printer className="h-3.5 w-3.5"/>Print</button><button type="button" disabled={!isSheetsConnected} className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50" onClick={()=>void deleteExpense(expense)}><Trash2 className="h-3.5 w-3.5"/>Delete</button></div></td></tr>)}{filtered.length===0&&<tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">No expenses match these filters.</td></tr>}</tbody><tfoot className="bg-slate-50 font-bold"><tr><td colSpan={5} className="px-3 py-2 text-right">Filtered total</td><td className="px-3 py-2 text-right">{money(filtered.reduce((sum,item)=>sum+Number(item.amount||0),0),currencySymbol)}</td><td/></tr></tfoot></table></div></div>
  </section>;
}

export function CashClosingPage({ transactions, expenses, handovers, currencySymbol, asOfDate, isSheetsConnected, onSaveHandover, onUpdateHandover, onBack }: {
  transactions: PaymentTransaction[]; expenses: CashExpense[]; handovers: CashHandover[]; currencySymbol: string; asOfDate: string; isSheetsConnected: boolean;
  onSaveHandover: (handover:HandoverDraft)=>Promise<void>; onUpdateHandover:(handover:CashHandover)=>Promise<void>; onBack:()=>void;
}) {
  const [endDate,setEndDate]=useState(asOfDate); const [error,setError]=useState(''); const [sortBy,setSortBy]=useState('date-desc');
  useEffect(()=>setEndDate(asOfDate),[asOfDate]);
  const cashRows=useMemo(()=>buildDailyCashBalances(transactions,expenses,handovers,endDate,'Cash'),[transactions,expenses,handovers,endDate]);
  const onlineRows=useMemo(()=>buildDailyCashBalances(transactions,expenses,handovers,endDate,'Online'),[transactions,expenses,handovers,endDate]);
  const summarize=(rows:ReturnType<typeof buildDailyCashBalances>)=>rows.reduce((acc,row)=>({received:acc.received+row.received,expenses:acc.expenses+row.expenses,joshi:acc.joshi+row.joshiHandover,rajesh:acc.rajesh+row.rajeshHandover}),{received:0,expenses:0,joshi:0,rajesh:0});
  const cashTotals=useMemo(()=>summarize(cashRows),[cashRows]);
  const onlineTotals=useMemo(()=>summarize(onlineRows),[onlineRows]);
  const cashBalance=cashRows[cashRows.length-1]?.closing||0; const onlineBalance=onlineRows[onlineRows.length-1]?.closing||0;
  const currentCashHandovers=cashTotals.joshi+cashTotals.rajesh; const onlineHandoverTotal=onlineTotals.joshi+onlineTotals.rajesh;
  const currentJoshiTotal=cashTotals.joshi+onlineTotals.joshi; const currentRajeshTotal=cashTotals.rajesh+onlineTotals.rajesh;
  const totalJoshiHanded=PRIOR_JOSHI_HANDOVER+currentJoshiTotal;
  const totalRajeshHanded=PRIOR_RAJESH_HANDOVER+currentRajeshTotal;
  const totalBalance=cashBalance+onlineBalance;
  const sortRows=(rows:ReturnType<typeof buildDailyCashBalances>)=>rows.slice().sort((a,b)=>{
    if(sortBy==='date-asc') return a.date.localeCompare(b.date);
    if(sortBy==='received-desc') return b.received-a.received || b.date.localeCompare(a.date);
    if(sortBy==='received-asc') return a.received-b.received || b.date.localeCompare(a.date);
    if(sortBy==='closing-desc') return b.closing-a.closing || b.date.localeCompare(a.date);
    if(sortBy==='closing-asc') return a.closing-b.closing || b.date.localeCompare(a.date);
    return b.date.localeCompare(a.date);
  });
  async function saveHandoverEdit(handover:CashHandover){try{await onUpdateHandover(handover);setError('');}catch(reason){setError(reason instanceof Error?reason.message:'Unable to update handover.');}}
  const card=(label:string,value:number,color:string,detail?:string)=>({label,value,color,detail});
  const cashCards=[card('Cash Received',cashTotals.received,'text-emerald-700'),card('Cash Expenses',cashTotals.expenses,'text-rose-700'),card('Cash Handovers',currentCashHandovers,'text-blue-700'),card('Cash Balance',cashBalance,cashBalance<0?'text-rose-700':'text-slate-900'),card('Cash to Mr. Joshi',cashTotals.joshi,'text-indigo-700'),card('Cash to Mr. Rajesh',cashTotals.rajesh,'text-violet-700')];
  const onlineCards=[card('Online Received',onlineTotals.received,'text-emerald-700'),card('Online Handovers',onlineHandoverTotal,'text-blue-700'),card('Online Balance',onlineBalance,onlineBalance<0?'text-rose-700':'text-slate-900'),card('Online to Mr. Joshi',onlineTotals.joshi,'text-indigo-700'),card('Online to Mr. Rajesh',onlineTotals.rajesh,'text-violet-700')];
  const totalCards=[card('Total Received',cashTotals.received+onlineTotals.received,'text-emerald-700'),card('Total Expenses',cashTotals.expenses,'text-rose-700'),card('Total Handovers',PRIOR_JOSHI_HANDOVER+PRIOR_RAJESH_HANDOVER+currentCashHandovers+onlineHandoverTotal,'text-blue-700'),card('Current Total Balance',totalBalance,totalBalance<0?'text-rose-700':'text-slate-900'),card('Total to Mr. Joshi',totalJoshiHanded,'text-indigo-700',`Includes ${shortDate(PRIOR_HANDOVER_START_DATE)}–${shortDate(PRIOR_HANDOVER_END_DATE)}: ${money(PRIOR_JOSHI_HANDOVER,currencySymbol)}`),card('Total to Mr. Rajesh',totalRajeshHanded,'text-violet-700',`Includes ${shortDate(PRIOR_HANDOVER_START_DATE)}–${shortDate(PRIOR_HANDOVER_END_DATE)}: ${money(PRIOR_RAJESH_HANDOVER,currencySymbol)}`)];
  return <section className="cash-page space-y-4"><div><button onClick={onBack} className="mb-2 text-sm font-semibold text-emerald-700">← Back to Student Ledger</button><h1 className="text-xl font-bold text-slate-900">Cash Closing</h1><p className="text-sm text-slate-500">Daily cash received, expenses and handovers. Opening balance on {shortDate(CASH_CLOSING_START_DATE)} is zero.</p></div>
    {!isSheetsConnected&&<div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Cash entries are read-only until the updated Cash module is deployed and connected. Cash received and closing figures are still calculated from the current records.</div>}
    {error&&<div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    <SummaryCards title="Cash" cards={cashCards} currencySymbol={currencySymbol}/>
    <HandoverForm channel="Cash" defaultRecipient="Mr. Rajesh" isSheetsConnected={isSheetsConnected} onSave={onSaveHandover} onError={setError}/>
    <DailyCashRegister title="Daily Cash Closing Register" channel="Cash" rows={sortRows(cashRows)} handovers={handovers} currencySymbol={currencySymbol} isSheetsConnected={isSheetsConnected} sortBy={sortBy} onSortBy={setSortBy} onUpdate={saveHandoverEdit} onEndDateChange={setEndDate} endDate={endDate}/>
    <div className="border-t border-slate-200 pt-5"><h2 className="mb-3 text-lg font-bold text-slate-900">Online Closing</h2><p className="mb-4 text-sm text-slate-500">All non-cash fee payments are included as online receipts. Online expenses are zero unless an online expense source is added.</p>
      <SummaryCards title="Online" cards={onlineCards} currencySymbol={currencySymbol}/>
      <HandoverForm channel="Online" defaultRecipient="Mr. Joshi" isSheetsConnected={isSheetsConnected} onSave={onSaveHandover} onError={setError}/>
      <DailyCashRegister title="Daily Online Closing Register" channel="Online" rows={sortRows(onlineRows)} handovers={handovers} currencySymbol={currencySymbol} isSheetsConnected={isSheetsConnected} sortBy={sortBy} onSortBy={setSortBy} onUpdate={saveHandoverEdit} onEndDateChange={setEndDate} endDate={endDate}/>
    </div>
    <div className="border-t border-slate-200 pt-5"><SummaryCards title="Total" cards={totalCards} currencySymbol={currencySymbol} note={`Prior handovers from ${shortDate(PRIOR_HANDOVER_START_DATE)} to ${shortDate(PRIOR_HANDOVER_END_DATE)} are included in the two recipient totals above.`}/></div>
  </section>;
}

function SummaryCards({title,cards,currencySymbol,note}:{title:string;cards:{label:string;value:number;color:string;detail?:string}[];currencySymbol:string;note?:string}){
  return <section className="mb-4"><div className="mb-2 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-bold uppercase tracking-wide text-slate-700">{title} Summary</h2>{note&&<p className="text-xs text-slate-500">{note}</p>}</div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">{cards.map((item)=><article key={item.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="text-xs font-semibold text-slate-500">{item.label}</div><div className={`mt-1 text-xl font-bold tabular-nums ${item.color}`}>{money(item.value,currencySymbol)}</div>{item.detail&&<div className="mt-1 text-[10px] leading-tight text-slate-500">{item.detail}</div>}</article>)}</div></section>;
}

function HandoverForm({channel,defaultRecipient,isSheetsConnected,onSave,onError}:{channel:CashHandoverChannel;defaultRecipient:CashHandoverRecipient;isSheetsConnected:boolean;onSave:(handover:HandoverDraft)=>Promise<void>;onError:(message:string)=>void}){
  const [date,setDate]=useState(today()); const [recipient,setRecipient]=useState<CashHandoverRecipient>(defaultRecipient); const [amount,setAmount]=useState(''); const [busy,setBusy]=useState(false);
  async function submit(event:React.FormEvent){event.preventDefault();if(!isSheetsConnected||busy||Number(amount)<=0)return;setBusy(true);try{await onSave({id:crypto.randomUUID(),date,recipient,channel,amount:Number(amount)});setAmount('');onError('');}catch(reason){onError(reason instanceof Error?reason.message:'Unable to save handover.');}finally{setBusy(false);}}
  return <form onSubmit={submit} className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="mr-auto"><h3 className="font-bold text-slate-800">Add {channel} Handover</h3><p className="text-xs text-slate-500">Enter a date, recipient, and amount. More than one handover may be recorded per day.</p></div><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Date<input type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={date} onChange={(e)=>setDate(e.target.value)} required/></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Recipient<select className={inputClass} value={recipient} onChange={(e)=>setRecipient(e.target.value as CashHandoverRecipient)}>{RECIPIENTS.map((item)=><option key={item}>{item}</option>)}</select></label><label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">Amount<input type="number" min="0.01" step="0.01" className={inputClass} value={amount} onChange={(e)=>setAmount(e.target.value)} required/></label><button className={buttonClass} disabled={!isSheetsConnected||busy}><Wallet className="h-4 w-4"/>{busy?'Saving…':'Add Handover'}</button></form>;
}

function DailyCashRegister({title,channel,rows,handovers,currencySymbol,isSheetsConnected,sortBy,onSortBy,onUpdate,onEndDateChange,endDate}:{title:string;channel:CashHandoverChannel;rows:ReturnType<typeof buildDailyCashBalances>;handovers:CashHandover[];currencySymbol:string;isSheetsConnected:boolean;sortBy:string;onSortBy:(value:string)=>void;onUpdate:(handover:CashHandover)=>Promise<void>;onEndDateChange:(value:string)=>void;endDate:string}){
  return <div className="mb-5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><div><h2 className="font-bold text-slate-800">{title}</h2><p className="text-xs text-slate-500">Closing = opening + received − expenses − handover</p></div><div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2 text-xs font-semibold text-slate-600">Sort by<select className={inputClass} value={sortBy} onChange={(e)=>onSortBy(e.target.value)}><option value="date-desc">Date: newest first</option><option value="date-asc">Date: oldest first</option><option value="received-desc">Received: high to low</option><option value="received-asc">Received: low to high</option><option value="closing-desc">Closing: high to low</option><option value="closing-asc">Closing: low to high</option></select></label><label className="flex items-center gap-2 text-xs font-semibold text-slate-600">Through date<input type="date" className={inputClass} value={endDate} min={CASH_CLOSING_START_DATE} onChange={(e)=>onEndDateChange(e.target.value)}/></label></div></div><div className="overflow-x-auto"><table className="min-w-[1160px] w-full text-right text-sm tabular-nums"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>{['Date','Opening','Received','Expenses','Cash-in-hand','Handover','Mr. Rajesh','Mr. Joshi','Closing'].map((label,i)=><th key={label} className={`px-3 py-2 ${i===0?'text-left':''}`}>{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row)=><tr key={row.date} className="hover:bg-slate-50"><td className="px-3 py-2 text-left font-semibold">{shortDate(row.date)}</td><td className="px-3 py-2">{money(row.opening,currencySymbol)}</td><td className="px-3 py-2 text-emerald-700">{money(row.received,currencySymbol)}</td><td className="px-3 py-2 text-rose-700">{money(row.expenses,currencySymbol)}</td><td className={`px-3 py-2 ${row.cashInHand<0?'bg-rose-50 text-rose-700 font-bold':''}`}>{money(row.cashInHand,currencySymbol)}</td><td className="px-3 py-2">{money(row.handover,currencySymbol)}</td><HandoverCell channel={channel} recipient="Mr. Rajesh" date={row.date} value={row.rajeshHandover} handovers={handovers} editable={isSheetsConnected} onUpdate={onUpdate} symbol={currencySymbol}/><HandoverCell channel={channel} recipient="Mr. Joshi" date={row.date} value={row.joshiHandover} handovers={handovers} editable={isSheetsConnected} onUpdate={onUpdate} symbol={currencySymbol}/><td className={`px-3 py-2 font-bold ${row.closing<0?'bg-rose-50 text-rose-700':'text-slate-900'}`}>{money(row.closing,currencySymbol)}</td></tr>)}{rows.length===0&&<tr><td colSpan={9} className="p-8 text-center text-slate-500">Select 14 November 2026 or later.</td></tr>}</tbody></table></div></div>;
}

function HandoverCell({channel,recipient,date,value,handovers,editable,onUpdate,symbol}:{channel:CashHandoverChannel;recipient:CashHandoverRecipient;date:string;value:number;handovers:CashHandover[];editable:boolean;onUpdate:(handover:CashHandover)=>Promise<void>;symbol:string}){
  const matching=handovers.filter((item)=>item.date===date&&item.recipient===recipient&&(item.channel||'Cash')===channel);
  return <td className="px-3 py-2"><div className="flex min-w-28 flex-col items-end gap-1">{matching.map((item)=><div key={item.id}><HandoverEditEntry item={item} editable={editable} onUpdate={onUpdate}/></div>)}{matching.length===0&&<span className="text-slate-400">{money(value,symbol)}</span>}</div></td>;
}

function HandoverEditEntry({item,editable,onUpdate}:{item:CashHandover;editable:boolean;onUpdate:(handover:CashHandover)=>Promise<void>}){
  const [date,setDate]=useState(item.date); const [recipient,setRecipient]=useState(item.recipient); const [amount,setAmount]=useState(String(item.amount));
  useEffect(()=>{setDate(item.date);setRecipient(item.recipient);setAmount(String(item.amount));},[item.date,item.recipient,item.amount]);
  const save=()=>{const nextAmount=Number(amount);if(!date||!Number.isFinite(nextAmount)||nextAmount<=0)return;if(date!==item.date||recipient!==item.recipient||nextAmount!==item.amount)void onUpdate({...item,date,recipient,amount:nextAmount});};
  return <div className="flex items-center gap-1"><input aria-label="Handover date" type="date" min={CASH_CLOSING_START_DATE} disabled={!editable} className="w-[7.5rem] rounded border border-slate-200 bg-white px-1 py-1 text-[11px]" value={date} onChange={(e)=>setDate(e.target.value)} onBlur={save}/><select aria-label="Handover recipient" disabled={!editable} className="w-[6.2rem] rounded border border-slate-200 bg-white px-1 py-1 text-[11px]" value={recipient} onChange={(e)=>setRecipient(e.target.value as CashHandoverRecipient)} onBlur={save}>{RECIPIENTS.map((person)=><option key={person}>{person}</option>)}</select><input aria-label={`${item.recipient} handover amount`} type="number" min="0.01" step="0.01" disabled={!editable} className="w-24 rounded border border-transparent bg-transparent px-1 py-0.5 text-right hover:border-slate-300 focus:border-emerald-500 focus:bg-white" value={amount} onChange={(e)=>setAmount(e.target.value)} onBlur={save}/></div>;
}

function escapeHtml(value:string){return value.replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]||char));}
