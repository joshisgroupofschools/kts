import React, { useEffect, useState } from 'react';
import { BarChart3, BookOpen, CalendarDays, CopyCheck, Download, HelpCircle, LogOut, MoreHorizontal, Receipt, RefreshCw, Settings, Tags, Upload, UserPlus, Users, Wallet, X } from 'lucide-react';
import type { AppView } from '../types';
import type { AccessRole, SchoolId } from '../services/session';
import { canChangeRecords, canSeeReports } from '../services/session';
import { getKolkataToday } from '../utils/dateUtils';

const ROLE_NAMES: Record<AccessRole, string> = { STAFF: 'Staff', MANAGEMENT: 'Management', MANAGEMENT_EDIT: 'Management', MANAGEMENT_VIEW: 'Management · view only', PRINCIPAL: 'Principal' };
type Item = { key: string; label: string; short?: string; icon: React.ElementType; view?: AppView; onClick?: () => void; badge?: number; file?: (event: React.ChangeEvent<HTMLInputElement>) => void };

interface AppShellProps {
  schoolId: SchoolId;
  role: AccessRole;
  schoolName: string;
  activeView: AppView;
  onOpenView: (view: AppView) => void;
  asOfDate: string;
  onChangeDate: (date: string) => void;
  sync: { state: 'ok' | 'busy' | 'failed'; checkedAt?: string };
  onUpdate: () => void;
  onLogout: () => void;
  todaysReceipts: number;
  duplicateReceipts: number;
  onAddStudent: () => void;
  onBulkUpload: () => void;
  onClassFees: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onBackup: () => void;
  onRestore: (event: React.ChangeEvent<HTMLInputElement>) => void;
  children: React.ReactNode;
}

const timeOf = (value?: string) => value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';

