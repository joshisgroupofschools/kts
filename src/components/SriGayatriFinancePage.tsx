import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, BookOpen, BriefcaseBusiness, CalendarDays, CheckCircle2, CircleDollarSign, FileUp, HandCoins, Landmark, LayoutDashboard, Plus, RefreshCw, ShieldCheck, Trash2, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react';
import type { GayatriChannel, GayatriFinanceData, GayatriFinanceEntry, GayatriFinanceSummary, GayatriForecast, GayatriInvestor } from '../types/sriGayatriFinance';
import { compareGayatriBooksImport, hashSourceText, parseGayatriAccountsPdf, parseGayatriOpeningWorkbook, parseInvestorExpensesPdf, type GayatriAccountImport, type GayatriImportPayload } from '../utils/sriGayatriImport';
import { formatDateOnly } from '../utils/dateUtils';
import { calculateGayatriFinance, validateGayatriFinanceEntry } from '../utils/sriGayatriFinance';

type Section = 'overview' | 'collections' | 'accounts' | 'school-expenses' | 'investor-expenses' | 'investors' | 'forecast' | 'reconciliation';
type EntryDraftKind = GayatriFinanceEntry['entryType'];

interface Props {
  data: GayatriFinanceData;
  summary: GayatriFinanceSummary;
  loading: boolean;
  connected: boolean;
  error?: string | null;
  onRefresh: () => void;
  onAddEntry: (entry: GayatriFinanceEntry) => Promise<void>;
  onUpdateEntry: (entry: GayatriFinanceEntry) => Promise<void>;
  onCancelEntry: (entryId: string) => Promise<void>;
  onSaveForecast: (forecast: GayatriForecast) => Promise<void>;
  onPayForecast: (forecastId: string, date: string, channel: 'Cash' | 'Online', paidTo: string, remarks: string) => Promise<void>;
  onImport: (payload: GayatriImportPayload, entries: GayatriFinanceEntry[], forecasts: GayatriForecast[]) => Promise<void>;
}

const rupees = (value: number) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const displayDate = (value: string) => value ? formatDateOnly(value) : 'Date not recorded';
const INVESTORS: GayatriInvestor[] = ['Jagadish', 'Rajesh', 'Jaipal'];
const ENTRY_LABELS: Record<EntryDraftKind, string> = {
  MISC_COLLECTION: 'Miscellaneous cash gain / collection',
  BOOKS_COLLECTION: 'Books and dress collection',
  SCHOOL_EXPENSE: 'School expense',
  REFUND: 'Refund',
  INVESTOR_CONTRIBUTION: 'Investor contribution',
  INVESTOR_EXPENSE: 'Investor-funded expense',
  SCHOOL_HANDOVER: 'School handover to investor',
  INVESTOR_TRANSFER: 'Investor-to-investor transfer',
};

function Card({ title, value, sub, tone = 'blue', icon: Icon }: { title: string; value: string; sub?: string; tone?: string; icon: React.ElementType }) {
  const tones: Record<string, string> = {
    blue: 'border-blue-200 bg-blue-50 text-blue-700', green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    red: 'border-rose-200 bg-rose-50 text-rose-700', amber: 'border-amber-200 bg-amber-50 text-amber-800',
    violet: 'border-violet-200 bg-violet-50 text-violet-700', slate: 'border-slate-200 bg-white text-slate-800',
  };
  return <div className={`rounded-2xl border p-4 shadow-sm ${tones[tone] || tones.blue}`}>
    <div className="flex items-start justify-between gap-3"><div className="text-[11px] font-bold uppercase tracking-wide opacity-75">{title}</div><span className="rounded-lg bg-white/80 p-2"><Icon className="h-4 w-4" /></span></div>
    <div className="mt-2 text-2xl font-extrabold tracking-tight">{value}</div>
    {sub && <div className="mt-1 text-xs opacity-75">{sub}</div>}
  </div>;
}

