import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, BookOpen, ChevronDown, CopyCheck, Download, HelpCircle, LogOut, Menu, Receipt, RefreshCw, Settings, Tags, Upload, UserPlus, Users, Wallet, X } from 'lucide-react';
import type { AppView } from '../types';
import { EMBEDDED } from '../services/embed';
import type { AccessRole, SchoolId } from '../services/session';
import { canChangeRecords, canSeeReports } from '../services/session';
import { getKolkataToday } from '../utils/dateUtils';

const ROLE_NAMES: Record<AccessRole, string> = { STAFF: 'Staff', MANAGEMENT: 'Management', MANAGEMENT_EDIT: 'Management', MANAGEMENT_VIEW: 'Management · view only', PRINCIPAL: 'Principal' };
type Item = { key: string; label: string; icon: React.ElementType; view?: AppView; onClick?: () => void; badge?: number; file?: (event: React.ChangeEvent<HTMLInputElement>) => void };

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
    ...(gayatri ? [{ key: 'SCHOOL_ACCOUNTS', view: 'SCHOOL_ACCOUNTS' as AppView, label: 'School expenses', icon: Wallet }] : [
      { key: 'CASH_EXPENSES', view: 'CASH_EXPENSES' as AppView, label: 'Cash expenses', icon: Wallet },
      { key: 'CASH_CLOSING', view: 'CASH_CLOSING' as AppView, label: 'Accounts closing', icon: BookOpen },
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
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuLeft, setMenuLeft] = useState(0);
  const showDate = activeView !== 'SRI_GAYATRI_FINANCE' && activeView !== 'SCHOOL_ACCOUNTS';
  const schoolName = gayatri ? 'Sri Gayatri School' : 'Kakatiya School';

  useEffect(() => {
    if (!showMore) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowMore(false); };
    const onPress = (event: MouseEvent) => { if (!menuRef.current?.contains(event.target as Node)) setShowMore(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPress);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onPress); };
  }, [showMore]);

  const open = (item: Item) => { setShowMore(false); if (item.view) onOpenView(item.view); else item.onClick?.(); };
  const badge = (item: Item) => !!item.badge && <span className="rounded-full bg-slate-100 px-1.5 text-xs font-bold tabular-nums text-slate-700">{item.badge}</span>;

  const renderMenuItem = (item: Item) => {
    const active = !!item.view && item.view === activeView;
    const className = `flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-sm font-bold ${active ? 'bg-emerald-50 text-emerald-700' : 'text-slate-700 hover:bg-slate-100'}`;
    const Icon = item.icon;
    const inside = <><Icon className="h-[18px] w-[18px] shrink-0" /><span className="min-w-0 flex-1">{item.label}</span>{badge(item)}</>;
    if (item.file) return <label key={item.key} className={className}>{inside}<input type="file" accept=".json" className="hidden" onChange={(event) => { item.file!(event); setShowMore(false); }} /></label>;
    return <button key={item.key} type="button" aria-current={active ? 'page' : undefined} className={className} onClick={() => open(item)}>{inside}</button>;
  };

  const syncText = sync.state === 'busy' ? 'Updating…' : sync.state === 'failed' ? 'Not updated' : 'Fees updated';
  const syncNote = sync.state === 'failed' ? 'Press the green button to try again' : sync.checkedAt ? timeOf(sync.checkedAt) : '';
  const dateField = (
    <label className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-slate-50 px-2 text-sm font-bold text-slate-800" title="Show dues as on this date">
      <span className="sr-only">Show dues as on</span>
      <input type="date" value={asOfDate} onChange={(event) => onChangeDate(event.target.value || today)} className="w-[118px] bg-transparent text-sm font-bold outline-none" />
    </label>
  );
  const moreActive = tools.some((item) => item.view === activeView);

  return (
    <div id="app-shell" className="min-h-screen bg-slate-100 text-slate-900">
      {/* Inside Edunidhi the pages are in its header; only Reports still needs its date here. */}
      {EMBEDDED && activeView === 'ANALYTICS' && <div className="no-print mx-auto flex max-w-[1600px] items-center justify-end gap-2 px-3 pt-3 text-sm font-semibold text-slate-600 sm:px-5">
        {asOfDate !== today && <button type="button" onClick={() => onChangeDate(today)} className="h-9 cursor-pointer whitespace-nowrap rounded-lg bg-amber-100 px-2.5 text-sm font-bold text-amber-900">Back to today</button>}
        Dues as on {dateField}
      </div>}
      {!EMBEDDED && <header id="app-navbar" className={`no-print sticky top-0 z-40 border-t-4 border-[#dc0032] bg-white shadow-[0_1px_4px_rgba(24,59,98,0.10)]`}>
        <div ref={menuRef} className="relative mx-auto flex min-h-14 max-w-[1600px] items-center gap-2 px-3 sm:px-5">
          <div className="min-w-0 shrink-0 rounded-[9px] border border-slate-200 bg-slate-50 px-3 py-1 leading-tight">
            <div className="truncate text-sm font-extrabold">{schoolName}</div>
            <div className="truncate text-[11px] font-semibold text-slate-500">{ROLE_NAMES[role]}</div>
          </div>

          <nav aria-label="Pages" className="ml-1 hidden items-center lg:flex">
            {pages.map((item) => { const active = item.view === activeView; return (
              <button key={item.key} type="button" aria-current={active ? 'page' : undefined} onClick={() => open(item)} className={`flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-bold xl:px-3 ${active ? 'bg-emerald-50 text-emerald-700' : 'text-slate-700 hover:bg-slate-100'}`}>{item.label}{badge(item)}</button>); })}
            <button type="button" aria-expanded={showMore} onClick={(event) => { setMenuLeft(event.currentTarget.getBoundingClientRect().left - (menuRef.current?.getBoundingClientRect().left || 0)); setShowMore((value) => !value); }} className={`flex h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-sm font-bold xl:px-3 ${moreActive ? 'bg-emerald-50 text-emerald-700' : 'text-slate-700 hover:bg-slate-100'}`}>More<ChevronDown className="h-4 w-4" /></button>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            {asOfDate !== today && showDate && <button type="button" onClick={() => onChangeDate(today)} className="h-9 cursor-pointer whitespace-nowrap rounded-lg bg-amber-100 px-2.5 text-sm font-bold text-amber-900">Back to today</button>}
            {showDate && <span className="hidden lg:block">{dateField}</span>}
            <div role="status" className={`hidden items-center gap-2 leading-tight ${showDate ? 'xl:flex' : 'lg:flex'}`}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${sync.state === 'failed' ? 'bg-amber-500' : 'bg-emerald-600'} ${sync.state === 'busy' ? 'animate-pulse' : ''}`} />
              <span><span className="block whitespace-nowrap text-[13px] font-bold">{syncText}</span><span className="block whitespace-nowrap text-xs text-slate-500">{syncNote}</span></span>
            </div>
            <button type="button" onClick={onUpdate} disabled={sync.state === 'busy'} title={`${syncText} ${syncNote}. Press to update now.`} aria-label={`${syncText}. Update now`} className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-white disabled:cursor-default ${sync.state === 'failed' ? 'bg-amber-600' : 'bg-emerald-600'}`}><RefreshCw className={`h-[18px] w-[18px] ${sync.state === 'busy' ? 'animate-spin' : ''}`} /></button>
            <button type="button" onClick={onLogout} className="hidden h-9 cursor-pointer whitespace-nowrap rounded-lg border border-rose-200 bg-white px-3 text-sm font-bold text-rose-700 hover:bg-rose-50 lg:block">Log out</button>
            <button type="button" aria-expanded={showMore} onClick={() => setShowMore((value) => !value)} className="flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-sm font-extrabold text-white lg:hidden">{showMore ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}MENU</button>
          </div>

          {showMore && (
            <div role="menu" aria-label="Menu" style={{ '--menu-left': `${menuLeft}px` } as React.CSSProperties} className="absolute inset-x-0 top-full max-h-[80vh] overflow-y-auto border-t border-slate-200 bg-white p-3 shadow-xl lg:inset-x-auto lg:left-[var(--menu-left)] lg:mt-1 lg:w-64 lg:rounded-xl lg:border lg:p-2">
              <div className="mb-2 grid grid-cols-1 gap-0.5 border-b border-slate-200 pb-2 min-[360px]:grid-cols-2 lg:hidden">{pages.map(renderMenuItem)}</div>
              <div className="grid grid-cols-1 gap-0.5 min-[360px]:grid-cols-2 lg:grid-cols-1">{tools.map(renderMenuItem)}</div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 lg:hidden">
                {showDate ? <span className="flex items-center gap-2 text-sm font-semibold text-slate-600">Dues as on {dateField}</span> : <span />}
                <button type="button" onClick={onLogout} className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-rose-200 px-3 text-sm font-bold text-rose-700"><LogOut className="h-4 w-4" />Log out</button>
                <p className="w-full text-xs text-slate-500">{syncText} {syncNote}</p>
              </div>
            </div>
          )}
        </div>
      </header>}

      <main className={`mx-auto w-full max-w-[1600px] pb-10 print:max-w-none print:p-0 ${EMBEDDED ? 'p-0.5' : 'p-3 sm:p-5'}`}>{props.children}</main>
    </div>
  );
};
