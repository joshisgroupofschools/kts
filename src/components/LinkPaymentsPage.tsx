import { ExternalLink, MessageCircle, Printer } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SCRIPT_WEBAPP_URL } from '../config';
import { callAppsScriptAction } from '../services/googleSheetsRepository';

interface Payment { id: string; ref: string; easepayid: string; bankRef?: string; state: string; verification: string; amount: number; asked: number; paidAt: string; mode: string; payerName: string; payerPhone: string; studentId: string; name: string; cls: string; admission: string; phone: string; balance: number; reason: string; matchedBy: string; twin: boolean; receiptNo: string; doneBy: string; doneAt: string; alert: string }
interface Claim { ref: string; name: string; cls: string; admission: string; phone: string; amount: number; claimedAt: string; note: string; said: string; checkedAt: string }
interface Missed { ref: string; name: string; cls: string; phone: string; amount: number; claimedAt: string }
interface Lists { on: boolean; keys: boolean; locked: boolean; missed: Missed[]; portal: string; ready: Payment[]; unmatched: Payment[]; claims: Claim[]; done: Payment[]; closed: Payment[] }
type Tab = 'todo' | 'disputes' | 'done' | 'setup';
type Run = (action: string, body: object, good: (data: any) => string) => Promise<any>;

const formatINR = (amount: number) => `₹${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const box = 'mt-1 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-[15px] font-semibold text-slate-900';
const plain = 'min-h-11 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60';
const main = 'min-h-11 cursor-pointer rounded-lg bg-emerald-700 px-4 text-[15px] font-extrabold text-white hover:bg-emerald-800 disabled:opacity-60';
const day = (text: string) => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d:\d\d))?/.exec(text || ''); return m ? `${m[3]}-${m[2]}-${m[1]}${m[4] ? `, ${m[4]}` : ''}` : ''; };
const local = (iso: string) => iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).replace(/\//g, '-') : '';

const utr = (p: Payment) => /upi/i.test(p.mode || '') && p.bankRef ? p.bankRef : '';
// The last list stays here, so the page opens at once the next time.
let kept: Lists | null = null, keptFor = '';

const row = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 md:gap-x-5 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto]';
const icon = 'inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40';
const Warn: React.FC<{ children: React.ReactNode }> = ({ children }) => children ? <p role="alert" className="text-sm font-bold text-rose-700 col-span-full">{children}</p> : null;
const Who: React.FC<{ name: string; note: string }> = ({ name, note }) => <div className="min-w-0"><div className="font-bold">{name}</div><div className="text-sm text-slate-500">{note}</div></div>;
const Money: React.FC<{ amount: number; note: string }> = ({ amount, note }) => <div className="max-w-44 text-right md:max-w-none md:text-left"><b className="text-base font-extrabold tabular-nums text-emerald-800">{formatINR(amount)}</b><div className="text-sm text-slate-500">{note}</div></div>;
const CopyCode: React.FC<{ label: string; code: string; note?: string; wide?: boolean }> = ({ label, code, note, wide }) => {
  const [copied, setCopied] = useState(false);
  return <div className={`flex min-w-0 items-center gap-2 ${wide ? 'col-span-full justify-between md:col-span-1 md:justify-start' : ''}`}><div className="min-w-0"><div className="text-xs font-semibold text-slate-500">{label}</div><b className="block select-all text-[15px] [overflow-wrap:anywhere]">{code || 'Not given'}</b>{note && <div className="select-all text-sm text-slate-500">{note}</div>}</div>
    {code && <button type="button" className="min-h-9 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-bold text-slate-700 hover:bg-slate-50" onClick={async () => { try { await navigator.clipboard.writeText(code); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* the code can still be selected by hand */ } }}>{copied ? 'Copied' : 'Copy'}</button>}</div>;
};
// Opens WhatsApp with the message ready. The office presses send.
const WhatsApp: React.FC<{ phone: string; text: string }> = ({ phone, text }) => /^[6-9]\d{9}$/.test(phone || '')
  ? <a className={icon} title="Send on WhatsApp" aria-label="Send on WhatsApp" href={`https://wa.me/91${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4 text-emerald-700" /></a> : null;