function SectionHeading({ title, detail, action }: { title: string; detail?: string; action?: React.ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-900">{title}</h2>{detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}</div>{action}</div>;
}

function TableShell({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="min-w-full border-collapse text-left text-xs">{children}</table></div>;
}

function th(label: string) {
  return <th key={label} className="whitespace-nowrap border-b border-slate-200 bg-slate-50 px-3 py-2.5 font-bold text-slate-600">{label}</th>;
}

function td(value: React.ReactNode, className = '') {
  return <td className={`border-b border-slate-100 px-3 py-2.5 align-top text-slate-700 ${className}`}>{value}</td>;
}

export function SriGayatriFinancePage({ data, summary, loading, connected, error, onRefresh, onAddEntry, onUpdateEntry, onCancelEntry, onSaveForecast, onPayForecast, onImport }: Props) {
  const [section, setSection] = useState<Section>('overview');
  const [showEntryForm, setShowEntryForm] = useState(false);
  const [editingEntry, setEditingEntry] = useState<GayatriFinanceEntry | null>(null);
  const [showForecastForm, setShowForecastForm] = useState(false);
  const [draftKind, setDraftKind] = useState<EntryDraftKind>('SCHOOL_EXPENSE');
  const [draftDate, setDraftDate] = useState(todayIso());
  const [draftAmount, setDraftAmount] = useState('');
  const [draftCategory, setDraftCategory] = useState('');
  const [draftChannel, setDraftChannel] = useState<GayatriChannel>('Cash');
  const [draftInvestor, setDraftInvestor] = useState<GayatriInvestor>('Rajesh');
  const [draftHolder, setDraftHolder] = useState<GayatriInvestor>('Rajesh');
  const [draftTransferTo, setDraftTransferTo] = useState<GayatriInvestor>('Jagadish');
  const [draftPaidTo, setDraftPaidTo] = useState('');
  const [draftAgainstDate, setDraftAgainstDate] = useState('');
  const [draftRemarks, setDraftRemarks] = useState('');
  const [contributionAlreadyRecorded, setContributionAlreadyRecorded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [channelFilter, setChannelFilter] = useState('ALL');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('ALL');
  const [investorFilter, setInvestorFilter] = useState('ALL');
  const [selectedInvestor, setSelectedInvestor] = useState<GayatriInvestor | null>(null);
  const [expenseSearch, setExpenseSearch] = useState('');
  const [forecastDraft, setForecastDraft] = useState<GayatriForecast>({ id: '', month: todayIso().slice(0, 7), category: '', description: '', amount: 0, status: 'PENDING' });
  const [payingForecast, setPayingForecast] = useState<GayatriForecast | null>(null);
  const [payChannel, setPayChannel] = useState<'Cash' | 'Online'>('Cash');
  const [payDate, setPayDate] = useState(todayIso());
  const [payTo, setPayTo] = useState('');
  const [workbookImport, setWorkbookImport] = useState<GayatriImportPayload | null>(null);
  const [accountsImport, setAccountsImport] = useState<GayatriAccountImport | null>(null);
  const [accountsPdfName, setAccountsPdfName] = useState('');
  const [investorPdfEntries, setInvestorPdfEntries] = useState<GayatriFinanceEntry[]>([]);
  const [investorPdfName, setInvestorPdfName] = useState('');
  const [investorPdfHash, setInvestorPdfHash] = useState('');
  const [workbookWarnings, setWorkbookWarnings] = useState<string[]>([]);
  const [accountsWarnings, setAccountsWarnings] = useState<string[]>([]);
  const [investorWarnings, setInvestorWarnings] = useState<string[]>([]);
  const [importConfirmed, setImportConfirmed] = useState(false);
  const [importing, setImporting] = useState(false);
  const [readingWorkbook, setReadingWorkbook] = useState(false);
  const [readingAccountsPdf, setReadingAccountsPdf] = useState(false);
  const [readingInvestorPdf, setReadingInvestorPdf] = useState(false);

  const visibleEntries = useMemo(() => data.entries.filter((entry) => {
    if (dateFrom && (entry.dateIsSnapshot || !entry.date || entry.date < dateFrom)) return false;
    if (dateTo && (entry.dateIsSnapshot || !entry.date || entry.date > dateTo)) return false;
    if (typeFilter !== 'ALL' && entry.entryType !== typeFilter) return false;
    if (channelFilter !== 'ALL' && entry.channel !== channelFilter) return false;
    return true;
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))), [data.entries, dateFrom, dateTo, typeFilter, channelFilter]);

  const saveEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    setActionError('');
    const investorEntry = ['INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'].includes(draftKind);
    const entry: GayatriFinanceEntry = {
      ...(editingEntry || {}),
      id: editingEntry?.id || `SG-FIN-${crypto.randomUUID()}`,
      date: draftDate,
      entryType: draftKind,
      category: draftCategory.trim(),
      amount: Number(draftAmount),
      channel: draftChannel,
      paidTo: draftPaidTo.trim(),
      investor: investorEntry ? draftInvestor : undefined,
      holder: draftKind === 'INVESTOR_EXPENSE' || draftKind === 'INVESTOR_TRANSFER' ? draftHolder : investorEntry ? draftInvestor : undefined,
      transferTo: draftKind === 'INVESTOR_TRANSFER' ? draftTransferTo : undefined,
      againstDate: draftKind === 'SCHOOL_HANDOVER' ? draftAgainstDate : undefined,
      remarks: draftRemarks.trim(),
      contributionAlreadyRecorded: draftKind === 'INVESTOR_EXPENSE' ? contributionAlreadyRecorded : false,
    };
    const validationError = validateGayatriFinanceEntry(entry);
    if (validationError) { setActionError(validationError); return; }
    setSaving(true);
    try {
      if (editingEntry) await onUpdateEntry(entry);
      else await onAddEntry(entry);
      setShowEntryForm(false);
      setEditingEntry(null);
      setDraftAmount(''); setDraftCategory(''); setDraftRemarks(''); setDraftPaidTo(''); setDraftAgainstDate('');
    } catch (err: any) { setActionError(err?.message || 'Could not save the record.'); }
    finally { setSaving(false); }
  };

  const beginEditEntry = (entry: GayatriFinanceEntry) => {
    if (entry.isCancelled || entry.dateIsSnapshot) return;
    setActionError('');
    setEditingEntry(entry);
    setDraftKind(entry.entryType);
    setDraftDate(entry.date || '');
    setDraftAmount(String(entry.amount));
    setDraftCategory(entry.category);
    setDraftChannel(entry.channel);
    setDraftInvestor(entry.investor || 'Rajesh');
    setDraftHolder(entry.holder || entry.investor || 'Rajesh');
    setDraftTransferTo(entry.transferTo || (entry.investor === 'Jagadish' ? 'Rajesh' : 'Jagadish'));
    setDraftPaidTo(entry.paidTo || '');
    setDraftAgainstDate(entry.againstDate || '');
    setDraftRemarks(entry.remarks);
    setContributionAlreadyRecorded(!!entry.contributionAlreadyRecorded);
    setShowEntryForm(true);
  };

  const entryActions = (entry: GayatriFinanceEntry) => {
    if (entry.isCancelled) return <span className="text-rose-600">Cancelled</span>;
    if (entry.dateIsSnapshot) return <span className="text-slate-400">Opening record</span>;
    return <div className="flex flex-wrap gap-1">
      <button type="button" onClick={() => beginEditEntry(entry)} className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50">Edit</button>
      <button type="button" disabled={saving} onClick={() => void onCancelEntry(entry.id).catch((err) => setActionError(err?.message || 'Could not cancel the record.'))} className="rounded-lg border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Cancel</button>
    </div>;
  };

  const saveForecast = async (event: React.FormEvent) => {
    event.preventDefault(); setActionError('');
    if (!forecastDraft.month || !forecastDraft.category.trim() || !forecastDraft.description.trim() || forecastDraft.amount <= 0) {
      setActionError('Fill in month, category, description, and a positive amount.'); return;
    }
    setSaving(true);
    try { await onSaveForecast({ ...forecastDraft, id: forecastDraft.id || `SG-FC-${crypto.randomUUID()}`, status: forecastDraft.status || 'PENDING' }); setShowForecastForm(false); }
    catch (err: any) { setActionError(err?.message || 'Could not save the forecast.'); }
    finally { setSaving(false); }
  };

  const cancelForecast = async (forecast: GayatriForecast) => {
    setActionError(''); setSaving(true);
    try { await onSaveForecast({ ...forecast, status: 'CANCELLED' }); }
    catch (err: any) { setActionError(err?.message || 'Could not cancel the forecast.'); }
    finally { setSaving(false); }
  };

  const handleWorkbookUpload = async (file?: File) => {
    if (!file) return;
    setActionError(''); setWorkbookWarnings([]); setImportConfirmed(false); setWorkbookImport(null); setReadingWorkbook(true);
    try {
      const result = await parseGayatriOpeningWorkbook(file);
      setWorkbookImport(result); setWorkbookWarnings(result.warnings);
    } catch (err: any) { setActionError(err?.message || 'Could not read the workbook.'); }
    finally { setReadingWorkbook(false); }
  };

  const handleAccountsPdfUpload = async (file?: File) => {
    if (!file) return;
    setActionError(''); setAccountsWarnings([]); setImportConfirmed(false); setAccountsImport(null); setAccountsPdfName(file.name); setReadingAccountsPdf(true);
    try {
      const result = await parseGayatriAccountsPdf(file);
      setAccountsImport(result); setAccountsWarnings(result.warnings);
    } catch (err: any) { setActionError(err?.message || 'Could not read the Accounts PDF.'); }
    finally { setReadingAccountsPdf(false); }
  };

  const handleInvestorPdfUpload = async (file?: File) => {
    if (!file) return;
    setActionError(''); setImportConfirmed(false); setInvestorPdfEntries([]); setInvestorPdfName(file.name); setInvestorPdfHash(''); setInvestorWarnings([]); setReadingInvestorPdf(true);
    try {
      const result = await parseInvestorExpensesPdf(file);
      setInvestorPdfEntries(result.entries); setInvestorPdfHash(result.sourceHash); setInvestorWarnings(result.warnings);
    } catch (err: any) { setActionError(err?.message || 'Could not read the investor expense PDF.'); }
    finally { setReadingInvestorPdf(false); }
  };

  const preparedEntries = [...(workbookImport?.entries || []), ...(accountsImport?.entries || []), ...investorPdfEntries];
  const booksImportReport = workbookImport ? compareGayatriBooksImport(workbookImport.booksCollections, data.booksCollections) : null;
  const booksNotAlreadySaved = workbookImport?.booksCollections.filter((row) => !data.booksCollections.some((saved) => String(saved.receiptReference || '').trim().toLowerCase() === String(row.receiptReference || '').trim().toLowerCase())) || [];
  const openingBookReceipts = new Set((workbookImport?.booksCollections || []).map((row) => String(row.receiptReference || '').trim().toLowerCase()));
  const previewBooks = [
    ...data.booksCollections.filter((row) => openingBookReceipts.has(String(row.receiptReference || '').trim().toLowerCase()) || (!!row.date && row.date > (workbookImport?.openingAsOf || '2026-12-08'))),
    ...booksNotAlreadySaved,
  ];
  const preparedData = workbookImport && accountsImport && investorPdfName && investorPdfHash ? { openingAsOf: workbookImport.openingAsOf, studentOpening: workbookImport.studentOpening, feeTransactions: [], booksCollections: previewBooks, entries: preparedEntries, forecasts: accountsImport.forecasts } : null;
  const previewSummary = preparedData ? calculatePreview(preparedData) : null;
  const sourceWarnings = [
    ...workbookWarnings,
    ...accountsWarnings,
    ...investorWarnings,
    ...(booksImportReport?.amountConflicts.length ? [`${booksImportReport.amountConflicts.length} existing books receipt number(s) have different amounts from the workbook. They will not be overwritten; check the receipt rows before importing.`] : []),
    ...(booksImportReport?.duplicateExistingReceipts ? [`${booksImportReport.duplicateExistingReceipts} workbook books receipt(s) match multiple existing rows. Review the existing books ledger before importing.`] : []),
    ...(booksImportReport?.exactMatches ? [`${booksImportReport.exactMatches} books receipts already exist with the same cash/online split. Import will skip them to prevent duplicates.`] : []),
    ...(booksImportReport?.newReceipts ? [`${booksImportReport.newReceipts} workbook books receipts are not currently in the ledger and will be added if the import is approved.`] : []),
    ...(booksImportReport?.unmatchedExistingCount ? [`${booksImportReport.unmatchedExistingCount} existing books receipts totaling ${rupees(booksImportReport.unmatchedExistingAmount)} are not listed in the 08-Dec workbook and have no date. They will be preserved, marked for date verification, and excluded from the opening balance until verified.`] : []),
    ...(accountsImport && previewSummary && accountsImport.statedExpectedCollections && accountsImport.statedExpectedCollections !== previewSummary.expectedGrossCollections
      ? [`Accounts PDF expected collections are ${rupees(accountsImport.statedExpectedCollections)}; the student and books rows calculate to ${rupees(previewSummary.expectedGrossCollections)}. The dashboard uses the underlying workbook rows.`]
      : []),
    ...(accountsImport && previewSummary && accountsImport.statedTotalInvestment && accountsImport.statedTotalInvestment !== previewSummary.projectedProjectExpenditure
      ? [`Accounts PDF headline total is ${rupees(accountsImport.statedTotalInvestment)}; actual school and investor expenses plus pending acquisition and monthly forecasts calculate to ${rupees(previewSummary.projectedProjectExpenditure)}. The dashboard uses the itemized records.`]
      : []),
    ...(accountsImport && previewSummary ? Object.entries(accountsImport.investorCollectionsTaken).flatMap(([name, amount]) => {
      const calculated = previewSummary.investors.find((investor) => investor.name === name)?.collectionsTaken || 0;
      const stated = Number(amount || 0);
      return calculated !== stated ? [`${name} handovers calculate to ${rupees(calculated)}; the Accounts PDF summary says ${rupees(stated)}.`] : [];
    }) : []),
  ];
  const commitHistoricalImport = async () => {
    if (!workbookImport || !accountsImport || !accountsPdfName || !investorPdfName || !investorPdfHash || !importConfirmed) return;
    setImporting(true); setActionError('');
    try {
      const sourceHash = await hashSourceText(`${workbookImport.sourceHash}:${accountsImport.sourceHash}:${investorPdfHash}`);
      const payload = { ...workbookImport, booksCollections: booksNotAlreadySaved, sourceName: `${workbookImport.sourceName} + ${accountsPdfName} + ${investorPdfName}`, sourceHash };
      await onImport(payload, preparedEntries, accountsImport.forecasts);
      setWorkbookImport(null); setAccountsImport(null); setAccountsPdfName(''); setInvestorPdfEntries([]); setInvestorPdfName(''); setInvestorPdfHash(''); setWorkbookWarnings([]); setAccountsWarnings([]); setInvestorWarnings([]); setImportConfirmed(false);
    } catch (err: any) { setActionError(err?.message || 'Historical import did not complete.'); }
    finally { setImporting(false); }
  };

  const allEntries = data.entries.filter((entry) => !entry.isCancelled);
  const expenseCategories = [...new Set(data.entries.filter((entry) => ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType)).map((entry) => entry.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const schoolExpenseEntries = visibleEntries.filter((entry) => (entry.entryType === 'SCHOOL_EXPENSE' || entry.entryType === 'REFUND') && (expenseCategoryFilter === 'ALL' || entry.category === expenseCategoryFilter) && (!expenseSearch.trim() || `${entry.remarks} ${entry.category} ${entry.paidTo}`.toLowerCase().includes(expenseSearch.trim().toLowerCase())));
  const investorExpenseRows = visibleEntries.filter((entry) => entry.entryType === 'INVESTOR_EXPENSE' && (investorFilter === 'ALL' || entry.investor === investorFilter || entry.holder === investorFilter));
  const investorEntries = visibleEntries.filter((entry) => ['INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'].includes(entry.entryType) && (investorFilter === 'ALL' || [entry.investor, entry.holder, entry.transferTo].includes(investorFilter as GayatriInvestor)));
  const handoverNames = new Map<GayatriInvestor, string>([['Jagadish', 'Mr. Joshi'], ['Rajesh', 'Mr. Rajesh'], ['Jaipal', 'Mr. Jaipal']]);

  const tabs: Array<{ id: Section; label: string; icon: React.ElementType }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard }, { id: 'collections', label: 'School Collections', icon: BookOpen },
    { id: 'accounts', label: 'Cash & Online', icon: Wallet }, { id: 'school-expenses', label: 'School Expenses', icon: TrendingDown },
    { id: 'investor-expenses', label: 'Investor Expenses', icon: HandCoins }, { id: 'investors', label: 'Investor Accounts', icon: BriefcaseBusiness },
    { id: 'forecast', label: 'Forecast', icon: CalendarDays }, { id: 'reconciliation', label: 'Reconciliation', icon: ShieldCheck },
  ];

  return <div className="min-h-screen w-full min-w-0 bg-slate-100 p-3 text-slate-900 sm:p-5 lg:p-7">
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-5">
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-600 p-3 text-white"><Landmark className="h-5 w-5" /></div>
            <div><div className="text-[11px] font-bold uppercase tracking-[.15em] text-emerald-700">Sri Gayatri School</div><h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Finance &amp; Accounts</h1><p className="mt-1 text-xs text-slate-500">Opening accounts: 08 Dec 2026 · Data remains in separate SG_ spreadsheet tabs</p></div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${connected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{connected ? 'Sheets connected' : 'Not connected'}</span>
            <button type="button" onClick={onRefresh} disabled={loading} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
            <button type="button" onClick={() => { setDraftKind('SCHOOL_EXPENSE'); setShowEntryForm(true); }} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"><Plus className="h-4 w-4" />Add record</button>
          </div>
        </div>
        {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</div>}
        {!data.studentOpening.length && <div role="alert" className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 p-3 sm:flex-row sm:items-center"><div className="flex gap-2 text-xs text-rose-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span><b>Opening records have not been imported yet.</b> Totals on this page are incomplete and must not be used as the school’s balances. Open the import preview to reconcile the approved 08-Dec records. Nothing is written until an authorised person confirms the import.</span></div><button type="button" onClick={() => setSection('reconciliation')} className="shrink-0 rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-bold text-rose-900">Open reconciliation</button></div>}
      </header>

      <nav className="flex w-full min-w-0 max-w-full gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => setSection(id)} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold transition ${section === id ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}><Icon className="h-4 w-4" />{label}</button>)}
      </nav>

      {!data.studentOpening.length && section !== 'reconciliation' && <section className="rounded-2xl border border-rose-200 bg-white p-6 shadow-sm"><h2 className="text-lg font-bold text-rose-800">Opening balances are not loaded</h2><p className="mt-2 max-w-2xl text-sm text-slate-600">To avoid showing incomplete totals, financial summaries and ledgers are hidden until the approved 08-Dec-2026 opening records are imported. Open Reconciliation to preview the files. The import will not run until an authorised user confirms it.</p><button type="button" onClick={() => setSection('reconciliation')} className="mt-4 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white">Open Reconciliation and import preview</button></section>}

      {data.studentOpening.length > 0 && section === 'overview' && <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Card title="Total collections received" value={rupees(summary.totalCollectionsReceived)} sub="Fees + books/dress + other collections" icon={ArrowDownLeft} tone="green" />
          <Card title="Active school fees pending" value={rupees(summary.activeFeesPending)} sub="Books and dress have no dues" icon={CalendarDays} tone="amber" />
          <Card title="Cash in school now" value={rupees(summary.cashInSchool)} sub={`08-Dec opening: ${rupees(summary.openingCashInSchool)} · later movement included`} icon={Wallet} tone="blue" />
          <Card title="Online in school now" value={rupees(summary.onlineInSchool)} sub={`08-Dec opening: ${rupees(summary.openingOnlineInSchool)} · later movement included`} icon={CircleDollarSign} tone="violet" />
          <Card title="Actual expenditure" value={rupees(summary.totalActualExpenses)} sub={`School ${rupees(summary.totalActualExpenses - summary.investorFundedExpenses)} · investor ${rupees(summary.investorFundedExpenses)}`} icon={TrendingDown} tone="red" />
          <Card title="Projected expenditure" value={rupees(summary.projectedProjectExpenditure)} sub={`Pending forecasts: ${rupees(summary.pendingForecasts)}`} icon={TrendingUp} tone="slate" />
          <Card title="Net investment already made" value={rupees(summary.netInvestmentMade)} sub={`Gross less collections taken: ${rupees(summary.grossInvestorInvestment)} − ${rupees(summary.schoolCollectionsTaken)}`} icon={HandCoins} tone="blue" />
          <Card title="Remaining investment" value={rupees(summary.remainingInvestment)} sub="Calculated from transactions and forecasts" icon={BriefcaseBusiness} tone="violet" />
        </div>
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><SectionHeading title="School collection summary" detail="Fees, cancellations, books and other collections are kept separate." />
            <div className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
              <SummaryLine label="Active committed fees" value={summary.activeCommittedFees} />
              <SummaryLine label="Fees collected (including cancelled students)" value={summary.feesCollected} />
              <SummaryLine label="Cancelled students' collections" value={summary.cancelledStudentCollections} />
              <SummaryLine label="Active student fees collected" value={summary.activeFeesCollected} />
              <SummaryLine label="Active fees still pending" value={summary.activeFeesPending} bold />
              <SummaryLine label="Books and dress collected" value={summary.booksAndDress} />
              <SummaryLine label="Miscellaneous collections" value={summary.miscellaneousCollections} />
              <SummaryLine label="Expected gross collections" value={summary.expectedGrossCollections} bold />
            </div>
        </section>
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><SectionHeading title="Investor summary" detail="25:25:50 split · collection handovers reduce net investment. All investor totals are shown in the last row." />
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full table-fixed border-collapse text-[10px] leading-tight sm:text-[11px]">
              <colgroup><col style={{ width: '14%' }} /><col style={{ width: '7%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /><col style={{ width: '13%' }} /><col style={{ width: '13%' }} /><col style={{ width: '13%' }} /><col style={{ width: '12%' }} /></colgroup>
              <thead><tr>{['Investor','Share','Must invest','Gross invested','Collections taken','Net invested','Yet to invest','Monthly average'].map((label) => <th key={label} scope="col" className="border-b border-slate-200 bg-slate-50 px-1.5 py-2.5 text-right font-bold text-slate-600 first:text-left sm:px-2">{label}</th>)}</tr></thead>
              <tbody>{summary.investors.map((row) => <tr key={row.name}>
                <td className="whitespace-nowrap border-b border-slate-100 px-1.5 py-2.5 font-bold text-slate-800 sm:px-2">{row.name}</td>
                <td className="whitespace-nowrap border-b border-slate-100 px-1.5 py-2.5 text-right text-slate-700 sm:px-2">{row.share * 100}%</td>
                {[row.requiredInvestment,row.grossInvested,row.collectionsTaken,row.netInvested,row.remainingInvestment,row.monthlyAverage].map((amount, index) => <td key={`${row.name}-${index}`} className={`whitespace-nowrap border-b border-slate-100 px-1.5 py-2.5 text-right text-slate-700 sm:px-2 ${index === 3 || index === 4 ? 'font-bold text-emerald-700' : ''}`}>{rupees(amount)}</td>)}
              </tr>)}</tbody>
              <tfoot><tr className="bg-emerald-50 font-extrabold text-slate-900">
                <td className="whitespace-nowrap px-1.5 py-2.5 sm:px-2">Total</td><td className="whitespace-nowrap px-1.5 py-2.5 text-right sm:px-2">100%</td>
                {[summary.netInvestmentRequired,summary.grossInvestorInvestment,summary.schoolCollectionsTaken,summary.netInvestmentMade,summary.remainingInvestment,summary.investors.reduce((sum, row) => sum + row.monthlyAverage, 0)].map((amount, index) => <td key={`total-${index}`} className="whitespace-nowrap px-1.5 py-2.5 text-right sm:px-2">{rupees(amount)}</td>)}
              </tr></tfoot>
            </table>
          </div>
          <p className="mt-3 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">Named handovers: Mr. Joshi → Jagadish · Mr. Rajesh → Rajesh · Mr. Jaipal → Jaipal.</p>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><SectionHeading title="Quick account movement" />
          <div className="grid gap-3 md:grid-cols-2"><div className="rounded-xl bg-blue-50 p-3"><div className="mb-2 font-bold text-blue-900">Cash</div><SummaryLine label="Received" value={summary.cashCollected} /><SummaryLine label="School expenses" value={-summary.cashExpenses} /><SummaryLine label="Handed to investors" value={-summary.cashHandovers} /><SummaryLine label="Cash in school" value={summary.cashInSchool} bold /></div><div className="rounded-xl bg-violet-50 p-3"><div className="mb-2 font-bold text-violet-900">Online</div><SummaryLine label="Received" value={summary.onlineCollected} /><SummaryLine label="School expenses" value={-summary.onlineExpenses} /><SummaryLine label="Handed to investors" value={-summary.onlineHandovers} /><SummaryLine label="Online in school" value={summary.onlineInSchool} bold /></div></div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><SectionHeading title="Complete project financial summary" detail="Calculated from the transaction ledgers and projected expenses." />
          <div className="grid gap-4 lg:grid-cols-2"><div><SummaryLine label="Investor-funded expenditure incurred" value={summary.investorFundedExpenses} /><SummaryLine label="School-funded expenditure incurred" value={summary.totalActualExpenses - summary.investorFundedExpenses} /><SummaryLine label="Total expenditure incurred" value={summary.totalActualExpenses} bold /><SummaryLine label="Pending acquisition and future running costs" value={summary.pendingForecasts} /><SummaryLine label="Total projected project expenditure" value={summary.projectedProjectExpenditure} bold /></div><div><SummaryLine label="Expected gross school collections" value={summary.expectedGrossCollections} /><SummaryLine label="Net investment required" value={summary.netInvestmentRequired} bold /><SummaryLine label="Net investment already made" value={summary.netInvestmentMade} /><SummaryLine label="Remaining investment required" value={summary.remainingInvestment} bold /><SummaryLine label="Monthly average (Dec to May)" value={summary.investors.reduce((sum, row) => sum + row.monthlyAverage, 0)} bold /></div></div>
        </section>
      </div>}

      {data.studentOpening.length > 0 && section === 'accounts' && <div className="space-y-4">
        <SectionHeading title="Cash and online accounts" detail="Collections, expenses and handovers are calculated separately. Investor handovers are not school expenses." />
        <div className="grid gap-3 sm:grid-cols-2"><Card title="Cash collected" value={rupees(summary.cashCollected)} icon={ArrowDownLeft} tone="green" /><Card title="Cash remaining now" value={rupees(summary.cashInSchool)} sub={`08-Dec opening: ${rupees(summary.openingCashInSchool)}`} icon={Wallet} tone="blue" /><Card title="Online collected" value={rupees(summary.onlineCollected)} icon={ArrowDownLeft} tone="green" /><Card title="Online remaining now" value={rupees(summary.onlineInSchool)} sub={`08-Dec opening: ${rupees(summary.openingOnlineInSchool)}`} icon={CircleDollarSign} tone="violet" /></div>
        <div className="grid gap-4 lg:grid-cols-2"><section className="rounded-2xl border border-slate-200 bg-white p-4"><SectionHeading title="Cash movement" /><SummaryLine label="Fees + books + other cash received" value={summary.cashCollected} /><SummaryLine label="School cash expenses and refunds" value={-summary.cashExpenses} /><SummaryLine label="Given to Mr. Joshi" value={-data.entries.filter((e) => !e.isCancelled && e.entryType === 'SCHOOL_HANDOVER' && e.channel === 'Cash' && e.investor === 'Jagadish').reduce((s,e)=>s+e.amount,0)} /><SummaryLine label="Given to Mr. Rajesh" value={-data.entries.filter((e) => !e.isCancelled && e.entryType === 'SCHOOL_HANDOVER' && e.channel === 'Cash' && e.investor === 'Rajesh').reduce((s,e)=>s+e.amount,0)} /><SummaryLine label="Total cash handovers" value={-summary.cashHandovers} /><SummaryLine label="Cash in school" value={summary.cashInSchool} bold /></section><section className="rounded-2xl border border-slate-200 bg-white p-4"><SectionHeading title="Online movement" /><SummaryLine label="Fees + books + other online received" value={summary.onlineCollected} /><SummaryLine label="Online expenses" value={-summary.onlineExpenses} /><SummaryLine label="Given to Mr. Rajesh" value={-data.entries.filter((e) => !e.isCancelled && e.entryType === 'SCHOOL_HANDOVER' && ['Online','UPI'].includes(e.channel) && e.investor === 'Rajesh').reduce((s,e)=>s+e.amount,0)} /><SummaryLine label="Given to Mr. Jaipal" value={-data.entries.filter((e) => !e.isCancelled && e.entryType === 'SCHOOL_HANDOVER' && ['Online','UPI'].includes(e.channel) && e.investor === 'Jaipal').reduce((s,e)=>s+e.amount,0)} /><SummaryLine label="Total online handovers" value={-summary.onlineHandovers} /><SummaryLine label="Online balance" value={summary.onlineInSchool} bold /></section></div>
        <SectionHeading title="Cash and online transaction history" detail="Filter and view expenses, refunds, other collections and investor handovers." />
        <TableShell><thead><tr>{['Date','Type','Category','Mode','Paid to / recipient','Amount','Remarks'].map(th)}</tr></thead><tbody>{visibleEntries.filter((e) => ['SCHOOL_EXPENSE','REFUND','SCHOOL_HANDOVER','MISC_COLLECTION'].includes(e.entryType)).map((entry) => <tr key={entry.id}>{td(displayDate(entry.date))}{td(ENTRY_LABELS[entry.entryType])}{td(entry.category)}{td(entry.channel)}{td(entry.paidTo || handoverNames.get(entry.investor as GayatriInvestor) || '—')}{td(rupees(entry.amount),'font-bold')}{td(entry.remarks)}</tr>)}</tbody></TableShell>
      </div>}

      {data.studentOpening.length > 0 && section === 'collections' && <div className="space-y-4">
        <SectionHeading title="School collections" detail="Books and dress stay separate from student fee balances and receipts." action={<button type="button" onClick={() => { setDraftKind('MISC_COLLECTION'); setShowEntryForm(true); }} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add collection</button>} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Card title="School fees committed" value={rupees(summary.activeCommittedFees)} icon={BookOpen} /><Card title="Fees received" value={rupees(summary.feesCollected)} sub={`Includes cancelled fees ${rupees(summary.cancelledStudentCollections)}`} icon={ArrowDownLeft} tone="green" /><Card title="Active fee dues" value={rupees(summary.activeFeesPending)} sub="Recoverable by May 2027" icon={CalendarDays} tone="amber" /><Card title="Books & dress" value={rupees(summary.booksAndDress)} sub="No balance due; separate income" icon={BookOpen} tone="violet" /></div>
        <div className="grid gap-4 lg:grid-cols-2"><section className="rounded-2xl border border-slate-200 bg-white p-4"><h3 className="mb-3 font-bold">Cash and online split</h3><SummaryLine label="Cash received" value={summary.cashCollected} /><SummaryLine label="Online received" value={summary.onlineCollected} /><SummaryLine label="Total received" value={summary.totalCollectionsReceived} bold /></section><section className="rounded-2xl border border-slate-200 bg-white p-4"><h3 className="mb-3 font-bold">Collection categories</h3><SummaryLine label="Student fees, including cancelled admissions" value={summary.feesCollected} /><SummaryLine label="Books and dress" value={summary.booksAndDress} /><SummaryLine label="Miscellaneous collections / gains" value={summary.miscellaneousCollections} /><SummaryLine label="Expected gross collections" value={summary.expectedGrossCollections} bold /></section></div>
        <TableShell><thead><tr>{['Date','Receipt / Source','Cash','Online','Total','Remarks','Action'].map(th)}</tr></thead><tbody>{data.booksCollections.map((row) => <tr key={row.id} className={row.needsVerification ? 'bg-amber-50/70 text-amber-900' : ''}>{td(displayDate(row.date || ''))}{td(row.receiptReference || row.sourceRef || 'Opening source')}{td(rupees(row.cashPaid))}{td(rupees(row.onlinePaid))}{td(rupees(row.cashPaid + row.onlinePaid),'font-bold')}{td(row.remarks || '—')}{td(row.needsVerification ? 'Needs date verification' : 'Opening record')}</tr>)}{data.entries.filter((row) => row.entryType === 'BOOKS_COLLECTION' || row.entryType === 'MISC_COLLECTION').map((row) => <tr key={row.id} className={row.isCancelled ? 'bg-rose-50/70 text-rose-700' : ''}>{td(displayDate(row.date))}{td(row.category)}{td(row.channel === 'Cash' ? rupees(row.amount) : '—')}{td(row.channel === 'Online' ? rupees(row.amount) : '—')}{td(rupees(row.amount),'font-bold')}{td(row.remarks)}{td(entryActions(row))}</tr>)}</tbody></TableShell>
      </div>}

      {data.studentOpening.length > 0 && section === 'school-expenses' && <div className="space-y-4">
        <SectionHeading title="School expense ledger" detail="Refunds are expenses. Investor handovers are shown separately and are not included in these totals." action={<button type="button" onClick={() => { setDraftKind('SCHOOL_EXPENSE'); setShowEntryForm(true); }} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add expense</button>} />
        <div className="grid gap-3 sm:grid-cols-3"><Card title="Actual school expenses" value={rupees(summary.totalActualExpenses - summary.investorFundedExpenses)} icon={TrendingDown} tone="red" /><Card title="Refunds" value={rupees(allEntries.filter((e) => e.entryType === 'REFUND').reduce((sum, e) => sum + e.amount, 0))} sub="Already in expenses; never subtract twice" icon={ArrowUpRight} tone="amber" /><Card title="Investor handovers" value={rupees(summary.schoolCollectionsTaken)} sub="Transfers, not project expenses" icon={HandCoins} tone="violet" /></div>
        <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-white p-3">
          <label className="text-[11px] font-semibold text-slate-500">Search<input value={expenseSearch} onChange={(e) => setExpenseSearch(e.target.value)} placeholder="Particular, payee or remark" className="mt-1 block h-9 w-56 rounded-lg border border-slate-200 px-2 text-xs" /></label>
          <DateFilter label="From" value={dateFrom} onChange={setDateFrom} /><DateFilter label="To" value={dateTo} onChange={setDateTo} />
          <label className="text-[11px] font-semibold text-slate-500">Type<select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="mt-1 block h-9 rounded-lg border border-slate-200 px-2 text-xs"><option value="ALL">All entries</option><option value="SCHOOL_EXPENSE">Expenses</option><option value="REFUND">Refunds</option><option value="SCHOOL_HANDOVER">Handovers</option><option value="MISC_COLLECTION">Other collections</option></select></label>
          <label className="text-[11px] font-semibold text-slate-500">Payment mode<select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} className="mt-1 block h-9 rounded-lg border border-slate-200 px-2 text-xs"><option value="ALL">All modes</option><option>Cash</option><option>Online</option><option>Unknown</option></select></label>
          <label className="text-[11px] font-semibold text-slate-500">Category<select value={expenseCategoryFilter} onChange={(e) => setExpenseCategoryFilter(e.target.value)} className="mt-1 block h-9 rounded-lg border border-slate-200 px-2 text-xs"><option value="ALL">All categories</option>{expenseCategories.map((category) => <option key={category}>{category}</option>)}</select></label>
          <button type="button" onClick={() => { setDateFrom(''); setDateTo(''); setTypeFilter('ALL'); setChannelFilter('ALL'); setExpenseCategoryFilter('ALL'); setExpenseSearch(''); }} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-600">Clear filters</button>
        </div>
        <TableShell><thead><tr>{['Date','Particulars','Category','Paid to','Mode','Amount','Status','Action'].map(th)}</tr></thead><tbody>{schoolExpenseEntries.map((entry) => <tr key={entry.id} className={entry.isCancelled ? 'bg-rose-50/70 text-rose-700' : ''}>{td(entry.dateIsSnapshot ? `Opening · ${displayDate(entry.date)}` : displayDate(entry.date))}{td(entry.remarks)}{td(entry.category)}{td(entry.paidTo || '—')}{td(entry.channel)}{td(rupees(entry.amount),'font-bold')}{td(entry.isCancelled ? 'Cancelled' : entry.needsVerification ? 'Check mode' : 'Active')}{td(entryActions(entry))}</tr>)}</tbody></TableShell>
      </div>}

      {data.studentOpening.length > 0 && section === 'investor-expenses' && <div className="space-y-4">
        <SectionHeading title="Investor expense ledger" detail="Expenses are attributed from funding records. Historical shared pools show their source split above; transfers are not counted as new expenses." action={<button type="button" onClick={() => { setDraftKind('INVESTOR_EXPENSE'); setShowEntryForm(true); }} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add investor expense</button>} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm"><div className="text-xs font-bold text-emerald-800">Total investor-funded expenses</div><div className="mt-1 text-xl font-extrabold text-emerald-900">{rupees(summary.investorFundedExpenses)}</div><div className="text-[11px] text-emerald-800">All active itemized expense records</div></div>{summary.investors.map((row) => <button key={row.name} type="button" onClick={() => setInvestorFilter(row.name)} className={`rounded-2xl border p-4 text-left shadow-sm ${investorFilter === row.name ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200 bg-white'}`}><div className="text-xs font-bold text-slate-500">{row.name} · {row.share * 100}%</div><div className="mt-1 text-xl font-extrabold">{rupees(summary.investorExpenseAttribution[row.name])}</div><div className="text-[11px] text-slate-500">Expenses by original funding source</div></button>)}</div>
        {summary.investorExpensePools.length > 0 && <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs leading-relaxed text-blue-950"><div className="font-bold">Historical shared expense pool attribution</div>{summary.investorExpensePools.map((pool) => <p key={pool.holder} className="mt-1">{rupees(pool.amount)} across {pool.entryCount} itemized expenses were paid by {pool.holder}. The source file does not link each funder to an individual item, so the individual rows remain marked as a shared pool. The recorded transfers attribute this pool as: {INVESTORS.map((investor) => `${investor} ${rupees(pool.allocations[investor])}`).join(" | ")}.</p>)}</div>}
        {summary.unattributedInvestorExpenses > 0 && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">Funding source still unassigned: {rupees(summary.unattributedInvestorExpenses)}. Reconciliation is flagged until the source is identified.</div>}
        <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-white p-3"><DateFilter label="From" value={dateFrom} onChange={setDateFrom} /><DateFilter label="To" value={dateTo} onChange={setDateTo} /><select aria-label="Investor expense account" value={investorFilter} onChange={(e)=>setInvestorFilter(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="ALL">All investors</option>{INVESTORS.map((i)=><option key={i}>{i}</option>)}</select><select aria-label="Investor expense mode" value={channelFilter} onChange={(e)=>setChannelFilter(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="ALL">All modes</option><option>Cash</option><option>Online</option><option>Unknown</option></select><button type="button" onClick={()=>{setDateFrom('');setDateTo('');setInvestorFilter('ALL');setChannelFilter('ALL');}} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold">Clear filters</button></div>
        <TableShell><thead><tr>{['Date','Original investor','Paid / handled by','Category','Mode','Amount','Source','Remarks','Action'].map(th)}</tr></thead><tbody>{investorExpenseRows.map((entry)=><tr key={entry.id}>{td(entry.dateIsSnapshot ? `Opening · ${displayDate(entry.date)}` : displayDate(entry.date))}{td(entry.investor || (summary.investorExpensePools.some((pool) => pool.holder === entry.holder) ? 'Shared pool - see attribution above' : 'Unassigned'))}{td(entry.holder || 'Not stated')}{td(entry.category)}{td(entry.channel)}{td(rupees(entry.amount),'font-bold')}{td(entry.sourceRef || 'Manual entry')}{td(entry.remarks)}{td(entryActions(entry))}</tr>)}</tbody></TableShell>
      </div>}

      {data.studentOpening.length > 0 && section === 'investors' && <div className="space-y-4">
        <SectionHeading title="Investor accounts" detail="Transfers change who holds the money; they do not create a second investment or expense." action={<button type="button" onClick={() => { setDraftKind('SCHOOL_HANDOVER'); setShowEntryForm(true); }} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add handover</button>} />
        <TableShell><thead><tr>{['Investor','Share','Gross invested','School collections taken','Net invested','Required share','Yet to invest','Monthly average','Unspent funds'].map(th)}</tr></thead><tbody>{summary.investors.map((row) => <tr key={row.name}>{td(<button type="button" onClick={() => { setSelectedInvestor(row.name); setInvestorFilter(row.name); }} className="font-bold text-blue-700 underline decoration-dotted">{row.name} · View account</button>)}{td(`${row.share * 100}%`)}{td(rupees(row.grossInvested))}{td(rupees(row.collectionsTaken))}{td(rupees(row.netInvested),'font-bold text-emerald-700')}{td(rupees(row.requiredInvestment))}{td(rupees(row.remainingInvestment),'font-bold')}{td(rupees(row.monthlyAverage))}{td(rupees(row.unspentFunds))}</tr>)}</tbody><tfoot><tr className="bg-slate-50">{td('Total','font-bold')}{td('100%','font-bold')}{td(rupees(summary.grossInvestorInvestment),'font-bold')}{td(rupees(summary.schoolCollectionsTaken),'font-bold')}{td(rupees(summary.netInvestmentMade),'font-bold')}{td(rupees(summary.netInvestmentRequired),'font-bold')}{td(rupees(summary.remainingInvestment),'font-bold')}{td(rupees(summary.investors.reduce((sum, row) => sum + row.monthlyAverage, 0)),'font-bold')}{td(rupees(summary.unspentInvestorFunds),'font-bold')}</tr></tfoot></TableShell>
        {selectedInvestor && <section className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4"><SectionHeading title={`${selectedInvestor} individual account`} detail="Personal contribution, school collections taken, direct expenses and transfers." action={<button type="button" onClick={() => setSelectedInvestor(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold">Close details</button>} />{(() => { const row = summary.investors.find((item) => item.name === selectedInvestor)!; return <div className="grid gap-2 sm:grid-cols-3"><PreviewValue label="Gross invested" value={rupees(row.grossInvested)} /><PreviewValue label="School collections taken" value={rupees(row.collectionsTaken)} /><PreviewValue label="Net investment" value={rupees(row.netInvested)} /><PreviewValue label="Required share" value={rupees(row.requiredInvestment)} /><PreviewValue label="Yet to invest" value={rupees(row.remainingInvestment)} /><PreviewValue label="Unspent funds held" value={rupees(row.unspentFunds)} /></div>; })()}<div className="mt-3"><TableShell><thead><tr>{['Date','Transaction','Mode','Amount','Remarks'].map(th)}</tr></thead><tbody>{visibleEntries.filter((entry) => entry.investor === selectedInvestor || entry.holder === selectedInvestor || entry.transferTo === selectedInvestor).map((entry) => <tr key={entry.id}>{td(displayDate(entry.date))}{td(ENTRY_LABELS[entry.entryType])}{td(entry.channel)}{td(rupees(entry.amount),'font-bold')}{td(entry.remarks)}</tr>)}</tbody></TableShell></div></section>}
        <SectionHeading title="Investor activity & school handovers" detail="Filter date, transaction type and channel." />
        <div className="flex flex-wrap gap-2"><DateFilter label="From" value={dateFrom} onChange={setDateFrom} /><DateFilter label="To" value={dateTo} onChange={setDateTo} /><select aria-label="Investor activity type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="h-9 self-end rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="ALL">All activity</option>{['INVESTOR_CONTRIBUTION','INVESTOR_EXPENSE','SCHOOL_HANDOVER','INVESTOR_TRANSFER'].map((t) => <option key={t} value={t}>{ENTRY_LABELS[t as EntryDraftKind]}</option>)}</select><select aria-label="Investor account" value={investorFilter} onChange={(e) => setInvestorFilter(e.target.value)} className="h-9 self-end rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="ALL">All investor accounts</option>{INVESTORS.map((investor) => <option key={investor}>{investor}</option>)}</select><select aria-label="Investor activity payment mode" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} className="h-9 self-end rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="ALL">All modes</option><option>Cash</option><option>Online</option><option>Unknown</option></select></div>
        <TableShell><thead><tr>{['Date','Type','Investor / funding source','Holder / recipient','Against date','Mode','Amount','Remarks','Action'].map(th)}</tr></thead><tbody>{investorEntries.map((entry) => <tr key={entry.id} className={entry.isCancelled ? 'bg-rose-50/70' : ''}>{td(entry.dateIsSnapshot ? `Opening · ${displayDate(entry.date)}` : displayDate(entry.date))}{td(ENTRY_LABELS[entry.entryType])}{td(entry.investor || (entry.holder ? `Account of ${entry.holder}` : 'Not allocated'))}{td(entry.entryType === 'SCHOOL_HANDOVER' ? (entry.paidTo || handoverNames.get(entry.investor as GayatriInvestor) || '—') : entry.holder || entry.transferTo || '—')}{td(entry.againstDate ? displayDate(entry.againstDate) : '—')}{td(entry.channel)}{td(rupees(entry.amount),'font-bold')}{td(entry.remarks)}{td(entryActions(entry))}</tr>)}</tbody></TableShell>
      </div>}

      {data.studentOpening.length > 0 && section === 'forecast' && <div className="space-y-4">
        <SectionHeading title="Projected expenditure" detail="When a planned item is marked paid, the app creates an actual expense and removes it from the pending total." action={<button type="button" onClick={() => { setForecastDraft({ id: '', month: todayIso().slice(0,7), category: '', description: '', amount: 0, status: 'PENDING' }); setShowForecastForm(true); }} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add forecast</button>} />
        <div className="grid gap-3 sm:grid-cols-3"><Card title="Already incurred" value={rupees(summary.totalActualExpenses)} icon={CheckCircle2} tone="green" /><Card title="Still planned" value={rupees(summary.pendingForecasts)} icon={CalendarDays} tone="amber" /><Card title="Total projected" value={rupees(summary.projectedProjectExpenditure)} icon={TrendingUp} tone="blue" /></div>
        <TableShell><thead><tr>{['Month','Category','Description','Amount','Status','Actions'].map(th)}</tr></thead><tbody>{[...data.forecasts].sort((a,b)=>a.month.localeCompare(b.month)).map((row) => <tr key={row.id} className={row.status === 'CANCELLED' ? 'bg-rose-50/60 text-slate-400' : ''}>{td(new Date(`${row.month}-01T00:00:00`).toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}))}{td(row.category)}{td(row.description)}{td(rupees(row.amount),'font-bold')}{td(row.status)}{td(row.status === 'PENDING' ? <div className="flex flex-wrap gap-1"><button type="button" onClick={() => { setForecastDraft({ ...row }); setShowForecastForm(true); }} className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold">Edit</button><button type="button" onClick={() => { setPayingForecast(row); setPayDate(todayIso()); setPayTo(''); }} className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white">Mark paid</button><button type="button" disabled={saving} onClick={() => void cancelForecast(row)} className="rounded-lg border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700">Cancel</button></div> : row.status === 'CANCELLED' ? <button type="button" onClick={() => { setForecastDraft({ ...row, status: 'PENDING' }); setShowForecastForm(true); }} className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold">Edit / restore</button> : `Paid · ${data.entries.find((entry) => entry.id === row.paidEntryId)?.date || 'recorded'}`)}</tr>)}</tbody></TableShell>
      </div>}

      {section === 'reconciliation' && <div className="space-y-4">
        <SectionHeading title="Reconciliation checks" detail="Any difference is shown for review. Figures are never silently adjusted." />
        <div className={data.studentOpening.length ? 'block' : 'hidden'}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><Card title="Opening collections" value={rupees(summary.totalCollectionsReceived)} sub="Opening fees, books and dress" icon={BookOpen} tone="green" /><Card title="School balances" value={rupees(summary.cashInSchool + summary.onlineInSchool)} sub={`${rupees(summary.cashInSchool)} cash · ${rupees(summary.onlineInSchool)} online`} icon={Wallet} /><Card title="Cash handovers" value={rupees(summary.cashHandovers)} sub="Joshi + Rajesh" icon={HandCoins} tone="violet" /><Card title="Online handovers" value={rupees(summary.onlineHandovers)} sub="Rajesh + Jaipal; online balance is derived" icon={CircleDollarSign} tone="violet" /><Card title="Investor accounts taken" value={rupees(summary.schoolCollectionsTaken)} sub={`Cash and online total ${rupees(summary.schoolCollectionsTaken)}`} icon={BriefcaseBusiness} tone="blue" /><Card title="Unspent investor funds" value={rupees(summary.unspentInvestorFunds)} sub="Available funds held by investors" icon={Wallet} tone="amber" /></div>
        <TableShell><thead><tr>{['Check','Expected','Calculated','Difference','Status'].map(th)}</tr></thead><tbody>{summary.reconciliationChecks.map((check) => <tr key={check.label}>{td(check.label,'font-semibold')}{td(rupees(check.expected))}{td(rupees(check.actual))}{td(rupees(check.difference),check.difference ? 'font-bold text-rose-700' : 'font-bold text-emerald-700')}{td(check.status === 'OK' ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Tally</span> : <span className="inline-flex items-center gap-1 text-rose-700"><AlertCircle className="h-3.5 w-3.5" />Review</span>)}</tr>)}</tbody></TableShell>
        {!!data.auditHistory?.length && <details className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><summary className="cursor-pointer font-bold">Finance change history ({data.auditHistory.length})</summary><div className="mt-3"><TableShell><thead><tr>{['Changed','Transaction','Action','Changed by','Previous amount','New amount','Remarks'].map(th)}</tr></thead><tbody>{[...data.auditHistory].sort((a, b) => String(b.changedAt).localeCompare(String(a.changedAt))).slice(0, 50).map((audit) => { let before: any = {}; let after: any = {}; try { before = JSON.parse(audit.beforeJson || '{}'); } catch {} try { after = JSON.parse(audit.afterJson || '{}'); } catch {} return <tr key={audit.id}>{td(displayDate(String(audit.changedAt || '').slice(0, 10)))}{td(audit.entryId)}{td(audit.action)}{td(audit.changedBy || 'Not provided')}{td(rupees(Number(before.amount || 0)))}{td(rupees(Number(after.amount || 0)),'font-bold')}{td(audit.changeSummary || after.remarks || '—')}</tr>; })}</tbody></TableShell></div></details>}
        </div>
        {!data.studentOpening.length && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Reconciliation totals will appear after the historical opening records are approved and loaded. The import preview is available now.</div>}
        <details className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><summary className="cursor-pointer font-bold">Historical data import and reconciliation</summary><div className="mt-3 space-y-3 text-xs text-slate-600">
          <p>Choose the 08-Dec workbook, Accounts PDF and investor expense PDF. The files are read in this browser. A preview is shown first; nothing is written until you confirm the import.</p>
          <div className="grid gap-3 md:grid-cols-3"><label className="flex cursor-pointer flex-col items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-emerald-400"><FileUp className="mb-2 h-5 w-5 text-emerald-700" /><span className="font-bold">Fees, books and school expenses</span><span className="mt-1 text-[10px] text-slate-500">.xlsx</span><input type="file" accept=".xlsx,.xls" className="sr-only" onChange={(e) => void handleWorkbookUpload(e.target.files?.[0])} /></label><label className="flex cursor-pointer flex-col items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-emerald-400"><FileUp className="mb-2 h-5 w-5 text-emerald-700" /><span className="font-bold">Opening accounts and forecasts</span><span className="mt-1 text-[10px] text-slate-500">Accounts .pdf</span><input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => void handleAccountsPdfUpload(e.target.files?.[0])} /></label><label className="flex cursor-pointer flex-col items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center hover:border-emerald-400"><FileUp className="mb-2 h-5 w-5 text-emerald-700" /><span className="font-bold">Investor expense details</span><span className="mt-1 text-[10px] text-slate-500">Expenses .pdf</span><input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => void handleInvestorPdfUpload(e.target.files?.[0])} /></label></div>
          {(workbookImport || accountsPdfName || investorPdfName || actionError) && <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="font-bold text-slate-800">Import preview</div>
            {actionError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-rose-800">{actionError}</p>}
            {(workbookImport || readingWorkbook) && <p>{readingWorkbook ? 'Reading workbook…' : `Workbook: ${workbookImport?.sourceName} · ${workbookImport?.studentOpening.length} students · ${workbookImport?.booksCollections.length} books receipts · ${workbookImport?.entries.length} school ledger entries.`}</p>}
            {accountsPdfName && <p>{readingAccountsPdf ? `Reading Accounts PDF: ${accountsPdfName}…` : `Accounts PDF: ${accountsPdfName} · ${accountsImport?.forecasts.length || 0} forecast and acquisition lines · ${accountsImport?.entries.length || 0} opening investor and handover records.`}</p>}
            {investorPdfName && <p>{readingInvestorPdf ? `Reading investor PDF: ${investorPdfName}…` : `Investor PDF: ${investorPdfName} · ${investorPdfEntries.length} parsed records.`}</p>}
            {previewSummary && <div className="grid gap-2 sm:grid-cols-3"><PreviewValue label="School fees committed" value={rupees(previewSummary.activeCommittedFees)} /><PreviewValue label="Fees collected" value={rupees(previewSummary.feesCollected)} /><PreviewValue label="Cancelled student collections" value={rupees(previewSummary.cancelledStudentCollections)} /><PreviewValue label="Fees due" value={rupees(previewSummary.activeFeesPending)} /><PreviewValue label="Books and dress" value={rupees(previewSummary.booksAndDress)} /><PreviewValue label="Total expected collections" value={rupees(previewSummary.expectedGrossCollections)} /><PreviewValue label="Total collections received" value={rupees(previewSummary.totalCollectionsReceived)} /><PreviewValue label="Cash collected" value={rupees(previewSummary.cashCollected)} /><PreviewValue label="Online collected" value={rupees(previewSummary.onlineCollected)} /><PreviewValue label="Cash with principal" value={rupees(previewSummary.cashInSchool)} /><PreviewValue label="Online balance" value={rupees(previewSummary.onlineInSchool)} /><PreviewValue label="School expenses + refunds" value={rupees(previewSummary.totalActualExpenses-previewSummary.investorFundedExpenses)} /><PreviewValue label="Investor-funded expenditure" value={rupees(previewSummary.investorFundedExpenses)} /><PreviewValue label="Total expenditure incurred" value={rupees(previewSummary.totalActualExpenses)} /><PreviewValue label="Gross investor contributions" value={rupees(previewSummary.grossInvestorInvestment)} /><PreviewValue label="School collections taken" value={rupees(previewSummary.schoolCollectionsTaken)} /><PreviewValue label="Net investment already made" value={rupees(previewSummary.netInvestmentMade)} /><PreviewValue label="Pending projected expenditure" value={rupees(previewSummary.pendingForecasts)} /><PreviewValue label="Total projected expenditure" value={rupees(previewSummary.projectedProjectExpenditure)} /><PreviewValue label="Net investment required" value={rupees(previewSummary.netInvestmentRequired)} /><PreviewValue label="Remaining investment" value={rupees(previewSummary.remainingInvestment)} /><PreviewValue label="Monthly investment average" value={rupees(previewSummary.investors.reduce((sum, row) => sum + row.monthlyAverage, 0))} /></div>}
            {sourceWarnings.length > 0 && <ul className="list-disc space-y-1 rounded-lg bg-amber-50 p-3 pl-7 text-amber-900">{sourceWarnings.map((warning, i) => <li key={`${i}-${warning}`}>{warning}</li>)}</ul>}
            <label className="flex gap-2 rounded-lg bg-slate-50 p-2.5"><input type="checkbox" checked={importConfirmed} onChange={(e) => setImportConfirmed(e.target.checked)} /><span>I reviewed this import. It will add missing opening rows, skip matched receipt numbers, and flag the two undated ₹580 books receipts for verification without changing their amounts.</span></label>
            <button type="button" disabled={!workbookImport || !accountsImport || !investorPdfName || !investorPdfHash || readingWorkbook || readingAccountsPdf || readingInvestorPdf || !importConfirmed || importing || !connected} onClick={() => void commitHistoricalImport()} className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">{importing ? 'Importing…' : !connected ? 'Waiting for Sheets connection' : 'Import reviewed opening records'}</button>
          </div>}
        </div></details>
      </div>}
    </div>

    {showEntryForm && <Modal title={editingEntry ? 'Edit finance record' : 'Add finance record'} onClose={() => { setShowEntryForm(false); setEditingEntry(null); }}>
      <form onSubmit={(event) => void saveEntry(event)} className="grid gap-3 sm:grid-cols-2">
        <label className="field-label sm:col-span-2">Record type<select value={draftKind} onChange={(e) => { setDraftKind(e.target.value as EntryDraftKind); setDraftCategory(''); }} className="field-input">{Object.entries(ENTRY_LABELS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="field-label">Date<input type="date" value={draftDate} onChange={(e) => setDraftDate(e.target.value)} className="field-input" required={!editingEntry?.sourceRef || !editingEntry?.sourceKey || !!editingEntry.date} /></label>
        <label className="field-label">Amount<input type="number" min="0.01" step="0.01" value={draftAmount} onChange={(e) => setDraftAmount(e.target.value)} className="field-input" required /></label>
        <label className="field-label">Category<input list="sg-category-options" value={draftCategory} onChange={(e) => setDraftCategory(e.target.value)} className="field-input" placeholder="e.g. Salary, stationery" required /><datalist id="sg-category-options">{['Salaries','Rent','Electricity','Miscellaneous','Admission refund','Books','Dress','Other'].map((x) => <option key={x} value={x} />)}</datalist></label>
        <label className="field-label">Payment mode<select value={draftChannel} onChange={(e) => setDraftChannel(e.target.value as GayatriChannel)} className="field-input"><option>Cash</option><option>Online</option><option>Other</option><option>Unknown</option></select></label>
        {['SCHOOL_EXPENSE','REFUND','BOOKS_COLLECTION','MISC_COLLECTION'].includes(draftKind) && <label className="field-label">Paid to / Received from<input value={draftPaidTo} onChange={(e) => setDraftPaidTo(e.target.value)} className="field-input" required /></label>}
        {draftKind === 'SCHOOL_HANDOVER' && <label className="field-label">Handover to<select value={draftInvestor} onChange={(e) => {setDraftInvestor(e.target.value as GayatriInvestor);setDraftHolder(e.target.value as GayatriInvestor);}} className="field-input">{INVESTORS.map((i) => <option key={i} value={i}>{handoverNames.get(i)}</option>)}</select></label>}
        {(draftKind === 'INVESTOR_EXPENSE' || draftKind === 'INVESTOR_CONTRIBUTION' || draftKind === 'INVESTOR_TRANSFER') && <label className="field-label">Original funding investor<select value={draftInvestor} onChange={(e) => setDraftInvestor(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.map((i) => <option key={i}>{i}</option>)}</select></label>}
        {(draftKind === 'INVESTOR_EXPENSE' || draftKind === 'INVESTOR_TRANSFER') && <label className="field-label">Money currently held / paid by<select value={draftHolder} onChange={(e) => setDraftHolder(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.map((i) => <option key={i}>{i}</option>)}</select></label>}
        {draftKind === 'INVESTOR_TRANSFER' && <label className="field-label">Transfer to<select value={draftTransferTo} onChange={(e) => setDraftTransferTo(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.filter((i) => i !== draftInvestor).map((i) => <option key={i}>{i}</option>)}</select></label>}
        {draftKind === 'INVESTOR_EXPENSE' && <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={contributionAlreadyRecorded} onChange={(e) => setContributionAlreadyRecorded(e.target.checked)} />Paid from a contribution already recorded</label>}
        {draftKind === 'SCHOOL_HANDOVER' && <label className="field-label">Against date<input type="date" value={draftAgainstDate} onChange={(e) => setDraftAgainstDate(e.target.value)} className="field-input" /></label>}
        <label className="field-label sm:col-span-2">Remarks<textarea value={draftRemarks} onChange={(e) => setDraftRemarks(e.target.value)} className="field-input min-h-20" required /></label>
        {actionError && <div className="sm:col-span-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{actionError}</div>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => { setShowEntryForm(false); setEditingEntry(null); }} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold">Cancel</button><button disabled={saving} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : editingEntry ? 'Save changes' : 'Save record'}</button></div>
      </form>
    </Modal>}

    {showForecastForm && <Modal title={forecastDraft.id ? 'Edit forecast' : 'Add projected expense'} onClose={() => setShowForecastForm(false)}><form onSubmit={(e) => void saveForecast(e)} className="grid gap-3 sm:grid-cols-2">
      <label className="field-label">Month<input type="month" value={forecastDraft.month} onChange={(e) => setForecastDraft({ ...forecastDraft, month: e.target.value })} className="field-input" required /></label>
      <label className="field-label">Amount<input type="number" min="0.01" step="0.01" value={forecastDraft.amount || ''} onChange={(e) => setForecastDraft({ ...forecastDraft, amount: Number(e.target.value) })} className="field-input" required /></label>
      <label className="field-label">Category<input value={forecastDraft.category} onChange={(e) => setForecastDraft({ ...forecastDraft, category: e.target.value })} className="field-input" required /></label>
      <label className="field-label">Description<input value={forecastDraft.description} onChange={(e) => setForecastDraft({ ...forecastDraft, description: e.target.value })} className="field-input" required /></label>
      <label className="field-label">Status<select value={forecastDraft.status} onChange={(e) => setForecastDraft({ ...forecastDraft, status: e.target.value as GayatriForecast['status'] })} className="field-input"><option value="PENDING">Pending</option><option value="CANCELLED">Cancelled</option></select></label>
      {actionError && <div className="sm:col-span-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{actionError}</div>}<div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setShowForecastForm(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold">Cancel</button><button disabled={saving} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white">{saving ? 'Saving…' : 'Save forecast'}</button></div>
    </form></Modal>}

    {payingForecast && <Modal title={`Record payment: ${payingForecast.description}`} onClose={() => setPayingForecast(null)}><form onSubmit={(e) => { e.preventDefault(); void onPayForecast(payingForecast.id, payDate, payChannel, payTo, `Paid against forecast: ${payingForecast.description}`).then(() => setPayingForecast(null)).catch((err) => setActionError(err?.message || 'Could not record payment.')); }} className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-lg bg-amber-50 p-3 text-sm font-bold sm:col-span-2">{rupees(payingForecast.amount)} will move from pending forecast to actual expense.</div><label className="field-label">Paid on<input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="field-input" required /></label><label className="field-label">Payment mode<select value={payChannel} onChange={(e) => setPayChannel(e.target.value as 'Cash'|'Online')} className="field-input"><option>Cash</option><option>Online</option></select></label><label className="field-label sm:col-span-2">Paid to<input value={payTo} onChange={(e) => setPayTo(e.target.value)} className="field-input" required /></label>{actionError && <div className="sm:col-span-2 text-xs text-rose-700">{actionError}</div>}<div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setPayingForecast(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold">Cancel</button><button className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white">Confirm paid</button></div>
    </form></Modal>}
  </div>;
}

function calculatePreview(data: GayatriFinanceData): GayatriFinanceSummary {
  // Local import preview uses the same calculation as the saved dashboard.
  return calculateFunction(data);
}

function SummaryLine({ label, value, bold = false }: { label: string; value: number; bold?: boolean }) {
  return <div className={`flex items-center justify-between gap-3 border-b border-slate-100 py-2 last:border-0 ${bold ? 'font-extrabold text-slate-900' : 'text-slate-600'}`}><span>{label}</span><span className="tabular-nums">{rupees(value)}</span></div>;
}

function PreviewValue({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg bg-slate-50 p-2"><div className="text-[10px] text-slate-500">{label}</div><div className="mt-0.5 font-extrabold text-slate-900">{value}</div></div>;
}

function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="text-[10px] font-bold uppercase text-slate-500">{label}<input type="date" value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 block h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800" /></label>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl sm:p-5"><div className="mb-4 flex items-start justify-between gap-3"><h2 className="text-lg font-extrabold">{title}</h2><button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>{children}</div></div>;
}

const calculateFunction = calculateGayatriFinance;
