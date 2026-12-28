import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SCRIPT_WEBAPP_URL } from '../config';
import { callAppsScriptAction } from '../services/googleSheetsRepository';

interface Payment { id: string; easepayid: string; state: string; verification: string; amount: number; asked: number; paidAt: string; mode: string; payerName: string; payerPhone: string; studentId: string; name: string; cls: string; admission: string; phone: string; balance: number; reason: string; matchedBy: string; twin: boolean; receiptNo: string; doneBy: string; doneAt: string; alert: string }
interface Claim { ref: string; name: string; cls: string; admission: string; phone: string; amount: number; claimedAt: string; note: string }
interface Lists { on: boolean; keys: boolean; portal: string; ready: Payment[]; unmatched: Payment[]; claims: Claim[]; done: Payment[]; closed: Payment[] }
type Tab = 'ready' | 'claims' | 'unmatched' | 'done' | 'setup';
type Run = (action: string, body: object, good: (data: any) => string, next?: Tab) => Promise<any>;

const formatINR = (amount: number) => `₹${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const box = 'mt-1 block h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-[15px] font-semibold text-slate-900';
const plain = 'min-h-11 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60';
const main = 'min-h-11 cursor-pointer rounded-lg bg-emerald-700 px-4 text-[15px] font-extrabold text-white hover:bg-emerald-800 disabled:opacity-60';
const day = (text: string) => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d:\d\d))?/.exec(text || ''); return m ? `${m[3]}-${m[2]}-${m[1]}${m[4] ? `, ${m[4]}` : ''}` : ''; };
const local = (iso: string) => iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).replace(/\//g, '-') : '';

const Card: React.FC<{ title: string; tone?: 'good' | 'wait' | 'bad'; children: React.ReactNode }> = ({ title, tone = 'good', children }) => (
  <article className="overflow-hidden rounded-xl border border-slate-200 bg-white">
    <h3 className={`px-4 py-2 text-[13px] font-extrabold ${tone === 'good' ? 'bg-emerald-50 text-emerald-900' : tone === 'wait' ? 'bg-amber-50 text-amber-900' : 'bg-rose-50 text-rose-800'}`}>{title}</h3>
    <div className="grid gap-x-6 gap-y-3 p-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_minmax(230px,auto)] md:items-center">{children}</div>
  </article>
);
const Warn: React.FC<{ children: React.ReactNode }> = ({ children }) => children ? <p role="alert" className="font-bold text-rose-700 md:col-span-3">{children}</p> : null;
const Who: React.FC<{ name: string; cls: string; admission: string; phone: string; from?: string }> = (p) => (
  <div><b className="block text-lg leading-tight">{p.name}</b><div>{p.cls} · Admission No. {p.admission}</div><div className="text-sm text-slate-600">Parent mobile {p.phone || p.from || 'not saved'}{p.from && p.phone && p.from !== p.phone ? ` · Paid from ${p.from}` : ''}</div></div>
);
const Money: React.FC<{ p: Payment }> = ({ p }) => (
  <div><div className="text-2xl font-extrabold tabular-nums">{formatINR(p.amount)}</div>{p.asked > 0 && p.asked !== p.amount && <div className="font-bold text-rose-700">Asked {formatINR(p.asked)}</div>}<div>{day(p.paidAt)}{p.mode && p.mode !== 'NA' ? ` · ${p.mode}` : ''}</div><div className="break-all text-sm text-slate-600">Easebuzz ID {p.easepayid}</div></div>
);

const ReadyCard: React.FC<{ p: Payment; run: Run; busy: boolean }> = ({ p, run, busy }) => {
  const [error, setError] = useState(''), [twice, setTwice] = useState(false);
  const note = p.state === 'RECEIPT_STARTED' ? 'The last try did not finish. Press again. It will not make a second receipt.' : p.twin ? 'The same amount came twice for this student. Check that both are real.' : p.amount > p.balance ? `Only ${formatINR(p.balance)} is left to pay. Management must decide first.` : '';
  const press = async () => {
    setError('');
    const result = await run('linkAcknowledge', { id: p.id, amount: p.amount, studentId: p.studentId, bothReal: twice }, (d) => `Receipt ${d.receiptNo} made for ${p.name}, ${formatINR(p.amount)}. Open Receipts to print it or send it on WhatsApp.`);
    if (!result.success) { setError(result.error || ''); if (result.askTwice) setTwice(true); }
  };
  return (
    <Card title="Paid. Make the receipt">
      <Who {...p} from={p.payerPhone} /><Money p={p} />
      <div className="flex flex-col gap-2"><button type="button" className={main} disabled={busy} onClick={press}>{twice ? 'Both are real. Make receipt' : 'Acknowledge and make receipt'}</button><span className="text-sm text-slate-600">{p.verification === 'EASEBUZZ' ? 'Proved by Easebuzz' : 'Checked by the office on Easebuzz'}{p.matchedBy !== 'Payment code' ? `. Student chosen by ${p.matchedBy}` : ''}</span></div>
      <Warn>{error || note}</Warn>
    </Card>
  );
};

const ClaimCard: React.FC<{ c: Claim; run: Run; busy: boolean }> = ({ c, run, busy }) => {
  const [error, setError] = useState(''), [form, setForm] = useState({ id: c.note || '', amount: '', at: '', saw: false }), [why, setWhy] = useState('');
  const send = async (action: string, body: object, good: string, next?: Tab) => { setError(''); const r = await run(action, body, () => good, next); if (!r.success) setError(r.error || ''); };
  return (
    <Card title="Parent says paid. Check it on Easebuzz" tone="wait">
      <Who {...c} />
      <div><div className="text-2xl font-extrabold tabular-nums">{formatINR(c.amount)}</div><div className="text-sm text-slate-600">Said on {local(c.claimedAt)}</div><div className="text-sm text-slate-600">Payment code {c.ref}</div></div>
      <p className="text-sm text-slate-600">Open Easebuzz, search this code, then fill the boxes from there.</p>
      <div className="grid gap-3 sm:grid-cols-3 md:col-span-3">
        <label className="text-sm font-bold">Easebuzz ID<input className={box} value={form.id} maxLength={30} onChange={(e) => setForm({ ...form, id: e.target.value })} /></label>
        <label className="text-sm font-bold">Amount on Easebuzz<input className={box} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/[^\d.]/g, '') })} /></label>
        <label className="text-sm font-bold">Paid on<input className={box} type="datetime-local" value={form.at} onChange={(e) => setForm({ ...form, at: e.target.value })} /></label>
        <label className="flex min-h-11 items-center gap-2 sm:col-span-2"><input type="checkbox" className="h-5 w-5 accent-emerald-700" checked={form.saw} onChange={(e) => setForm({ ...form, saw: e.target.checked })} />Easebuzz shows Success for this payment</label>
        <button type="button" className={main} disabled={busy} onClick={() => send('linkCheck', { ref: c.ref, easebuzzId: form.id, amount: form.amount, paidAt: form.at, sawSuccess: form.saw }, 'Moved to Make receipt.', 'ready')}>Payment is there</button>
        <label className="text-sm font-bold sm:col-span-2">Not on Easebuzz? Write why<input className={box} maxLength={100} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
        <button type="button" className={`${plain} self-end`} disabled={busy} onClick={() => send('linkClose', { ref: c.ref, why }, 'Removed. No receipt was made.')}>Payment not found</button>
      </div>
      <Warn>{error}</Warn>
    </Card>
  );
};

const UnmatchedCard: React.FC<{ p: Payment; run: Run; busy: boolean }> = ({ p, run, busy }) => {
  const [error, setError] = useState(''), [admission, setAdmission] = useState(''), [found, setFound] = useState<{ id: string; name: string; cls: string; admission: string } | null>(null), [why, setWhy] = useState('');
  const send = async (action: string, body: object, good: string, next?: Tab) => { setError(''); const r = await run(action, body, () => good, next); if (!r.success) setError(r.error || ''); return r; };
  return (
    <Card title="Paid. Student is not clear" tone="bad">
      <div><b className="block text-lg leading-tight">{p.payerName || 'No name'}</b><div>Paid from {p.payerPhone || 'unknown'}</div><div className="text-sm text-slate-600">{p.reason}</div>{p.name && <div className="text-sm text-slate-600">Maybe {p.name}, {p.cls}, {p.admission}</div>}</div>
      <Money p={p} />
      <div>{found && <div className="flex flex-col gap-2"><span><b className="block">{found.name}</b>{found.cls} · Admission No. {found.admission}</span><button type="button" className={main} disabled={busy} onClick={() => send('linkAssign', { id: p.id, studentId: found.id }, 'Moved to Make receipt.', 'ready')}>Yes, this student</button></div>}</div>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1.4fr_auto] md:col-span-3">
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
        <p className="text-sm text-slate-600">{lists.keys ? 'Saved. A payment is proved by Easebuzz by itself. Fill both boxes only to change it.' : 'Not saved yet. Until then the office checks each payment on Easebuzz by hand.'}</p>
        <form className="space-y-3" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="block text-sm font-bold">Key<input className={box} autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
          <label className="block text-sm font-bold">Salt<input className={box} type="password" autoComplete="new-password" value={salt} onChange={(e) => setSalt(e.target.value)} /></label>
          <button type="submit" className={main} disabled={busy || !key || !salt}>Save key</button>
        </form>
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
  const [lists, setLists] = useState<Lists | null>(null), [tab, setTab] = useState<Tab>('ready'), [busy, setBusy] = useState(false);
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

  const run: Run = async (action, body, good, next) => {
    if (working.current) return { success: false, error: 'Please wait.' };
    working.current = true; setBusy(true); setSaid(null);
    try {
      const result: any = await callAppsScriptAction(DEFAULT_SCRIPT_WEBAPP_URL, action, body);
      if (result.success) {
        const text = good(result.data);
        if (action === 'linkAcknowledge') onReceiptMade();
        if (action !== 'linkStudent') await load();
        if (text) setSaid({ good: true, text });
        if (next) setTab(next);
      } else if (result.refresh) { setSaid({ good: false, text: result.error }); await load(); }
      return result;
    } finally { working.current = false; setBusy(false); }
  };

  if (!lists) return <section role="status" className="rounded-xl border border-slate-200 bg-white p-6 font-semibold text-slate-700">{problem ? <>{problem} <button type="button" className={`${plain} ml-2`} onClick={() => { setProblem(''); void load(); }}>Try again</button></> : 'Opening link payments…'}</section>;
  const tabs: [Tab, string, number | null][] = [['ready', 'Make receipt', lists.ready.length], ['claims', 'Check on Easebuzz', lists.claims.length], ['unmatched', 'Student not clear', lists.unmatched.length], ['done', 'Receipts made', lists.done.length], ...(isManagement ? [['setup', 'Settings', null] as [Tab, string, null]] : [])];
  const none = (text: string) => <p className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center font-semibold text-slate-600">{text}</p>;
  return (
    <div className="space-y-3">
      <section className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3 ${lists.on ? 'border-emerald-300' : 'border-slate-200'}`}>
        <div><h2 className="text-lg font-extrabold leading-tight">Online payment is {lists.on ? 'ON' : 'OFF'}</h2><p className="text-sm text-slate-600">{lists.on ? 'Parents can pay from the link.' : 'Parents who open the link are asked to pay at the school office.'}</p></div>
        {isManagement && <button type="button" role="switch" aria-checked={lists.on} aria-label="Online payment" disabled={busy} onClick={() => void run('linkSettings', { on: !lists.on }, () => '').then((r) => { if (!r.success) setSaid({ good: false, text: r.error }); })} className={`relative h-9 w-[72px] shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-60 ${lists.on ? 'bg-emerald-700' : 'bg-slate-400'}`}><span className={`absolute top-1 h-7 w-7 rounded-full bg-white transition-[left] ${lists.on ? 'left-[41px]' : 'left-1'}`} /></button>}
      </section>
      <nav aria-label="Link payments" className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
        {tabs.map(([key, label, count]) => <button key={key} type="button" aria-current={tab === key ? 'page' : undefined} onClick={() => { setTab(key); setSaid(null); }} className={`min-h-10 cursor-pointer rounded-lg px-3 text-sm font-bold sm:px-4 ${tab === key ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>{label}{count === null ? '' : ` (${count})`}</button>)}
        <button type="button" className={`${plain} min-h-10 sm:ml-auto`} disabled={busy} onClick={() => { working.current = true; setBusy(true); void load().finally(() => { working.current = false; setBusy(false); }); }}>{busy ? 'Please wait' : 'Check now'}</button>
      </nav>
      {said && <p role="status" className={`rounded-lg px-4 py-2.5 font-bold ${said.good ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-800'}`}>{said.text}</p>}
      {problem && <p role="alert" className="rounded-lg bg-amber-50 px-4 py-2.5 font-bold text-amber-900">{problem}</p>}
      {tab === 'ready' && (lists.ready.length ? lists.ready.map((p) => <ReadyCard key={p.id} p={p} run={run} busy={busy}/>) : none('No payment is waiting for a receipt.'))}
      {tab === 'claims' && (lists.claims.length ? lists.claims.map((c) => <ClaimCard key={c.ref} c={c} run={run} busy={busy} />) : none('Nothing to check.'))}
      {tab === 'unmatched' && (lists.unmatched.length ? lists.unmatched.map((p) => <UnmatchedCard key={p.id} p={p} run={run} busy={busy} />) : none('Every payment has a student.'))}
      {tab === 'done' && (lists.done.length || lists.closed.length ? <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">{[...lists.done, ...lists.closed].map((p) => (
        <li key={p.id} className="grid gap-x-4 px-4 py-2.5 sm:grid-cols-[10rem_minmax(0,1fr)_7rem_minmax(0,15rem)]"><b className="tabular-nums">{p.state === 'DONE' ? p.receiptNo : 'Removed'}</b><span>{p.state === 'DONE' ? `${p.name}, ${p.cls}` : `${p.payerName}. ${p.reason}`}{p.alert && <b className="block text-rose-700">{p.alert}</b>}</span><b className="tabular-nums">{formatINR(p.amount)}</b><span className="break-all text-sm text-slate-600">{local(p.doneAt)}, {p.doneBy}<br />Easebuzz {p.easepayid}</span></li>
      ))}</ul> : none('No receipts in the last 7 days.'))}
      {tab === 'setup' && isManagement && <Setup lists={lists} run={run} busy={busy} />}
    </div>
  );
};
