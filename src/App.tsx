import React, { useLayoutEffect, useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  AppView,
  ClassFeeConfig,
  CashExpense,
  CashHandover,
  CashCount,
  DayCloseRecord,
  FeeHeadDefinition,
  Installment,
  PaymentAllocation,
  PaymentMode,
  PaymentTransaction,
  SchoolProfile,
  Student,
  StudentFeeStructure,
  StudentFinancialSummary,
  ToleranceConfig,
} from './types';
import {
  calculateFifoAllocations,
  computeStudentFinancialSummary,
  generateInstallments,
} from './utils/feeCalculator';
import { computeSystemAnalytics } from './utils/analyticsEngine';
import { DEFAULT_SCRIPT_WEBAPP_URL } from './config';
import { EMBEDDED, onEdunidhiRequest, tellEdunidhi, watchOpenWindows, type EmbedRequest } from './services/embed';
import { canChangeRecords, clearSession, getLastSchool, getSession, saveSession, SIGN_IN_AGAIN_EVENT, type Session } from './services/session';
import { getKolkataToday } from './utils/dateUtils';
import {
  normalizeClassConfigs,
  normalizeFeeHeads,
  normalizeInstallments,
  normalizeStructures,
  normalizeStudents,
  normalizeTransactions,
} from './utils/normalizeCloudData';
import { sortClassList, STANDARD_CLASS_ORDER } from './utils/classOrder';
import { formatCurrency, formatDate } from './utils/numberToWords';
import {
  DEFAULT_TOLERANCE,
  DATA_REVISION_KEY,
  exportDataAsJson,
  saveDataRevision,
  getDailyCollectionTarget,
  getDayCloseRecords,
  getStoredClassConfigs,
  getStoredCashExpenses,
  getStoredCashHandovers,
  getStoredFeeHeads,
  getStoredInstallments,
  getStoredSchoolProfile,
  getStoredStudents,
  getStoredStructures,
  getStoredToleranceConfig,
  getStoredTransactions,
  getDefaultSchoolProfile,
  restoreDataFromJson,
  saveClassConfigs,
  saveCashExpenses,
  getStoredCashExpenseHeads,
  saveCashExpenseHeads,
  saveCashHandovers,
  saveDailyCollectionTarget,
  saveDayCloseRecords,
  saveInstallments,
  saveSchoolProfile,
  saveStudents,
  saveStructures,
  saveToleranceConfig,
  saveTransactions,
} from './utils/storage';
import {
  addStudentRepo,
  bulkAddStudentsRepo,
  cancelPaymentRepo,
  closeDayRepo,
  saveCashCountRepo,
  getBootstrapDataRepo,
  getChangesRepo,
  importChunkRepo,
  recordPaymentRepo,
  reopenDayRepo,
  saveClassConfigRepo,
  patchStudentRepo,
  changePasscodeRepo,
  saveFeeStructureRepo,
  saveSettingsRepo,
  setStudentActiveRepo,
  updateTransactionSlipRepo,
  addCashExpenseRepo,
  cancelCashExpenseRepo,
  addCashExpenseHeadRepo,
  addCashHandoverRepo,
  cancelCashHandoverRepo,
} from './services/googleSheetsRepository';
import type { NewStudent } from './components/AddStudentModal';
import type { StudentListFilters } from './components/MasterStudentTable';
import { AppShell } from './components/AppShell';
import { EdunidhiSignIn, SignInPage } from './components/SignIn';
import { getDuplicateReceiptGroups } from './utils/receiptAudit';
import { assertCurrentSchoolData } from './utils/writeFreshness';
import { getVerifiedCachedRevision, parseBackendRevision } from './utils/syncRevision';

const FinancialDashboard = React.lazy(() => import('./components/FinancialDashboard').then((module) => ({ default: module.FinancialDashboard })));
const CashAccountsPage = React.lazy(() => import('./components/CashAccountsPage').then((module) => ({ default: module.CashAccountsPage })));
const LinkPaymentsPage = React.lazy(() => import('./components/LinkPaymentsPage').then((module) => ({ default: module.LinkPaymentsPage })));
const SriGayatriFinanceApp = React.lazy(() => import('./components/SriGayatriFinanceApp').then((module) => ({ default: module.SriGayatriFinanceApp })));
const PaymentModal = React.lazy(() => import('./components/PaymentModal').then((module) => ({ default: module.PaymentModal })));
const DualA5ReceiptModal = React.lazy(() => import('./components/DualA5ReceiptModal').then((module) => ({ default: module.DualA5ReceiptModal })));
const PermissionModal = React.lazy(() => import('./components/PermissionModal').then((module) => ({ default: module.PermissionModal })));
const StudentLedgerModal = React.lazy(() => import('./components/StudentLedgerModal').then((module) => ({ default: module.StudentLedgerModal })));
const FeeStructureModal = React.lazy(() => import('./components/FeeStructureModal').then((module) => ({ default: module.FeeStructureModal })));
const AddStudentModal = React.lazy(() => import('./components/AddStudentModal').then((module) => ({ default: module.AddStudentModal })));
const ClassFeeMasterModal = React.lazy(() => import('./components/ClassFeeMasterModal').then((module) => ({ default: module.ClassFeeMasterModal })));
const SchoolSettingsModal = React.lazy(() => import('./components/SchoolSettingsModal').then((module) => ({ default: module.SchoolSettingsModal })));
const HelpModal = React.lazy(() => import('./components/HelpModal').then((module) => ({ default: module.HelpModal })));
const BulkUploadModal = React.lazy(() => import('./components/BulkUploadModal').then((module) => ({ default: module.BulkUploadModal })));
const ReceiptsPage = React.lazy(() => import('./components/ReceiptsPage').then((module) => ({ default: module.ReceiptsPage })));
const FlaggedReceiptsView = React.lazy(() => import('./components/FlaggedReceiptsView').then((module) => ({ default: module.FlaggedReceiptsView })));
const MasterStudentTable = React.lazy(() => import('./components/MasterStudentTable').then((module) => ({ default: module.MasterStudentTable })));

import { isCashCancelled } from './utils/cashAccounting';
import { DEFAULT_CASH_EXPENSE_HEADS } from './utils/cashAccounting';

const getTransportMonthsFromRemarks = (remarks?: string) => {
  const match = (remarks || '').match(/transportMonths=([0-9,]+)/);
  return match
    ? match[1].split(',').map((value) => Number(value)).filter((value) => Number.isFinite(value))
    : undefined;
};

function safeInitialCache<T>(read: () => T, fallback: T, name: string): T {
  try {
    return read();
  } catch (error) {
    console.warn(`Could not read cached ${name}; loading it from Google Sheets instead.`, error);
    return fallback;
  }
}

function saveScreenPreference(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch {
    console.warn(`Could not save the ${key} screen preference; continuing with live data.`);
  }
}

