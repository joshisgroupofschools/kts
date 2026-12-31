import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, BookOpen, BriefcaseBusiness, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, CircleDollarSign, FileUp, HandCoins, Landmark, LayoutDashboard, Plus, RefreshCw, ShieldCheck, Trash2, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react';
import type { GayatriChannel, GayatriFinanceData, GayatriFinanceEntry, GayatriFinanceSummary, GayatriForecast, GayatriInvestor } from '../types/sriGayatriFinance';
import { compareGayatriBooksImport, hashSourceText, parseGayatriAccountsPdf, parseGayatriOpeningWorkbook, parseInvestorExpensesPdf, type GayatriAccountImport, type GayatriImportPayload } from '../utils/sriGayatriImport';
import { formatDateOnly } from '../utils/dateUtils';
import { calculateGayatriFinance, GAYATRI_SPEND_TYPES, gayatriSpendType, getGayatriStudentBalances, isGayatriForecastPendingAtCutoff, normalizeGayatriFinanceDate, validateGayatriFinanceEntry } from '../utils/sriGayatriFinance';

type Section = 'accounts' | 'expenses' | 'collection-accounts' | 'overview' | 'collections' | 'cash-online' | 'school-expenses' | 'investor-expenses' | 'investors' | 'forecast' | 'reconciliation';
type EntryDraftKind = GayatriFinanceEntry['entryType'];

