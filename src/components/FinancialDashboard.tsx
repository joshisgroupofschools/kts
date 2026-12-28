import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import type { ActionTier, AnalyticsSummary, SchoolProfile, StudentFinancialSummary } from '../types';
import { MONTH_WISE_OUTSTANDING_ORDER } from '../utils/analyticsEngine';
import { formatDateOnly, getKolkataToday } from '../utils/dateUtils';
import { normalizeFeeHead } from '../utils/installmentFormatter';
import { formatCurrency } from '../utils/numberToWords';

interface FinancialDashboardProps {
  analytics: AnalyticsSummary;
  studentSummaries: StudentFinancialSummary[];
  schoolProfile: SchoolProfile;
  hasStandardFees: boolean;
  /** Inside Edunidhi the date is chosen here, not in a header. */
  date?: { value: string; onChange: (value: string) => void };
  onOpenList: (tier: ActionTier | 'ALL') => void;
}

const HIDE_KEY = 'kts_reports_hidden';
const HEAD_ORDER = ['School Fees', 'Transport', 'Old Fees', 'Annual Day Fees', 'Books', 'Uniform'];
const HEAD_NAMES: Record<string, string> = { 'School Fees': 'School fee', Transport: 'Transport', 'Old Fees': 'Old fee', 'Annual Day Fees': 'Annual Day', Books: 'Books', Uniform: 'Uniform', 'Unmapped / Advance Payments': 'Not split yet' };
const TIERS: [ActionTier, string][] = [['ACTION_REQUIRED', 'Action needed'], ['PERMISSION_SLIP', 'On permission'], ['ID_CARD', 'ID card']];
const monthName = (label: string) => label.charAt(0) + label.slice(1).toLowerCase();

type Row = { summary: StudentFinancialSummary; amount: number };

const Panel: React.FC<{ title: string; note?: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section className="rounded-2xl border border-slate-200 bg-white">
    <div className="px-4 pb-2 pt-4 sm:px-5"><h2 className="text-base font-bold">{title}</h2>{note && <p className="text-sm text-slate-500">{note}</p>}</div>
    {children}
  </section>
);

