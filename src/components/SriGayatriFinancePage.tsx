import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, BookOpen, BriefcaseBusiness, CalendarDays, CheckCircle2, CircleDollarSign, FileUp, HandCoins, Landmark, LayoutDashboard, Plus, RefreshCw, ShieldCheck, Trash2, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react';
import type { GayatriChannel, GayatriFinanceData, GayatriFinanceEntry, GayatriFinanceSummary, GayatriForecast, GayatriInvestor } from '../types/sriGayatriFinance';
import { compareGayatriBooksImport, hashSourceText, parseGayatriAccountsPdf, parseGayatriOpeningWorkbook, parseInvestorExpensesPdf, type GayatriAccountImport, type GayatriImportPayload } from '../utils/sriGayatriImport';
import { formatDateOnly } from '../utils/dateUtils';
import { calculateGayatriFinance, getGayatriStudentBalances, validateGayatriFinanceEntry } from '../utils/sriGayatriFinance';

type Section = 'accounts' | 'expenses' | 'collection-accounts' | 'overview' | 'collections' | 'cash-online' | 'school-expenses' | 'investor-expenses' | 'investors' | 'forecast' | 'reconciliation';
type EntryDraftKind = GayatriFinanceEntry['entryType'];

interface Props {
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
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const displayDate = (value: string) => value ? formatDateOnly(value) : 'Date not recorded';
const INVESTORS: GayatriInvestor[] = ['Jagadish', 'Rajesh', 'Jaipal'];
const investorDisplay = (name?: string) => name && INVESTORS.includes(name as GayatriInvestor) ? `Mr. ${name}` : name || '—';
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

export function SriGayatriFinancePage({ data, summary, statementDate, onStatementDateChange, loading, connected, error, onRefresh, onAddEntry, onUpdateEntry, onCancelEntry, onSaveForecast, onPayForecast, onImport }: Props) {
  const [section, setSection] = useState<Section>('accounts');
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
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState('ALL');
  const [studentStatusFilter, setStudentStatusFilter] = useState('ALL');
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

  const cutoffDate = statementDate || data.accountingCutoff || data.openingAsOf || '2026-12-08';
  const isAtCutoff = (entry: GayatriFinanceEntry) => entry.date
    ? String(entry.date).slice(0, 10) <= cutoffDate
    : entry.dateIsSnapshot === true || String(entry.dateIsSnapshot).toLowerCase() === 'true' || entry.historicalSettled === true || String(entry.historicalSettled).toLowerCase() === 'true';
  const cutoffEntries = useMemo(() => data.entries.filter(isAtCutoff), [data.entries, cutoffDate]);
  const cutoffBooks = useMemo(() => data.booksCollections.filter((row) => {
    const effectiveDate = String(row.date || row.effectiveAsOfDate || '').slice(0, 10);
    return !effectiveDate || effectiveDate <= cutoffDate;
  }), [data.booksCollections, cutoffDate]);
  const statementStudents = useMemo(() => getGayatriStudentBalances(data, cutoffDate), [data, cutoffDate]);
  const visibleEntries = useMemo(() => cutoffEntries.filter((entry) => {
    if (dateFrom && (entry.dateIsSnapshot || !entry.date || entry.date < dateFrom)) return false;
    if (dateTo && (entry.dateIsSnapshot || !entry.date || entry.date > dateTo)) return false;
    if (typeFilter !== 'ALL' && entry.entryType !== typeFilter) return false;
    if (channelFilter !== 'ALL' && entry.channel !== channelFilter) return false;
    return true;
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))), [cutoffEntries, dateFrom, dateTo, typeFilter, channelFilter]);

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