const ReadyRow: React.FC<{ p: Payment; run: Run; busy: boolean; wait: boolean }> = ({ p, run, busy, wait }) => {
  const [error, setError] = useState(''), [twice, setTwice] = useState(false), [making, setMaking] = useState(false);
  const note = p.state === 'RECEIPT_STARTED' ? 'The last try did not finish. Press again. It will not make a second receipt.' : p.twin ? 'The same amount came twice for this student. Check that both are real.' : p.amount > p.balance ? `Only ${formatINR(p.balance)} is left to pay. Management must decide first.` : p.asked && p.asked !== p.amount ? `The page asked for ${formatINR(p.asked)}.` : '';
  const press = async () => {
    setError(''); setMaking(true);
    const result = await run('linkAcknowledge', { id: p.id, amount: p.amount, studentId: p.studentId, bothReal: twice }, (d) => `Receipt ${d.receiptNo} made for ${p.name}, ${formatINR(p.amount)}.`);
    if (!result.success) { setMaking(false); setError(result.error || ''); if (result.askTwice) setTwice(true); }
  };
  return (
    <li className={row}>
      <Who name={p.name} note={`${p.cls}${p.admission ? ` · ${p.admission}` : ''}`} />
      <Money amount={p.amount} note={`${p.mode ? `${p.mode} · ` : ''}${day(p.paidAt)}`} />
      <CopyCode wide label="Easebuzz ID" code={p.easepayid} note={utr(p) && `UTR ${utr(p)}`} />
      <button type="button" className={`${main} col-span-full md:col-span-1`} disabled={busy || wait} onClick={press}>{making ? 'Making receipt…' : wait ? 'Getting fees…' : twice ? 'Both are real. Make receipt' : 'Make receipt'}</button>
      <Warn>{error || note}</Warn>
    </li>
  );
};

// What Easebuzz itself answered, in plain words.
const answerText = (c: Claim) => {
  const said = String(c.said || '').toLowerCase();
  if (!said) return 'Easebuzz has not answered yet';
  if (said === 'not found') return 'Easebuzz has no such payment';
  if (said === 'usercancelled') return 'Easebuzz says it was cancelled';
  if (said === 'dropped' || said === 'bounced') return 'Easebuzz says it was not completed';
  if (said === 'pending') return 'Easebuzz says it is still pending';
  if (said === 'failure') return 'Easebuzz says it failed';
  return `Easebuzz says it is not paid (${c.said})`;
};
const DisputeRow: React.FC<{ c: Claim; run: Run; busy: boolean; wait: boolean }> = ({ c, run, busy, wait }) => {
  const [error, setError] = useState(''), [ask, setAsk] = useState<'' | 'YES' | 'NO'>(''), [twice, setTwice] = useState(false), [id, setId] = useState('');
  const send = async (action: string, body: object, good: (data: any) => string) => { setError(''); const r = await run(action, body, good); if (!r.success) { setError(r.error || ''); if (r.askTwice) setTwice(true); } };
  return (
    <li className={row}>
      <Who name={c.name} note={`${c.cls} · asked ${local(c.claimedAt)}`} />
      <Money amount={c.amount} note={answerText(c)} />
      <CopyCode wide label={c.note ? `Payment code · bank reference ${c.note}` : 'Payment code'} code={c.ref} />
      {ask === '' && <div className="col-span-full flex gap-2 md:col-span-1"><button type="button" className={`${plain} flex-1`} disabled={busy} onClick={() => setAsk('YES')}>Money received</button><button type="button" className={`${plain} flex-1`} disabled={busy} onClick={() => setAsk('NO')}>Not received</button></div>}
      {ask === 'YES' && <form className="flex flex-wrap items-end gap-2 col-span-full md:justify-end" onSubmit={(e) => { e.preventDefault(); void send('linkReceived', { ref: c.ref, amount: c.amount, easebuzzId: id.trim(), sawSuccess: true, bothReal: twice }, (d) => `Receipt ${d.receiptNo} made for ${c.name}, ${formatINR(c.amount)}.`); }}>
        <label className="min-w-56 flex-1 text-sm font-bold md:max-w-80">Easebuzz ID, shown there as Success<input autoFocus required className={box} maxLength={40} value={id} onChange={(e) => setId(e.target.value)} /></label>
        <button type="submit" className={main} disabled={busy || wait || !id.trim()}>{wait ? 'Getting fees…' : twice ? 'Both are real. Make receipt' : 'Make receipt'}</button><button type="button" className={plain} disabled={busy} onClick={() => { setAsk(''); setTwice(false); setError(''); }}>Back</button></form>}
      {ask === 'NO' && <div className="flex flex-wrap items-center gap-2 col-span-full md:justify-end"><b className="text-sm">Is this payment not in Easebuzz?</b><button type="button" className={main} disabled={busy} onClick={() => send('linkClose', { ref: c.ref, why: 'Not found on Easebuzz' }, () => 'Marked as not received. The parent can see it on the fees page.')}>Yes, not received</button><button type="button" className={plain} disabled={busy} onClick={() => { setAsk(''); setError(''); }}>Back</button></div>}
      <Warn>{error}</Warn>
    </li>
  );
};