function AppWorkspace({ session, onSession, onLogout }: { session: Session; onSession: (session: Session) => void; onLogout: () => void }) {
  const activeSchoolId = session.schoolId;
  const role = session.role;
  const canChange = canChangeRecords(role);
  const isReadOnlyRole = !canChange;
  const appLocalKey = (key: string) => activeSchoolId === 'SRI_GAYATRI' ? `sfc_sg_${key}` : key;
  const lastSyncStorageKey = appLocalKey('sfc_last_successful_sync');
  // -------------------------------------------------------------
  // 1. Core State
  // -------------------------------------------------------------
  const [students, setStudents] = useState<Student[]>(() => safeInitialCache(() => normalizeStudents(getStoredStudents()), [], 'students'));
  const [structures, setStructures] = useState<StudentFeeStructure[]>(() => safeInitialCache(() => normalizeStructures(getStoredStructures()), [], 'fee structures'));
  const [installments, setInstallments] = useState<Installment[]>(() => safeInitialCache(() => normalizeInstallments(getStoredInstallments()), [], 'installments'));
  const [transactions, setTransactions] = useState<PaymentTransaction[]>(() => safeInitialCache(() => normalizeTransactions(getStoredTransactions(), installments), [], 'payments'));
  const [classConfigs, setClassConfigs] = useState<ClassFeeConfig[]>(() => safeInitialCache(() => normalizeClassConfigs(getStoredClassConfigs()), [], 'class settings'));
  const [feeHeads, setFeeHeads] = useState<FeeHeadDefinition[]>(() => safeInitialCache(() => normalizeFeeHeads(getStoredFeeHeads()), [], 'fee heads'));
  const [tolerance, setTolerance] = useState<ToleranceConfig>(() => safeInitialCache(getStoredToleranceConfig, DEFAULT_TOLERANCE, 'tolerance settings'));
  const [schoolProfile, setSchoolProfile] = useState<SchoolProfile>(() => safeInitialCache(getStoredSchoolProfile, getDefaultSchoolProfile(), 'school settings'));
  const [dailyTarget, setDailyTarget] = useState<number>(() => safeInitialCache(getDailyCollectionTarget, 50000, 'daily target'));
  const [dayCloseRecords, setDayCloseRecords] = useState<Record<string, DayCloseRecord>>(() => safeInitialCache(getDayCloseRecords, {}, 'day-close records'));
  const [cashExpenses, setCashExpenses] = useState<CashExpense[]>(() => safeInitialCache(() => getStoredCashExpenses().map((expense) => ({ ...expense, entryType: expense.entryType === 'GAIN' ? 'GAIN' : 'EXPENSE', isCancelled: isCashCancelled(expense) })), [], 'cash expenses'));
  const [cashExpenseHeads, setCashExpenseHeads] = useState<string[]>(() => safeInitialCache(() => Array.from(new Set([...DEFAULT_CASH_EXPENSE_HEADS, ...getStoredCashExpenseHeads()])), DEFAULT_CASH_EXPENSE_HEADS, 'cash-expense categories'));
  const [cashCounts, setCashCounts] = useState<CashCount[]>([]);
  const [cashHandovers, setCashHandovers] = useState<CashHandover[]>(() => safeInitialCache(getStoredCashHandovers, [], 'cash handovers'));
  const [cashBackendReady, setCashBackendReady] = useState(false);
  const [hasLoadedFromBackend, setHasLoadedFromBackend] = useState(false);

  // Current app page state.
  const [currentView, setCurrentView] = useState<AppView>(() => {
    // Sri Gayatri always starts at the student ledger after login; navigation
    // choices are session-only so staff do not reopen on an admin page.
    if (activeSchoolId === 'SRI_GAYATRI' || EMBEDDED) return 'LEDGER';
    return safeInitialCache(() => {
      const saved = localStorage.getItem(appLocalKey('sfc_current_view'));
      if (saved === 'ANALYTICS' || saved === 'RECEIPTS') return saved;
      if (saved === 'FLAGGED_RECEIPTS') return 'LEDGER';
      if (saved === 'CASH_CLOSING') return 'CASH_EXPENSES';
      if (saved === 'CASH_EXPENSES' || saved === 'LINK_PAYMENTS') return saved;
      return 'LEDGER';
    }, 'LEDGER', 'saved page');
  });
  const [notice, setNotice] = useState('');
  // Sri Gayatri has one Reports page with these parts.
  const [reportPart, setReportPart] = useState<'fees' | 'collections' | 'accounts'>('fees');
  const handleSetCurrentView = (view: AppView) => {
    // Accounts closing is now a part of Cash accounts. An older page may still ask for it.
    if (view === 'CASH_CLOSING') view = 'CASH_EXPENSES';
    if (activeSchoolId === 'SRI_GAYATRI') {
      const allowedViews: AppView[] = ['LEDGER', 'RECEIPTS', 'ANALYTICS', 'FLAGGED_RECEIPTS', 'SRI_GAYATRI_FINANCE', 'SCHOOL_ACCOUNTS', 'LINK_PAYMENTS'];
      if (!allowedViews.includes(view)) return;
      // Finance is now a part of Reports. An older page may still ask for it.
      setReportPart(view === 'SRI_GAYATRI_FINANCE' ? 'collections' : 'fees');
      if (view === 'SRI_GAYATRI_FINANCE') view = 'ANALYTICS';
    }
    setCurrentView(view);
    window.scrollTo(0, 0);
    if (!EMBEDDED) saveScreenPreference(appLocalKey('sfc_current_view'), view);
  };

  useEffect(() => { document.documentElement.classList.remove('dark'); }, []);

  // Dues are shown as on this date. It follows the calendar at midnight
  // unless someone picked another date.
  const [asOfDate, setAsOfDate] = useState<string>(() => getKolkataToday());
  const calendarDay = useRef(getKolkataToday());
  useEffect(() => {
    const timer = window.setInterval(() => {
      const today = getKolkataToday(), previous = calendarDay.current;
      if (today === previous) return;
      calendarDay.current = today;
      setAsOfDate((date) => date === previous ? today : date);
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Filter State
  const [filters, setFilters] = useState<StudentListFilters>({
    selectedClass: 'ALL',
    selectedStatus: 'ALL',
    selectedCategory: 'ALL',
  });

  // Backend Sync State
  const scriptUrl = DEFAULT_SCRIPT_WEBAPP_URL;
  const [isSheetsConnected, setIsSheetsConnected] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | undefined>(() => safeInitialCache(
    () => localStorage.getItem(lastSyncStorageKey) || undefined,
    undefined,
    'last successful sync time',
  ));
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncInFlight = useRef(false);
  const failedChecks = useRef(0);
  // A copy read before our own save must not replace the saved result.
  const saveCount = useRef(0);
  const hasCachedOperationalData = students.length > 0 && structures.length > 0 && installments.length > 0;
  const syncRevisionStorageKey = DATA_REVISION_KEY;
  const [initialCachedRevision] = useState(() => safeInitialCache(
    () => getVerifiedCachedRevision(localStorage.getItem(syncRevisionStorageKey), hasCachedOperationalData, lastSyncTime),
    undefined,
    'verified data revision',
  ));
  const revisionRef = useRef<number | undefined>(initialCachedRevision);

  // -------------------------------------------------------------
  // 2. Modals Active State
  // -------------------------------------------------------------
  const [activeModal, setActiveModal] = useState<
    | 'NONE'
    | 'PAYMENT'
    | 'RECEIPT'
    | 'PERMISSION'
    | 'LEDGER'
    | 'FEE_STRUCTURE'
    | 'ADD_STUDENT'
    | 'CLASS_MASTER'
    | 'SCHOOL_SETTINGS'
    | 'HELP'
    | 'BULK_UPLOAD'
  >('NONE');

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [activeReceiptTransaction, setActiveReceiptTransaction] = useState<PaymentTransaction | null>(null);
  const [askDateFor, setAskDateFor] = useState('');
  const [activeReceiptBalanceSnapshot, setActiveReceiptBalanceSnapshot] = useState<{
    totalBalance: number;
    nextDueDate: string | null;
    nextInstallmentBalance: number;
  } | null>(null);

  // Edunidhi can ask for a page, or for one form over its own list. Collect fees
  // and the ledger open at once from the records saved on this computer; Save
  // waits for the latest ones. Other forms wait before they open.
  const [embedRequest, setEmbedRequest] = useState<EmbedRequest | null>(null);
  const [formOnly, setFormOnly] = useState(false);
  useEffect(() => { const stop = onEdunidhiRequest(setEmbedRequest); tellEdunidhi('ready'); return stop; }, []);
  // -------------------------------------------------------------
  // 3. LocalStorage Persistence Sync
  // -------------------------------------------------------------
  useEffect(() => {
    if (hasLoadedFromBackend) saveStudents(students);
  }, [students, hasLoadedFromBackend]);

  useEffect(() => {
    if (hasLoadedFromBackend) saveStructures(structures);
  }, [structures, hasLoadedFromBackend]);

  useEffect(() => {
    if (hasLoadedFromBackend) saveInstallments(installments);
  }, [installments, hasLoadedFromBackend]);

  useEffect(() => {
    if (hasLoadedFromBackend) saveTransactions(transactions);
  }, [transactions, hasLoadedFromBackend]);

  useEffect(() => {
    if (hasLoadedFromBackend) saveClassConfigs(classConfigs);
  }, [classConfigs, hasLoadedFromBackend]);

  useEffect(() => {
    if (hasLoadedFromBackend) saveToleranceConfig(tolerance);
  }, [tolerance, hasLoadedFromBackend]);

  useEffect(() => {
    if (hasLoadedFromBackend) saveSchoolProfile(schoolProfile);
  }, [schoolProfile, hasLoadedFromBackend]);

  useEffect(() => { if (hasLoadedFromBackend) saveCashExpenses(cashExpenses); }, [cashExpenses, hasLoadedFromBackend]);
  useEffect(() => { if (hasLoadedFromBackend) saveCashExpenseHeads(cashExpenseHeads); }, [cashExpenseHeads, hasLoadedFromBackend]);
  useEffect(() => { if (hasLoadedFromBackend) saveCashHandovers(cashHandovers); }, [cashHandovers, hasLoadedFromBackend]);

  // Save the revision only after a complete backend snapshot has been written
  // to the browser cache. Future opens can then make a small change check.
  useEffect(() => {
    if (!hasLoadedFromBackend || !students.length || !structures.length || !installments.length || revisionRef.current === undefined) return;
    saveDataRevision(revisionRef.current);
  }, [hasLoadedFromBackend, students, structures, installments, transactions, syncRevisionStorageKey]);

  const [isOnline, setIsOnline] = useState<boolean>(false);

  const applyBootstrapData = useCallback((data: any) => {
    if (!data || !Array.isArray(data.students) || !Array.isArray(data.installments) || !Array.isArray(data.transactions)) {
      throw new Error('The Google Sheets backend returned an incomplete data snapshot.');
    }
    setStudents(normalizeStudents(data.students));
    setStructures(normalizeStructures(data.structures));
    setInstallments(normalizeInstallments(data.installments));
    setTransactions(normalizeTransactions(data.transactions, normalizeInstallments(data.installments)));
    if (Array.isArray(data.classConfigs) && data.classConfigs.length) setClassConfigs(normalizeClassConfigs(data.classConfigs));
    if (Array.isArray(data.feeHeads) && data.feeHeads.length) setFeeHeads(normalizeFeeHeads(data.feeHeads));
    if (data.schoolProfile) setSchoolProfile((prev) => ({ ...prev, ...data.schoolProfile }));
    if (data.tolerance) setTolerance((prev) => ({ ...prev, ...data.tolerance }));
    if (typeof data.dailyTarget === 'number') setDailyTarget(data.dailyTarget);
    if (data.dayCloseRecords) setDayCloseRecords(data.dayCloseRecords);
    if (Array.isArray(data.cashExpenses)) setCashExpenses(data.cashExpenses.map((expense: CashExpense) => ({ ...expense, entryType: expense.entryType === 'GAIN' ? 'GAIN' : 'EXPENSE', isCancelled: isCashCancelled(expense) })));
    if (Array.isArray(data.cashExpenseHeads)) setCashExpenseHeads(Array.from(new Set([...DEFAULT_CASH_EXPENSE_HEADS, ...data.cashExpenseHeads])));
    if (Array.isArray(data.cashHandovers)) setCashHandovers(data.cashHandovers.map((handover: CashHandover) => ({ ...handover, channel: handover.channel === 'Online' ? 'Online' : 'Cash' })));
    if (Array.isArray(data.cashCounts)) setCashCounts(data.cashCounts);
    setCashBackendReady(Number(data.cashAccountingVersion) >= 6);
    setHasLoadedFromBackend(true);
  }, []);

  const markUpdated = useCallback(() => {
    failedChecks.current = 0;
    setIsSheetsConnected(true);
    setIsOnline(true);
    setSyncError(null);
    const syncedAt = new Date().toISOString();
    setLastSyncTime(syncedAt);
    try { localStorage.setItem(lastSyncStorageKey, syncedAt); } catch { /* The time on screen is still right. */ }
  }, [lastSyncStorageKey]);

  const refreshFromSheets = useCallback(async (showSpinner = false): Promise<boolean> => {
    if (syncInFlight.current) {
      if (!showSpinner) return false;
      setIsSyncing(true);
      while (syncInFlight.current) await new Promise((resolve) => window.setTimeout(resolve, 200));
    }
    syncInFlight.current = true;
    if (showSpinner) setIsSyncing(true);
    try {
      for (let attempt = 0; ; attempt++) {
        const savesBefore = saveCount.current;
        const response = revisionRef.current === undefined
          ? await getBootstrapDataRepo(scriptUrl)
          : await getChangesRepo(scriptUrl, revisionRef.current);
        if (!response.success || !response.data) throw new Error(response.error || 'Could not get the latest school records.');
        if (response.data.unchanged) {
          // The saved copy on this computer is the current one.
          setCashBackendReady(true);
          setHasLoadedFromBackend(true);
        } else {
          if (savesBefore !== saveCount.current && attempt < 2) continue;
          applyBootstrapData(response.data);
        }
        if (!response.data.unchanged) revisionRef.current = parseBackendRevision(response.revision ?? response.data.revision);
        break;
      }
      markUpdated();
      return true;
    } catch (error: any) {
      failedChecks.current += 1;
      // One missed background check is normal on school internet.
      if (showSpinner || failedChecks.current >= 3 || !navigator.onLine) {
        setIsSheetsConnected(false);
        setIsOnline(false);
        setSyncError(error?.message || 'Could not get the latest school records.');
      }
      return false;
    } finally {
      syncInFlight.current = false;
      setIsInitialLoading(false);
      setIsSyncing(false);
    }
  }, [applyBootstrapData, markUpdated, scriptUrl]);

  // After our own save: when nobody else changed anything in between, the
  // screen is already up to date and no full reload is needed.
  const noteSaved = useCallback((result: { previousRevision?: number; revision?: number }): boolean => {
    saveCount.current += 1;
    tellEdunidhi('saved');
    const isNext = revisionRef.current !== undefined && result.previousRevision === revisionRef.current && result.revision !== undefined;
    if (isNext) { revisionRef.current = result.revision; markUpdated(); }
    else window.setTimeout(() => { void refreshFromSheets(false); }, 0);
    return isNext;
  }, [markUpdated, refreshFromSheets]);

  useEffect(() => {
    void refreshFromSheets(true);
    const check = () => { if (document.visibilityState === 'visible') void refreshFromSheets(false); };
    const timer = window.setInterval(check, 20000);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, [refreshFromSheets]);

  useEffect(() => {
    const markOffline = () => {
      setIsOnline(false);
      setIsSheetsConnected(false);
      setSyncError('No internet connection.');
    };
    const checkAgain = () => { void refreshFromSheets(true); };
    if (!navigator.onLine) markOffline();
    window.addEventListener('offline', markOffline);
    window.addEventListener('online', checkAgain);
    return () => {
      window.removeEventListener('offline', markOffline);
      window.removeEventListener('online', checkAgain);
    };
  }, [refreshFromSheets]);

  // Safe schoolProfile guaranteeing all fields
  const safeSchoolProfile: SchoolProfile = useMemo(() => {
    const profileDefaults = getDefaultSchoolProfile();
    return {
      ...profileDefaults,
      ...(schoolProfile || {}),
      phone: schoolProfile?.phone || (activeSchoolId === 'SRI_GAYATRI' ? '7396463633' : profileDefaults.phone),
      currencySymbol: schoolProfile?.currencySymbol || profileDefaults.currencySymbol,
      enabledReceiptFields: { ...profileDefaults.enabledReceiptFields, ...(schoolProfile?.enabledReceiptFields || {}) },
      mandatoryStudentFields: { ...profileDefaults.mandatoryStudentFields, ...(schoolProfile?.mandatoryStudentFields || {}) },
    };
  }, [schoolProfile, activeSchoolId]);

  // Distinct Classes List (Ordered Nursery -> LKG -> UKG -> Class 1..10)
  const classList = useMemo(() => {
    const classSet = new Set<string>(STANDARD_CLASS_ORDER);
    classConfigs.forEach((c) => classSet.add(c.className));
    students.forEach((s) => {
      if (s.className) classSet.add(s.className);
    });
    return sortClassList(Array.from(classSet));
  }, [classConfigs, students]);

  const studentsForActiveScreens = useMemo(() => {
    return students.filter((student) => {
      const name = student.name.trim().toLowerCase();
      const isTrialChild = name === 'trial' || name.startsWith('trial ');
      return !isTrialChild;
    });
  }, [students]);

  // -------------------------------------------------------------
  // 4. Financial Calculations & Summary Computations
  // -------------------------------------------------------------
  const studentSummaries = useMemo<Record<string, StudentFinancialSummary>>(() => {
    const map: Record<string, StudentFinancialSummary> = {};
    studentsForActiveScreens.forEach((student) => {
      map[student.id] = computeStudentFinancialSummary(
        student,
        structures,
        installments,
        transactions,
        tolerance,
        asOfDate
      );
    });
    return map;
  }, [studentsForActiveScreens, structures, installments, transactions, tolerance, asOfDate]);

  // Overall Financial Analytics
  const analytics = useMemo(() => {
    // Do not scan the full payment history while the student ledger is open.
    if (currentView !== 'ANALYTICS') return null;
    return computeSystemAnalytics(
      studentsForActiveScreens,
      structures,
      installments,
      transactions,
      tolerance,
      asOfDate,
      feeHeads
    );
  }, [currentView, studentsForActiveScreens, structures, installments, transactions, tolerance, asOfDate, feeHeads]);

  const flaggedReceiptCount = useMemo(
    () => getDuplicateReceiptGroups(transactions).length,
    [transactions]
  );

  // Selected student entity and summary
  const selectedStudent = useMemo(() => {
    return students.find((s) => s.id === selectedStudentId);
  }, [students, selectedStudentId]);

  const selectedSummary = useMemo(() => {
    return selectedStudentId ? studentSummaries[selectedStudentId] : undefined;
  }, [studentSummaries, selectedStudentId]);

  // -------------------------------------------------------------
  // 5. Payment Collection Handler (Firestore Transactional Safety)
  // -------------------------------------------------------------
  // Another computer's receipt can arrive while ours is being saved, so the
  // newest records are changed, not the ones from when Save was pressed.
  const newest = useRef({ installments, transactions });
  newest.current = { installments, transactions };
  const applyMoneyChange = (transaction: PaymentTransaction, changed: Installment[]) => {
    const byId = new Map(normalizeInstallments(changed).map((item) => [item.id, item]));
    const nextInstallments = newest.current.installments.map((item) => byId.get(item.id) || item);
    const saved = normalizeTransactions([transaction], nextInstallments)[0];
    const nextTransactions = [...newest.current.transactions.filter((item) => item.id !== saved.id), saved];
    setInstallments(nextInstallments);
    setTransactions(nextTransactions);
    return { saved, nextInstallments, nextTransactions };
  };

  const handleSavePayment = async (transactionData: PaymentTransaction, allocations: PaymentAllocation[]) => {
    assertCurrentSchoolData(isOnline);
    const result = await recordPaymentRepo(scriptUrl, { ...transactionData, allocations }, transactionData.id);
    if (!result.success || !result.data?.transaction) throw new Error(result.error || 'The payment was not saved.');

    showNewReceipt({ allocations, ...result.data.transaction }, result.data.installments || [], result.data.nextReceiptSequence, result);
  };

  // Counter and online payments end the same way: the receipt opens, ready to print.
  // It gives back what the student still owes till today.
  const showNewReceipt = (made: PaymentTransaction, changed: Installment[], nextReceiptSequence: number | undefined, result: { previousRevision?: number; revision?: number }) => {
    const { saved, nextInstallments, nextTransactions } = applyMoneyChange(made, changed);
    let owes = 0;
    const student = students.find((item) => item.id === saved.studentId);
    if (student) {
      const fresh = computeStudentFinancialSummary(student, structures, nextInstallments, nextTransactions, tolerance, asOfDate);
      owes = fresh.dueTillDate;
      setActiveReceiptBalanceSnapshot({ totalBalance: fresh.totalDue, nextDueDate: fresh.nextDueDate, nextInstallmentBalance: fresh.nextInstallmentBalance || 0 });
    } else setActiveReceiptBalanceSnapshot(null);
    if (nextReceiptSequence) setSchoolProfile((current) => ({ ...current, nextReceiptSequence }));
    noteSaved(result);
    setActiveReceiptTransaction(saved);
    setActiveModal('RECEIPT');
    return { saved, owes };
  };
  // An online payment also needs the new date when fees are still due.
  useEffect(() => watchOpenWindows(), []);
  const showOnlineReceipt = (data: { transaction?: PaymentTransaction; installments?: Installment[]; nextReceiptSequence?: number; previousRevision?: number; revision?: number }) => {
    if (!data?.transaction) { noteSaved({}); return; }
    const { saved, owes } = showNewReceipt(data.transaction, data.installments || [], data.nextReceiptSequence, data);
    setAskDateFor(owes > 0.01 ? saved.studentId : '');
  };

  // -------------------------------------------------------------
  // 6. Void / Cancel Receipt Handler (Firestore Transactional Safety)
  // -------------------------------------------------------------
  const handleCancelReceipt = async (transactionId: string, cancelReason: string) => {
    assertCurrentSchoolData(isOnline);
    if (!cancelReason.trim()) throw new Error('Cancellation reason is required.');
    const result = await cancelPaymentRepo(scriptUrl, transactionId, cancelReason.trim());
    if (!result.success || !result.data?.transaction) throw new Error(result.error || 'The receipt was not cancelled.');
    const before = transactions.find((item) => item.id === transactionId);
    applyMoneyChange({ ...before, ...result.data.transaction, allocations: before?.allocations || [] } as PaymentTransaction, result.data.installments || []);
    noteSaved(result);
  };

  // -------------------------------------------------------------
  // 7. Grace Permission Handler
  // -------------------------------------------------------------
  const handleSavePermission = async (
    studentId: string,
    permissionExpiresAt: string | undefined,
    permissionReason: string | undefined,
    manualCategoryOverride: 'auto' | 'id_card' | 'permission' | 'action'
  ) => {
    assertCurrentSchoolData(isOnline);
    const student = students.find((item) => item.id === studentId);
    if (!student) throw new Error('Student not found. Please refresh and try again.');
    const update = await patchStudentRepo(scriptUrl, studentId, {
      manualCategoryOverride,
      // An empty value clears the date in the sheet; leaving it out would keep the old one.
      permissionExpiresAt: permissionExpiresAt || '',
      permissionReason: permissionReason ?? student.permissionReason,
    });
    if (!update.success) throw new Error(update.error || 'The permission was not saved.');
    setStudents((current) => current.map((item) => item.id === studentId
      ? { ...item, manualCategoryOverride, permissionExpiresAt, permissionReason: permissionReason ?? item.permissionReason }
      : item));
    noteSaved(update);
  };

  // -------------------------------------------------------------
  // 8. Fee Structure & Spot Fees Handler
  // -------------------------------------------------------------
  const handleSaveStudentAndFees = async (updatedStudent: Student, newStructures: StudentFeeStructure[] | null) => {
    assertCurrentSchoolData(isOnline);
    const studentId = updatedStudent.id;
    const existingStudentInstallments = installments.filter((i) => i.studentId === studentId);
    const newInstallmentsList: Installment[] = [];

    (newStructures || []).forEach((struct) => {
      const generated = generateInstallments(
        struct.id,
        studentId,
        struct.headName,
        struct.committedFee,
        struct.installmentsCount,
        activeSchoolId === 'SRI_GAYATRI' && /school|tuition|academic/i.test(struct.headName) ? 5 : undefined,
        10,
        undefined,
        activeSchoolId === 'SRI_GAYATRI' && /school|tuition|academic/i.test(struct.headName)
          ? [5, 6, 7, 8, 9, 10, 11, 12, 13]
          : getTransportMonthsFromRemarks(struct.remarks)
      );
      // The server moves the money already paid on to the new instalments.
      generated.forEach((genInst) => {
        const same = existingStudentInstallments.find((ei) => ei.headName === genInst.headName && ei.installmentNumber === genInst.installmentNumber);
        newInstallmentsList.push({ ...genInst, id: same?.id || genInst.id });
      });
    });

    const student = students.find((item) => item.id === studentId);
    if (!student) throw new Error('Student not found. Press Update and try again.');
    const changes = Object.fromEntries(Object.entries(updatedStudent).filter(([key, value]) => !['id', 'createdAt', 'updatedAt'].includes(key) && (value ?? '') !== (student[key as keyof Student] ?? '')));
    if (Object.keys(changes).length) {
      const studentResult = await patchStudentRepo(scriptUrl, studentId, changes);
      if (!studentResult.success) throw new Error(studentResult.error || 'The student details were not saved.');
    }
    if (newStructures) {
      const structureResult = await saveFeeStructureRepo(scriptUrl, studentId, newStructures, newInstallmentsList);
      if (!structureResult.success) throw new Error(structureResult.error || 'The fees were not saved. Please try again.');
    }
    if (newStructures || Object.keys(changes).length) await refreshFromSheets(true);
  };

  // -------------------------------------------------------------
  // 9. Single & Bulk Student Add Handlers
  // -------------------------------------------------------------
  const buildNewStudent = ({ student, actualFee, agreedFee }: NewStudent) => {
    if (agreedFee <= 0) return { structures: [] as StudentFeeStructure[], installments: [] as Installment[] };
    const gayatri = activeSchoolId === 'SRI_GAYATRI';
    const structure: StudentFeeStructure = {
      id: `fs_${crypto.randomUUID()}`, studentId: student.id, headName: gayatri ? 'School Fees' : 'School Tuition Fee', actualFee, committedFee: agreedFee,
      concession: Math.max(0, actualFee - agreedFee), commitmentDate: student.admissionDate || getKolkataToday(), installmentsCount: gayatri ? 9 : 7, isSpotFee: false,
    };
    return { structures: [structure], installments: generateInstallments(structure.id, student.id, structure.headName, agreedFee, structure.installmentsCount, gayatri ? 5 : undefined, 10, undefined, gayatri ? [5, 6, 7, 8, 9, 10, 11, 12, 13] : undefined) };
  };

  const handleAddStudents = async (entries: NewStudent[]) => {
    assertCurrentSchoolData(isOnline);
    const plans = entries.map(buildNewStudent);
    const newStructures = plans.flatMap((plan) => plan.structures), newInstallments = plans.flatMap((plan) => plan.installments);
    const result = entries.length === 1
      ? await addStudentRepo(scriptUrl, entries[0].student, newStructures, newInstallments)
      : await bulkAddStudentsRepo(scriptUrl, entries.map((entry) => entry.student), newStructures, newInstallments);
    if (!result.success) throw new Error(result.error || 'The students were not added. Please try again.');
    await refreshFromSheets(true);
  };

  // Backup handlers
  const handleExportBackup = () => {
    exportDataAsJson({
      students,
      structures,
      installments,
      transactions,
      classConfigs,
      feeHeads,
      tolerance,
      schoolProfile: safeSchoolProfile,
      dayCloseRecords,
      dailyTarget,
      cashExpenses,
      cashExpenseHeads,
      cashHandovers,
    });
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      assertCurrentSchoolData(isOnline);
      const restored = await restoreDataFromJson(file);
      if (!restored) return;
      const result = await importChunkRepo(scriptUrl, Date.now(), restored);
      if (!result.success) throw new Error(result.error || 'Unable to import backup into Google Sheets.');
      await refreshFromSheets(true);
      setNotice('Backup restored. Records that were not in the file are unchanged.');
    } catch (error) {
      setNotice(`Backup not restored. ${error instanceof Error ? error.message : 'Please check the file and try again.'}`);
    } finally {
      input.value = '';
    }
  };

  const todaysReceipts = useMemo(() => transactions.filter((tx) => !tx.isCancelled && tx.date.split(' ')[0] === asOfDate).length, [transactions, asOfDate]);

  const handleCloseDay = async (record: DayCloseRecord) => {
    assertCurrentSchoolData(isOnline);
    const result = await closeDayRepo(scriptUrl, record);
    if (!result.success) throw new Error(result.error || 'Unable to close day.');
    await refreshFromSheets(true);
  };

  const handleReopenDay = async (date: string) => {
    assertCurrentSchoolData(isOnline);
    const result = await reopenDayRepo(scriptUrl, date);
    if (!result.success) throw new Error(result.error || 'Unable to reopen day.');
    await refreshFromSheets(true);
  };

  const handleAddCashExpense = async (expense: Omit<CashExpense, 'voucherNo' | 'createdAt' | 'updatedAt'>) => {
    assertCurrentSchoolData(isOnline);
    const result = await addCashExpenseRepo(scriptUrl, expense);
    if (!result.success || !result.data?.expense) throw new Error(result.error || 'Unable to save cash expense.');
    setCashExpenses((current) => [result.data!.expense, ...current.filter((item) => item.id !== result.data!.expense.id)]);
    noteSaved(result);
    return result.data.expense;
  };

  const handleCancelCashExpense = async (expenseId: string) => {
    assertCurrentSchoolData(isOnline);
    const result = await cancelCashExpenseRepo(scriptUrl, expenseId);
    if (!result.success) throw new Error(result.error || 'Unable to cancel cash expense.');
    setCashExpenses((current) => current.map((item) => item.id === expenseId ? { ...item, isCancelled: true, cancelledAt: new Date().toISOString() } : item));
    noteSaved(result);
  };

  const handleAddCashExpenseHead = async (head: string) => {
    assertCurrentSchoolData(isOnline);
    const result = await addCashExpenseHeadRepo(scriptUrl, head);
    if (!result.success || !result.data?.heads) throw new Error(result.error || 'Unable to add expense head.');
    setCashExpenseHeads(Array.from(new Set([...DEFAULT_CASH_EXPENSE_HEADS, ...result.data.heads])));
    noteSaved(result);
  };

  const handleAddCashHandover = async (handover: Omit<CashHandover, 'createdAt' | 'updatedAt'>) => {
    assertCurrentSchoolData(isOnline);
    const result = await addCashHandoverRepo(scriptUrl, handover);
    if (!result.success || !result.data?.handover) throw new Error(result.error || 'Unable to save cash handover.');
    const saved = result.data.handover;
    setCashHandovers((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
    noteSaved(result);
    return saved;
  };

  const handleSaveCashCount = async (count: Pick<CashCount, 'date' | 'counted' | 'expected'>) => {
    assertCurrentSchoolData(isOnline);
    const result = await saveCashCountRepo(scriptUrl, count);
    if (!result.success || !result.data?.count) throw new Error(result.error || 'The count was not saved.');
    const saved = result.data.count;
    setCashCounts((current) => [saved, ...current.filter((item) => item.date !== saved.date)]);
    noteSaved(result);
  };

  const handleCancelCashHandover = async (handoverId: string) => {
    assertCurrentSchoolData(isOnline);
    const result = await cancelCashHandoverRepo(scriptUrl, handoverId);
    if (!result.success) throw new Error(result.error || 'Unable to cancel cash handover.');
    setCashHandovers((current) => current.map((item) => item.id === handoverId ? { ...item, isCancelled: true, cancelledAt: new Date().toISOString() } : item));
    noteSaved(result);
  };

  const handleUpdateTransactionSlip = async (
    txId: string,
    slipGiven: boolean,
    permissionDate?: string
  ) => {
    assertCurrentSchoolData(isOnline);
    const result = await updateTransactionSlipRepo(scriptUrl, txId, slipGiven, permissionDate);
    if (!result.success) throw new Error(result.error || 'Unable to update transaction slip.');
    const transaction = transactions.find((item) => item.id === txId);
    const student = transaction ? students.find((item) => item.id === transaction.studentId) : undefined;
    let studentSaved: { previousRevision?: number; revision?: number } | undefined;
    if (student && permissionDate) {
      const update = await patchStudentRepo(scriptUrl, student.id, {
        manualCategoryOverride: slipGiven ? 'permission' : student.manualCategoryOverride,
        permissionExpiresAt: permissionDate,
        permissionReason: slipGiven ? `Permission slip issued till ${formatDate(permissionDate)}` : student.permissionReason,
      });
      if (!update.success) throw new Error(update.error || 'Unable to update student permission.');
      studentSaved = update;
    }
    setTransactions((current) => current.map((item) => item.id === txId
      ? { ...item, slipGiven, permissionUpdated: true, ...(permissionDate ? { permissionDate } : {}) }
      : item));
    if (student && permissionDate) {
      setStudents((current) => current.map((item) => item.id === student.id
        ? { ...item, manualCategoryOverride: slipGiven ? 'permission' : item.manualCategoryOverride, permissionExpiresAt: permissionDate, permissionReason: slipGiven ? `Permission slip issued till ${formatDate(permissionDate)}` : item.permissionReason }
        : item));
    }
    noteSaved(result);
    if (studentSaved) noteSaved(studentSaved);
  };

  useEffect(() => {
    if (!embedRequest) return;
    const { view, form, studentId, retry } = embedRequest;
    const fromSaved = (form === 'PAYMENT' || form === 'LEDGER') && hasCachedOperationalData && students.some((item) => item.id === studentId) && !retry;
    if (form && !isOnline && !fromSaved) {
      if (retry) { setEmbedRequest({ ...embedRequest, retry: false }); void refreshFromSheets(true); }
      else if (!isSyncing && !isInitialLoading) { setEmbedRequest(null); tellEdunidhi('failed', 'The latest fees could not be opened. Please check the internet and try again.'); }
      return;
    }
    setEmbedRequest(null);
    // Half-filled forms are kept until the person closes them.
    if (!['NONE', 'PAYMENT', 'RECEIPT', 'LEDGER', 'HELP'].includes(activeModal)) {
      if (form) setFormOnly(true);
      window.alert('Please finish or close the open form first.');
      return;
    }
    if (view) { setFormOnly(false); setActiveModal('NONE'); handleSetCurrentView(view); }
    if (!form) return;
    if (form !== 'LEDGER' && form !== 'HELP' && !canChange) { tellEdunidhi('closed', 'This login cannot change fees.'); return; }
    if (['PAYMENT', 'LEDGER', 'FEE_STRUCTURE'].includes(form)) {
      if (!studentId || !studentSummaries[studentId]) { tellEdunidhi('closed', 'This student was not found in the fee records. Please update and try again.'); return; }
      setSelectedStudentId(studentId);
    }
    // The same form may still be open from a tap that was closed while waiting.
    if (formOnly && activeModal === form) tellEdunidhi('shown');
    setFormOnly(true);
    setActiveModal(form);
  }, [embedRequest, isOnline, isSyncing, isInitialLoading, activeModal, students, studentSummaries]);
  // Only the form is drawn, on a clear background, so Edunidhi's list stays
  // behind it. Closing the form gives the page back to Edunidhi.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('form-only', formOnly);
    if (!formOnly) return;
    if (activeModal === 'NONE') { setFormOnly(false); tellEdunidhi('closed'); } else tellEdunidhi('shown');
  }, [formOnly, activeModal]);

  const showsSchoolMoney = activeSchoolId === 'SRI_GAYATRI' && currentView === 'ANALYTICS' && reportPart !== 'fees';
  const openReceipt = (transaction: PaymentTransaction) => {
    setActiveReceiptBalanceSnapshot(null);
    setActiveReceiptTransaction(transaction);
    setActiveModal('RECEIPT');
  };
  const closeModal = () => setActiveModal('NONE');

  return (
    <>
      <AppShell
        schoolId={activeSchoolId}
        role={role}
        schoolName={safeSchoolProfile.schoolName}
        activeView={currentView}
        hideDate={showsSchoolMoney}
        onOpenView={handleSetCurrentView}
        asOfDate={asOfDate}
        onChangeDate={setAsOfDate}
        sync={{ state: isSyncing ? 'busy' : syncError || !isOnline && !isInitialLoading ? 'failed' : 'ok', checkedAt: lastSyncTime }}
        onUpdate={() => void refreshFromSheets(true)}
        onLogout={onLogout}
        todaysReceipts={todaysReceipts}
        duplicateReceipts={flaggedReceiptCount}
        onAddStudent={() => setActiveModal('ADD_STUDENT')}
        onBulkUpload={() => setActiveModal('BULK_UPLOAD')}
        onClassFees={() => setActiveModal('CLASS_MASTER')}
        onSettings={() => setActiveModal('SCHOOL_SETTINGS')}
        onHelp={() => setActiveModal('HELP')}
        onBackup={handleExportBackup}
        onRestore={handleImportBackup}
      >
        {/* While one form is open over Edunidhi's list, the page behind it is not drawn. */}
        {formOnly ? null : <>{notice && <div role="status" className="no-print mb-3 flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-900"><span>{notice}</span><button type="button" onClick={() => setNotice('')} className="min-h-9 cursor-pointer rounded-lg px-3 font-bold hover:bg-sky-100">Close</button></div>}
        {syncError && hasCachedOperationalData && (
          <div role="alert" className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900">
            <span>Showing saved records{lastSyncTime ? ` from ${new Date(lastSyncTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23', timeZone: 'Asia/Kolkata' })}` : ''}. New entries are paused until the latest records open.</span>
            <button type="button" onClick={() => void refreshFromSheets(true)} disabled={isSyncing} className="min-h-9 cursor-pointer rounded-lg bg-amber-900 px-4 font-bold text-white disabled:opacity-60">{isSyncing ? 'Trying…' : 'Try again'}</button>
          </div>
        )}
        {!isOnline && !hasCachedOperationalData && !showsSchoolMoney && currentView !== 'SCHOOL_ACCOUNTS' && currentView !== 'LINK_PAYMENTS' ? (
          <section role={isInitialLoading || isSyncing ? 'status' : 'alert'} aria-live="polite" className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <h2 className="text-lg font-bold text-slate-900">{isInitialLoading || isSyncing ? 'Opening student records…' : 'Student records could not be opened'}</h2>
            <p className="mt-1 text-sm text-slate-600">{isInitialLoading || isSyncing ? 'The first time on a computer takes about 30 seconds. After that it opens at once.' : syncError || 'Check the internet and try again.'}</p>
            {!isInitialLoading && !isSyncing && <button type="button" onClick={() => void refreshFromSheets(true)} className="mt-4 min-h-10 cursor-pointer rounded-lg bg-emerald-700 px-5 text-sm font-bold text-white">Try again</button>}
          </section>
        ) : <React.Suspense fallback={<div role="status" className="min-h-48 rounded-2xl border border-slate-200 bg-white p-6 text-sm font-semibold text-slate-600">Opening this page…</div>}>
        {currentView === 'ANALYTICS' && activeSchoolId === 'SRI_GAYATRI' && (
          <nav aria-label="Reports" className="no-print mb-4 flex flex-wrap gap-1.5">
            {([['fees', 'Student fees'], ['collections', 'Collections'], ...(role === 'PRINCIPAL' ? [] : [['accounts', 'Accounts and investors']])] as [typeof reportPart, string][]).map(([part, label]) => (
              <button key={part} type="button" aria-current={reportPart === part ? 'page' : undefined} onClick={() => setReportPart(part)} className={`min-h-10 cursor-pointer rounded-lg px-4 text-sm font-bold ${reportPart === part ? 'bg-emerald-700 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{label}</button>
            ))}
          </nav>
        )}
        {(showsSchoolMoney || currentView === 'SCHOOL_ACCOUNTS') && activeSchoolId === 'SRI_GAYATRI' ? (
          <SriGayatriFinanceApp key={currentView} accessRole={role as 'MANAGEMENT_EDIT' | 'MANAGEMENT_VIEW' | 'PRINCIPAL'} initialSection={currentView === 'SCHOOL_ACCOUNTS' ? 'expenses' : reportPart === 'accounts' ? 'accounts' : 'collections'} />
        ) : currentView === 'LINK_PAYMENTS' ? (
          <LinkPaymentsPage gayatri={activeSchoolId === 'SRI_GAYATRI'} recordsReady={isOnline && students.length > 0} isManagement={role === 'MANAGEMENT' || role === 'MANAGEMENT_EDIT'} onReceiptMade={showOnlineReceipt} onOpenReceipt={(paymentId) => { const made = transactions.find((item) => item.id === `easebuzz_${paymentId}`); if (made) openReceipt(made); return Boolean(made); }} />
        ) : currentView === 'CASH_EXPENSES' ? (
          <CashAccountsPage
            transactions={transactions}
            expenses={cashExpenses}
            handovers={cashHandovers}
            counts={cashCounts}
            onSaveCount={handleSaveCashCount}
            expenseHeads={cashExpenseHeads}
            currencySymbol={safeSchoolProfile.currencySymbol}
            schoolName={safeSchoolProfile.schoolName}
            schoolPhone={safeSchoolProfile.phone}
            asOfDate={asOfDate}
            isSheetsConnected={isSheetsConnected && cashBackendReady}
            onSaveExpense={handleAddCashExpense}
            onCancelExpense={handleCancelCashExpense}
            onSaveHandover={handleAddCashHandover}
            onCancelHandover={handleCancelCashHandover}
            onAddExpenseHead={handleAddCashExpenseHead}
            readOnly={isReadOnlyRole}
          />
        ) : currentView === 'ANALYTICS' ? (
          <FinancialDashboard
            analytics={analytics!}
            studentSummaries={Object.values(studentSummaries)}
            schoolProfile={safeSchoolProfile}
            date={EMBEDDED ? { value: asOfDate, onChange: setAsOfDate } : undefined}
            hasStandardFees={activeSchoolId === 'KAKATIYA'}
            onOpenList={(tier) => { setFilters({ selectedClass: 'ALL', selectedStatus: 'ALL', selectedCategory: tier }); handleSetCurrentView('LEDGER'); }}
          />
        ) : currentView === 'RECEIPTS' ? (
          <ReceiptsPage
            readOnly={isReadOnlyRole}
            givesSlips={activeSchoolId === 'KAKATIYA'}
            isDataCurrent={isOnline}
            startDate={asOfDate}
            transactions={transactions}
            students={studentsForActiveScreens}
            studentSummaries={studentSummaries}
            schoolProfile={safeSchoolProfile}
            dayCloseRecords={dayCloseRecords}
            onCloseDay={handleCloseDay}
            onReopenDay={handleReopenDay}
            onUpdateSlip={handleUpdateTransactionSlip}
            onOpenReceipt={openReceipt}
            onCancelReceipt={handleCancelReceipt}
          />
        ) : currentView === 'FLAGGED_RECEIPTS' ? (
          <FlaggedReceiptsView transactions={transactions} currencySymbol={safeSchoolProfile.currencySymbol} />
        ) : (
          <div className="space-y-4">
            {/* Master Student Ledger Table */}
            <MasterStudentTable
              readOnly={isReadOnlyRole}
              isDataCurrent={isOnline}
              summaries={Object.values(studentSummaries)}
              filters={filters}
              onChangeFilters={(change) => setFilters((current) => ({ ...current, ...change }))}
              schoolProfile={safeSchoolProfile}
              classList={classList}
              tolerance={tolerance}
              asOfDate={asOfDate}
              onOpenCollectModal={(student) => {
                setSelectedStudentId(student.id);
                setActiveModal('PAYMENT');
              }}
              onOpenPermissionModal={(student) => {
                setSelectedStudentId(student.id);
                setActiveModal('PERMISSION');
              }}
              onOpenLedgerModal={(student) => {
                setSelectedStudentId(student.id);
                setActiveModal('LEDGER');
              }}
              onOpenReceiptModal={openReceipt}
              onOpenFeeStructureModal={(student) => {
                setSelectedStudentId(student.id);
                setActiveModal('FEE_STRUCTURE');
              }}
              onUpdateActionStatus={isReadOnlyRole ? undefined : handleSavePermission}
            />
          </div>
        )}
        </React.Suspense>}</>}
      </AppShell>

      {/* 4. Interactive Modals */}
      <React.Suspense fallback={activeModal !== 'NONE' ? <div role="status" className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/20 px-4"><div className="rounded-xl bg-white px-5 py-3 text-sm font-semibold text-slate-700 shadow-lg">Opening…</div></div> : null}>
      {activeModal === 'PAYMENT' && selectedStudent && selectedSummary && (
        <PaymentModal
          key={selectedStudent.id}
          student={selectedStudent}
          summary={selectedSummary}
          schoolProfile={safeSchoolProfile}
          currentDate={asOfDate}
          onClose={() => setActiveModal('NONE')}
          onSavePayment={handleSavePayment}
          waiting={isOnline ? undefined : isInitialLoading || isSyncing ? 'Checking the latest fees…' : 'No internet. Trying again…'}
        />
      )}

      {activeModal === 'RECEIPT' && activeReceiptTransaction && (
        <DualA5ReceiptModal
          transaction={activeReceiptTransaction}
          student={students.find((s) => s.id === activeReceiptTransaction.studentId)}
          schoolProfile={safeSchoolProfile}
          remainingDueBalance={
            activeReceiptBalanceSnapshot?.totalBalance ??
            studentSummaries[activeReceiptTransaction.studentId]?.totalDue ??
            0
          }
          totalBalance={
            activeReceiptBalanceSnapshot?.totalBalance ??
            studentSummaries[activeReceiptTransaction.studentId]?.totalDue ??
            0
          }
          nextDueDate={activeReceiptBalanceSnapshot?.nextDueDate ?? studentSummaries[activeReceiptTransaction.studentId]?.nextDueDate}
          nextInstallmentDueDate={activeReceiptBalanceSnapshot?.nextDueDate ?? studentSummaries[activeReceiptTransaction.studentId]?.nextDueDate}
          nextInstallmentBalance={
            activeReceiptBalanceSnapshot?.nextInstallmentBalance ??
            studentSummaries[activeReceiptTransaction.studentId]?.nextInstallmentBalance ??
            0
          }
          onClose={() => {
            setActiveModal('NONE');
            setActiveReceiptTransaction(null);
            setActiveReceiptBalanceSnapshot(null);
            if (askDateFor) { setSelectedStudentId(askDateFor); setAskDateFor(''); setActiveModal('PERMISSION'); }
          }}
        />
      )}

      {activeModal === 'PERMISSION' && selectedStudent && (
        <PermissionModal
          student={selectedStudent}
          currentDate={asOfDate}
          onClose={() => setActiveModal('NONE')}
          onSavePermission={handleSavePermission}
        />
      )}

      {activeModal === 'LEDGER' && selectedStudent && selectedSummary && (
        <StudentLedgerModal
          student={selectedStudent}
          asOfDate={asOfDate}
          summary={selectedSummary}
          schoolProfile={safeSchoolProfile}
          onClose={() => setActiveModal('NONE')}
          onPrintReceipt={openReceipt}
          onCancelReceipt={isReadOnlyRole ? undefined : handleCancelReceipt}
          onCollect={isReadOnlyRole || !isOnline ? undefined : () => setActiveModal('PAYMENT')}
          onEdit={isReadOnlyRole || !isOnline ? undefined : () => setActiveModal('FEE_STRUCTURE')}
        />
      )}

      {activeModal === 'FEE_STRUCTURE' && selectedStudent && selectedSummary && (
        <FeeStructureModal
          student={selectedStudent}
          summary={selectedSummary}
          classConfigs={classConfigs}
          feeHeads={feeHeads}
          schoolProfile={safeSchoolProfile}
          onClose={() => setActiveModal('NONE')}
          classList={classList}
          hasStandardFees={activeSchoolId === 'KAKATIYA'}
          onSave={handleSaveStudentAndFees}
        />
      )}

      {activeModal === 'ADD_STUDENT' && (
        <AddStudentModal
          classList={classList}
          classConfigs={classConfigs}
          schoolProfile={safeSchoolProfile}
          onClose={() => setActiveModal('NONE')}
          existingStudents={students}
          hasStandardFees={activeSchoolId === 'KAKATIYA'}
          onAdd={(entry) => handleAddStudents([entry])}
        />
      )}

      {activeModal === 'BULK_UPLOAD' && (
        <BulkUploadModal
          classList={classList}
          classConfigs={classConfigs}
          existingStudents={students}
          schoolProfile={safeSchoolProfile}
          hasStandardFees={activeSchoolId === 'KAKATIYA'}
          onClose={() => setActiveModal('NONE')}
          onAddMany={handleAddStudents}
        />
      )}

      {activeModal === 'HELP' && (
        <HelpModal
          onClose={() => setActiveModal('NONE')}
        />
      )}

      {activeModal === 'CLASS_MASTER' && (
        <ClassFeeMasterModal
          classConfigs={classConfigs}
          schoolProfile={safeSchoolProfile}
          onClose={() => setActiveModal('NONE')}
          onSaveClassConfigs={async (newConfigs) => {
            const result = await saveClassConfigRepo(scriptUrl, newConfigs);
            if (!result.success) throw new Error(result.error || 'Unable to save class configuration.');
            await refreshFromSheets(true);
          }}
        />
      )}

      {activeModal === 'SCHOOL_SETTINGS' && (
        <SchoolSettingsModal
          schoolProfile={safeSchoolProfile}
          tolerance={tolerance}
          schoolId={activeSchoolId}
          role={role}
          onChangePasscode={async (changedRole, newPin) => {
            const result = await changePasscodeRepo(scriptUrl, changedRole, newPin);
            if (!result.success) throw new Error(result.error || 'The passcode was not changed.');
            if (changedRole === role && result.data?.sessionToken) onSession({ ...session, token: result.data.sessionToken });
          }}
          onSave={async (newProfile, newTol) => {
            const previousProfile = schoolProfile;
            const previousTolerance = tolerance;
            setSchoolProfile(newProfile);
            setTolerance(newTol);
            try {
              const result = await saveSettingsRepo(scriptUrl, newProfile, newTol, dailyTarget);
              if (!result.success) throw new Error(result.error || 'Unable to save settings.');
              revisionRef.current = undefined;
              await refreshFromSheets(true);
            } catch (error) {
              setSchoolProfile(previousProfile);
              setTolerance(previousTolerance);
              throw error;
            }
          }}
          onClose={() => setActiveModal('NONE')}
        />
      )}

      </React.Suspense>
    </>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null>(getSession);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const signInAgain = () => { clearSession(); setSession(null); setMessage('Please enter your passcode again.'); };
    window.addEventListener(SIGN_IN_AGAIN_EVENT, signInAgain);
    return () => window.removeEventListener(SIGN_IN_AGAIN_EVENT, signInAgain);
  }, []);
  // The saved copies are kept per school, so changing the school reloads the page.
  const [schoolOfPage] = useState(getLastSchool);
  if (!session && EMBEDDED) return <EdunidhiSignIn />;
  if (!session) return <SignInPage message={message} onSignedIn={(next) => { if (next.schoolId !== schoolOfPage) window.location.reload(); else { setMessage(''); setSession(next); } }} />;
  return <AppWorkspace key={session.schoolId} session={session} onSession={(next) => { saveSession(next); setSession(next); }} onLogout={() => { clearSession(); setMessage(''); setSession(null); }} />;
}
