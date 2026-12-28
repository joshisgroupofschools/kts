import { MessageCircle } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SCRIPT_WEBAPP_URL } from '../config';
import { callAppsScriptAction } from '../services/googleSheetsRepository';

interface Payment { id: string; ref: string; easepayid: string; state: string; verification: string; amount: number; asked: number; paidAt: string; mode: string; payerName: string; payerPhone: string; studentId: string; name: string; cls: string; admission: string; phone: string; balance: number; reason: string; matchedBy: string; twin: boolean; receiptNo: string; doneBy: string; doneAt: string; alert: string }
interface Claim { ref: string; name: string; cls: string; admission: string; phone: string; amount: number; claimedAt: string; note: string }
interface Missed { ref: string; name: string; cls: string; phone: string; amount: number; claimedAt: string }
interface Lists { on: boolean; keys: boolean; locked: boolean; missed: Missed[]; portal: string; ready: Payment[]; unmatched: Payment[]; claims: Claim[]; done: Payment[]; closed: Payment[] }
type Tab = 'todo' | 'done' | 'setup';
type Run = (action: string, body: object, good: (data: any) => string) => Promise<any>;

const formatINR = (amount: number) => `₹${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const box = 'mt-1 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-[15px] font-semibold text-slate-900';
const plain = 'min-h-11 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60';
const main = 'min-h-11 cursor-pointer rounded-lg bg-emerald-700 px-4 text-[15px] font-extrabold text-white hover:bg-emerald-800 disabled:opacity-60';
const day = (text: string) => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d:\d\d))?/.exec(text || ''); return m ? `${m[3]}-${m[2]}-${m[1]}${m[4] ? `, ${m[4]}` : ''}` : ''; };
const local = (iso: string) => iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).replace(/\//g, '-') : '';

const Card: React.FC<{ title: string; tone?: 'good' | 'wait' | 'bad'; children: React.ReactNode }> = ({ title, tone = 'good', children }) => (
  <article className="rounded-xl border border-slate-200 bg-white p-4">
    <h3 className={`mb-2 inline-block rounded-md px-2 py-0.5 text-[13px] font-extrabold ${tone === 'good' ? 'bg-emerald-50 text-emerald-900' : tone === 'wait' ? 'bg-amber-50 text-amber-900' : 'bg-rose-50 text-rose-800'}`}>{title}</h3>
    <div className="grid gap-x-6 gap-y-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">{children}</div>
  </article>
);
const Warn: React.FC<{ children: React.ReactNode }> = ({ children }) => children ? <p role="alert" className="font-bold text-rose-700 md:col-span-2">{children}</p> : null;
const Fact: React.FC<{ name: string; cls: string; amount: number; asked?: number; code: string; when: string }> = (p) => (
  <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
    <div className="min-w-0"><b className="block text-lg leading-tight">{p.name}</b><span className="text-sm text-slate-600">{p.cls}</span></div>
    <b className="text-2xl font-extrabold tabular-nums">{formatINR(p.amount)}</b>
    <div className="text-sm text-slate-600">{p.code && <>Code <b className="select-all text-[15px] text-slate-900">{p.code}</b><br /></>}{p.when}{p.asked && p.asked !== p.amount ? <b className="block text-rose-700">Asked {formatINR(p.asked)}</b> : null}</div>
  </div>
);
// Opens WhatsApp with the message ready. The office presses send.
const WhatsApp: React.FC<{ phone: string; text: string }> = ({ phone, text }) => /^[6-9]\d{9}$/.test(phone || '')
  ? <a className={`${plain} inline-flex items-center gap-2`} href={`https://wa.me/91${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><MessageCircle className="h-4 w-4 text-emerald-700" />WhatsApp</a> : <span className="text-sm text-slate-600">No mobile number</span>;