const UnmatchedRow: React.FC<{ p: Payment; run: Run; busy: boolean }> = ({ p, run, busy }) => {
  const [error, setError] = useState(''), [admission, setAdmission] = useState(''), [found, setFound] = useState<{ id: string; name: string; cls: string; admission: string } | null>(null), [why, setWhy] = useState(''), [ask, setAsk] = useState<'' | 'STUDENT' | 'REMOVE'>('');
  const send = async (action: string, body: object, good: string) => { setError(''); const r = await run(action, body, () => good); if (!r.success) setError(r.error || ''); return r; };
  return (
    <li className={`${row} bg-amber-50/60`}>
      <Who name={p.payerName || 'No name'} note={`Student not known. Paid from ${p.payerPhone || 'unknown'}${p.name ? `. Maybe ${p.name}, ${p.cls}` : ''}`} />
      <Money amount={p.amount} note={day(p.paidAt)} />
      <CopyCode wide label="Easebuzz ID" code={p.easepayid} />
      {ask === '' && <div className="col-span-full flex gap-2 md:col-span-1"><button type="button" className={`${main} flex-1`} disabled={busy} onClick={() => setAsk('STUDENT')}>Choose student</button><button type="button" className={plain} disabled={busy} onClick={() => setAsk('REMOVE')}>Remove</button></div>}
      {ask === 'STUDENT' && <form className="flex flex-wrap items-end gap-2 col-span-full md:justify-end" onSubmit={(e) => { e.preventDefault(); if (found) void send('linkAssign', { id: p.id, studentId: found.id }, 'Student chosen. Now make the receipt.'); else void send('linkStudent', { admission }, '').then((r) => { if (r.success) setFound(r.data); }); }}>
        {found ? <span className="mr-auto md:mr-3"><b className="block">{found.name}</b><span className="text-sm text-slate-600">{found.cls} · {found.admission}</span></span> : <label className="text-sm font-bold">Admission number<input autoFocus required className={box} maxLength={12} value={admission} onChange={(e) => setAdmission(e.target.value)} /></label>}
        <button type="submit" className={main} disabled={busy}>{found ? 'Yes, this student' : 'Find student'}</button><button type="button" className={plain} disabled={busy} onClick={() => { if (found) setFound(null); else setAsk(''); setError(''); }}>Back</button></form>}
      {ask === 'REMOVE' && <form className="flex flex-wrap items-end gap-2 col-span-full md:justify-end" onSubmit={(e) => { e.preventDefault(); void send('linkClose', { id: p.id, why }, 'Removed. No receipt was made.'); }}>
        <label className="min-w-56 flex-1 text-sm font-bold md:max-w-96">Why is this not a payment of this school?<input autoFocus required className={box} maxLength={100} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
        <button type="submit" className={main} disabled={busy}>Remove</button><button type="button" className={plain} disabled={busy} onClick={() => { setAsk(''); setError(''); }}>Back</button></form>}
      <Warn>{error}</Warn>
    </li>
  );
};

