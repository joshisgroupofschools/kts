import React from 'react';
import { AlertTriangle, ArrowLeft, BookOpen, CircleDollarSign, Landmark, Wallet } from 'lucide-react';
import summary from '../data/sriGayatriFinanceSnapshot.json';
import { formatCurrency } from '../utils/numberToWords';

const money = (value: number) => formatCurrency(Number(value || 0), '₹');

export function SriGayatriFinancePage({
  liveFees,
  onBack,
}: {
  liveFees: { committed: number; collected: number; due: number; students: number };
  onBack: () => void;
}) {
  const accounts = summary.accounts;
  const cards = [
    { label: 'School Fees Committed', value: liveFees.committed, note: `${liveFees.students} students · current ledger`, icon: Landmark, tone: 'blue' },
    { label: 'School Fees Collected', value: liveFees.collected, note: 'Current ledger', icon: CircleDollarSign, tone: 'emerald' },
    { label: 'School Fees Due', value: liveFees.due, note: 'Current ledger', icon: Wallet, tone: 'rose' },
    { label: 'Books & Dress', value: accounts.booksDress.total, note: 'Historical collection · 08 Dec 2026', icon: BookOpen, tone: 'violet' },
  ];
  const tones: Record<string, string> = {
    blue: 'border-blue-200 bg-blue-50 text-blue-900',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    rose: 'border-rose-200 bg-rose-50 text-rose-900',
    violet: 'border-violet-200 bg-violet-50 text-violet-900',
  };

  return <section className="space-y-4">
    <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <button type="button" onClick={onBack} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-slate-100 px-3 text-xs font-bold text-slate-700 hover:bg-slate-200"><ArrowLeft className="h-4 w-4" /> Back</button>
        <div>
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-lg font-black tracking-tight text-slate-900">Sri Gayatri Finance & Accounts</h1><span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">Accounts through 08 Dec 2026</span></div>
          <p className="mt-1 text-xs text-slate-500">Current fee figures with the school’s summarized books, expenses, and account balances.</p>
        </div>
      </div>
    </header>

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(({ label, value, note, icon: Icon, tone }) => <article key={label} className={`rounded-2xl border p-4 shadow-sm ${tones[tone]}`}>
        <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-wider opacity-70">{label}</p><p className="mt-1 text-xl font-black tabular-nums">{money(value)}</p></div><span className="rounded-xl bg-white/80 p-2"><Icon className="h-4 w-4" /></span></div>
        <p className="mt-2 text-[11px] font-medium opacity-75">{note}</p>
      </article>)}
    </div>

    <div className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between"><span className="text-xs font-semibold text-slate-600">Total cash + online received in 08-Dec accounts</span><strong className="text-base font-black tabular-nums text-slate-900">{money(accounts.totalCollected)}</strong></div>

    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-black text-slate-800">Books and dress collections</h2><p className="mt-0.5 text-[11px] text-slate-500">Kept separate from student fee balances and receipts.</p></div>
        <div className="divide-y divide-slate-100 text-sm">
          {[["Cash received",accounts.booksDress.cash],["Online / UPI received",accounts.booksDress.online],["Total received",accounts.booksDress.total]].map(([label,value])=><div key={String(label)} className="flex justify-between gap-4 px-4 py-3"><span className="text-slate-600">{label}</span><strong className="tabular-nums">{money(Number(value))}</strong></div>)}
          <div className="px-4 py-2 text-[10px] text-slate-500">{accounts.booksDress.entryCount} historical entries · no individual student mapping.</div>
        </div>
      </article>

      <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-black text-slate-800">Cash account</h2><p className="mt-0.5 text-[11px] text-slate-500">Summary from the supplied account statement.</p></div>
        <div className="divide-y divide-slate-100 text-sm">
          {[["Cash collected",accounts.cashCollected],["Cash paid out",accounts.cashOutflow],["Cash remaining in hand",accounts.cashInHand],["Reported school expenses",accounts.reportedSchoolExpenses]].map(([label,value])=><div key={String(label)} className="flex justify-between gap-4 px-4 py-2.5"><span className="text-slate-600">{label}</span><strong className="tabular-nums">{money(Number(value))}</strong></div>)}
          <div className="px-4 py-2 text-[10px] text-slate-500">Account notes: Mr. Joshi took {money(accounts.joshiHandover)}; Mr. Rajesh took {money(accounts.rajeshHandover)}.</div>
        </div>
      </article>

      <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-2">
        <div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-black text-slate-800">Online account</h2><p className="mt-0.5 text-[11px] text-slate-500">Summary from the supplied account statement.</p></div>
        <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {[["Online collected",accounts.onlineCollected],["Given to Mr. Jaipal",accounts.jaipalTransfer],["Online remaining in hand",accounts.onlineInHand]].map(([label,value])=><div key={String(label)} className="flex items-center justify-between gap-3 px-4 py-3 sm:block"><span className="text-xs text-slate-500">{label}</span><strong className="text-sm tabular-nums sm:mt-1 sm:block">{money(Number(value))}</strong></div>)}
        </div>
      </article>
    </div>

    <aside className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
      <div className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"/><div><p className="font-black">One cash handover name differs in the notes</p><p className="mt-1 leading-relaxed">The expense notes say ₹25,000 went to Vedanth Sir; the account summary says ₹25,000 went to Mr. Joshi. The totals match, but the name should be checked.</p></div></div>
    </aside>

    <p className="text-center text-[10px] text-slate-400">Historical book and account summaries are from {summary.sourceFile}, dated 08 Dec 2026. Current fee totals are calculated from the live Sri Gayatri ledger.</p>
  </section>;
}