const ReadyCard: React.FC<{ p: Payment; run: Run; busy: boolean }> = ({ p, run, busy }) => {
  const [error, setError] = useState(''), [twice, setTwice] = useState(false);
  const note = p.state === 'RECEIPT_STARTED' ? 'The last try did not finish. Press again. It will not make a second receipt.' : p.twin ? 'The same amount came twice for this student. Check that both are real.' : p.amount > p.balance ? `Only ${formatINR(p.balance)} is left to pay. Management must decide first.` : '';
  const press = async () => {
    setError('');
    const result = await run('linkAcknowledge', { id: p.id, amount: p.amount, studentId: p.studentId, bothReal: twice }, (d) => `Receipt ${d.receiptNo} made for ${p.name}, ${formatINR(p.amount)}. Send it from Receipts made.`);
    if (!result.success) { setError(result.error || ''); if (result.askTwice) setTwice(true); }
  };
  return (
    <Card title={p.verification === 'EASEBUZZ' ? 'Money received. Easebuzz confirmed it' : 'Money received. The office confirmed it'}>
      <Fact name={p.name} cls={p.cls} amount={p.amount} asked={p.asked} code={p.ref || p.easepayid} when={day(p.paidAt)} />
      <button type="button" className={main} disabled={busy} onClick={press}>{twice ? 'Both are real. Make receipt' : 'Make receipt'}</button>
      <Warn>{error || note}</Warn>
    </Card>
  );
};

const ClaimCard: React.FC<{ c: Claim; run: Run; busy: boolean }> = ({ c, run, busy }) => {
  const [error, setError] = useState(''), [ask, setAsk] = useState<'' | 'YES' | 'NO'>(''), [twice, setTwice] = useState(false);
  const send = async (action: string, body: object, good: (data: any) => string) => { setError(''); const r = await run(action, body, good); if (!r.success) { setError(r.error || ''); if (r.askTwice) setTwice(true); } };
  return (
    <Card title="Parent paid. Search this code on Easebuzz" tone="wait">
      <Fact name={c.name} cls={c.cls} amount={c.amount} code={c.ref} when={local(c.claimedAt)} />
      {ask === '' ? <div className="flex flex-wrap gap-2"><button type="button" className={main} disabled={busy} onClick={() => setAsk('YES')}>Money received</button><button type="button" className={plain} disabled={busy} onClick={() => setAsk('NO')}>Not received</button></div>
        : <div className="flex flex-wrap items-center gap-2"><b className="basis-full text-sm md:text-right">{ask === 'YES' ? twice ? 'The same amount came twice. Are both real?' : `Does Easebuzz show ${formatINR(c.amount)} as Success?` : 'Is this payment not on Easebuzz?'}</b>
          {ask === 'YES' ? <button type="button" className={main} disabled={busy} onClick={() => send('linkReceived', { ref: c.ref, amount: c.amount, sawSuccess: true, bothReal: twice }, (d) => `Receipt ${d.receiptNo} made for ${c.name}, ${formatINR(c.amount)}. Send it from Receipts made.`)}>Yes, make receipt</button>
            : <button type="button" className={main} disabled={busy} onClick={() => send('linkClose', { ref: c.ref, why: 'Not found on Easebuzz' }, () => 'Marked as not received. Tell the parent from Receipts made.')}>Yes, not received</button>}
          <button type="button" className={plain} disabled={busy} onClick={() => { setAsk(''); setTwice(false); setError(''); }}>Back</button></div>}
      <Warn>{error}</Warn>
    </Card>
  );
};

const UnmatchedCard: React.FC<{ p: Payment; run: Run; busy: boolean }> = ({ p, run, busy }) => {
  const [error, setError] = useState(''), [admission, setAdmission] = useState(''), [found, setFound] = useState<{ id: string; name: string; cls: string; admission: string } | null>(null), [why, setWhy] = useState('');
  const send = async (action: string, body: object, good: string) => { setError(''); const r = await run(action, body, () => good); if (!r.success) setError(r.error || ''); return r; };
  return (
    <Card title="Money received. Choose the student" tone="bad">
      <Fact name={p.payerName || 'No name'} cls={`Paid from ${p.payerPhone || 'unknown'}${p.name ? `. Maybe ${p.name}, ${p.cls}` : ''}`} amount={p.amount} code={p.easepayid} when={day(p.paidAt)} />
      <div>{found && <div className="flex flex-col gap-2"><span><b className="block">{found.name}</b>{found.cls} · Admission No. {found.admission}</span><button type="button" className={main} disabled={busy} onClick={() => send('linkAssign', { id: p.id, studentId: found.id }, 'Student chosen. Now make the receipt.')}>Yes, this student</button></div>}</div>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1.4fr_auto] md:col-span-2">
        <label className="text-sm font-bold">Admission number<input className={box} maxLength={12} value={admission} onChange={(e) => { setAdmission(e.target.value); setFound(null); }} /></label>
        <button type="button" className={plain} disabled={busy} onClick={async () => { const r = await send('linkStudent', { admission }, ''); if (r.success) setFound(r.data); }}>Find student</button>
        <label className="text-sm font-bold">Not a Kakatiya payment? Write why<input className={box} maxLength={100} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
        <button type="button" className={plain} disabled={busy} onClick={() => send('linkClose', { id: p.id, why }, 'Removed. No receipt was made.')}>Remove</button>
      </div>
      <Warn>{error}</Warn>
    </Card>
  );
};