const CopyLine: React.FC<{ label: string; text: string }> = ({ label, text }) => {
  const [copied, setCopied] = useState(false), line = useRef<HTMLInputElement>(null);
  const copy = async () => { try { await navigator.clipboard.writeText(text); } catch { line.current?.select(); document.execCommand('copy'); } setCopied(true); window.setTimeout(() => setCopied(false), 1500); };
  return <div className="flex items-end gap-2"><label className="min-w-0 flex-1 text-sm font-bold">{label}<input ref={line} readOnly className={`${box} text-ellipsis font-medium`} value={text} onFocus={(e) => e.target.select()} /></label><button type="button" className={`${plain} min-w-20`} onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>;
};

const Setup: React.FC<{ gayatri: boolean; lists: Lists; run: Run; busy: boolean }> = ({ gayatri, lists, run, busy }) => {
  const [error, setError] = useState(''), [key, setKey] = useState(''), [salt, setSalt] = useState('');
  const save = async () => { setError(''); const r = await run('linkSettings', { key, salt }, () => 'Easebuzz key saved.'); if (r.success) { setKey(''); setSalt(''); } else setError(r.error || ''); };
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="text-base font-extrabold">Easebuzz key</h3>
        <p className="text-sm text-slate-600">{gayatri ? (lists.keys ? 'Saved. Both schools use the same key and the same bank account.' : 'Not saved yet. Save it from Online payments of Kakatiya. Both schools use the same key.') : lists.locked ? 'Saved, working and locked. Nobody can see it or change it from here.' : lists.keys ? 'Saved. Nobody can see it. It locks by itself after the first payment.' : 'Not saved yet. Until then the office checks each payment on Easebuzz by hand.'}</p>
        {!lists.locked && !gayatri && <form className="space-y-3" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="block text-sm font-bold">Key<input className={box} autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <label className="block text-sm font-bold">Salt<input className={box} type="password" autoComplete="new-password" value={salt} onChange={(e) => setSalt(e.target.value)} /></label>
          <button type="submit" className={main} disabled={busy || !key || !salt}>Save key</button>
        </form>}
        {error && <p role="alert" className="font-bold text-rose-700">{error}</p>}
      </section>
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="text-base font-extrabold">Links</h3>
        <CopyLine label="For parents" text={lists.portal} />
        <CopyLine label="Success URL for Easebuzz" text={`${DEFAULT_SCRIPT_WEBAPP_URL}?r=success`} />
        <CopyLine label="Failure URL for Easebuzz" text={`${DEFAULT_SCRIPT_WEBAPP_URL}?r=failure`} />
      </section>
    </div>
  );
};