interface Props {
  accessRole?: 'MANAGEMENT_EDIT' | 'MANAGEMENT_VIEW' | 'PRINCIPAL';
  initialSection?: 'accounts' | 'collections' | 'expenses';
  data: GayatriFinanceData;
  summary: GayatriFinanceSummary;
  statementDate: string;
  onStatementDateChange: (date: string) => void;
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
/** One button, one small choice: the kinds that belong together. */
const kindFamily = (kind: EntryDraftKind): EntryDraftKind[] => ['MISC_COLLECTION', 'BOOKS_COLLECTION'].includes(kind) ? ['MISC_COLLECTION', 'BOOKS_COLLECTION'] : ['SCHOOL_EXPENSE', 'REFUND'].includes(kind) ? ['SCHOOL_EXPENSE', 'REFUND'] : kind === 'SCHOOL_HANDOVER' ? ['SCHOOL_HANDOVER'] : ['INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'INVESTOR_TRANSFER'];
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const displayDate = (value: string) => value ? formatDateOnly(normalizeGayatriFinanceDate(value)) : 'Date not recorded';
const INVESTORS: GayatriInvestor[] = ['Jagadish', 'Rajesh', 'Jaipal'];
const investorDisplay = (name?: string) => name && INVESTORS.includes(name as GayatriInvestor) ? `Mr. ${name}` : name || '—';
const ENTRY_LABELS: Record<EntryDraftKind, string> = {
  MISC_COLLECTION: 'Money received (not fees)',
  BOOKS_COLLECTION: 'Books and dress money received',
  SCHOOL_EXPENSE: 'Money spent',
  REFUND: 'Fee given back',
  INVESTOR_CONTRIBUTION: 'Money put in by an investor',
  INVESTOR_EXPENSE: 'Spent by an investor',
  SCHOOL_HANDOVER: 'Handover to an investor',
  INVESTOR_TRANSFER: 'From one investor to another',
};

function Card({ title, value, sub, tone = 'blue', icon: Icon }: { title: string; value: string; sub?: string; tone?: string; icon: React.ElementType }) {
  const tones: Record<string, string> = {
    blue: 'border-blue-200 bg-blue-50 text-blue-700', green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    red: 'border-rose-200 bg-rose-50 text-rose-700', amber: 'border-amber-200 bg-amber-50 text-amber-800',
    violet: 'border-violet-200 bg-violet-50 text-violet-700', slate: 'border-slate-200 bg-white text-slate-800',
  };
  return <div className={`rounded-xl border p-4 shadow-sm ${tones[tone] || tones.blue}`}>
    <div className="flex items-start justify-between gap-3"><div className="text-sm font-bold uppercase tracking-wide opacity-75">{title}</div><span className="rounded-lg bg-white/80 p-2"><Icon className="h-4 w-4" /></span></div>
    <div className="mt-2 text-2xl font-extrabold tracking-tight">{value}</div>
    {sub && <div className="mt-1 text-sm opacity-75">{sub}</div>}
  </div>;
}

function SectionHeading({ title, detail, action }: { title: string; detail?: string; action?: React.ReactNode }) {
  return <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-base font-bold text-slate-900">{title}</h2>{detail && <p className="text-sm text-slate-500">{detail}</p>}</div>{action}</div>;
}

function TableShell({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="min-w-full border-collapse text-left text-sm">{children}</table></div>;
}

function th(label: string) {
  return <th key={label} className="whitespace-nowrap border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-600">{label}</th>;
}

function td(value: React.ReactNode, className = '') {
  return <td className={`border-b border-slate-100 px-3 py-2.5 align-top text-slate-700 ${className}`}>{value}</td>;
}

// The investor accounts open only for management, whatever was asked for.
const firstSection = (asked: Props['initialSection'], canSeeAccounts: boolean): Section => asked === 'expenses' ? 'expenses' : asked === 'collections' || !canSeeAccounts ? 'collection-accounts' : 'accounts';

export function SriGayatriFinancePage({ accessRole = 'MANAGEMENT_EDIT', initialSection, data, summary, statementDate, onStatementDateChange, loading, connected, error, onRefresh, onAddEntry, onUpdateEntry, onCancelEntry, onSaveForecast, onPayForecast, onImport }: Props) {
  const canEdit = accessRole === 'MANAGEMENT_EDIT';
  const canSeeAccounts = accessRole !== 'PRINCIPAL';
  const canEditSchoolAccounts = canEdit || accessRole === 'PRINCIPAL';
  const PRINCIPAL_KINDS = ['SCHOOL_EXPENSE', 'REFUND', 'MISC_COLLECTION', 'BOOKS_COLLECTION'];
  const [section, setSection] = useState<Section>(firstSection(initialSection, canSeeAccounts));
  const [loadingLongerThanExpected, setLoadingLongerThanExpected] = useState(false);
  const waitingForOpeningRecords = loading && !data.studentOpening.length;
  useEffect(() => {
    setSection(firstSection(initialSection, canSeeAccounts));
  }, [initialSection, accessRole]);
  useEffect(() => {
    if (!waitingForOpeningRecords) {
      setLoadingLongerThanExpected(false);
      return;
    }
    const timer = window.setTimeout(() => setLoadingLongerThanExpected(true), 5000);
    return () => window.clearTimeout(timer);
  }, [waitingForOpeningRecords]);
  const [expandedAccountRows, setExpandedAccountRows] = useState<Set<string>>(() => new Set());
  const [longLists, setLongLists] = useState<Set<string>>(() => new Set());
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
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('ALL');
  const [investorFilter, setInvestorFilter] = useState('ALL');
  const [selectedInvestor, setSelectedInvestor] = useState<GayatriInvestor | null>(null);
  const [expenseSearch, setExpenseSearch] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState('ALL');
  const [studentStatusFilter, setStudentStatusFilter] = useState('ALL');
  const [forecastDraft, setForecastDraft] = useState<GayatriForecast>({ id: '', month: todayIso().slice(0, 7), category: '', description: '', amount: 0, status: 'PENDING' });
  const [payingForecast, setPayingForecast] = useState<GayatriForecast | null>(null);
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

  const cutoffDate = statementDate || todayIso();
  const isAtCutoff = (entry: GayatriFinanceEntry) => normalizeGayatriFinanceDate(entry.date)
    ? normalizeGayatriFinanceDate(entry.date) <= cutoffDate
    : entry.dateIsSnapshot === true || String(entry.dateIsSnapshot).toLowerCase() === 'true' || entry.historicalSettled === true || String(entry.historicalSettled).toLowerCase() === 'true';
  const cutoffEntries = useMemo(() => data.entries.filter(isAtCutoff), [data.entries, cutoffDate]);
  const cutoffBooks = useMemo(() => data.booksCollections.filter((row) => {
    const effectiveDate = normalizeGayatriFinanceDate(row.date || row.effectiveAsOfDate);
    return !effectiveDate || effectiveDate <= cutoffDate;
  }), [data.booksCollections, cutoffDate]);
  const statementStudents = useMemo(() => getGayatriStudentBalances(data, cutoffDate), [data, cutoffDate]);
  const visibleEntries = useMemo(() => cutoffEntries.filter((entry) => {
    const entryDate = normalizeGayatriFinanceDate(entry.date);
    if (dateFrom && (entry.dateIsSnapshot || !entryDate || entryDate < dateFrom)) return false;
    if (dateTo && (entry.dateIsSnapshot || !entryDate || entryDate > dateTo)) return false;
    if (typeFilter !== 'ALL' && entry.entryType !== typeFilter) return false;
    return true;
  }).sort((a, b) => normalizeGayatriFinanceDate(b.date).localeCompare(normalizeGayatriFinanceDate(a.date))), [cutoffEntries, dateFrom, dateTo, typeFilter]);

  const saveEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    setActionError('');
    if (accessRole === 'PRINCIPAL' && !PRINCIPAL_KINDS.includes(draftKind)) {
      setActionError('This sign-in cannot change the investor accounts.');
      return;
    }
    const investorEntry = ['INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'].includes(draftKind);
    const entry: GayatriFinanceEntry = {
      ...(editingEntry || {}),
      id: editingEntry?.id || `SG-FIN-${crypto.randomUUID()}`,
      date: draftDate,
      entryType: draftKind,
      category: draftCategory.trim(),
      amount: Number(draftAmount),
      channel: ['SCHOOL_HANDOVER', 'MISC_COLLECTION', 'BOOKS_COLLECTION'].includes(draftKind) ? draftChannel : editingEntry?.entryType === draftKind ? editingEntry.channel || 'Cash' : 'Cash',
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
    if (entry.isCancelled) return;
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

  const entryActions = (entry: GayatriFinanceEntry, allowEdit = canEdit) => {
    if (entry.isCancelled) return <span className="text-rose-600">Cancelled</span>;
    if (!allowEdit) return <span className="text-slate-400">View only</span>;
    return <div className="flex flex-wrap gap-1">
      <button type="button" onClick={() => beginEditEntry(entry)} className="rounded-lg border border-slate-200 px-2 py-1 text-sm font-bold text-slate-700 hover:bg-slate-50">Edit</button>
      <button type="button" disabled={saving} onClick={() => { if (window.confirm('Cancel this record? It will remain visible in the history and be excluded from totals.')) void onCancelEntry(entry.id).catch((err) => setActionError(err?.message || 'Could not cancel the record.')); }} className="rounded-lg border border-rose-200 px-2 py-1 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Cancel</button>
    </div>;
  };

  const saveForecast = async (event: React.FormEvent) => {
    event.preventDefault(); setActionError('');
    if (!forecastDraft.month || !forecastDraft.category.trim() || !forecastDraft.description.trim() || forecastDraft.amount <= 0) {
      setActionError('Fill in month, category, description, and a positive amount.'); return;
    }
    if (forecastDraft.month < '2026-12' || forecastDraft.month > '2027-05') { setActionError('Forecast months must be between December 2026 and May 2027.'); return; }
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

  const allEntries = cutoffEntries;
  const expenseCategories = GAYATRI_SPEND_TYPES;
  const schoolExpenseEntries = visibleEntries.filter((entry) => (entry.entryType === 'SCHOOL_EXPENSE' || entry.entryType === 'REFUND') && (expenseCategoryFilter === 'ALL' || gayatriSpendType(entry.category) === expenseCategoryFilter) && (!expenseSearch.trim() || `${entry.remarks} ${entry.category} ${entry.paidTo}`.toLowerCase().includes(expenseSearch.trim().toLowerCase())));
  const investorExpenseRows = visibleEntries.filter((entry) => entry.entryType === 'INVESTOR_EXPENSE' && (investorFilter === 'ALL' || entry.investor === investorFilter || entry.holder === investorFilter));
  const investorEntries = visibleEntries.filter((entry) => ['INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'].includes(entry.entryType) && (investorFilter === 'ALL' || [entry.investor, entry.holder, entry.transferTo].includes(investorFilter as GayatriInvestor)));
  const handoverNames = new Map<GayatriInvestor, string>([['Jagadish', 'Mr. Jagadish'], ['Rajesh', 'Mr. Rajesh'], ['Jaipal', 'Mr. Jaipal']]);
  const matchesExpenseSearch = (entry: GayatriFinanceEntry) => !expenseSearch.trim() || `${entry.category} ${entry.remarks} ${entry.paidTo || ''} ${entry.investor || ''} ${entry.holder || ''} ${entry.transferTo || ''}`.toLowerCase().includes(expenseSearch.trim().toLowerCase());
  const tableEntries = visibleEntries.filter(matchesExpenseSearch).filter((entry) => expenseCategoryFilter === 'ALL' || gayatriSpendType(entry.category) === expenseCategoryFilter);
  const expenseLedgerRows = tableEntries.filter((entry) => ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType));
  const receivedRows = tableEntries.filter((entry) => ['MISC_COLLECTION', 'BOOKS_COLLECTION'].includes(entry.entryType));
  const spentOn = [...expenseLedgerRows.filter((entry) => !entry.isCancelled).reduce((sums, entry) => sums.set(gayatriSpendType(entry.category), (sums.get(gayatriSpendType(entry.category)) || 0) + (Number(entry.amount) || 0)), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const handoverLedgerRows = tableEntries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER');
  const directExpenseRows = tableEntries.filter((entry) => entry.entryType === 'INVESTOR_EXPENSE');
  const internalTransferRows = tableEntries.filter((entry) => entry.entryType === 'INVESTOR_TRANSFER');
  const jagadishLedgerRows = [...directExpenseRows.filter((entry) => entry.investor === 'Jagadish'), ...internalTransferRows.filter((entry) => entry.investor === 'Jagadish' && entry.transferTo === 'Rajesh')].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const rajeshLedgerRows = directExpenseRows.filter((entry) => entry.holder === 'Rajesh').sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const jaipalLedgerRows = [...directExpenseRows.filter((entry) => entry.investor === 'Jaipal'), ...internalTransferRows.filter((entry) => entry.investor === 'Jaipal' && entry.transferTo === 'Rajesh')].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const paidForecastsAtCutoff = new Set<string>(cutoffEntries.filter((entry) => entry.projectedExpenseId).map((entry) => entry.projectedExpenseId as string));
  const forecastPendingAtCutoff = (row: GayatriForecast) => isGayatriForecastPendingAtCutoff(row, cutoffDate, paidForecastsAtCutoff);
  const pendingForecastDetails = data.forecasts.filter(forecastPendingAtCutoff);
  const accountSummaryRows: Array<{ key: string; label: string; amount: number; detail: Array<{ label: string; amount: number; forecast?: GayatriForecast }>; note?: string }> = [
    { key: 'expenses-done', label: 'Expenses done', amount: summary.totalActualExpenses, detail: [
      { label: 'Paid by investors', amount: summary.investorFundedExpenses },
      { label: 'Paid by school', amount: summary.totalActualExpenses - summary.investorFundedExpenses },
    ] },
    { key: 'expenses-pending', label: 'Expenses to be done', amount: summary.pendingForecasts, detail: pendingForecastDetails.map((forecast) => ({
      label: `${forecast.category} — ${new Date(`${forecast.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}: ${forecast.description}`,
      amount: forecast.amount,
      forecast,
    })) },
    { key: 'collections-done', label: 'Collections done', amount: summary.totalCollectionsReceived, detail: [
      { label: 'School fees received', amount: summary.feesCollected },
      { label: 'Books and dress received', amount: summary.booksAndDress },
      { label: 'Other collections received', amount: summary.miscellaneousCollections },
    ] },
    { key: 'collections-pending', label: 'Collections to be done', amount: summary.activeFeesPending, detail: [
      { label: 'Fees committed by active students', amount: summary.activeCommittedFees },
      { label: 'Fees already collected from active students', amount: summary.activeFeesCollected },
      { label: 'Fees still to collect', amount: summary.activeFeesPending },
    ] },
    { key: 'shortfall', label: 'Shortfall', amount: summary.netInvestmentRequired, note: 'Expected expenses minus expected collections.', detail: [
      { label: 'Total expected expenses', amount: summary.projectedProjectExpenditure },
      { label: 'Total expected collections', amount: summary.expectedGrossCollections },
    ] },
  ];
  const approvedBookRows = cutoffBooks.filter((row) => !row.needsVerification);
  const bookCashTotal = approvedBookRows.reduce((sum, row) => sum + row.cashPaid, 0);
  const bookOnlineTotal = approvedBookRows.reduce((sum, row) => sum + row.onlinePaid, 0);
  const receiptReferences = new Map((data.studentReceiptReferences || []).map((row) => [row.studentId, row]));
  const studentClasses = [...new Set<string>(statementStudents.map((row) => row.className).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const visibleStudents = statementStudents.filter((row) => (studentStatusFilter === 'ALL' || (studentStatusFilter === 'ACTIVE' ? row.isActive : !row.isActive)) && (studentClassFilter === 'ALL' || row.className === studentClassFilter) && (!studentSearch.trim() || `${row.studentName} ${row.className} ${row.id}`.toLowerCase().includes(studentSearch.trim().toLowerCase()))).sort((a, b) => a.studentName.localeCompare(b.studentName));
  const openEntry = (kind: EntryDraftKind, investor?: GayatriInvestor) => {
    setDraftKind(kind); setDraftDate(cutoffDate); setDraftAmount(''); setDraftCategory(kind === 'INVESTOR_TRANSFER' ? 'Internal transfer' : kind === 'SCHOOL_HANDOVER' ? 'Handover' : kind === 'REFUND' ? 'Fee refund' : ''); setDraftRemarks(''); setDraftPaidTo(''); setDraftAgainstDate(''); setDraftChannel('Cash');
    if (investor) { setDraftInvestor(investor); setDraftHolder(investor); setDraftTransferTo(investor === 'Rajesh' ? 'Jagadish' : 'Rajesh'); }
    setContributionAlreadyRecorded(false); setEditingEntry(null); setActionError(''); setShowEntryForm(true);
  };
  const amountTotal = (rows: GayatriFinanceEntry[]) => rows.filter((row) => !row.isCancelled).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const rowParticular = (entry: GayatriFinanceEntry) => entry.entryType === 'INVESTOR_TRANSFER'
    ? `Internal funding transfer to ${investorDisplay(entry.transferTo)}`
    : `${entry.category}${entry.remarks ? ` · ${entry.remarks}` : ''}`;
  const renderExpenseTable = (title: string, note: string, rows: GayatriFinanceEntry[], addKind: EntryDraftKind, investor?: GayatriInvestor, handovers = false, allowEdit = canEdit) => <section key={title} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-slate-900">{title}</h3><p className="text-sm text-slate-500">{note}</p></div>{allowEdit && investor && <div className="flex gap-2">{investor && investor !== 'Rajesh' && <button type="button" onClick={() => openEntry('INVESTOR_TRANSFER', investor)} className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm font-bold text-emerald-800">Add transfer</button>}<button type="button" onClick={() => openEntry(addKind, investor)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-bold text-white">Add entry</button></div>}</div>
    <TableShell><thead><tr>{['S.No.','Date',handovers ? 'Given to' : 'Particulars', ...(handovers ? ['Payment mode'] : []),'Amount',allowEdit ? 'Actions' : 'Status'].map(th)}</tr></thead><tbody>{(longLists.has(title) ? rows : rows.slice(0, 10)).map((entry, index) => <tr key={entry.id} className={entry.isCancelled ? 'bg-rose-50/70 text-rose-700' : ''}>{td(index + 1)}{td(displayDate(entry.date))}{td(handovers ? investorDisplay(entry.investor) : rowParticular(entry))}{handovers && td(entry.channel)}{td(rupees(entry.amount),'font-bold tabular-nums')}{td(allowEdit ? entryActions(entry, true) : entry.isCancelled ? 'Cancelled' : 'Active', entry.isCancelled ? 'font-semibold text-rose-700' : 'text-slate-500')}</tr>)}</tbody><tfoot><tr className="bg-slate-50 font-bold"><td colSpan={handovers ? 4 : 3} className="px-3 py-2 text-right">{expenseSearch || dateFrom || dateTo || expenseCategoryFilter !== 'ALL' ? 'Filtered total' : 'Total'}</td><td className="px-3 py-2 text-right tabular-nums">{rupees(amountTotal(rows))}</td><td /></tr></tfoot></TableShell>
    {rows.length > 10 && !longLists.has(title) && <button type="button" onClick={() => setLongLists(new Set([...longLists, title]))} className="mt-2 min-h-10 cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50">Show all {rows.length}</button>}
  </section>;

  const monthStart = `${cutoffDate.slice(0, 7)}-01`;
  const sumOf = (types: string[], from = '') => cutoffEntries.filter((entry) => types.includes(entry.entryType) && !entry.isCancelled && (!from || String(entry.date || '') >= from)).reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
  const tabCards = (cards: Array<[string, string, string, string]>) => <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 lg:grid-cols-4">{cards.map(([label, value, note, edge]) => <div key={label} className="work-card" style={{ '--edge': edge } as React.CSSProperties}><strong>{label}</strong><b className="block">{value}</b>{note && <small>{note}</small>}</div>)}</div>;
  const openSummaryRow = accountSummaryRows.find((row) => expandedAccountRows.has(row.key));

  return <div className="w-full min-w-0 text-slate-900">
    <div className="w-full min-w-0 space-y-4">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-xl font-extrabold tracking-tight">{section === 'expenses' ? 'Cash accounts' : section === 'accounts' ? 'Accounts and investors' : 'Collections'}</h1><p className="text-sm text-slate-500">{connected ? `Up to ${formatDateOnly(cutoffDate, 'short')}` : loading ? 'Opening the latest figures…' : 'Not updated'}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700">Show up to<input type="date" value={cutoffDate} min={data.openingAsOf} onChange={(event) => onStatementDateChange(event.target.value)} className="bg-transparent font-bold text-slate-900 outline-none" /></label>
            <button type="button" onClick={onRefresh} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
          </div>
        </div>
        {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">{error}</div>}
      </header>

      {waitingForOpeningRecords ? (
        <section role="status" className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-start gap-3">
            <RefreshCw className="mt-1 h-5 w-5 shrink-0 animate-spin text-emerald-600" />
            <div>
              <h2 className="font-bold text-slate-900">{loadingLongerThanExpected ? 'Still checking the latest school accounts' : 'Loading school accounts'}</h2>
              <p className="mt-1 text-sm text-slate-600">{loadingLongerThanExpected ? 'This is taking a little longer. The approved balances and ledgers will appear when they finish loading.' : 'Loading the approved opening records and finance transactions. Totals will appear once the records are ready.'}</p>
            </div>
          </div>
        </section>
      ) : !data.studentOpening.length ? (
        <section role="alert" className="rounded-xl border border-rose-300 bg-white p-6 shadow-sm sm:p-8">
          <h2 className="font-bold text-rose-800">Opening finance records are unavailable</h2>
          <p className="mt-1 text-sm text-slate-600">No balances are shown because the approved opening records did not load. Check the connection and try again.</p>
          <button type="button" onClick={onRefresh} className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white">Try again</button>
        </section>
      ) : <div className="space-y-4">
        {section === 'accounts' && <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-2.5">
            <div role="tablist" aria-label="Financial summary" className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">{accountSummaryRows.map((row, index) => <button key={row.key} type="button" role="tab" aria-selected={openSummaryRow?.key === row.key} onClick={() => setExpandedAccountRows(new Set(openSummaryRow?.key === row.key ? [] : [row.key]))} className="work-card text-left" style={{ '--edge': ['#c8323f', '#e0912d', '#009b68', '#2f6fc0', '#7a5bb8'][index] } as React.CSSProperties}><strong>{row.label}</strong><b className="block">{rupees(row.amount)}</b><small>{openSummaryRow?.key === row.key ? 'Tap to close' : row.key === 'shortfall' ? 'Expenses minus collections' : 'Tap to see the parts'}</small></button>)}</div>
            {openSummaryRow && <div className="mt-2.5"><TableShell><tbody>{openSummaryRow.detail.length ? openSummaryRow.detail.map((detail) => <tr key={detail.label}>
              {td(detail.label)}
              {td(canEdit && detail.forecast ? <button type="button" onClick={() => { setForecastDraft({ ...detail.forecast! }); setShowForecastForm(true); }} className="rounded px-1 py-0.5 underline decoration-dotted hover:bg-emerald-50">{rupees(detail.amount)}</button> : rupees(detail.amount), 'text-right font-semibold tabular-nums')}
            </tr>) : <tr>{td('No future expenses listed.')}</tr>}</tbody></TableShell></div>}
            {canEdit && <div className="mt-2.5 flex justify-end"><button type="button" onClick={() => { setForecastDraft({ id: '', month: '2026-12', category: '', description: '', amount: 0, status: 'PENDING' }); setShowForecastForm(true); }} className="inline-flex min-h-10 items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Plus className="mr-1 h-4 w-4" />Add future expense</button></div>}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <SectionHeading title="Investor status" detail="Investment targets, school collections taken, and the remaining amount for each investor." />
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                <thead><tr>{['Investor (ownership)','Supposed to invest','Gross invested','School collection taken','Net invested','Investment completed','Yet to invest','Monthly average'].map((label) => <th key={label} className="whitespace-normal border-b border-slate-200 bg-slate-50 px-2 py-2.5 font-bold text-slate-600">{label}</th>)}</tr></thead>
                <tbody>
                  {summary.investors.map((investor) => <tr key={investor.name}>
                    {td(`Mr. ${investor.name} (${Math.round(investor.share * 100)}%)`, 'font-semibold')}
                    {td(rupees(investor.requiredInvestment), 'text-right font-semibold tabular-nums')}
                    {td(rupees(investor.grossInvested), 'text-right tabular-nums')}
                    {td(rupees(investor.collectionsTaken), 'text-right tabular-nums')}
                    {td(rupees(investor.netInvested), 'text-right font-semibold tabular-nums')}
                    {td(`${investor.requiredInvestment ? (investor.netInvested / investor.requiredInvestment * 100).toFixed(2) : '0.00'}%`, 'text-right tabular-nums')}
                    {td(rupees(investor.remainingInvestment), 'text-right font-semibold tabular-nums')}
                    {td(rupees(investor.monthlyAverage), 'text-right tabular-nums')}
                  </tr>)}
                </tbody>
                <tfoot><tr className="bg-emerald-50 font-extrabold text-slate-900">
                  {td('Total (100%)', 'font-extrabold')}
                  {td(rupees(summary.investors.reduce((total, row) => total + row.requiredInvestment, 0)), 'text-right tabular-nums')}
                  {td(rupees(summary.grossInvestorInvestment), 'text-right tabular-nums')}
                  {td(rupees(summary.schoolCollectionsTaken), 'text-right tabular-nums')}
                  {td(rupees(summary.netInvestmentMade), 'text-right tabular-nums')}
                  {td(`${summary.netInvestmentRequired ? (summary.netInvestmentMade / summary.netInvestmentRequired * 100).toFixed(2) : '0.00'}%`, 'text-right tabular-nums')}
                  {td(rupees(summary.remainingInvestment), 'text-right tabular-nums')}
                  {td(rupees(summary.investors.reduce((total, row) => total + row.monthlyAverage, 0)), 'text-right tabular-nums')}
                </tr></tfoot>
              </table>
            </div>
          </section>
        </div>}
        {section === 'expenses' && <div className="space-y-4">
          {tabCards([
            ...(canSeeAccounts ? [['Cash in school', rupees(summary.cashInSchool), 'Received, less spent and handed over', '#009b68'], ['Online in school', rupees(summary.onlineInSchool), 'Received, less handed over', '#2f6fc0']] as Array<[string, string, string, string]> : []),
            ['Spent this month', rupees(sumOf(['SCHOOL_EXPENSE', 'REFUND'], monthStart)), `From ${formatDateOnly(monthStart, 'short')}`, '#e0912d'],
            ['Spent till now', rupees(sumOf(['SCHOOL_EXPENSE', 'REFUND'])), canSeeAccounts ? `Handed over ${rupees(sumOf(['SCHOOL_HANDOVER']))}` : 'By the school', '#c8323f'],
          ])}
          {canEditSchoolAccounts && <section className="rounded-2xl border border-slate-200 bg-white p-4"><h2 className="mb-3 font-bold text-slate-900">New entry</h2>
            <div className={`grid grid-cols-1 gap-2 ${canEdit ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>{([['MISC_COLLECTION', 'Money received', 'Not fees: books, dress, field trip', ArrowDownLeft, 'text-emerald-700'], ['SCHOOL_EXPENSE', 'Money spent', 'Bills, salary, Rapido, repairs', ArrowUpRight, 'text-rose-700'], ...(canEdit ? [['SCHOOL_HANDOVER', 'Handover', 'Given to an investor', HandCoins, 'text-amber-700']] : [])] as Array<[EntryDraftKind, string, string, React.ElementType, string]>).map(([kind, label, hint, Icon, tone]) => <button key={kind} type="button" onClick={() => openEntry(kind)} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 border-slate-200 bg-white px-3 py-2 text-left hover:bg-slate-50"><Icon className={`h-5 w-5 shrink-0 ${tone}`} /><span><span className="block text-sm font-extrabold">{label}</span><span className="block text-xs font-medium text-slate-600">{hint}</span></span></button>)}</div>
          </section>}
          <details className="rounded-2xl border border-slate-200 bg-white"><summary className="cursor-pointer px-4 py-3 font-bold text-slate-900">Find an entry</summary><div className="border-t border-slate-200 p-4">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><input value={expenseSearch} onChange={(e) => setExpenseSearch(e.target.value)} placeholder="Search records" className="h-9 rounded-lg border border-slate-200 px-3 text-sm" /><DateFilter label="From" value={dateFrom} onChange={setDateFrom} /><DateFilter label="To" value={dateTo} onChange={setDateTo} /><label className="text-sm font-bold uppercase text-slate-500">Spent on<select value={expenseCategoryFilter} onChange={(e) => setExpenseCategoryFilter(e.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"><option value="ALL">Everything</option>{expenseCategories.map((category) => <option key={category}>{category}</option>)}</select></label></div>
          </div></details>
          {renderExpenseTable('Money received', 'Not fees. Fees come from the receipts by themselves.', receivedRows, 'MISC_COLLECTION', undefined, false, canEditSchoolAccounts)}
          {renderExpenseTable('Money spent', 'By the school, fees given back included.', expenseLedgerRows, 'SCHOOL_EXPENSE', undefined, false, canEditSchoolAccounts)}
          <details className="rounded-2xl border border-slate-200 bg-white"><summary className="cursor-pointer px-4 py-3 font-bold text-slate-900">What the money was spent on</summary><div className="border-t border-slate-200 p-4"><TableShell><tbody>{spentOn.map(([name, total]) => <tr key={name}>{td(name)}{td(rupees(total), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell></div></details>
          {canSeeAccounts && <>
          {renderExpenseTable('Handover', 'Money given to an investor. Not counted as spent.', handoverLedgerRows, 'SCHOOL_HANDOVER', undefined, true)}
          <details className="rounded-2xl border border-slate-200 bg-slate-50"><summary className="cursor-pointer px-4 py-3 font-bold text-slate-900">Money spent by the investors · {rupees(summary.investorFundedExpenses)}</summary><div className="space-y-4 border-t border-slate-200 p-3">
          {renderExpenseTable('Mr. Jagadish’s expenses', 'Expenses attributed to Mr. Jagadish, including his share of shared historical costs.', jagadishLedgerRows, 'INVESTOR_EXPENSE', 'Jagadish')}
          {renderExpenseTable('Expenses handled by Mr. Rajesh', 'Itemized expenses he handled; funding is attributed to the investors in the summary below.', rajeshLedgerRows, 'INVESTOR_EXPENSE', 'Rajesh')}
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"><b>Mr. Rajesh handled {rupees(rajeshLedgerRows.filter((row) => !row.isCancelled).reduce((sum, row) => sum + row.amount, 0))} in itemized expenses.</b> This includes a shared historical pool of {rupees(summary.investorExpensePools.find((row) => row.holder === 'Rajesh')?.amount || 0)}; it is not all Mr. Rajesh’s personal contribution. The summary attributes the shared costs to the investors who funded them.</div>
          {renderExpenseTable('Mr. Jaipal’s expenses', 'Includes his direct expenses and funds supplied to Mr. Rajesh.', jaipalLedgerRows, 'INVESTOR_EXPENSE', 'Jaipal')}
          <section className="rounded-2xl border border-slate-200 bg-white p-4"><SectionHeading title="Expenses page summary" /><TableShell><thead><tr>{['Particulars','Amount'].map(th)}</tr></thead><tbody>{[
            ['Expenses attributed to Mr. Jagadish', summary.investorExpenseAttribution.Jagadish],
            ['Expenses attributed to Mr. Rajesh', summary.investorExpenseAttribution.Rajesh],
            ['Expenses attributed to Mr. Jaipal', summary.investorExpenseAttribution.Jaipal],
            ['Total investor-funded expenditure', summary.investorFundedExpenses], ['School-funded expenditure', summary.totalActualExpenses - summary.investorFundedExpenses], ['Total actual project expenditure', summary.totalActualExpenses],
          ].map(([label, amount], index) => <tr key={String(label)} className={index === 5 ? 'bg-emerald-50 font-extrabold' : ''}>{td(String(label))}{td(rupees(Number(amount)), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell></section>
          </div></details>
          </>}
        </div>}
        {section === 'collection-accounts' && <div className="space-y-4">
          {tabCards([
            ['Total received', rupees(summary.totalCollectionsReceived), 'Fees, books and others', '#009b68'],
            ['Cash', rupees(summary.cashCollected), '', '#7a5bb8'],
            ['Online', rupees(summary.onlineCollected), '', '#2f6fc0'],
            ['Books and dress', rupees(summary.booksAndDress), 'Part of the total', '#e0912d'],
          ])}
          <section className="rounded-2xl border border-slate-200 bg-white p-4"><SectionHeading title="Add money received" detail="School fees are added from the Students page." action={canEditSchoolAccounts ? <div className="flex flex-wrap gap-2"><button type="button" onClick={() => openEntry('BOOKS_COLLECTION')} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold"><Plus className="mr-1 inline h-4 w-4" />Add books / dress</button><button type="button" onClick={() => openEntry('MISC_COLLECTION')} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add other collection</button></div> : undefined} />
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-4"><SectionHeading title="School fee collections by student" detail="Cancelled students appear separately. Receipt details come from the source workbook." />
            <div className="mb-2 grid gap-2 sm:grid-cols-3"><input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="Search student" className="h-9 rounded-lg border border-slate-200 px-3 text-sm" /><select value={studentClassFilter} onChange={(e) => setStudentClassFilter(e.target.value)} className="h-9 rounded-lg border border-slate-200 px-2 text-sm"><option value="ALL">All classes</option>{studentClasses.map((name) => <option key={name}>{name}</option>)}</select><select value={studentStatusFilter} onChange={(e) => setStudentStatusFilter(e.target.value)} className="h-9 rounded-lg border border-slate-200 px-2 text-sm"><option value="ALL">Active and cancelled</option><option value="ACTIVE">Active only</option><option value="CANCELLED">Cancelled only</option></select></div>
            <TableShell><thead><tr>{['Student name','Class','Admission status','Committed fees','Collected fees','Pending fees','Receipt numbers','Payment dates'].map(th)}</tr></thead><tbody>{visibleStudents.filter((row) => row.isActive).map((row) => { const refs = receiptReferences.get(row.id); return <tr key={row.id}>{td(row.studentName,'font-semibold')}{td(row.className)}{td('Active','text-emerald-700')}{td(rupees(row.committedFees),'text-right')}{td(rupees(row.totalPaid),'text-right font-semibold')}{td(rupees(Math.max(0, row.committedFees - row.totalPaid)),'text-right')}{td(refs?.receiptNumbers || 'Not recorded')}{td(refs?.paymentDates || 'Not recorded')}</tr>; })}</tbody></TableShell>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-4"><SectionHeading title="Cancelled admissions and their collections" detail="Amounts remain visible here and are not counted again against active student dues." />
            <TableShell><thead><tr>{['Student name','Class','Status','Collected fees','Pending fees','Receipt numbers','Payment dates'].map(th)}</tr></thead><tbody>{visibleStudents.filter((row) => !row.isActive).map((row) => { const refs = receiptReferences.get(row.id); return <tr key={row.id} className="bg-rose-50/60">{td(row.studentName,'font-semibold')}{td(row.className)}{td('Cancelled','text-rose-700')}{td(rupees(row.totalPaid),'text-right font-semibold')}{td(rupees(0),'text-right')}{td(refs?.receiptNumbers || 'Not recorded')}{td(refs?.paymentDates || 'Not recorded')}</tr>; })}</tbody></TableShell>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-4"><SectionHeading title="Books and dress collections" detail={`Total up to ${formatDateOnly(cutoffDate)}: ${rupees(bookCashTotal + bookOnlineTotal)}. Undated receipts remain undated in the ledger.`} />
            <TableShell><thead><tr>{['Date','Receipt reference','Cash','Online','Total','Remarks / verification'].map(th)}</tr></thead><tbody>{cutoffBooks.map((row) => <tr key={row.id} className={row.needsVerification ? 'bg-amber-50 text-amber-900' : ''}>{td(displayDate(row.date || ''))}{td(row.receiptReference || '—')}{td(rupees(row.cashPaid),'text-right')}{td(rupees(row.onlinePaid),'text-right')}{td(rupees(row.cashPaid + row.onlinePaid),'text-right font-semibold')}{td(row.needsVerification ? 'Date needs verification; excluded from totals' : row.remarks || 'Approved opening record')}</tr>)}</tbody><tfoot><tr className="bg-slate-50 font-extrabold">{td('Approved total')}{td('')}{td(rupees(bookCashTotal),'text-right')}{td(rupees(bookOnlineTotal),'text-right')}{td(rupees(bookCashTotal + bookOnlineTotal),'text-right')}{td('Undated ₹580 included as approved on 15 Dec')}</tr></tfoot></TableShell>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-4"><SectionHeading title="Miscellaneous collections" detail="Other money received, such as field trips." action={canEditSchoolAccounts ? <button type="button" onClick={() => openEntry('MISC_COLLECTION')} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add collection</button> : undefined} />
            <TableShell><thead><tr>{['Date','Particulars','Received from','Amount',canEditSchoolAccounts ? 'Actions' : 'Status'].map(th)}</tr></thead><tbody>{cutoffEntries.filter((row) => row.entryType === 'MISC_COLLECTION').map((row) => <tr key={row.id} className={row.isCancelled ? 'bg-rose-50/70' : ''}>{td(displayDate(row.date))}{td(row.category)}{td(row.paidTo || row.receivedFrom || '—')}{td(rupees(row.amount),'font-bold')}{td(canEditSchoolAccounts ? entryActions(row, true) : row.isCancelled ? 'Cancelled' : 'Active', row.isCancelled ? 'font-semibold text-rose-700' : 'text-slate-500')}</tr>)}</tbody><tfoot><tr className="bg-slate-50 font-extrabold"><td colSpan={3} className="px-3 py-2 text-right">Total</td>{td(rupees(amountTotal(cutoffEntries.filter((row) => row.entryType === 'MISC_COLLECTION'))),'text-right')}{td('')}</tr></tfoot></TableShell>
            {!cutoffEntries.some((row) => row.entryType === 'MISC_COLLECTION') && <p className="mt-2 text-sm text-slate-500">No miscellaneous collection records up to this date.</p>}
          </section>
        </div>}
      </div>}
      </div>

    {showEntryForm && <Modal title={editingEntry ? 'Change this entry' : ENTRY_LABELS[draftKind]} onClose={() => { setShowEntryForm(false); setEditingEntry(null); }}>
      <form onSubmit={(event) => void saveEntry(event)} className="grid gap-3 sm:grid-cols-2">
        <label className={`field-label sm:col-span-2 ${['SCHOOL_HANDOVER'].includes(draftKind) && !editingEntry ? 'hidden' : ''}`}>What is it?<select value={draftKind} onChange={(e) => { const nextKind = e.target.value as EntryDraftKind; setDraftKind(nextKind); setDraftCategory(nextKind === 'SCHOOL_HANDOVER' ? 'Handover' : nextKind === 'REFUND' ? 'Fee refund' : ''); if (!['MISC_COLLECTION', 'BOOKS_COLLECTION'].includes(nextKind)) setDraftChannel('Cash'); }} className="field-input">{Object.entries(ENTRY_LABELS).filter(([value]) => (accessRole !== 'PRINCIPAL' || PRINCIPAL_KINDS.includes(value)) && (editingEntry || kindFamily(draftKind).includes(value as EntryDraftKind))).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="field-label">Date<input type="date" value={draftDate} onChange={(e) => setDraftDate(e.target.value)} className="field-input" required={!editingEntry?.sourceRef || !editingEntry?.sourceKey || !!editingEntry.date} /></label>
        <label className="field-label">Amount<input type="number" min="0.01" step="0.01" value={draftAmount} onChange={(e) => setDraftAmount(e.target.value)} className="field-input" required /></label>
        {draftKind === 'SCHOOL_EXPENSE' && !editingEntry
          ? <label className="field-label">Spent on<select value={draftCategory} onChange={(e) => setDraftCategory(e.target.value)} className="field-input" required><option value="">Choose</option>{GAYATRI_SPEND_TYPES.map((name) => <option key={name}>{name}</option>)}</select></label>
          : draftKind !== 'SCHOOL_HANDOVER' || editingEntry ? <label className="field-label">For<input list="sg-category-options" value={draftCategory} onChange={(e) => setDraftCategory(e.target.value)} className="field-input" required /><datalist id="sg-category-options">{(['MISC_COLLECTION', 'BOOKS_COLLECTION'].includes(draftKind) ? ['Books', 'Dress', 'Field trip', 'Other'] : GAYATRI_SPEND_TYPES).map((x) => <option key={x} value={x} />)}</datalist></label> : null}
        {['SCHOOL_HANDOVER', 'MISC_COLLECTION', 'BOOKS_COLLECTION'].includes(draftKind) && <label className="field-label">Cash or online<select value={draftChannel} onChange={(e) => setDraftChannel(e.target.value as GayatriChannel)} className="field-input" required><option>Cash</option>{(draftKind !== 'SCHOOL_HANDOVER' || editingEntry) && <option>Online</option>}{editingEntry && <><option>Other</option><option>Unknown</option></>}</select></label>}
        {['SCHOOL_EXPENSE','REFUND','BOOKS_COLLECTION','MISC_COLLECTION'].includes(draftKind) && <label className="field-label">{['MISC_COLLECTION', 'BOOKS_COLLECTION'].includes(draftKind) ? 'Received from' : 'Paid to'}<input value={draftPaidTo} onChange={(e) => setDraftPaidTo(e.target.value)} className="field-input" required /></label>}
        {draftKind === 'SCHOOL_HANDOVER' && <label className="field-label">Given to<select value={draftInvestor} onChange={(e) => {setDraftInvestor(e.target.value as GayatriInvestor);setDraftHolder(e.target.value as GayatriInvestor);}} className="field-input">{INVESTORS.map((i) => <option key={i} value={i}>{handoverNames.get(i)}</option>)}</select></label>}
        {(draftKind === 'INVESTOR_EXPENSE' || draftKind === 'INVESTOR_CONTRIBUTION' || draftKind === 'INVESTOR_TRANSFER') && <label className="field-label">Original funding investor<select value={draftInvestor} onChange={(e) => setDraftInvestor(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.map((i) => <option key={i} value={i}>{investorDisplay(i)}</option>)}</select></label>}
        {(draftKind === 'INVESTOR_EXPENSE' || draftKind === 'INVESTOR_TRANSFER') && <label className="field-label">Money currently held / paid by<select value={draftHolder} onChange={(e) => setDraftHolder(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.map((i) => <option key={i} value={i}>{investorDisplay(i)}</option>)}</select></label>}
        {draftKind === 'INVESTOR_TRANSFER' && <label className="field-label">Transfer to<select value={draftTransferTo} onChange={(e) => setDraftTransferTo(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.filter((i) => i !== draftInvestor).map((i) => <option key={i} value={i}>{investorDisplay(i)}</option>)}</select></label>}
        {draftKind === 'INVESTOR_EXPENSE' && <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium text-slate-600"><input type="checkbox" checked={contributionAlreadyRecorded} onChange={(e) => setContributionAlreadyRecorded(e.target.checked)} />Paid from a contribution already recorded</label>}
        {draftKind === 'SCHOOL_HANDOVER' && <label className="field-label">For which day (if any)<input type="date" value={draftAgainstDate} onChange={(e) => setDraftAgainstDate(e.target.value)} className="field-input" /></label>}
        <label className="field-label sm:col-span-2">Details<textarea value={draftRemarks} onChange={(e) => setDraftRemarks(e.target.value)} className="field-input min-h-20" required /></label>
        {actionError && <div className="sm:col-span-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{actionError}</div>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => { setShowEntryForm(false); setEditingEntry(null); }} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button><button disabled={saving} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : editingEntry ? 'Save changes' : 'Save'}</button></div>
      </form>
    </Modal>}

    {showForecastForm && <Modal title={forecastDraft.id ? 'Edit forecast' : 'Add projected expense'} onClose={() => setShowForecastForm(false)}><form onSubmit={(e) => void saveForecast(e)} className="grid gap-3 sm:grid-cols-2">
      <label className="field-label">Month<input type="month" min="2026-12" max="2027-05" value={forecastDraft.month} onChange={(e) => setForecastDraft({ ...forecastDraft, month: e.target.value })} className="field-input" required /></label>
      <label className="field-label">Amount<input type="number" min="0.01" step="0.01" value={forecastDraft.amount || ''} onChange={(e) => setForecastDraft({ ...forecastDraft, amount: Number(e.target.value) })} className="field-input" required /></label>
      <label className="field-label">Category<input value={forecastDraft.category} onChange={(e) => setForecastDraft({ ...forecastDraft, category: e.target.value })} className="field-input" required /></label>
      <label className="field-label">Description<input value={forecastDraft.description} onChange={(e) => setForecastDraft({ ...forecastDraft, description: e.target.value })} className="field-input" required /></label>
      {actionError && <div className="sm:col-span-2 rounded-lg bg-rose-50 p-2 text-sm text-rose-700">{actionError}</div>}<div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setShowForecastForm(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button><button disabled={saving} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white">{saving ? 'Saving…' : 'Save forecast'}</button></div>
    </form></Modal>}

    {payingForecast && <Modal title={`Record payment: ${payingForecast.description}`} onClose={() => setPayingForecast(null)}><form onSubmit={(e) => { e.preventDefault(); void onPayForecast(payingForecast.id, payDate, 'Cash', payTo, `Paid against forecast: ${payingForecast.description}`).then(() => setPayingForecast(null)).catch((err) => setActionError(err?.message || 'Could not record payment.')); }} className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-lg bg-amber-50 p-3 text-sm font-bold sm:col-span-2">{rupees(payingForecast.amount)} will move from pending forecast to actual expense.</div><label className="field-label">Paid on<input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="field-input" required /></label><label className="field-label sm:col-span-2">Paid to<input value={payTo} onChange={(e) => setPayTo(e.target.value)} className="field-input" required /></label>{actionError && <div className="sm:col-span-2 text-sm text-rose-700">{actionError}</div>}<div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => setPayingForecast(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold">Cancel</button><button className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white">Confirm paid</button></div>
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
  return <div className="rounded-lg bg-slate-50 p-2"><div className="text-sm text-slate-500">{label}</div><div className="mt-0.5 font-extrabold text-slate-900">{value}</div></div>;
}

function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="text-sm font-bold uppercase text-slate-500">{label}<input type="date" value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 block h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium text-slate-800" /></label>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-xl sm:p-5"><div className="mb-4 flex items-start justify-between gap-3"><h2 className="text-lg font-extrabold">{title}</h2><button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>{children}</div></div>;
}

const calculateFunction = calculateGayatriFinance;
