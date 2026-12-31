import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Ban, HandCoins, Plus, Printer, ReceiptText, X } from 'lucide-react';
import { CashCount, CashExpense, CashHandover, CashHandoverChannel, CashHandoverRecipient, PaymentTransaction } from '../types';
import { buildCashAccountEntries, buildDailyCashBalances, CASH_CLOSING_START_DATE, CASH_HANDOVER_START_DATE, CASH_OPENING_BALANCE, CashAccountEntry, CashAccountType, PRIOR_JOSHI_HANDOVER, PRIOR_RAJESH_HANDOVER, summarizeCashDays } from '../utils/cashAccounting';
import { formatCurrency, numberToWords } from '../utils/numberToWords';

type ExpenseDraft = Omit<CashExpense, 'voucherNo' | 'createdAt' | 'updatedAt'>;
type HandoverDraft = Omit<CashHandover, 'createdAt' | 'updatedAt'>;
const RECIPIENTS: CashHandoverRecipient[] = ['Mr. Rajesh', 'Mr. Joshi'];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const money = (value: number, symbol: string) => formatCurrency(value, symbol);
const amountWords = (amount: number) => {
  const paiseTotal = Math.round(Number(amount || 0) * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  return `${numberToWords(rupees)}${paise ? ` and ${numberToWords(paise).replace(/ Rupees Only$/, '')} Paise` : ''}`;
};
const shortDate = (value: string) => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const inputClass = 'min-h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100';
const buttonClass = 'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50';
const labelClass = 'flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600';

/** The three kinds of entry, in the words the office uses. */
const TYPES: Record<CashAccountType, { label: string; hint: string; short: string; person: string; icon: typeof Plus; on: string; tag: string; sign: string }> = {
  GAIN: { label: 'Money received', hint: 'Not fees: uniform, diary, socks', short: 'Received', person: 'Received from', icon: ArrowDownLeft, on: 'border-emerald-600 bg-emerald-50 text-emerald-800', tag: 'bg-emerald-50 text-emerald-700', sign: '+' },
  EXPENSE: { label: 'Money spent', hint: 'Bills, repairs, salary advance', short: 'Spent', person: 'Paid to', icon: ArrowUpRight, on: 'border-rose-500 bg-rose-50 text-rose-800', tag: 'bg-rose-50 text-rose-700', sign: '−' },
  HANDOVER: { label: 'Handover', hint: 'Cash given to Mr. Rajesh or Mr. Joshi', short: 'Handover', person: 'Given to', icon: HandCoins, on: 'border-amber-500 bg-amber-50 text-amber-900', tag: 'bg-amber-50 text-amber-800', sign: '−' },
};

export function CashAccountsPage({ transactions, expenses, handovers, expenseHeads, currencySymbol, schoolName, schoolPhone, asOfDate, isSheetsConnected, onSaveExpense, onCancelExpense, onSaveHandover, onCancelHandover, onAddExpenseHead, counts, onSaveCount, readOnly = false }: {
  transactions: PaymentTransaction[]; expenses: CashExpense[]; handovers: CashHandover[]; expenseHeads: string[]; currencySymbol: string; schoolName: string; schoolPhone: string; asOfDate: string; isSheetsConnected: boolean;
  onSaveExpense: (expense: ExpenseDraft) => Promise<CashExpense>; onCancelExpense: (id: string) => Promise<void>;
  onSaveHandover: (handover: HandoverDraft) => Promise<CashHandover>; onCancelHandover: (id: string) => Promise<void>;
  onAddExpenseHead: (head: string) => Promise<void>; counts: CashCount[]; onSaveCount: (count: Pick<CashCount, 'date' | 'counted' | 'expected'>) => Promise<void>; readOnly?: boolean;
}) {
  const [type, setType] = useState<CashAccountType | ''>('');
  const [channel, setChannel] = useState<CashHandoverChannel | ''>('');
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [person, setPerson] = useState('');
  const [head, setHead] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancellingId, setCancellingId] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [boxCash, setBoxCash] = useState('');
  const [countBusy, setCountBusy] = useState(false);
  const [newHead, setNewHead] = useState('');
  const [headBusy, setHeadBusy] = useState(false);
  const [showHeads, setShowHeads] = useState(false);
  const [view, setView] = useState<'entries' | 'days'>('entries');
  const [dayChannel, setDayChannel] = useState<CashHandoverChannel>('Cash');
  const [from, setFrom] = useState(CASH_CLOSING_START_DATE);
  const [to, setTo] = useState(asOfDate);
  const [filterType, setFilterType] = useState<'ALL' | CashAccountType>('ALL');
  const [filterChannel, setFilterChannel] = useState<'ALL' | CashHandoverChannel>('ALL');
  const [filterFor, setFilterFor] = useState('ALL');
  const attempt = useRef<{ fingerprint: string; id: string } | null>(null);
  useEffect(() => setTo(asOfDate), [asOfDate]);

  const entries = useMemo(() => buildCashAccountEntries(expenses, handovers), [expenses, handovers]);
  // The register is worked out from the first day to the later of today and the chosen date.
  const lastDay = to > today() ? to : today();
  const days = useMemo(() => ({
    Cash: buildDailyCashBalances(transactions, expenses, handovers, lastDay, 'Cash'),
    Online: buildDailyCashBalances(transactions, expenses, handovers, lastDay, 'Online'),
  }), [transactions, expenses, handovers, lastDay]);
  const start = from < CASH_CLOSING_START_DATE ? CASH_CLOSING_START_DATE : from;
  const cash = useMemo(() => summarizeCashDays(days.Cash, start, to), [days, start, to]);
  const online = useMemo(() => summarizeCashDays(days.Online, start, to), [days, start, to]);
  const balanceOn = (which: CashHandoverChannel, day: string) => days[which].filter((row) => row.date <= day).pop()?.closing ?? 0;
  const taken = (recipient: string) => entries.reduce((sum, item) => sum + (item.type === 'HANDOVER' && !item.cancelled && !item.beforeStart && item.person === recipient && item.date <= to ? item.amount : 0), 0);
  const rajesh = taken('Mr. Rajesh');
  const joshi = taken('Mr. Joshi');

  // Entries from before the register began are shown when the list starts at its first day.
  const listed = entries.filter((item) => (item.date >= from || (item.beforeStart && from <= CASH_CLOSING_START_DATE)) && item.date <= to
    && (filterType === 'ALL' || item.type === filterType) && (filterChannel === 'ALL' || item.channel === filterChannel)
    && (filterFor === 'ALL' || item.head === filterFor || item.person === filterFor));
  const counted = listed.filter((item) => !item.cancelled && !item.beforeStart);
  const totalOf = (which: CashAccountType) => counted.filter((item) => item.type === which).reduce((sum, item) => sum + item.amount, 0);
  const spentOn = expenseHeads.map((name) => ({ name, total: entries.reduce((sum, item) => sum + (item.type === 'EXPENSE' && !item.cancelled && !item.beforeStart && item.head === name && item.date >= start && item.date <= to ? item.amount : 0), 0) })).filter((item) => item.total > 0);
  const countOf = (day: string) => counts.find((item) => item.date === day);
  const dayRows = days[dayChannel].filter((row) => row.date >= start && row.date <= to && (row.received || row.expenses || row.handover || (dayChannel === 'Cash' && countOf(row.date)))).reverse();

  const value = Number(amount);
  const usedChannel: CashHandoverChannel | '' = type === 'EXPENSE' || type === 'HANDOVER' ? 'Cash' : channel;
  const amountOk = Number.isFinite(value) && value > 0;
  const missing = !type ? 'Choose what it is.' : !usedChannel ? 'Choose cash or online.' : !date ? 'Choose the date.' : date > today() ? 'This date has not come yet.' : date < (type === 'HANDOVER' ? CASH_HANDOVER_START_DATE : CASH_CLOSING_START_DATE) ? `Choose a date from ${shortDate(type === 'HANDOVER' ? CASH_HANDOVER_START_DATE : CASH_CLOSING_START_DATE)}.` : !amountOk ? 'Enter the amount.' : !person.trim() ? (type === 'HANDOVER' ? 'Choose who took it.' : 'Enter the name.') : type !== 'HANDOVER' && !head ? 'Choose what it is for.' : type !== 'HANDOVER' && !remarks.trim() ? 'Write the details.' : '';
  const after = type && usedChannel && amountOk ? balanceOn(usedChannel, today()) + (type === 'GAIN' ? value : -value) : null;
  const same = type && usedChannel && amountOk && person.trim() ? entries.find((item) => !item.cancelled && item.type === type && item.amount === value && item.person.trim().toLowerCase() === person.trim().toLowerCase()) : undefined;

  function chooseType(next: CashAccountType) {
    if (next !== type) { setPerson(''); setHead(next === 'HANDOVER' ? '' : expenseHeads.includes('Miscellaneous') && next === 'GAIN' ? 'Miscellaneous' : ''); setChannel(''); }
    setType(next); setSaved(''); setError('');
  }

  const printEntry = (item: CashAccountEntry) => {
    const handover = item.type === 'HANDOVER';
    printVoucherCopies({
      schoolName, schoolPhone, currencySymbol, voucherNo: item.voucherNo, date: item.date,
      title: handover ? `${item.channel} HANDOVER VOUCHER` : item.type === 'GAIN' ? 'MONEY RECEIVED VOUCHER' : 'CASH EXPENSE VOUCHER',
      rows: [[TYPES[item.type].person, item.person], ...(handover ? [] : [['For', item.head] as [string, string]]), ['Cash / online', item.channel], ['Remarks', item.remarks]],
      amount: item.amount, amountWords: amountWords(item.amount),
      leftSignature: 'AUTHORISED SIGNATORY', rightSignature: item.type === 'GAIN' ? 'PAID BY' : handover ? 'RECEIVED BY' : 'RECEIVER SIGNATURE',
    });
  };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!isSheetsConnected || busy) return;
    if (missing || !type || !usedChannel) { setError(missing); return; }
    if (same && !window.confirm(`${money(value, currencySymbol)} – ${same.person} is already saved on ${shortDate(same.date)} (${same.voucherNo}).\n\nIs this one more, different entry?`)) return;
    const details = remarks.trim();
    const fingerprint = JSON.stringify([type, usedChannel, date, value, person.trim(), head, details]);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, id: crypto.randomUUID() };
    const id = attempt.current.id;
    setBusy(true); setError(''); setSaved('');
    try {
      let done: CashAccountEntry;
      if (type === 'HANDOVER') {
        const item = await onSaveHandover({ id, date, againstDate: date, channel: usedChannel, recipient: person as CashHandoverRecipient, amount: value, remarks: details || `Handed over on ${shortDate(date)}.` });
        done = buildCashAccountEntries([], [item])[0];
      } else {
        const item = await onSaveExpense({ id, date, amount: value, entryType: type, channel: usedChannel, paidTo: person.trim(), expenseHead: head, remarks: details });
        done = buildCashAccountEntries([item], [])[0];
      }
      attempt.current = null;
      setSaved(`Saved: ${done.voucherNo}, ${TYPES[done.type].label.toLowerCase()} ${money(done.amount, currencySymbol)}, ${done.channel.toLowerCase()}, ${shortDate(done.date)}.`);
      setType(''); setChannel(''); setAmount(''); setPerson(''); setHead(''); setRemarks('');
      printEntry(done);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Not saved. Please try again.');
    } finally { setBusy(false); }
  }

  async function cancelEntry(item: CashAccountEntry) {
    if (item.cancelled || !window.confirm(`Cancel ${item.voucherNo}, ${TYPES[item.type].label.toLowerCase()} ${money(item.amount, currencySymbol)} – ${item.person}?\n\nIt stays in the list but is not counted.`)) return;
    setCancellingId(item.id); setSaved('');
    try { await (item.type === 'HANDOVER' ? onCancelHandover : onCancelExpense)(item.id); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Not cancelled. Please try again.'); }
    finally { setCancellingId(''); }
  }

  const cashToday = balanceOn('Cash', today());
  const lastCount = counts.slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  async function saveCount(event: React.FormEvent) {
    event.preventDefault();
    if (countBusy || boxCash.trim() === '' || !(Number(boxCash) >= 0)) return;
    setCountBusy(true); setError('');
    try { await onSaveCount({ date: today(), counted: Number(boxCash), expected: cashToday }); setBoxCash(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'The count was not saved. Please try again.'); }
    finally { setCountBusy(false); }
  }

  async function addExpenseHead(event: React.FormEvent) {
    event.preventDefault();
    const name = newHead.trim().replace(/\s+/g, ' ');
    if (!name || expenseHeads.some((item) => item.toLowerCase() === name.toLowerCase())) return;
    setHeadBusy(true);
    try { await onAddExpenseHead(name); if (type && type !== 'HANDOVER') setHead(name); setNewHead(''); setShowHeads(false); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to add this.'); }
    finally { setHeadBusy(false); }
  }

  const channelButton = (option: CashHandoverChannel) => <button key={option} type="button" aria-pressed={channel === option} onClick={() => { setChannel(option); setError(''); }} className={`min-h-10 flex-1 cursor-pointer rounded-lg border px-3 text-sm font-bold ${channel === option ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{option}</button>;
  const cashNow = balanceOn('Cash', to);
  const onlineNow = balanceOn('Online', to);
  const cards: [string, number, string, string][] = [
    ['Cash in hand', cashNow, cashNow < 0 ? 'More is written as given or spent than received. Please check.' : `On ${shortDate(to)}`, cashNow < 0 ? '#c8323f' : '#009b68'],
    ['Online, not handed over', onlineNow, 'Goes to Mr. Joshi when the Accounts Dept confirms it', onlineNow < 0 ? '#c8323f' : '#2f6fc0'],
    ['Taken by Mr. Rajesh', PRIOR_RAJESH_HANDOVER + rajesh, `${money(PRIOR_RAJESH_HANDOVER, currencySymbol)} before 14 Nov, ${money(rajesh, currencySymbol)} after`, '#d99a2b'],
    ['Taken by Mr. Joshi', PRIOR_JOSHI_HANDOVER + joshi, `${money(PRIOR_JOSHI_HANDOVER, currencySymbol)} before 14 Nov, ${money(joshi, currencySymbol)} after`, '#d99a2b'],
  ];
  const lines: [string, 'opening' | 'feesReceived' | 'miscGains' | 'expenses' | 'handover', string][] = [['In hand at the start', 'opening', ''], ['Fees received', 'feesReceived', '+'], ['Other money received', 'miscGains', '+'], ['Money spent', 'expenses', '−'], ['Handover', 'handover', '−']];

  return <section className="cash-page space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-extrabold tracking-tight">Cash accounts</h1><p className="text-sm text-slate-500">Other money received, money spent and handovers. Fees come here by themselves from the receipts.</p></div>
      {!readOnly && <button type="button" className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50" onClick={() => setShowHeads(true)}><Plus className="h-4 w-4" />Types of spending</button>}
    </div>

    <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 lg:grid-cols-4">{cards.map(([label, total, note, edge]) => <div key={label} className="work-card" style={{ '--edge': edge } as React.CSSProperties}><strong>{label}</strong><b className={`block ${total < 0 ? 'text-rose-700' : ''}`}>{money(total, currencySymbol)}</b><small>{note}</small></div>)}</div>

    <form onSubmit={saveCount} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="min-w-0 flex-1 basis-60"><h2 className="font-bold text-slate-800">Count the cash every evening</h2><p className="text-sm text-slate-600">The box should have <strong className="tabular-nums text-slate-900">{money(cashToday, currencySymbol)}</strong> now.{lastCount && <> Last count {shortDate(lastCount.date)}: {money(Number(lastCount.counted), currencySymbol)}, <strong className={Number(lastCount.difference) ? 'text-rose-700' : 'text-emerald-700'}>{countResult(Number(lastCount.difference), currencySymbol)}</strong>.</>}</p></div>
      {!readOnly && <div className="flex items-center gap-2"><input aria-label="Cash counted in the box" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Cash counted" className={`${inputClass} w-36`} value={boxCash} onChange={(event) => setBoxCash(event.target.value)} /><button className={buttonClass} disabled={!isSheetsConnected || countBusy || boxCash.trim() === ''}>{countBusy ? 'Saving…' : 'Save count'}</button></div>}
      {boxCash.trim() !== '' && Number(boxCash) >= 0 && <p role="status" className={`w-full text-sm font-semibold ${Math.abs(Number(boxCash) - cashToday) < 0.005 ? 'text-emerald-700' : 'text-rose-700'}`}>{Math.abs(Number(boxCash) - cashToday) < 0.005 ? 'Matches the software.' : `${countResult(Number(boxCash) - cashToday, currencySymbol)}. ${Number(boxCash) < cashToday ? 'Is a handover or something spent not written today?' : 'Is some money received not written today?'}`}</p>}
    </form>

    {!isSheetsConnected && <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">New entries are paused until the latest records open.</div>}

    {!readOnly && <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-bold text-slate-800">New entry</h2>
      <div role="group" aria-label="What is it?" className="grid grid-cols-1 gap-2 sm:grid-cols-3">{(Object.keys(TYPES) as CashAccountType[]).map((key) => { const Icon = TYPES[key].icon; return <button key={key} type="button" aria-pressed={type === key} onClick={() => chooseType(key)} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 px-3 py-2 text-left ${type === key ? TYPES[key].on : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}><Icon className="h-5 w-5 shrink-0" /><span><span className="block text-sm font-extrabold">{TYPES[key].label}</span><span className="block text-xs font-medium">{TYPES[key].hint}</span></span></button>; })}</div>
      {type && <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className={labelClass}>Cash or online{type === 'EXPENSE' || type === 'HANDOVER' ? <span className="flex min-h-10 items-center rounded-lg bg-slate-50 px-3 text-sm font-bold text-slate-700">Cash</span> : <span className="flex gap-2">{channelButton('Cash')}{channelButton('Online')}</span>}</div>
          <label className={labelClass}>Date<input type="date" min={type === 'HANDOVER' ? CASH_HANDOVER_START_DATE : CASH_CLOSING_START_DATE} max={today()} className={inputClass} value={date} onChange={(event) => setDate(event.target.value)} /></label>
          <label className={labelClass}>Amount<input type="number" inputMode="decimal" min="0.01" step="0.01" className={inputClass} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          <label className={labelClass}>{TYPES[type].person}{type === 'HANDOVER' ? <select className={inputClass} value={person} onChange={(event) => setPerson(event.target.value)}><option value="">Choose</option>{RECIPIENTS.map((name) => <option key={name}>{name}</option>)}</select> : <input className={inputClass} value={person} onChange={(event) => setPerson(event.target.value)} />}</label>
          {type !== 'HANDOVER' && <label className={labelClass}>For<select className={inputClass} value={head} onChange={(event) => setHead(event.target.value)}><option value="">Choose</option>{expenseHeads.map((name) => <option key={name}>{name}</option>)}</select></label>}
          <label className={`${labelClass} ${type === 'HANDOVER' ? 'sm:col-span-2 lg:col-span-4' : 'lg:col-span-3'}`}>{type === 'HANDOVER' ? 'Details (if any)' : 'Details'}<input className={inputClass} value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder={type === 'GAIN' ? 'Example: uniform and diary' : type === 'EXPENSE' ? 'Example: water bill' : ''} /></label>
        </div>
        {type === 'HANDOVER' && <p className="text-sm text-slate-600">Only cash. Online money goes to Mr. Joshi by itself when the Accounts Dept confirms it.</p>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={`text-sm ${after !== null && after < 0 ? 'font-semibold text-rose-700' : 'text-slate-600'}`}>{after === null || !usedChannel ? '' : <>{usedChannel === 'Cash' ? 'Cash in hand' : 'Online balance'} after this: <strong className="tabular-nums">{money(after, currencySymbol)}</strong>{after < 0 && '. This is below zero, please check.'}</>}</p>
          <button className={buttonClass} disabled={!isSheetsConnected || busy}><ReceiptText className="h-4 w-4" />{busy ? 'Saving…' : 'Save and print'}</button>
        </div>
      </>}
    </form>}
    {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
    {saved && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{saved}</div>}

    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-3">
        <div role="group" aria-label="View" className="flex gap-1 rounded-lg bg-slate-100 p-1">{([['entries', 'All entries'], ['days', 'Day by day']] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={`min-h-9 cursor-pointer rounded-md px-3 text-sm font-bold ${view === key ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-600'}`}>{label}</button>)}</div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap [&>*]:sm:w-auto">
          <input aria-label="From date" type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={from} onChange={(event) => setFrom(event.target.value || CASH_CLOSING_START_DATE)} />
          <input aria-label="To date" type="date" min={CASH_CLOSING_START_DATE} className={inputClass} value={to} onChange={(event) => setTo(event.target.value || today())} />
          {view === 'days' ? <select aria-label="Cash or online" className={inputClass} value={dayChannel} onChange={(event) => setDayChannel(event.target.value as CashHandoverChannel)}><option>Cash</option><option>Online</option></select> : <>
            <select aria-label="Type" className={inputClass} value={filterType} onChange={(event) => { setFilterType(event.target.value as 'ALL' | CashAccountType); setFilterFor('ALL'); }}><option value="ALL">All types</option>{(Object.keys(TYPES) as CashAccountType[]).map((key) => <option key={key} value={key}>{TYPES[key].label}</option>)}</select>
            <select aria-label="Cash or online" className={inputClass} value={filterChannel} onChange={(event) => setFilterChannel(event.target.value as 'ALL' | CashHandoverChannel)}><option value="ALL">Cash and online</option><option>Cash</option><option>Online</option></select>
            <select aria-label="For or given to" className={inputClass} value={filterFor} onChange={(event) => setFilterFor(event.target.value)}><option value="ALL">For anything</option>{filterType !== 'HANDOVER' && expenseHeads.map((name) => <option key={name}>{name}</option>)}{(filterType === 'ALL' || filterType === 'HANDOVER') && RECIPIENTS.map((name) => <option key={name}>{name}</option>)}</select>
          </>}
        </div>
      </div>
      {view === 'entries' ? <div className="overflow-x-auto"><table className="w-full min-w-[980px] text-left text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600"><tr>{['Date', 'Voucher', 'Type', 'Cash / online', 'Name', 'For', 'Details'].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}<th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2">{readOnly ? 'Status' : 'Action'}</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{listed.map((item) => { const look = TYPES[item.type]; return <tr key={item.id} className={item.cancelled ? 'bg-slate-50 text-slate-500' : 'hover:bg-slate-50'}>
          <td className="whitespace-nowrap px-3 py-2">{shortDate(item.date)}</td>
          <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold">{item.voucherNo}</td>
          <td className="px-3 py-2"><span className={`whitespace-nowrap rounded-full px-2 py-1 text-xs font-bold ${item.cancelled ? 'bg-slate-100 text-slate-500' : look.tag}`}>{look.short}</span></td>
          <td className="px-3 py-2">{item.channel}</td><td className="px-3 py-2">{item.person}</td><td className="px-3 py-2">{item.head || '—'}</td>
          <td className="max-w-[280px] px-3 py-2">{item.remarks || '—'}{item.beforeStart && !item.cancelled && <span className="block text-xs font-semibold text-slate-500">Already in the starting cash, so not counted again.</span>}</td>
          <td className={`whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums ${item.cancelled || item.beforeStart ? 'text-slate-500' : item.type === 'GAIN' ? 'text-emerald-700' : item.type === 'EXPENSE' ? 'text-rose-700' : 'text-amber-800'} ${item.cancelled ? 'line-through' : ''}`}>{look.sign} {money(item.amount, currencySymbol)}</td>
          <td className="px-3 py-2"><div className="flex items-center gap-2">{!readOnly && <button type="button" className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border border-slate-300 px-2.5 text-xs font-semibold" onClick={() => printEntry(item)}><Printer className="h-3.5 w-3.5" />Print</button>}{item.cancelled ? <span className="rounded-full bg-slate-200 px-2 py-1 text-xs font-bold text-slate-600">Cancelled</span> : readOnly ? <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700">Active</span> : <button type="button" disabled={!isSheetsConnected || cancellingId === item.id} className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md border border-rose-200 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50" onClick={() => void cancelEntry(item)}><Ban className="h-3.5 w-3.5" />{cancellingId === item.id ? 'Cancelling…' : 'Cancel'}</button>}</div></td>
        </tr>; })}{listed.length === 0 && <tr><td colSpan={9} className="p-8 text-center text-slate-500">No entries here.</td></tr>}</tbody>
        <tfoot className="bg-slate-50 font-bold"><tr><td colSpan={9} className="px-3 py-2.5"><span className="flex flex-wrap gap-x-6 gap-y-1"><span>Received {money(totalOf('GAIN'), currencySymbol)}</span><span>Spent {money(totalOf('EXPENSE'), currencySymbol)}</span><span>Handover {money(totalOf('HANDOVER'), currencySymbol)}</span></span></td></tr></tfoot>
      </table></div> : <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-right text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="px-3 py-2 text-left">Date</th>{['At the start', 'Fees', 'Other received', 'Spent', 'Handover', 'Left at the end', ...(dayChannel === 'Cash' ? ['Counted'] : [])].map((label) => <th key={label} className="px-3 py-2">{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100 tabular-nums">{dayRows.map((row) => <tr key={row.date} className="hover:bg-slate-50"><td className="whitespace-nowrap px-3 py-2 text-left font-semibold">{shortDate(row.date)}</td>{([[row.opening, ''], [row.feesReceived, '+'], [row.miscGains, '+'], [row.expenses, '−'], [row.handover, '−']] as [number, string][]).map(([total, sign], index) => <td key={index} className="px-3 py-2">{index && !total ? '—' : `${sign} ${money(total, currencySymbol)}`}</td>)}<td className={`px-3 py-2 font-extrabold ${row.closing < 0 ? 'text-rose-700' : ''}`}>{money(row.closing, currencySymbol)}</td>{dayChannel === 'Cash' && (() => { const c = countOf(row.date), gap = c ? Number(c.counted) - row.closing : 0; return <td className={`px-3 py-2 ${c ? Math.abs(gap) < 0.005 ? 'text-emerald-700' : 'font-semibold text-rose-700' : 'text-slate-400'}`}>{c ? `${money(Number(c.counted), currencySymbol)}${Math.abs(gap) < 0.005 ? ' ✓' : ''}` : '—'}</td>; })()}</tr>)}{dayRows.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-slate-500">No money came or went on these days.</td></tr>}</tbody>
      </table></div>}
    </div>

    <details className="rounded-xl border border-slate-200 bg-white"><summary className="cursor-pointer px-4 py-3 font-bold text-slate-900">Full account and what was spent on</summary><div className="grid items-start gap-3 border-t border-slate-200 p-3 lg:grid-cols-2">
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="border-b border-slate-200 px-4 py-3"><h2 className="font-bold text-slate-900">Full account</h2><p className="text-sm text-slate-500">{shortDate(start)} to {shortDate(to)}. On 14 Nov it began with cash {money(CASH_OPENING_BALANCE, currencySymbol)} and online {money(0, currencySymbol)}.</p></div>
        <table className="w-full text-right text-sm tabular-nums"><thead className="text-xs text-slate-600"><tr><th className="px-4 py-2" /><th className="px-4 py-2">Cash</th><th className="px-4 py-2">Online</th></tr></thead><tbody className="divide-y divide-slate-100">{lines.map(([label, field, sign]) => <tr key={field}><th className="px-4 py-2 text-left font-medium text-slate-600">{label}</th>{[cash, online].map((side, index) => <td key={index} className="px-4 py-2 font-semibold">{side[field] ? `${sign} ` : ''}{money(side[field], currencySymbol)}</td>)}</tr>)}</tbody><tfoot className="border-t border-slate-200 text-base font-extrabold"><tr><th className="px-4 py-2.5 text-left">Left at the end</th>{[cash, online].map((side, index) => <td key={index} className={`px-4 py-2.5 ${side.closing < 0 ? 'text-rose-700' : ''}`}>{money(side.closing, currencySymbol)}</td>)}</tr></tfoot></table>
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="border-b border-slate-200 px-4 py-3"><h2 className="font-bold text-slate-900">Spent on</h2><p className="text-sm text-slate-500">{shortDate(start)} to {shortDate(to)}</p></div>
        <table className="w-full text-sm tabular-nums"><tbody className="divide-y divide-slate-100">{spentOn.map(({ name, total }) => <tr key={name}><th className="px-4 py-2 text-left font-medium text-slate-600">{name}</th><td className="px-4 py-2 text-right font-semibold">{money(total, currencySymbol)}</td></tr>)}{spentOn.length === 0 && <tr><td className="p-6 text-center text-slate-500">Nothing spent on these days.</td></tr>}</tbody><tfoot className="border-t border-slate-200 text-base font-extrabold"><tr><th className="px-4 py-2.5 text-left">Total spent</th><td className="px-4 py-2.5 text-right">{money(cash.expenses, currencySymbol)}</td></tr></tfoot></table>
      </div>
    </div></details>

    {!readOnly && showHeads && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="expense-head-title"><form onSubmit={addExpenseHead} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl"><div className="mb-4 flex items-start justify-between"><div><h2 id="expense-head-title" className="font-bold text-slate-900">Types of spending</h2><p className="text-xs text-slate-500">These are the choices under &ldquo;For&rdquo;.</p></div><button type="button" aria-label="Close" onClick={() => setShowHeads(false)} className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></div><div className="mb-4 flex flex-wrap gap-2">{expenseHeads.map((item) => <span key={item} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">{item}</span>)}</div><label className={`${labelClass} mb-4`}>New type<input className={inputClass} value={newHead} onChange={(event) => setNewHead(event.target.value)} maxLength={60} required /></label><div className="flex justify-end gap-2"><button type="button" className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700" onClick={() => setShowHeads(false)}>Close</button><button className={buttonClass} disabled={!isSheetsConnected || headBusy}><Plus className="h-4 w-4" />{headBusy ? 'Adding…' : 'Add'}</button></div></form></div>}
  </section>;
}

function countResult(difference: number, symbol: string) {
  return Math.abs(difference) < 0.005 ? 'matched' : `${money(Math.abs(difference), symbol)} ${difference < 0 ? 'less' : 'more'} than the software`;
}

function printVoucherCopies({schoolName,schoolPhone,currencySymbol,title,voucherNo,date,rows,amount,amountWords:words,leftSignature,rightSignature}:{schoolName:string;schoolPhone:string;currencySymbol:string;title:string;voucherNo:string;date:string;rows:[string,string][];amount:number;amountWords:string;leftSignature:string;rightSignature:string}){
  const copies=['OFFICE COPY','RECEIVER COPY'].map(copy=>`<article class="voucher"><header><div class="school"><div><h1>${escapeHtml(schoolName||'KAKATIYA SCHOOL BODUPPAL')}</h1><p>Boduppal, Hyderabad &middot; Phone: ${escapeHtml(schoolPhone||'')}</p></div><strong>${copy}</strong></div><div class="title">${escapeHtml(title)}</div></header><div class="meta"><div><span>Voucher No:</span><b>${escapeHtml(voucherNo)}</b></div><div><span>Date:</span><b>${escapeHtml(shortDate(date))}</b></div></div><table><thead><tr><th>#</th><th>PARTICULARS</th><th>DETAILS</th></tr></thead><tbody>${rows.map(([label,value],index)=>`<tr><td>${index+1}</td><th>${escapeHtml(label)}</th><td>${escapeHtml(value||'—')}</td></tr>`).join('')}<tr class="total"><td colspan="2">TOTAL AMOUNT</td><td>${escapeHtml(money(amount,currencySymbol))}</td></tr></tbody></table><div class="words"><b>Amount in Words:</b> <i>${escapeHtml(words)}</i></div><div class="summary"><span>PAYMENT VOUCHER</span><b>${escapeHtml(money(amount,currencySymbol))}</b><span>${escapeHtml(title)}</span></div><footer><span>${escapeHtml(leftSignature)}</span><span>${escapeHtml(rightSignature)}</span></footer></article>`).join('');
  const frame=document.createElement('iframe');frame.setAttribute('title',title);frame.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';document.body.appendChild(frame);const doc=frame.contentDocument;const win=frame.contentWindow;if(!doc||!win){frame.remove();return;}
  doc.open();doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(voucherNo)}</title><style>@page{size:A4 landscape;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;width:297mm;height:210mm;overflow:hidden;background:#fff;color:#000;font:11.5px/1.25 Arial,sans-serif}.voucher-grid{position:absolute;left:6mm;top:6mm;width:285mm;height:198mm;padding:3mm;display:grid;grid-template-columns:1fr 1fr;gap:3mm}.voucher{height:192mm;min-width:0;border:2px solid #000;border-radius:4px;padding:5mm;display:flex;flex-direction:column;overflow:hidden;break-inside:avoid}header{border-bottom:2px solid #000;padding-bottom:2.5mm;margin-bottom:2.5mm}.school{display:flex;justify-content:space-between;align-items:flex-start;gap:3mm}.school h1{margin:0;font-size:17px;line-height:1.15;font-weight:900;text-transform:uppercase}.school p{margin:1mm 0 0;font-size:10px;color:#374151}.school strong{flex-shrink:0;border:1px solid #000;background:#f3f4f6;padding:1mm 2mm;font-size:10px}.title{margin-top:2.5mm;text-align:center;font-size:12px;font-weight:900;letter-spacing:.08em}.meta{display:grid;grid-template-columns:1fr 1fr;border:1px solid #000;margin-bottom:2.5mm}.meta div{display:flex;justify-content:space-between;gap:2mm;padding:1.5mm 2mm}.meta div+div{border-left:1px solid #000}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #000;padding:2mm;text-align:left;vertical-align:top}thead th{background:#f3f4f6;font-weight:800;text-transform:uppercase}.total td{border-top:2px solid #000;background:#f3f4f6;font-weight:900;font-size:13px}.total td:last-child{text-align:right}.words{border:1px dashed #000;background:#f9fafb;padding:2.5mm;margin-top:2.5mm;font-size:10px}.summary{display:flex;align-items:center;justify-content:space-between;border:1px solid #000;margin-top:3mm;padding:2mm 3mm;font-size:9px;font-weight:800}.summary b{font-size:14px}footer{display:flex;justify-content:space-between;gap:8mm;margin-top:auto;padding:17mm 1mm 0}footer span{width:44%;border-top:2px solid #000;padding-top:1.5mm;text-align:center;font-size:10px;font-weight:800}@media print{html,body{width:297mm!important;height:210mm!important;min-height:210mm!important;max-height:210mm!important;margin:0!important}.voucher-grid{width:285mm!important;height:198mm!important;left:6mm!important;top:6mm!important}}</style></head><body><main class="voucher-grid">${copies}</main></body></html>`);doc.close();win.addEventListener('afterprint',()=>frame.remove(),{once:true});window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{win.focus();win.print();}));window.setTimeout(()=>frame.remove(),120000);
}

function escapeHtml(value:string){return value.replace(/[&<>"']/g,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]||char));}