const CopyLine: React.FC<{ label: string; text: string }> = ({ label, text }) => {
  const [copied, setCopied] = useState(false), line = useRef<HTMLInputElement>(null);
  const copy = async () => { try { await navigator.clipboard.writeText(text); } catch { line.current?.select(); document.execCommand('copy'); } setCopied(true); window.setTimeout(() => setCopied(false), 1500); };
  return <div className="flex items-end gap-2"><label className="min-w-0 flex-1 text-sm font-bold">{label}<input ref={line} readOnly className={`${box} text-ellipsis font-medium`} value={text} onFocus={(e) => e.target.select()} /></label><button type="button" className={`${plain} min-w-20`} onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>;
};

const Setup: React.FC<{ lists: Lists; run: Run; busy: boolean }> = ({ lists, run, busy }) => {
  const [error, setError] = useState(''), [key, setKey] = useState(''), [salt, setSalt] = useState('');
  const save = async () => { setError(''); const r = await run('linkSettings', { key, salt }, () => 'Easebuzz key saved.'); if (r.success) { setKey(''); setSalt(''); } else setError(r.error || ''); };
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-base font-extrabold">Easebuzz key</h3>
        <p className="text-sm text-slate-600">{lists.locked ? 'Saved, working and locked. Nobody can see it or change it from here.' : lists.keys ? 'Saved. Nobody can see it. It locks by itself after the first payment.' : 'Not saved yet. Until then the office checks each payment on Easebuzz by hand.'}</p>
        {!lists.locked && <form className="space-y-3" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="block text-sm font-bold">Key<input className={box} autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <label className="block text-sm font-bold">Salt<input className={box} type="password" autoComplete="new-password" value={salt} onChange={(e) => setSalt(e.target.value)} /></label>
          <button type="submit" className={main} disabled={busy || !key || !salt}>Save key</button>
        </form>}
        <Warn>{error}</Warn>
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-base font-extrabold">Links</h3>
        <CopyLine label="For parents" text={lists.portal} />
        <CopyLine label="Success URL for Easebuzz" text={`${DEFAULT_SCRIPT_WEBAPP_URL}?r=success`} />
        <CopyLine label="Failure URL for Easebuzz" text={`${DEFAULT_SCRIPT_WEBAPP_URL}?r=failure`} />
      </section>
    </div>
  );
};