export const AppShell: React.FC<AppShellProps> = (props) => {
  const { schoolId, role, activeView, onOpenView, asOfDate, onChangeDate, sync, onUpdate, onLogout } = props;
  const [showMore, setShowMore] = useState(false);
  const gayatri = schoolId === 'SRI_GAYATRI';
  const canChange = canChangeRecords(role);
  const today = getKolkataToday();

  const pages: Item[] = [
    { key: 'LEDGER', view: 'LEDGER', label: 'Students', icon: Users },
    ...(role !== 'PRINCIPAL' ? [{ key: 'RECEIPTS', view: 'RECEIPTS' as AppView, label: 'Receipts', icon: Receipt, badge: props.todaysReceipts }] : []),
    ...(canSeeReports(role) || role === 'STAFF' ? [{ key: 'ANALYTICS', view: 'ANALYTICS' as AppView, label: 'Reports', icon: BarChart3 }] : []),
    ...(gayatri && role !== 'PRINCIPAL' ? [{ key: 'SRI_GAYATRI_FINANCE', view: 'SRI_GAYATRI_FINANCE' as AppView, label: 'Finance', icon: BookOpen }] : []),
    ...(gayatri ? [{ key: 'SCHOOL_ACCOUNTS', view: 'SCHOOL_ACCOUNTS' as AppView, label: 'School expenses', short: 'Expenses', icon: Wallet }] : [
      { key: 'CASH_EXPENSES', view: 'CASH_EXPENSES' as AppView, label: 'Cash expenses', short: 'Expenses', icon: Wallet },
      { key: 'CASH_CLOSING', view: 'CASH_CLOSING' as AppView, label: 'Accounts closing', short: 'Closing', icon: BookOpen },
    ]),
  ];
  const tools: Item[] = [
    ...(canChange ? [
      { key: 'add', label: 'Add student', icon: UserPlus, onClick: props.onAddStudent },
      { key: 'bulk', label: 'Add many from Excel', icon: Upload, onClick: props.onBulkUpload },
    ] : []),
    ...(canChange && !gayatri ? [{ key: 'class', label: 'Class fees', icon: Tags, onClick: props.onClassFees }] : []),
    ...(props.duplicateReceipts > 0 && role !== 'PRINCIPAL' ? [{ key: 'FLAGGED_RECEIPTS', view: 'FLAGGED_RECEIPTS' as AppView, label: 'Shared receipts', icon: CopyCheck, badge: props.duplicateReceipts }] : []),
    ...(canChange ? [{ key: 'settings', label: 'Settings', icon: Settings, onClick: props.onSettings }] : []),
    ...(canChange && !gayatri ? [
      { key: 'backup', label: 'Save a backup file', icon: Download, onClick: props.onBackup },
      { key: 'restore', label: 'Restore from backup', icon: Upload, file: props.onRestore },
    ] : []),
    { key: 'help', label: 'Help', icon: HelpCircle, onClick: props.onHelp },
  ];
  const phonePages = pages.slice(0, 4);
  const phoneMore = [...pages.slice(phonePages.length), ...tools];

  useEffect(() => {
    if (!showMore) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowMore(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [showMore]);

  const renderItem = (item: Item) => {
    const active = !!item.view && item.view === activeView;
    const className = `flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-sm font-semibold transition-colors ${active ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'}`;
    const Icon = item.icon;
    const inside = <><Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-white' : 'text-slate-500'}`} /><span className="min-w-0 flex-1 truncate">{item.label}</span>{!!item.badge && <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>{item.badge}</span>}</>;
    if (item.file) return <label key={item.key} className={className}>{inside}<input type="file" accept=".json" className="hidden" onChange={(event) => { item.file!(event); setShowMore(false); }} /></label>;
    return <button key={item.key} type="button" aria-current={active ? 'page' : undefined} className={className} onClick={() => { setShowMore(false); if (item.view) onOpenView(item.view); else item.onClick?.(); }}>{inside}</button>;
  };

  const syncText = sync.state === 'busy' ? 'Updating…' : sync.state === 'failed' ? 'Not updated' : `Updated ${timeOf(sync.checkedAt)}`;
  const syncButton = (
    <button type="button" onClick={onUpdate} disabled={sync.state === 'busy'} title={`${syncText}. Press to update now.`} aria-label={`${syncText}. Update now`}
      className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-semibold disabled:cursor-default ${sync.state === 'failed' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
      <RefreshCw className={`h-4 w-4 ${sync.state === 'busy' ? 'animate-spin' : ''}`} /><span className="hidden whitespace-nowrap md:inline">{syncText}</span>
    </button>
  );

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 lg:pl-60 print:pl-0">
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="border-b border-slate-200 px-4 py-4">
          <div className="text-base font-extrabold leading-tight tracking-tight text-slate-900">{gayatri ? 'Sri Gayatri School' : 'Kakatiya School'}</div>
          <div className="mt-0.5 text-xs font-medium text-slate-500">{ROLE_NAMES[role]}</div>
        </div>
        <nav aria-label="Pages" className="flex-1 space-y-1 overflow-y-auto p-3">
          {pages.map(renderItem)}
          <div className="px-3 pb-1 pt-4 text-xs font-semibold text-slate-400">More</div>
          {tools.map(renderItem)}
        </nav>
        <div className="border-t border-slate-200 p-3">{renderItem({ key: 'logout', label: 'Log out', icon: LogOut, onClick: onLogout })}</div>
      </aside>

      <header id="app-navbar" className="no-print sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b border-slate-200 bg-white px-3 sm:px-5">
        <div className="min-w-0 flex-1 lg:hidden">
          <div className="truncate text-sm font-extrabold">{gayatri ? 'Sri Gayatri School' : 'Kakatiya School'}</div>
          <div className="truncate text-xs text-slate-500">{ROLE_NAMES[role]}</div>
        </div>
        <div className="hidden flex-1 text-base font-bold lg:block">{[...pages, ...tools].find((item) => item.view === activeView)?.label}</div>
        {asOfDate !== today && activeView !== 'SRI_GAYATRI_FINANCE' && activeView !== 'SCHOOL_ACCOUNTS' && <button type="button" onClick={() => onChangeDate(today)} className="min-h-10 cursor-pointer rounded-lg bg-amber-100 px-3 text-sm font-bold text-amber-900">Back to today</button>}
        {activeView !== 'SRI_GAYATRI_FINANCE' && activeView !== 'SCHOOL_ACCOUNTS' && <label className="relative inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-semibold text-slate-700" title="Show dues as on this date">
          <CalendarDays className="hidden h-4 w-4 text-slate-500 sm:block" /><span className="sr-only">Show dues as on</span>
          <input type="date" value={asOfDate} onChange={(event) => onChangeDate(event.target.value || today)} className="w-[116px] bg-transparent text-sm font-semibold outline-none" />
        </label>}
        {syncButton}
      </header>

      <main className="mx-auto w-full max-w-[1500px] p-3 pb-24 sm:p-5 sm:pb-24 lg:pb-8 print:max-w-none print:p-0">{props.children}</main>

      <nav aria-label="Pages" className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-flow-col auto-cols-fr border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        {phonePages.map((item) => { const Icon = item.icon, active = item.view === activeView; return (
          <button key={item.key} type="button" aria-current={active ? 'page' : undefined} onClick={() => { setShowMore(false); onOpenView(item.view!); }} className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${active ? 'text-emerald-700' : 'text-slate-500'}`}>
            <Icon className="h-5 w-5" />{item.short || item.label}
          </button>); })}
        <button type="button" aria-expanded={showMore} onClick={() => setShowMore((open) => !open)} className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-slate-500"><MoreHorizontal className="h-5 w-5" />More</button>
      </nav>
      {showMore && (
        <div className="no-print fixed inset-0 z-50 flex items-end bg-slate-900/40 lg:hidden" onClick={() => setShowMore(false)}>
          <div role="dialog" aria-label="More" className="max-h-[80vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-8" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between"><h2 className="text-base font-bold">More</h2><button type="button" aria-label="Close" onClick={() => setShowMore(false)} className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500"><X className="h-5 w-5" /></button></div>
            <div className="space-y-1">{phoneMore.map(renderItem)}{renderItem({ key: 'logout', label: 'Log out', icon: LogOut, onClick: onLogout })}</div>
          </div>
        </div>
      )}
    </div>
  );
};