export const LinkPaymentsPage: React.FC<{ gayatri: boolean; recordsReady: boolean; isManagement: boolean; onReceiptMade: (data: any) => void; onOpenReceipt: (paymentId: string) => boolean }> = ({ gayatri, recordsReady, isManagement, onReceiptMade, onOpenReceipt }) => {
  const [lists, setLists] = useState<Lists | null>(keptFor === String(gayatri) ? kept : null), [tab, setTab] = useState<Tab>('todo'), [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ good: boolean; text: string } | null>(null), [problem, setProblem] = useState('');
  const working = useRef(false);
  useEffect(() => { kept = lists; keptFor = String(gayatri); }, [lists, gayatri]);
  const school = gayatri ? 'Sri Gayatri School' : 'Kakatiya Techno School';
  const load = useCallback(async () => {
    const result = await callAppsScriptAction<Lists>(DEFAULT_SCRIPT_WEBAPP_URL, 'linkList');
    if (result.success && result.data) { setLists(result.data); setProblem(''); } else setProblem(result.error || 'The payments could not be opened.');
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden && !working.current) void load(); }, 45000);
    return () => window.clearInterval(timer);
  }, [load]);

  const run: Run = async (action, body, good) => {
    if (working.current) return { success: false, error: 'Please wait.' };
    working.current = true; setBusy(true); setSaid(null);
    try {
      const result: any = await callAppsScriptAction(DEFAULT_SCRIPT_WEBAPP_URL, action, body);
      if (result.success) {
        const text = good(result.data);
        // The receipt opens at once. The list is read again behind it.
        if (action === 'linkAcknowledge' || action === 'linkReceived') {
          const { id, ref } = body as { id?: string; ref?: string };
          setLists((now) => now && { ...now, ready: now.ready.filter((p) => p.id !== id), claims: now.claims.filter((c) => c.ref !== ref) });
          onReceiptMade(result.data); void load();
        } else if (action !== 'linkStudent') await load();
        if (text) setSaid({ good: true, text });
      } else if (result.refresh) { setSaid({ good: false, text: result.error }); await load(); }
      return result;
    } finally { working.current = false; setBusy(false); }
  };

  if (!lists) return <section role="status" className="rounded-2xl border border-slate-200 bg-white p-6 text-sm font-semibold text-slate-700">{problem ? <>{problem} <button type="button" className={`${plain} ml-2`} onClick={() => { setProblem(''); void load(); }}>Try again</button></> : 'Opening online payments…'}</section>;
  const waiting = lists.ready.length + lists.unmatched.length, total = (list: { amount: number }[]) => formatINR(list.reduce((sum, item) => sum + Number(item.amount), 0));
  const cards: [Tab, string, number, string][] = [['todo', 'Make receipt', waiting, waiting ? total([...lists.ready, ...lists.unmatched]) : 'Nothing waiting'], ['disputes', 'Disputes', lists.claims.length, lists.claims.length ? 'Check in Easebuzz' : 'None'], ['done', 'Receipts made', lists.done.length, lists.done.length ? `${total(lists.done)} in 7 days` : 'Last 7 days']];
  const none = (text: string) => <p className="px-4 py-10 text-center text-sm text-slate-500">{text}</p>, list = 'divide-y divide-slate-200';
  return (
    <div id="page-online-payments" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-xl font-extrabold tracking-tight">Online payments</h1><p className="text-sm text-slate-500">{lists.on ? 'Parents can pay from the link.' : 'Closed. Parents are asked to pay at the school office.'}</p></div>
        <div className="flex items-center gap-2">
          <a className={`${plain} inline-flex min-h-10 items-center gap-2`} href="https://dashboard.easebuzz.in/" target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />Open Easebuzz</a>
          {isManagement && <button type="button" aria-pressed={tab === 'setup'} className={`${plain} min-h-10`} onClick={() => { setTab(tab === 'setup' ? 'todo' : 'setup'); setSaid(null); }}>Settings</button>}
          {isManagement && <button type="button" role="switch" aria-checked={lists.on} aria-label="Online payment" title={lists.on ? 'Online payment is ON' : 'Online payment is OFF'} disabled={busy} onClick={() => void run('linkSettings', { on: !lists.on }, () => '').then((r) => { if (!r.success) setSaid({ good: false, text: r.error }); })} className={`relative h-10 w-[74px] shrink-0 cursor-pointer rounded-full text-[13px] font-extrabold text-white transition-colors disabled:opacity-60 ${lists.on ? 'bg-emerald-700 pr-8' : 'bg-slate-500 pl-8'}`}>{lists.on ? 'ON' : 'OFF'}<span className={`absolute top-1 h-8 w-8 rounded-full bg-white transition-[left] ${lists.on ? 'left-[38px]' : 'left-1'}`} /></button>}
        </div>
      </div>
      <div role="tablist" aria-label="Online payments" className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-2.5">
        {cards.map(([key, label, count, note], index) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setSaid(null); }} className="work-card text-left" style={{ '--edge': ['#009b68', '#c8323f', '#2f6fc0'][index] } as React.CSSProperties}><strong>{label}</strong><b className="block">{count}</b><small>{note}</small></button>)}
      </div>
      {said && <p role="status" className={`rounded-xl px-4 py-2.5 text-sm font-bold ${said.good ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{said.text}</p>}
      {problem && <p role="alert" className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-900">{problem}</p>}
      {tab === 'setup' && isManagement ? <Setup gayatri={gayatri} lists={lists} run={run} busy={busy} /> : <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {tab === 'todo' && (waiting ? <><p className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-600">Easebuzz confirmed these. Search the Easebuzz ID in Easebuzz once more. If it shows Success, press <b>Make receipt</b>.</p>
          <ul className={list}>{lists.ready.map((p) => <ReadyRow key={p.id} p={p} run={run} busy={busy} wait={!recordsReady} />)}{lists.unmatched.map((p) => <UnmatchedRow key={p.id} p={p} run={run} busy={busy} />)}</ul></> : none('No receipt to make. New payments come here by themselves.'))}
        {tab === 'disputes' && (lists.claims.length ? <><p className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-600">These parents say money left the account. Search the payment code in Easebuzz and answer within 48 hours.</p>
          <ul className={list}>{lists.claims.map((c) => <DisputeRow key={c.ref} c={c} run={run} busy={busy} wait={!recordsReady} />)}</ul></> : none('No disputes.'))}
        {tab === 'done' && (lists.done.length || lists.closed.length || lists.missed.length ? <ul className={list}>
          {lists.done.map((p) => <li key={p.id} className={row}><Who name={p.name} note={`${p.cls} · ${p.receiptNo}`} /><Money amount={p.amount} note={local(p.doneAt)} /><CopyCode label="Easebuzz ID" code={p.easepayid} note={utr(p) && `UTR ${utr(p)}`} />
            <div className="flex gap-1.5 md:justify-end"><button type="button" title={recordsReady ? 'Open and print receipt' : 'Getting the receipts…'} disabled={!recordsReady} aria-label="Open and print receipt" className={icon} onClick={() => { if (!onOpenReceipt(p.id)) setSaid({ good: false, text: 'This receipt is not on this page yet. Please press Update and try again.' }); }}><Printer className="h-4 w-4" /></button>{!p.alert && <WhatsApp phone={p.phone || p.payerPhone} text={`${school}\nReceived ${formatINR(p.amount)} for ${p.name}, ${p.cls}.\nReceipt No. ${p.receiptNo}\nEasebuzz ID ${p.easepayid}\nView the receipt: ${lists.portal}`} />}</div><Warn>{p.alert}</Warn></li>)}
          {lists.missed.map((c) => <li key={c.ref} className={row}><Who name={c.name} note={c.cls} /><div className="text-right md:text-left"><b className="tabular-nums">{formatINR(c.amount)}</b><div className="text-sm font-bold text-rose-700">Not received</div></div><CopyCode label="Payment code" code={c.ref} /><div className="flex md:justify-end"><WhatsApp phone={c.phone} text={`${school}\nWe did not receive the ${formatINR(c.amount)} online payment for ${c.name}, ${c.cls}. Payment code ${c.ref}.\nIf money left your account, please call the school office.`} /></div></li>)}
          {lists.closed.map((p) => <li key={p.id} className={row}><Who name={p.payerName || 'No name'} note={`Removed. ${p.reason}`} /><b className="tabular-nums">{formatINR(p.amount)}</b><CopyCode label="Easebuzz ID" code={p.easepayid} /></li>)}
        </ul> : none('No receipts in the last 7 days.'))}
      </section>}
    </div>
  );
};