export const LinkPaymentsPage: React.FC<{ isManagement: boolean; onReceiptMade: () => void }> = ({ isManagement, onReceiptMade }) => {
  const [lists, setLists] = useState<Lists | null>(null), [tab, setTab] = useState<Tab>('todo'), [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ good: boolean; text: string } | null>(null), [problem, setProblem] = useState('');
  const working = useRef(false);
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
        if (action === 'linkAcknowledge' || action === 'linkReceived') onReceiptMade();
        if (action !== 'linkStudent') await load();
        if (text) setSaid({ good: true, text });
      } else if (result.refresh) { setSaid({ good: false, text: result.error }); await load(); }
      return result;
    } finally { working.current = false; setBusy(false); }
  };

  if (!lists) return <section role="status" className="rounded-xl border border-slate-200 bg-white p-6 font-semibold text-slate-700">{problem ? <>{problem} <button type="button" className={`${plain} ml-2`} onClick={() => { setProblem(''); void load(); }}>Try again</button></> : 'Opening link payments…'}</section>;
  const tabs: [Tab, string, number | null][] = [['todo', 'To do', lists.ready.length + lists.claims.length + lists.unmatched.length], ['done', 'Receipts made', lists.done.length], ...(isManagement ? [['setup', 'Settings', null] as [Tab, string, null]] : [])];
  const none = (text: string) => <p className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center font-semibold text-slate-600">{text}</p>;
  return (
    <div className="space-y-3">
      <section className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3 ${lists.on ? 'border-emerald-300' : 'border-slate-200'}`}>
        <div><h2 className="text-lg font-extrabold leading-tight">Online payment is {lists.on ? 'ON' : 'OFF'}</h2><p className="text-sm text-slate-600">{lists.on ? 'Parents can pay from the link.' : 'Parents who open the link are asked to pay at the school office.'}</p></div>
        {isManagement && <button type="button" role="switch" aria-checked={lists.on} aria-label="Online payment" disabled={busy} onClick={() => void run('linkSettings', { on: !lists.on }, () => '').then((r) => { if (!r.success) setSaid({ good: false, text: r.error }); })} className={`relative h-9 w-[72px] shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-60 ${lists.on ? 'bg-emerald-700' : 'bg-slate-400'}`}><span className={`absolute top-1 h-7 w-7 rounded-full bg-white transition-[left] ${lists.on ? 'left-[41px]' : 'left-1'}`} /></button>}
      </section>
      <nav aria-label="Link payments" className="flex flex-wrap gap-1.5 sm:flex sm:flex-wrap">
        {tabs.map(([key, label, count]) => <button key={key} type="button" aria-current={tab === key ? 'page' : undefined} onClick={() => { setTab(key); setSaid(null); }} className={`min-h-10 cursor-pointer rounded-lg px-3 text-sm font-bold sm:px-4 ${tab === key ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>{label}{count === null ? '' : ` (${count})`}</button>)}
        <button type="button" className={`${plain} min-h-10 sm:ml-auto`} disabled={busy} onClick={() => { working.current = true; setBusy(true); void load().finally(() => { working.current = false; setBusy(false); }); }}>{busy ? 'Please wait' : 'Check now'}</button>
      </nav>
      {said && <p role="status" className={`rounded-lg px-4 py-2.5 font-bold ${said.good ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{said.text}</p>}
      {problem && <p role="alert" className="rounded-lg bg-amber-50 px-4 py-2.5 font-bold text-amber-900">{problem}</p>}
      {tab === 'todo' && (tabs[0][2] ? <>
        {lists.ready.map((p) => <ReadyCard key={p.id} p={p} run={run} busy={busy} />)}
        {lists.claims.map((c) => <ClaimCard key={c.ref} c={c} run={run} busy={busy} />)}
        {lists.unmatched.map((p) => <UnmatchedCard key={p.id} p={p} run={run} busy={busy} />)}
      </> : none('Nothing to do. New payments come here by themselves.'))}
      {tab === 'done' && (lists.done.length || lists.closed.length || lists.missed.length ? <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {lists.done.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5"><span className="min-w-0 flex-1 basis-52"><b className="block">{p.name}</b><span className="text-sm text-slate-600">{p.cls} · {p.receiptNo} · {local(p.doneAt)}</span>{p.alert && <b className="block text-rose-700">{p.alert}</b>}</span><b className="tabular-nums">{formatINR(p.amount)}</b>{!p.alert && <WhatsApp phone={p.phone || p.payerPhone} text={`Kakatiya Techno School\nReceived ${formatINR(p.amount)} for ${p.name}, ${p.cls}.\nReceipt No. ${p.receiptNo}`} />}</li>)}
        {lists.missed.map((c) => <li key={c.ref} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5"><span className="min-w-0 flex-1 basis-52"><b className="block">{c.name}</b><span className="text-sm text-slate-600">{c.cls} · {c.ref}</span><b className="block text-rose-700">Not received</b></span><b className="tabular-nums">{formatINR(c.amount)}</b><WhatsApp phone={c.phone} text={`Kakatiya Techno School\nWe did not receive the ${formatINR(c.amount)} online payment for ${c.name}, ${c.cls}. Payment code ${c.ref}.\nIf money left your account, please call the school office.`} /></li>)}
        {lists.closed.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2.5"><span className="min-w-0 flex-1 basis-52"><b className="block">{p.payerName || 'No name'}</b><span className="text-sm text-slate-600">Removed. {p.reason}</span></span><b className="tabular-nums">{formatINR(p.amount)}</b></li>)}
      </ul> : none('No receipts in the last 7 days.'))}
      {tab === 'setup' && isManagement && <Setup lists={lists} run={run} busy={busy} />}
    </div>
  );
};