export const FinancialDashboard: React.FC<FinancialDashboardProps> = ({ analytics, studentSummaries, schoolProfile, hasStandardFees, date, onOpenList }) => {
  const symbol = schoolProfile?.currencySymbol || '₹';
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDE_KEY) !== 'no'; } catch { return true; } });
  const [open, setOpen] = useState<{ month: string; tier: ActionTier | 'ALL' } | null>(null);
  const money = (value: number) => hidden ? '••••••' : formatCurrency(Math.round(value || 0), symbol);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(null); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const heads = useMemo(() => {
    const byHead = new Map<string, { name: string; committed: number; collected: number; balance: number; dueNow: number }>();
    analytics.headWiseBifurcation.forEach((head) => {
      const plain = normalizeFeeHead(head.headName);
      const name = plain.toLowerCase() === 'annual day fees' ? 'Annual Day Fees' : plain;
      const row = byHead.get(name) || { name, committed: 0, collected: 0, balance: 0, dueNow: 0 };
      row.committed += head.totalCommitted; row.collected += head.totalCollected; row.balance += head.totalBalanceDue; row.dueNow += head.totalDueTillDate;
      byHead.set(name, row);
    });
    const place = (name: string) => { const index = HEAD_ORDER.indexOf(name); return index < 0 ? 99 : index; };
    return [...byHead.values()].filter((row) => row.committed || row.collected || row.balance).sort((a, b) => place(a.name) - place(b.name));
  }, [analytics]);
  const total = heads.reduce((sum, row) => ({ committed: sum.committed + row.committed, collected: sum.collected + row.collected, balance: sum.balance + row.balance, dueNow: sum.dueNow + row.dueNow }), { committed: 0, collected: 0, balance: 0, dueNow: 0 });

  // Each child is counted once, under the first month that is still unpaid.
  const months = useMemo(() => {
    const result = new Map<string, Record<ActionTier, Row[]>>();
    studentSummaries.filter((summary) => summary.student.isActive).forEach((summary) => {
      const balances = new Map<number, number>();
      summary.installments.forEach((item) => { if (item.balanceAmount > 0) { const month = Number(item.dueDate.slice(5, 7)); balances.set(month, (balances.get(month) || 0) + item.balanceAmount); } });
      const first = MONTH_WISE_OUTSTANDING_ORDER.find((month) => balances.has(month.monthNumber));
      if (!first) return;
      if (!result.has(first.key)) result.set(first.key, { ACTION_REQUIRED: [], PERMISSION_SLIP: [], ID_CARD: [] });
      result.get(first.key)![summary.actionTier].push({ summary, amount: balances.get(first.monthNumber) || 0 });
    });
    return result;
  }, [studentSummaries]);
  const monthRows = analytics.monthWiseOutstandingAnalysis.filter((row) => row.key !== 'TOTAL');
  const countOf = (key: string, tier: ActionTier | 'ALL') => {
    const bucket = months.get(key);
    return !bucket ? 0 : tier === 'ALL' ? TIERS.reduce((sum, [name]) => sum + bucket[name].length, 0) : bucket[tier].length;
  };
  const countAll = (tier: ActionTier | 'ALL') => monthRows.reduce((sum, row) => sum + countOf(row.key, tier), 0);
  const openRows: Row[] = open ? (open.tier === 'ALL' ? TIERS.flatMap(([tier]) => months.get(open.month)?.[tier] || []) : months.get(open.month)?.[open.tier] || []) : [];

  const target = analytics.dailyTargetRunRate;
  const cash = analytics.totalCashCollected, online = analytics.totalUpiCollected, other = Math.max(0, analytics.totalCollectedTillDate - cash - online);
  const share = (value: number) => analytics.totalCollectedTillDate > 0 ? Math.round((value / analytics.totalCollectedTillDate) * 100) : 0;
  const cards: [string, string, string, string][] = [
    ['Received so far', money(analytics.totalCollectedTillDate), `${share(cash)}% cash · ${share(online)}% online${share(other) ? ` · ${share(other)}% other` : ''}`, '#009b68'],
    ['Due now', money(analytics.totalOverdueDeficitTillDate), `Should have come by now: ${money(analytics.totalExpectedTillDate)}`, '#c8323f'],
    ['Full balance', money(total.balance), 'Includes months not due yet', '#2f6fc0'],
    ['Collect each day', money(target.targetDailyAmount), `To clear dues by ${target.collectionDeadline ? formatDateOnly(target.collectionDeadline, 'short') : 'the 10th'} · ${target.daysRemainingInCycle} working days`, '#e0912d'],
  ];
  const cell = 'px-4 py-2.5 text-right tabular-nums sm:px-5';

  return (
    <div id="financial-dashboard" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-xl font-extrabold tracking-tight">Reports</h1><p className="text-sm text-slate-500">{analytics.activeStudents} students · {schoolProfile.academicYear}</p></div>
        <div className="no-print flex flex-wrap items-center gap-2">
        {date && date.value !== getKolkataToday() && <button type="button" onClick={() => date.onChange(getKolkataToday())} className="min-h-10 cursor-pointer rounded-lg bg-amber-100 px-3 text-sm font-bold text-amber-900">Back to today</button>}
        {date && <label className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700">Dues as on<input type="date" value={date.value} onChange={(event) => date.onChange(event.target.value || getKolkataToday())} className="bg-transparent font-bold text-slate-900 outline-none" /></label>}
        <button type="button" onClick={() => setHidden((value) => { try { localStorage.setItem(HIDE_KEY, value ? 'no' : 'yes'); } catch { /* Not remembered. */ } return !value; })} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          {hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}{hidden ? 'Show amounts' : 'Hide amounts'}
        </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value, note, edge]) => (
          <div key={label} className="work-card" style={{ '--edge': edge } as React.CSSProperties}><strong>{label}</strong><b className="block">{value}</b><small>{note}</small></div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="By fee type">
          <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-sm">
            <thead><tr className="border-y border-slate-200 bg-slate-50 text-xs text-slate-600"><th className="px-4 py-2.5 text-left font-bold sm:px-5">Fee</th>{['Agreed', 'Received', 'Balance', 'Due now'].map((label) => <th key={label} className="px-4 py-2.5 text-right font-bold sm:px-5">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">{heads.map((row) => <tr key={row.name}><td className="px-4 py-2.5 font-semibold sm:px-5">{HEAD_NAMES[row.name] || row.name}</td><td className={cell}>{money(row.committed)}</td><td className={cell}>{money(row.collected)}</td><td className={cell}>{money(row.balance)}</td><td className={`${cell} font-bold`}>{money(row.dueNow)}</td></tr>)}</tbody>
            <tfoot><tr className="border-t border-slate-300 font-bold"><td className="px-4 py-3 sm:px-5">Total</td><td className={cell}>{money(total.committed)}</td><td className={cell}>{money(total.collected)}</td><td className={cell}>{money(total.balance)}</td><td className={cell}>{money(total.dueNow)}</td></tr></tfoot>
          </table></div>
          {hasStandardFees && <p className="border-t border-slate-200 px-4 py-3 text-sm text-slate-600 sm:px-5">Full school fee {money(analytics.totalActualRevenue || analytics.totalCommittedRevenue + analytics.totalConcessionGiven)} · Concession {money(analytics.totalConcessionGiven)} to {analytics.concessionStudentsCount} students</p>}
        </Panel>
        <Panel title="Received on this date">
          <dl className="divide-y divide-slate-100 border-t border-slate-200 text-sm">
            {([['Total', analytics.todayCollection], ['Cash', analytics.todayCash], ['Online', analytics.todayUpi], ...(analytics.todayOther > 0 ? [['Other', analytics.todayOther]] : [])] as [string, number][]).map(([label, value], index) => <div key={label} className={`flex justify-between px-4 py-3 sm:px-5 ${index === 0 ? 'text-base font-bold' : 'text-slate-600'}`}><dt>{label}</dt><dd className="font-bold tabular-nums text-slate-900">{money(value)}</dd></div>)}
          </dl>
          <div className="border-t border-slate-200 px-4 py-3 text-sm text-slate-600 sm:px-5"><div className="mb-2 font-semibold text-slate-800">Whole year</div>
            {([['Cash', cash], ['Online', online], ...(other > 0 ? [['Other', other]] : [])] as [string, number][]).map(([label, value]) => <div key={label} className="flex justify-between py-1"><span>{label}</span><span className="font-semibold tabular-nums text-slate-900">{money(value)}</span></div>)}
          </div>
        </Panel>
      </div>

      <Panel title="Unpaid by month" note="Each student is counted once, in their first unpaid month. Press a number to see the names.">
        <div className="overflow-x-auto"><table id="month-wise-outstanding-table" className="w-full min-w-[640px] text-sm">
          <thead><tr className="border-y border-slate-200 bg-slate-50 text-xs text-slate-600"><th className="px-4 py-2.5 text-left font-bold sm:px-5">Month</th><th className="px-3 py-2.5 text-center font-bold">Students</th>{TIERS.map(([tier, label]) => <th key={tier} className="px-3 py-2.5 text-center font-bold">{label}</th>)}<th className="px-4 py-2.5 text-right font-bold sm:px-5">Amount due</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{monthRows.map((row) => <tr key={row.key}>
            <td className="px-4 py-1.5 font-semibold sm:px-5">{monthName(row.rowLabel)}</td>
            {(['ALL', ...TIERS.map(([tier]) => tier)] as (ActionTier | 'ALL')[]).map((tier) => { const count = countOf(row.key, tier); return <td key={tier} className="px-3 py-1.5 text-center">{count ? <button type="button" onClick={() => setOpen({ month: row.key, tier })} className="min-h-9 min-w-12 cursor-pointer rounded-lg font-bold tabular-nums text-emerald-800 underline decoration-emerald-300 underline-offset-4 hover:bg-emerald-50">{count}</button> : <span className="text-slate-400">0</span>}</td>; })}
            <td className={`${cell} font-semibold`}>{money(row.totalAmountToReceive)}</td>
          </tr>)}</tbody>
          <tfoot><tr className="border-t border-slate-300 font-bold"><td className="px-4 py-3 sm:px-5">Total</td>{(['ALL', ...TIERS.map(([tier]) => tier)] as (ActionTier | 'ALL')[]).map((tier) => <td key={tier} className="px-3 py-3 text-center tabular-nums">{countAll(tier)}</td>)}<td className={cell}>{money(monthRows.reduce((sum, row) => sum + row.totalAmountToReceive, 0))}</td></tr></tfoot>
        </table></div>
      </Panel>

      {open && openRows.length > 0 && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="month-list-title" className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white sm:rounded-2xl">
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3"><h2 id="month-list-title" className="text-base font-bold">{monthName(open.month)} · {open.tier === 'ALL' ? 'All' : TIERS.find(([tier]) => tier === open.tier)![1]} · {openRows.length}</h2><button type="button" autoFocus onClick={() => setOpen(null)} aria-label="Close" className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></header>
            <ul className="divide-y divide-slate-100 overflow-auto">{openRows.slice().sort((a, b) => b.amount - a.amount).map(({ summary, amount }) => (
              <li key={summary.student.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"><div className="min-w-0"><div className="truncate font-semibold">{summary.student.name}</div><div className="text-slate-500">{summary.student.className} · {summary.student.rollNo}{summary.student.permissionExpiresAt ? ` · permission till ${formatDateOnly(summary.student.permissionExpiresAt)}` : ''}</div></div><div className="shrink-0 font-bold tabular-nums">{formatCurrency(amount, symbol)}</div></li>
            ))}</ul>
            <footer className="border-t border-slate-200 p-3 text-right"><button type="button" onClick={() => onOpenList(open.tier)} className="min-h-10 cursor-pointer rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800">Open in Students</button></footer>
          </section>
        </div>
      )}
    </div>
  );
};