  const entryActions = (entry: GayatriFinanceEntry) => {
    if (entry.isCancelled) return <span className="text-rose-600">Cancelled</span>;
    return <div className="flex flex-wrap gap-1">
      <button type="button" onClick={() => beginEditEntry(entry)} className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50">Edit</button>
      <button type="button" disabled={saving} onClick={() => { if (window.confirm('Cancel this record? It will remain visible in the history and be excluded from totals.')) void onCancelEntry(entry.id).catch((err) => setActionError(err?.message || 'Could not cancel the record.')); }} className="rounded-lg border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Cancel</button>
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
  const expenseCategories = [...new Set<string>(cutoffEntries.filter((entry) => ['SCHOOL_EXPENSE', 'REFUND', 'SCHOOL_HANDOVER', 'INVESTOR_EXPENSE', 'INVESTOR_TRANSFER'].includes(entry.entryType)).map((entry) => entry.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const schoolExpenseEntries = visibleEntries.filter((entry) => (entry.entryType === 'SCHOOL_EXPENSE' || entry.entryType === 'REFUND') && (expenseCategoryFilter === 'ALL' || entry.category === expenseCategoryFilter) && (!expenseSearch.trim() || `${entry.remarks} ${entry.category} ${entry.paidTo}`.toLowerCase().includes(expenseSearch.trim().toLowerCase())));
  const investorExpenseRows = visibleEntries.filter((entry) => entry.entryType === 'INVESTOR_EXPENSE' && (investorFilter === 'ALL' || entry.investor === investorFilter || entry.holder === investorFilter));
  const investorEntries = visibleEntries.filter((entry) => ['INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'].includes(entry.entryType) && (investorFilter === 'ALL' || [entry.investor, entry.holder, entry.transferTo].includes(investorFilter as GayatriInvestor)));
  const handoverNames = new Map<GayatriInvestor, string>([['Jagadish', 'Mr. Jagadish'], ['Rajesh', 'Mr. Rajesh'], ['Jaipal', 'Mr. Jaipal']]);
  const matchesExpenseSearch = (entry: GayatriFinanceEntry) => !expenseSearch.trim() || `${entry.category} ${entry.remarks} ${entry.paidTo || ''} ${entry.investor || ''} ${entry.holder || ''} ${entry.transferTo || ''}`.toLowerCase().includes(expenseSearch.trim().toLowerCase());
  const tableEntries = visibleEntries.filter(matchesExpenseSearch).filter((entry) => expenseCategoryFilter === 'ALL' || entry.category === expenseCategoryFilter);
  const expenseLedgerRows = tableEntries.filter((entry) => ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType));
  const handoverLedgerRows = tableEntries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER');
  const directExpenseRows = tableEntries.filter((entry) => entry.entryType === 'INVESTOR_EXPENSE');
  const internalTransferRows = tableEntries.filter((entry) => entry.entryType === 'INVESTOR_TRANSFER');
  const jagadishLedgerRows = [...directExpenseRows.filter((entry) => entry.investor === 'Jagadish'), ...internalTransferRows.filter((entry) => entry.investor === 'Jagadish' && entry.transferTo === 'Rajesh')].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const rajeshLedgerRows = directExpenseRows.filter((entry) => entry.holder === 'Rajesh').sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const jaipalLedgerRows = [...directExpenseRows.filter((entry) => entry.investor === 'Jaipal'), ...internalTransferRows.filter((entry) => entry.investor === 'Jaipal' && entry.transferTo === 'Rajesh')].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const asOfHandovers = cutoffEntries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER' && !entry.isCancelled);
  const handoverAmount = (investor: GayatriInvestor, online?: boolean) => asOfHandovers.filter((entry) => entry.investor === investor && (online === undefined || (['online', 'upi', 'bank', 'bank transfer'].includes(entry.channel.toLowerCase()) === online))).reduce((sum, entry) => sum + entry.amount, 0);
  const months = [{ label: 'Dec', value: '2026-12' }, ...['01','02','03','04','05'].map((month, index) => ({ label: ['Jan','Feb','Mar','Apr','May'][index], value: `2027-${month}` }))];
  const runningCategories = ['Salaries', 'Rent', 'Electricity', 'Miscellaneous'];
  const runningForecastRows = data.forecasts.filter((row) => runningCategories.includes(row.category) && row.status !== 'CANCELLED');
  const forecastFor = (category: string, month: string) => data.forecasts.find((row) => row.category === category && row.month === month && row.status !== 'CANCELLED');
  const paidForecastsAtCutoff = new Set(cutoffEntries.filter((entry) => entry.projectedExpenseId).map((entry) => entry.projectedExpenseId as string));
  const forecastPendingAtCutoff = (row: GayatriForecast) => row.status === 'PENDING' || (row.status === 'PAID' && !paidForecastsAtCutoff.has(row.id));
  const runningPendingTotal = runningForecastRows.filter(forecastPendingAtCutoff).reduce((sum, row) => sum + row.amount, 0);
  const acquisitionForecast = data.forecasts.find((row) => /acquisition|shaam/i.test(`${row.category} ${row.description}`) && forecastPendingAtCutoff(row));
  const approvedBookRows = cutoffBooks.filter((row) => !row.needsVerification);
  const bookCashTotal = approvedBookRows.reduce((sum, row) => sum + row.cashPaid, 0);
  const bookOnlineTotal = approvedBookRows.reduce((sum, row) => sum + row.onlinePaid, 0);
  const receiptReferences = new Map((data.studentReceiptReferences || []).map((row) => [row.studentId, row]));
  const studentClasses = [...new Set<string>(statementStudents.map((row) => row.className).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const visibleStudents = statementStudents.filter((row) => (studentStatusFilter === 'ALL' || (studentStatusFilter === 'ACTIVE' ? row.isActive : !row.isActive)) && (studentClassFilter === 'ALL' || row.className === studentClassFilter) && (!studentSearch.trim() || `${row.studentName} ${row.className} ${row.id}`.toLowerCase().includes(studentSearch.trim().toLowerCase()))).sort((a, b) => a.studentName.localeCompare(b.studentName));
  const openEntry = (kind: EntryDraftKind, investor?: GayatriInvestor) => {
    setDraftKind(kind); setDraftDate(cutoffDate); setDraftAmount(''); setDraftCategory(kind === 'INVESTOR_TRANSFER' ? 'Internal transfer' : ''); setDraftRemarks(''); setDraftPaidTo(''); setDraftAgainstDate(''); setDraftChannel('Cash');
    if (investor) { setDraftInvestor(investor); setDraftHolder(investor); setDraftTransferTo(investor === 'Rajesh' ? 'Jagadish' : 'Rajesh'); }
    setContributionAlreadyRecorded(false); setEditingEntry(null); setActionError(''); setShowEntryForm(true);
  };
  const amountTotal = (rows: GayatriFinanceEntry[]) => rows.filter((row) => !row.isCancelled).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const rowParticular = (entry: GayatriFinanceEntry) => entry.entryType === 'INVESTOR_TRANSFER'
    ? `Internal funding transfer to ${investorDisplay(entry.transferTo)}`
    : `${entry.category}${entry.remarks ? ` · ${entry.remarks}` : ''}`;
  const renderExpenseTable = (title: string, note: string, rows: GayatriFinanceEntry[], addKind: EntryDraftKind, investor?: GayatriInvestor, handovers = false) => <section key={title} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-slate-900">{title}</h3><p className="text-[10px] text-slate-500">{note}</p></div><div className="flex gap-2">{investor && investor !== 'Rajesh' && <button type="button" onClick={() => openEntry('INVESTOR_TRANSFER', investor)} className="rounded-lg border border-emerald-200 px-3 py-1.5 text-[11px] font-bold text-emerald-800">Add transfer</button>}<button type="button" onClick={() => openEntry(addKind, investor)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white">Add record</button></div></div>
    <TableShell><thead><tr>{['S.No.','Date',handovers ? 'Given to' : 'Particulars', 'Payment mode','Amount','Actions'].map(th)}</tr></thead><tbody>{rows.map((entry, index) => <tr key={entry.id} className={entry.isCancelled ? 'bg-rose-50/70 text-rose-700' : ''}>{td(index + 1)}{td(displayDate(entry.date))}{td(handovers ? investorDisplay(entry.investor) : rowParticular(entry))}{td(entry.channel)}{td(rupees(entry.amount),'font-bold tabular-nums')}{td(entryActions(entry))}</tr>)}</tbody><tfoot><tr className="bg-slate-50 font-bold"><td colSpan={4} className="px-3 py-2 text-right">{expenseSearch || dateFrom || dateTo || channelFilter !== 'ALL' || expenseCategoryFilter !== 'ALL' ? 'Filtered total' : 'Total'}</td><td className="px-3 py-2 text-right tabular-nums">{rupees(amountTotal(rows))}</td><td /></tr></tfoot></TableShell>
  </section>;

  const tabs: Array<{ id: Section; label: string; icon: React.ElementType }> = [
    { id: 'accounts', label: 'Accounts', icon: Landmark },
    { id: 'expenses', label: 'Expenses', icon: TrendingDown },
    { id: 'collection-accounts', label: 'Collection Accounts', icon: BookOpen },
  ];

  return <div className="min-h-screen w-full min-w-0 bg-slate-100 p-3 text-slate-900 sm:p-5 lg:p-7">
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-5">
      <header className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-600 p-3 text-white"><Landmark className="h-5 w-5" /></div>
            <div><div className="text-[11px] font-bold uppercase tracking-[.15em] text-emerald-700">Sri Gayatri School</div><h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Finance &amp; Accounts</h1><p className="mt-1 text-xs text-slate-500">Opening snapshot: {formatDateOnly(data.openingAsOf)} · Later records retain their original dates</p></div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${connected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{connected ? 'Sheets connected' : 'Not connected'}</span>
            <button type="button" onClick={onRefresh} disabled={loading} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Refresh</button>
            <button type="button" onClick={() => openEntry('SCHOOL_EXPENSE')} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"><Plus className="h-4 w-4" />Add record</button>
          </div>
        </div>
        {error && <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</div>}
      </header>

      <nav className="flex w-full min-w-0 max-w-full flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm md:flex-nowrap md:overflow-x-auto">
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => setSection(id)} className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-2 py-2.5 text-[11px] font-bold transition sm:px-3 sm:text-xs ${section === id ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}><Icon className="h-4 w-4" />{label}</button>)}
      </nav>


      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div><h2 className="text-base font-extrabold">Statement through {formatDateOnly(cutoffDate, 'short')}</h2><p className="mt-1 text-xs text-slate-500">Choose a date to include transactions through that day. Later records remain saved.</p></div>
          <div className="flex flex-wrap items-end gap-3"><label className="field-label">Show accounts through<input type="date" value={cutoffDate} min={data.openingAsOf} onChange={(event) => onStatementDateChange(event.target.value)} className="field-input" /></label><div className="pb-2 text-xs font-bold text-slate-600">{connected ? 'Historical data connected' : 'Data connection unavailable'}</div></div>
        </div>
        {!data.studentOpening.length && <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900"><b>Opening records are not loaded.</b> This statement cannot show the approved position until the historical records are available.</div>}
        {section === 'accounts' && <div className="space-y-4">
          <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Overall financial position" detail="Calculated from the opening records, approved transaction ledgers and pending forecasts." />
            <TableShell><thead><tr>{['Particulars','Amount'].map(th)}</tr></thead><tbody>{[
              ['Investor-funded expenses done', summary.investorFundedExpenses],
              ['School-funded expenses done', summary.totalActualExpenses - summary.investorFundedExpenses],
              ['Total expenses done till date', summary.totalActualExpenses],
              [`Pending acquisition payment — ${acquisitionForecast?.description || 'Shaam'}`, acquisitionForecast?.amount || 0],
              ['Running expenses yet to be done', runningPendingTotal],
              ['Total expected expenditure', summary.projectedProjectExpenditure],
              ['Expected school collections', summary.expectedGrossCollections],
              ['Shortfall / total investment required', summary.netInvestmentRequired],
              ['Net investment already made', summary.netInvestmentMade],
              ['Investment yet to be made', summary.remainingInvestment],
              ['Monthly investment required', summary.investors.reduce((sum, row) => sum + row.monthlyAverage, 0)],
            ].map(([label, amount], index) => <tr key={String(label)} className={[2,5,7,9,10].includes(index) ? 'bg-emerald-50/60 font-extrabold' : ''}>{td(String(label))}{td(rupees(Number(amount)), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-3">
            <SectionHeading title="Expected running expenditure" detail="Select an amount to edit its forecast. Saving updates the totals above automatically." action={<button type="button" onClick={() => { setForecastDraft({ id: '', month: '2026-12', category: '', description: '', amount: 0, status: 'PENDING' }); setShowForecastForm(true); }} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add forecast</button>} />
            <TableShell><thead><tr>{['Particulars', ...months.map((month) => month.label), 'Total'].map(th)}</tr></thead><tbody>
              {runningCategories.map((category) => {
                const rows = months.map((month) => forecastFor(category, month.value));
                const total = rows.reduce((sum, row) => sum + (row?.status !== 'CANCELLED' ? row?.amount || 0 : 0), 0);
                return <tr key={category}>{td(category, 'font-semibold')}{rows.map((row, index) => <td key={months[index].value} className="border-b border-slate-100 px-2 py-2 text-right tabular-nums">{row ? <button type="button" onClick={() => { setForecastDraft({ ...row }); setShowForecastForm(true); }} className="rounded px-1 py-0.5 text-slate-700 underline decoration-dotted hover:bg-emerald-50" aria-label={`Edit ${category} forecast for ${months[index].label}`}>{rupees(row.amount)}</button> : <span className="text-slate-300">—</span>}</td>)}{td(rupees(total), 'text-right font-bold tabular-nums')}</tr>;
              })}
            </tbody><tfoot><tr className="bg-slate-50 font-extrabold">{td('Total')}{months.map((month) => { const value = runningCategories.reduce((sum, category) => { const row = forecastFor(category, month.value); return sum + (row?.amount || 0); }, 0); return <td key={month.value} className="px-2 py-2 text-right tabular-nums">{rupees(value)}</td>; })}{td(rupees(runningForecastRows.reduce((sum, row) => sum + row.amount, 0)), 'text-right')}</tr></tfoot></TableShell>
{acquisitionForecast && <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">Acquisition is shown separately above: {acquisitionForecast.description} · <b>{rupees(acquisitionForecast.amount)}</b><button type="button" onClick={() => { setForecastDraft({ ...acquisitionForecast }); setShowForecastForm(true); }} className="rounded border border-slate-200 px-2 py-1 font-bold text-slate-700">Edit acquisition</button></p>}
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Investor accounts" detail="25:25:50 allocation. Collections taken reduce net investment." />
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full table-fixed border-collapse text-[10px] leading-tight sm:text-xs"><thead><tr>{['Particulars','Mr. Jagadish','Mr. Rajesh','Mr. Jaipal','Total'].map((label) => <th key={label} className="border-b border-slate-200 bg-slate-50 px-2 py-2 text-right font-bold text-slate-600 first:text-left">{label}</th>)}</tr></thead><tbody>
              {[
                ['Investment ratio', ...summary.investors.map((row) => `${row.share * 100}%`), '100%'],
                ['Must invest', ...summary.investors.map((row) => rupees(row.requiredInvestment)), rupees(summary.netInvestmentRequired)],
                ['Gross invested', ...summary.investors.map((row) => rupees(row.grossInvested)), rupees(summary.grossInvestorInvestment)],
                ['Collections taken', ...summary.investors.map((row) => rupees(row.collectionsTaken)), rupees(summary.schoolCollectionsTaken)],
                ['Net invested', ...summary.investors.map((row) => rupees(row.netInvested)), rupees(summary.netInvestmentMade)],
                ['Yet to invest', ...summary.investors.map((row) => rupees(row.remainingInvestment)), rupees(summary.remainingInvestment)],
                ['Monthly investment', ...summary.investors.map((row) => rupees(row.monthlyAverage)), rupees(summary.investors.reduce((sum, row) => sum + row.monthlyAverage, 0))],
              ].map((row, index) => <tr key={String(row[0])} className={index === 5 ? 'bg-emerald-50 font-extrabold' : ''}>{row.map((cell, cellIndex) => <td key={cellIndex} className={`border-b border-slate-100 px-2 py-2 ${cellIndex ? 'text-right tabular-nums' : 'font-semibold'}`}>{cell}</td>)}</tr>)}
            </tbody></table></div>
          </section>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Expected collections" /><TableShell><thead><tr>{['Particulars','Amount'].map(th)}</tr></thead><tbody>{[
              ['Active students’ committed fees', summary.activeCommittedFees], ['Cancelled students’ collections', summary.cancelledStudentCollections], ['Books and dress', summary.booksAndDress], ['Total expected collections', summary.expectedGrossCollections], ['School fees received', summary.feesCollected], ['Books and dress received', summary.booksAndDress], ['Total collections received', summary.totalCollectionsReceived], ['Yet to receive', summary.expectedGrossCollections - summary.totalCollectionsReceived],
            ].map(([label, amount], index) => <tr key={String(label)} className={[3,6,7].includes(index) ? 'bg-emerald-50/60 font-extrabold' : ''}>{td(String(label))}{td(rupees(Number(amount)), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell></section>
            <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Cash account" /><TableShell><thead><tr>{['Particulars','Amount'].map(th)}</tr></thead><tbody>{[
              ['Total cash collected', summary.cashCollected], ['Given to Mr. Jagadish', handoverAmount('Jagadish', false)], ['Given to Mr. Rajesh', handoverAmount('Rajesh', false)], ['Expenses done by school', summary.cashExpenses], ['Cash with principal', summary.cashInSchool],
            ].map(([label, amount], index) => <tr key={String(label)} className={index === 4 ? 'bg-emerald-50 font-extrabold' : ''}>{td(String(label))}{td(rupees(Number(amount)), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell></section>
            <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Online account" /><TableShell><thead><tr>{['Particulars','Amount'].map(th)}</tr></thead><tbody>{[
              ['Total online collected', summary.onlineCollected], ['Given to Mr. Jaipal', handoverAmount('Jaipal', true)], ['Given to Mr. Rajesh', handoverAmount('Rajesh', true)], ['Online expenses', summary.onlineExpenses], ['Online balance', summary.onlineInSchool],
            ].map(([label, amount], index) => <tr key={String(label)} className={index === 4 ? 'bg-emerald-50 font-extrabold' : ''}>{td(String(label))}{td(rupees(Number(amount)), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell></section>
            <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Total money utilisation" /><TableShell><thead><tr>{['Particulars','Amount'].map(th)}</tr></thead><tbody>{[
              ['Given to Mr. Jagadish', handoverAmount('Jagadish')], ['Given to Mr. Rajesh', handoverAmount('Rajesh')], ['Given to Mr. Jaipal', handoverAmount('Jaipal')], ['Expenses done by school', summary.totalActualExpenses - summary.investorFundedExpenses], ['Cash with principal', summary.cashInSchool], ['Online balance', summary.onlineInSchool], ['Total money accounted for', summary.totalCollectionsReceived],
            ].map(([label, amount], index) => <tr key={String(label)} className={index === 6 ? 'bg-emerald-50 font-extrabold' : ''}>{td(String(label))}{td(rupees(Number(amount)), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell></section>
          </div>
        </div>}
        {section === 'expenses' && <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Expenses and handovers" detail="Five separate ledgers. Internal transfers are not counted as additional project expenses." action={<button type="button" onClick={() => openEntry('SCHOOL_EXPENSE')} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add expense</button>} />
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5"><input value={expenseSearch} onChange={(e) => setExpenseSearch(e.target.value)} placeholder="Search records" className="h-9 rounded-lg border border-slate-200 px-3 text-xs" /><DateFilter label="From" value={dateFrom} onChange={setDateFrom} /><DateFilter label="To" value={dateTo} onChange={setDateTo} /><label className="text-[10px] font-bold uppercase text-slate-500">Payment mode<select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="ALL">All modes</option>{['Cash','Online','Other','Unknown'].map((mode) => <option key={mode}>{mode}</option>)}</select></label><label className="text-[10px] font-bold uppercase text-slate-500">Expense category<select value={expenseCategoryFilter} onChange={(e) => setExpenseCategoryFilter(e.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs"><option value="ALL">All categories</option>{expenseCategories.map((category) => <option key={category}>{category}</option>)}</select></label></div>
          </div>
          {renderExpenseTable('1. Expenses done by school', 'Includes school-funded expenses and refunds.', expenseLedgerRows, 'SCHOOL_EXPENSE')}
          {renderExpenseTable('2. Handovers to investors', 'Handovers are not project expenses.', handoverLedgerRows, 'SCHOOL_HANDOVER', undefined, true)}
          {renderExpenseTable('3. Mr. Jagadish’s expenses', 'Includes his direct expenses and funds supplied to Mr. Rajesh.', jagadishLedgerRows, 'INVESTOR_EXPENSE', 'Jagadish')}
          {renderExpenseTable('4. Mr. Rajesh’s expenses', 'Itemized handled expenses; individual funders are not identified in source records.', rajeshLedgerRows, 'INVESTOR_EXPENSE', 'Rajesh')}
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700"><b>Funding split for Mr. Rajesh’s pool:</b> Mr. Jagadish {rupees(summary.investorExpensePools.find((row) => row.holder === 'Rajesh')?.allocations.Jagadish || 0)} · Mr. Jaipal {rupees(summary.investorExpensePools.find((row) => row.holder === 'Rajesh')?.allocations.Jaipal || 0)} · Mr. Rajesh {rupees(summary.investorExpensePools.find((row) => row.holder === 'Rajesh')?.allocations.Rajesh || 0)} · Total handled {rupees(rajeshLedgerRows.filter((row) => !row.isCancelled).reduce((sum, row) => sum + row.amount, 0))}</div>
          {renderExpenseTable('5. Mr. Jaipal’s expenses', 'Includes his direct expenses and funds supplied to Mr. Rajesh.', jaipalLedgerRows, 'INVESTOR_EXPENSE', 'Jaipal')}
          <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Expenses page summary" /><TableShell><thead><tr>{['Particulars','Amount'].map(th)}</tr></thead><tbody>{[
            ['Mr. Jagadish’s direct expenditure', directExpenseRows.filter((row) => row.investor === 'Jagadish' && !row.contributionAlreadyRecorded).reduce((sum, row) => sum + row.amount, 0)],
            ['Mr. Rajesh’s total expenditure handled', rajeshLedgerRows.filter((row) => !row.isCancelled).reduce((sum, row) => sum + row.amount, 0)],
            ['Mr. Jaipal’s direct expenditure', directExpenseRows.filter((row) => row.investor === 'Jaipal' && !row.contributionAlreadyRecorded).reduce((sum, row) => sum + row.amount, 0)],
            ['Total investor-funded expenditure', summary.investorFundedExpenses], ['School-funded expenditure', summary.totalActualExpenses - summary.investorFundedExpenses], ['Total actual project expenditure', summary.totalActualExpenses],
          ].map(([label, amount], index) => <tr key={String(label)} className={index === 5 ? 'bg-emerald-50 font-extrabold' : ''}>{td(String(label))}{td(rupees(Number(amount)), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell></section>
        </div>}
        {section === 'collection-accounts' && <div className="space-y-4">
          <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Collection accounts" detail={`Figures through ${formatDateOnly(cutoffDate)}.`} action={<div className="flex flex-wrap gap-2"><button type="button" onClick={() => openEntry('BOOKS_COLLECTION')} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold"><Plus className="mr-1 inline h-4 w-4" />Add books / dress</button><button type="button" onClick={() => openEntry('MISC_COLLECTION')} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add other collection</button></div>} />
            <TableShell><thead><tr>{['Particulars','Amount'].map(th)}</tr></thead><tbody>{[['Cash received', summary.cashCollected], ['Online received', summary.onlineCollected], ['Total collections received', summary.totalCollectionsReceived]].map(([label, amount], index) => <tr key={String(label)} className={index === 2 ? 'bg-emerald-50 font-extrabold' : ''}>{td(String(label))}{td(rupees(Number(amount)), 'text-right font-bold tabular-nums')}</tr>)}</tbody></TableShell>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="School fee collections by student" detail="Cancelled students appear separately. Receipt details come from the source workbook." />
            <div className="mb-2 grid gap-2 sm:grid-cols-3"><input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="Search student" className="h-9 rounded-lg border border-slate-200 px-3 text-xs" /><select value={studentClassFilter} onChange={(e) => setStudentClassFilter(e.target.value)} className="h-9 rounded-lg border border-slate-200 px-2 text-xs"><option value="ALL">All classes</option>{studentClasses.map((name) => <option key={name}>{name}</option>)}</select><select value={studentStatusFilter} onChange={(e) => setStudentStatusFilter(e.target.value)} className="h-9 rounded-lg border border-slate-200 px-2 text-xs"><option value="ALL">Active and cancelled</option><option value="ACTIVE">Active only</option><option value="CANCELLED">Cancelled only</option></select></div>
            <TableShell><thead><tr>{['Student name','Class','Admission status','Committed fees','Collected fees','Pending fees','Receipt numbers','Payment dates'].map(th)}</tr></thead><tbody>{visibleStudents.filter((row) => row.isActive).map((row) => { const refs = receiptReferences.get(row.id); return <tr key={row.id}>{td(row.studentName,'font-semibold')}{td(row.className)}{td('Active','text-emerald-700')}{td(rupees(row.committedFees),'text-right')}{td(rupees(row.totalPaid),'text-right font-semibold')}{td(rupees(Math.max(0, row.committedFees - row.totalPaid)),'text-right')}{td(refs?.receiptNumbers || 'Not recorded')}{td(refs?.paymentDates || 'Not recorded')}</tr>; })}</tbody></TableShell>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Cancelled admissions and their collections" detail="Amounts remain visible here and are not counted again against active student dues." />
            <TableShell><thead><tr>{['Student name','Class','Status','Collected fees','Pending fees','Receipt numbers','Payment dates'].map(th)}</tr></thead><tbody>{visibleStudents.filter((row) => !row.isActive).map((row) => { const refs = receiptReferences.get(row.id); return <tr key={row.id} className="bg-rose-50/60">{td(row.studentName,'font-semibold')}{td(row.className)}{td('Cancelled','text-rose-700')}{td(rupees(row.totalPaid),'text-right font-semibold')}{td(rupees(0),'text-right')}{td(refs?.receiptNumbers || 'Not recorded')}{td(refs?.paymentDates || 'Not recorded')}</tr>; })}</tbody></TableShell>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Books and dress collections" detail={`Approved total through ${formatDateOnly(cutoffDate)}: ${rupees(bookCashTotal + bookOnlineTotal)}. Undated receipts remain undated in the ledger.`} />
            <TableShell><thead><tr>{['Date','Receipt reference','Cash','Online','Total','Remarks / verification'].map(th)}</tr></thead><tbody>{cutoffBooks.map((row) => <tr key={row.id} className={row.needsVerification ? 'bg-amber-50 text-amber-900' : ''}>{td(displayDate(row.date || ''))}{td(row.receiptReference || '—')}{td(rupees(row.cashPaid),'text-right')}{td(rupees(row.onlinePaid),'text-right')}{td(rupees(row.cashPaid + row.onlinePaid),'text-right font-semibold')}{td(row.needsVerification ? 'Date needs verification; excluded from totals' : row.remarks || 'Approved opening record')}</tr>)}</tbody><tfoot><tr className="bg-slate-50 font-extrabold">{td('Approved total')}{td('')}{td(rupees(bookCashTotal),'text-right')}{td(rupees(bookOnlineTotal),'text-right')}{td(rupees(bookCashTotal + bookOnlineTotal),'text-right')}{td('Undated ₹580 included as approved on 15 Dec')}</tr></tfoot></TableShell>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-3"><SectionHeading title="Miscellaneous collections" detail="Field-trip income and expense keep the previously approved net treatment; no duplicate income is added." action={<button type="button" onClick={() => openEntry('MISC_COLLECTION')} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white"><Plus className="mr-1 inline h-4 w-4" />Add collection</button>} />
            <TableShell><thead><tr>{['Date','Particulars','Received from','Mode','Amount','Action'].map(th)}</tr></thead><tbody>{cutoffEntries.filter((row) => row.entryType === 'MISC_COLLECTION').map((row) => <tr key={row.id} className={row.isCancelled ? 'bg-rose-50/70' : ''}>{td(displayDate(row.date))}{td(row.category)}{td(row.paidTo || row.receivedFrom || '—')}{td(row.channel)}{td(rupees(row.amount),'font-bold')}{td(entryActions(row))}</tr>)}</tbody><tfoot><tr className="bg-slate-50 font-extrabold"><td colSpan={4} className="px-3 py-2 text-right">Total</td>{td(rupees(amountTotal(cutoffEntries.filter((row) => row.entryType === 'MISC_COLLECTION'))),'text-right')}{td('')}</tr></tfoot></TableShell>
            {!cutoffEntries.some((row) => row.entryType === 'MISC_COLLECTION') && <p className="mt-2 text-xs text-slate-500">No miscellaneous collection records through the statement date.</p>}
          </section>
        </div>}
      </div>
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
        {(draftKind === 'INVESTOR_EXPENSE' || draftKind === 'INVESTOR_CONTRIBUTION' || draftKind === 'INVESTOR_TRANSFER') && <label className="field-label">Original funding investor<select value={draftInvestor} onChange={(e) => setDraftInvestor(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.map((i) => <option key={i} value={i}>{investorDisplay(i)}</option>)}</select></label>}
        {(draftKind === 'INVESTOR_EXPENSE' || draftKind === 'INVESTOR_TRANSFER') && <label className="field-label">Money currently held / paid by<select value={draftHolder} onChange={(e) => setDraftHolder(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.map((i) => <option key={i} value={i}>{investorDisplay(i)}</option>)}</select></label>}
        {draftKind === 'INVESTOR_TRANSFER' && <label className="field-label">Transfer to<select value={draftTransferTo} onChange={(e) => setDraftTransferTo(e.target.value as GayatriInvestor)} className="field-input">{INVESTORS.filter((i) => i !== draftInvestor).map((i) => <option key={i} value={i}>{investorDisplay(i)}</option>)}</select></label>}
        {draftKind === 'INVESTOR_EXPENSE' && <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={contributionAlreadyRecorded} onChange={(e) => setContributionAlreadyRecorded(e.target.checked)} />Paid from a contribution already recorded</label>}
        {draftKind === 'SCHOOL_HANDOVER' && <label className="field-label">Against date<input type="date" value={draftAgainstDate} onChange={(e) => setDraftAgainstDate(e.target.value)} className="field-input" /></label>}
        <label className="field-label sm:col-span-2">Remarks<textarea value={draftRemarks} onChange={(e) => setDraftRemarks(e.target.value)} className="field-input min-h-20" required /></label>
        {actionError && <div className="sm:col-span-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{actionError}</div>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={() => { setShowEntryForm(false); setEditingEntry(null); }} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold">Cancel</button><button disabled={saving} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : editingEntry ? 'Save changes' : 'Save record'}</button></div>
      </form>
    </Modal>}

    {showForecastForm && <Modal title={forecastDraft.id ? 'Edit forecast' : 'Add projected expense'} onClose={() => setShowForecastForm(false)}><form onSubmit={(e) => void saveForecast(e)} className="grid gap-3 sm:grid-cols-2">
      <label className="field-label">Month<input type="month" min="2026-12" max="2027-05" value={forecastDraft.month} onChange={(e) => setForecastDraft({ ...forecastDraft, month: e.target.value })} className="field-input" required /></label>
      <label className="field-label">Amount<input type="number" min="0.01" step="0.01" value={forecastDraft.amount || ''} onChange={(e) => setForecastDraft({ ...forecastDraft, amount: Number(e.target.value) })} className="field-input" required /></label>
      <label className="field-label">Category<input value={forecastDraft.category} onChange={(e) => setForecastDraft({ ...forecastDraft, category: e.target.value })} className="field-input" required /></label>
      <label className="field-label">Description<input value={forecastDraft.description} onChange={(e) => setForecastDraft({ ...forecastDraft, description: e.target.value })} className="field-input" required /></label>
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
