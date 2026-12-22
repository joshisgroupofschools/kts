import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  AppView,
  ClassFeeConfig,
  CashExpense,
  CashHandover,
  DayCloseRecord,
  FeeHeadDefinition,
  Installment,
  PaymentAllocation,
  PaymentMode,
  PaymentTransaction,
  SchoolProfile,
  Student,
  StudentFeeStructure,
  StudentFilterState,
  StudentFinancialSummary,
  ToleranceConfig,
} from './types';
import {
  calculateFifoAllocations,
  computeStudentFinancialSummary,
  generateInstallments,
} from './utils/feeCalculator';
import { computeSystemAnalytics } from './utils/analyticsEngine';
import { DEFAULT_SCRIPT_WEBAPP_URL, TARGET_GOOGLE_SHEET_URL } from './utils/googleSheetsScript';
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
  exportDataAsJson,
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
  getActiveSchoolId,
  getDefaultSchoolProfile,
  restoreDataFromJson,
  saveClassConfigs,
  saveCashExpenses,
  getStoredCashExpenseHeads,
  saveCashExpenseHeads,
  saveCashHandovers,
  saveDailyCollectionTarget,
  saveDayCloseRecords,
  saveGoogleScriptUrl,
  saveInstallments,
  saveSchoolProfile,
  saveSpreadsheetUrl,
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
  getBootstrapDataRepo,
  getChangesRepo,
  importChunkRepo,
  recordPaymentRepo,
  reopenDayRepo,
  saveClassConfigRepo,
  updateStudentRepo,
  saveFeeStructureRepo,
  saveSettingsRepo,
  setStudentActiveRepo,
  updateTransactionSlipRepo,
  callAppsScriptAction,
  addCashExpenseRepo,
  cancelCashExpenseRepo,
  addCashExpenseHeadRepo,
  addCashHandoverRepo,
  cancelCashHandoverRepo,
} from './services/googleSheetsRepository';
import { Navbar } from './components/Navbar';
import { PasscodeGate } from './components/PasscodeGate';
import { SchoolWorkspaceGate } from './components/SchoolWorkspaceGate';
import { getDuplicateReceiptGroups } from './utils/receiptAudit';
import { assertCurrentSchoolData } from './utils/writeFreshness';
import { getVerifiedCachedRevision, parseBackendRevision } from './utils/syncRevision';

const FinancialDashboard = React.lazy(() => import('./components/FinancialDashboard').then((module) => ({ default: module.FinancialDashboard })));
const CashExpensesPage = React.lazy(() => import('./components/CashManagementPages').then((module) => ({ default: module.CashExpensesPage })));
const CashClosingPage = React.lazy(() => import('./components/CashManagementPages').then((module) => ({ default: module.CashClosingPage })));
const SriGayatriFinanceApp = React.lazy(() => import('./components/SriGayatriFinanceApp').then((module) => ({ default: module.SriGayatriFinanceApp })));
const PaymentModal = React.lazy(() => import('./components/PaymentModal').then((module) => ({ default: module.PaymentModal })));
const DualA5ReceiptModal = React.lazy(() => import('./components/DualA5ReceiptModal').then((module) => ({ default: module.DualA5ReceiptModal })));
const PermissionModal = React.lazy(() => import('./components/PermissionModal').then((module) => ({ default: module.PermissionModal })));
const StudentLedgerModal = React.lazy(() => import('./components/StudentLedgerModal').then((module) => ({ default: module.StudentLedgerModal })));
const FeeStructureModal = React.lazy(() => import('./components/FeeStructureModal').then((module) => ({ default: module.FeeStructureModal })));
const AddStudentModal = React.lazy(() => import('./components/AddStudentModal').then((module) => ({ default: module.AddStudentModal })));
const ClassFeeMasterModal = React.lazy(() => import('./components/ClassFeeMasterModal').then((module) => ({ default: module.ClassFeeMasterModal })));
const GoogleSheetsSyncModal = React.lazy(() => import('./components/GoogleSheetsSyncModal').then((module) => ({ default: module.GoogleSheetsSyncModal })));
const BackupMigrateSheetsModal = React.lazy(() => import('./components/BackupMigrateSheetsModal').then((module) => ({ default: module.BackupMigrateSheetsModal })));
const SchoolSettingsModal = React.lazy(() => import('./components/SchoolSettingsModal').then((module) => ({ default: module.SchoolSettingsModal })));
const HelpModal = React.lazy(() => import('./components/HelpModal').then((module) => ({ default: module.HelpModal })));
const BulkUploadModal = React.lazy(() => import('./components/BulkUploadModal').then((module) => ({ default: module.BulkUploadModal })));
const TodaysReceiptsModal = React.lazy(() => import('./components/TodaysReceiptsModal').then((module) => ({ default: module.TodaysReceiptsModal })));
const FlaggedReceiptsView = React.lazy(() => import('./components/FlaggedReceiptsView').then((module) => ({ default: module.FlaggedReceiptsView })));
const MasterStudentTable = React.lazy(() => import('./components/MasterStudentTable').then((module) => ({ default: module.MasterStudentTable })));

type SriGayatriAccessRole = 'MANAGEMENT_EDIT' | 'MANAGEMENT_VIEW' | 'PRINCIPAL';

function getSriGayatriLoginPin() {
  try {
    const pin = sessionStorage.getItem('sfc_sg_login_pin');
    return ['3025', '1111', '3027'].includes(pin || '') ? pin! : '3025';
  } catch { return '3025'; }
}

function getSriGayatriAccessRole(): SriGayatriAccessRole {
  const pin = getSriGayatriLoginPin();
  return pin === '1111' ? 'MANAGEMENT_VIEW' : pin === '3027' ? 'PRINCIPAL' : 'MANAGEMENT_EDIT';
}
import { isCashCancelled } from './utils/cashAccounting';
import { DEFAULT_CASH_EXPENSE_HEADS } from './utils/cashAccounting';
import { CheckCircle2, RefreshCw } from 'lucide-react';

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

function AppWorkspace() {
  const activeSchoolId = getActiveSchoolId();
  const sriGayatriRole = activeSchoolId === 'SRI_GAYATRI' ? getSriGayatriAccessRole() : undefined;
  const activeLoginPin = activeSchoolId === 'SRI_GAYATRI' ? getSriGayatriLoginPin() : '2025';
  const canManageSchool = activeSchoolId !== 'SRI_GAYATRI' || sriGayatriRole === 'MANAGEMENT_EDIT';
  const isReadOnlyRole = activeSchoolId === 'SRI_GAYATRI' && sriGayatriRole !== 'MANAGEMENT_EDIT';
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
  const [cashHandovers, setCashHandovers] = useState<CashHandover[]>(() => safeInitialCache(getStoredCashHandovers, [], 'cash handovers'));
  const [cashBackendReady, setCashBackendReady] = useState(false);
  const [hasLoadedFromBackend, setHasLoadedFromBackend] = useState(false);

  // Current app page state.
  const [currentView, setCurrentView] = useState<AppView>(() => {
    // Sri Gayatri always starts at the student ledger after login; navigation
    // choices are session-only so staff do not reopen on an admin page.
    if (activeSchoolId === 'SRI_GAYATRI') return 'LEDGER';
    return safeInitialCache(() => {
      const saved = localStorage.getItem(appLocalKey('sfc_current_view'));
      if (saved === 'ANALYTICS') return 'ANALYTICS';
      if (saved === 'FLAGGED_RECEIPTS') return 'LEDGER';
      if (saved === 'CASH_EXPENSES' || saved === 'CASH_CLOSING') return saved;
      return 'LEDGER';
    }, 'LEDGER', 'saved page');
  });
  const [appliedSuccessToast, setAppliedSuccessToast] = useState(false);
  const [dismissedCrossCheckBanner, setDismissedCrossCheckBanner] = useState(() => {
    return safeInitialCache(() => localStorage.getItem(appLocalKey('sfc_cross_check_dismissed')) === 'true', false, 'banner setting');
  });

  const handleSetCurrentView = (view: AppView) => {
    if (activeSchoolId === 'SRI_GAYATRI') {
      const allowedViews: AppView[] = sriGayatriRole === 'PRINCIPAL'
        ? ['LEDGER', 'SCHOOL_ACCOUNTS']
        : ['LEDGER', 'ANALYTICS', 'CASH_EXPENSES', 'SRI_GAYATRI_FINANCE', 'SCHOOL_ACCOUNTS'];
      if (!allowedViews.includes(view)) return;
    }
    setCurrentView(view);
    saveScreenPreference(appLocalKey('sfc_current_view'), view);
  };

  const handleLogout = () => {
    try { localStorage.removeItem('sfc_active_school'); } catch { /* Return to login even if storage is unavailable. */ }
    try {
      ['2025', '2027', '3025', '3027', '1111'].forEach((pin) => sessionStorage.removeItem(`sfc_passcode_auth_${pin}`));
      sessionStorage.removeItem('sfc_sg_login_pin');
    } catch { /* The page reload still returns to the login screen. */ }
    window.location.reload();
  };

  // Dark mode is temporarily disabled while readability is repaired.
  const [theme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    saveScreenPreference(appLocalKey('sfc_theme'), 'light');
  }, []);

  // Date Simulation (Default: Today in Asia/Kolkata)
  const [asOfDate, setAsOfDate] = useState<string>(
    () => getKolkataToday()
  );

  // Filter State
  const [filters, setFilters] = useState<StudentFilterState>({
    searchQuery: '',
    selectedClass: 'ALL',
    selectedStatus: 'ALL',
    selectedCategory: 'ALL',
    sortBy: 'status',
    sortOrder: 'asc',
  });

  // Backend Sync State
  const [scriptUrl, setScriptUrl] = useState<string>(DEFAULT_SCRIPT_WEBAPP_URL);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState<string>(TARGET_GOOGLE_SHEET_URL);
  const [isSheetsConnected, setIsSheetsConnected] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | undefined>(() => safeInitialCache(
    () => localStorage.getItem(lastSyncStorageKey) || undefined,
    undefined,
    'last successful sync time',
  ));
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [showSlowStartup, setShowSlowStartup] = useState(false);
  const [startupCountdown, setStartupCountdown] = useState(15);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncInFlight = useRef(false);
  const hasCachedOperationalData = students.length > 0 && structures.length > 0 && installments.length > 0;
  const syncRevisionStorageKey = appLocalKey('sfc_data_revision');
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
    | 'SHEETS_SYNC'
    | 'SCHOOL_SETTINGS'
    | 'HELP'
    | 'BULK_UPLOAD'
    | 'TODAYS_RECEIPTS'
    | 'BACKUP_MIGRATE'
  >('NONE');

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [collectInitialFeeType, setCollectInitialFeeType] = useState<'ALL' | 'BOOKS' | 'DRESS'>('ALL');
  const [activeReceiptTransaction, setActiveReceiptTransaction] = useState<PaymentTransaction | null>(null);
  const [activeReceiptBalanceSnapshot, setActiveReceiptBalanceSnapshot] = useState<{
    totalBalance: number;
    nextDueDate: string | null;
    nextInstallmentBalance: number;
  } | null>(null);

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
    try { localStorage.setItem(syncRevisionStorageKey, String(revisionRef.current)); } catch { /* Full bootstrap remains available when browser storage is unavailable. */ }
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
    setCashBackendReady(Number(data.cashAccountingVersion) >= 5);
    setHasLoadedFromBackend(true);
  }, []);

  const refreshFromSheets = useCallback(async (showSpinner = false): Promise<boolean> => {
    if (syncInFlight.current || !scriptUrl) return false;
    syncInFlight.current = true;
    if (showSpinner) setIsSyncing(true);
    try {
      const response = revisionRef.current === undefined
        ? await getBootstrapDataRepo(scriptUrl)
        : await getChangesRepo(scriptUrl, revisionRef.current);
      if (!response.success || !response.data) throw new Error(response.error || 'Google Sheets synchronization failed.');
      if (!response.data.unchanged) applyBootstrapData(response.data);
      const responseRevision = parseBackendRevision(response.revision ?? response.data.revision);
      if (responseRevision !== undefined) revisionRef.current = responseRevision;
      setIsSheetsConnected(true);
      setIsOnline(true);
      setSyncError(null);
      const syncedAt = new Date().toISOString();
      setLastSyncTime(syncedAt);
      try { localStorage.setItem(lastSyncStorageKey, syncedAt); } catch { /* Keep the live status even when storage is unavailable. */ }
      return true;
    } catch (error: any) {
      setIsSheetsConnected(false);
      setIsOnline(false);
      setSyncError(error?.message || 'Unable to connect to the central Google Sheets database.');
      return false;
    } finally {
      syncInFlight.current = false;
      setIsInitialLoading(false);
      setIsSyncing(false);
    }
  }, [applyBootstrapData, lastSyncStorageKey, scriptUrl]);

  useEffect(() => {
    saveGoogleScriptUrl(DEFAULT_SCRIPT_WEBAPP_URL);
    saveSpreadsheetUrl(TARGET_GOOGLE_SHEET_URL);
    refreshFromSheets(true);
    // Let a saved, complete roster remain usable while the central refresh runs.
    // If there is no usable saved roster, show a brief loading overlay instead.
    const startupFallback = window.setTimeout(() => {
      setIsInitialLoading(false);
      setSyncError((current) => current || 'The latest school data is still loading. Refresh to try again.');
    }, 20000);
    const timer = window.setInterval(() => refreshFromSheets(false), 7000);
    return () => {
      window.clearTimeout(startupFallback);
      window.clearInterval(timer);
    };
  }, [refreshFromSheets]);

  useEffect(() => {
    const markOffline = () => {
      setIsOnline(false);
      setIsSheetsConnected(false);
      setSyncError('No internet connection. Saved student data is available for viewing.');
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

  useEffect(() => {
    if (!isInitialLoading) {
      setShowSlowStartup(false);
      setStartupCountdown(15);
      return;
    }
    const startedAt = Date.now();
    setShowSlowStartup(false);
    setStartupCountdown(15);
    const revealTimer = window.setTimeout(() => setShowSlowStartup(true), 5000);
    const updateCountdown = () => setStartupCountdown(Math.max(0, Math.ceil((20000 - (Date.now() - startedAt)) / 1000)));
    const timer = window.setInterval(updateCountdown, 200);
    return () => {
      window.clearTimeout(revealTimer);
      window.clearInterval(timer);
    };
  }, [isInitialLoading]);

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
    // Fee analytics are management-only. Do not scan the full payment history
    // while the staff member is trying to open and search the student ledger.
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
    () => getDuplicateReceiptGroups(transactions).reduce((sum, [, entries]) => sum + entries.length - 1, 0),
    [transactions]
  );

  // Filtered summaries list based on active dashboard/class filters
  const filteredStudentSummaries = useMemo(() => {
    const list: StudentFinancialSummary[] = Object.values(studentSummaries);
    return list.filter((summary: StudentFinancialSummary) => {
      // 1. Class filter
      if (filters.selectedClass !== 'ALL' && summary.student.className !== filters.selectedClass) {
        return false;
      }
      // 2. Status category filter (5 colors / inactive)
      if (filters.selectedStatus === 'INACTIVE') {
        if (summary.student.isActive) return false;
      } else if (filters.selectedStatus !== 'ALL') {
        if (!summary.student.isActive) return false;
        if (summary.statusCategory !== filters.selectedStatus) return false;
      }
      // 3. Action tier filter
      if (filters.selectedCategory !== 'ALL') {
        if (summary.actionTier !== filters.selectedCategory) return false;
      }
      return true;
    });
  }, [studentSummaries, filters.selectedClass, filters.selectedStatus, filters.selectedCategory]);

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
  const handleSavePayment = async (
    transactionData: PaymentTransaction,
    allocations: PaymentAllocation[],
    partialStatusUpdate?: {
      manualCategoryOverride: 'auto' | 'id_card' | 'permission' | 'action';
      permissionExpiresAt?: string;
      permissionReason?: string;
    }
  ) => {
    assertCurrentSchoolData(isOnline);
    if (partialStatusUpdate && selectedStudentId) {
      const target = students.find((student) => student.id === selectedStudentId);
      if (target) {
        const permissionResult = await updateStudentRepo(scriptUrl, {
          ...target,
          ...partialStatusUpdate,
          updatedAt: new Date().toISOString(),
        });
        if (!permissionResult.success) throw new Error(permissionResult.error || 'Unable to update student permission.');
      }
    }
    const result = await recordPaymentRepo(scriptUrl, { ...transactionData, allocations }, transactionData.id);
    if (!result.success || !result.data?.transaction) {
      throw new Error(result.error || 'Unable to record payment in the central database.');
    }

    let receiptSnapshot: typeof activeReceiptBalanceSnapshot = null;
    const freshResponse = await getBootstrapDataRepo(scriptUrl);
    if (freshResponse.success && freshResponse.data) {
      applyBootstrapData(freshResponse.data);
      const responseRevision = parseBackendRevision(freshResponse.revision ?? freshResponse.data.revision);
      if (responseRevision !== undefined) revisionRef.current = responseRevision;
      setIsSheetsConnected(true);
      setIsOnline(true);
      setSyncError(null);
      const syncedAt = new Date().toISOString();
      setLastSyncTime(syncedAt);
      try { localStorage.setItem(lastSyncStorageKey, syncedAt); } catch { /* Keep the live status even when storage is unavailable. */ }

      const freshStudents = normalizeStudents(freshResponse.data.students);
      const freshStructures = normalizeStructures(freshResponse.data.structures);
      const freshInstallments = normalizeInstallments(freshResponse.data.installments);
      const freshTransactions = normalizeTransactions(freshResponse.data.transactions, freshInstallments);
      const freshStudent = freshStudents.find((student) => student.id === result.data.transaction.studentId);
      if (freshStudent) {
        const freshSummary = computeStudentFinancialSummary(
          freshStudent,
          freshStructures,
          freshInstallments,
          freshTransactions,
          tolerance,
          asOfDate
        );
        receiptSnapshot = {
          totalBalance: freshSummary.totalDue,
          nextDueDate: freshSummary.nextDueDate,
          nextInstallmentBalance: freshSummary.nextInstallmentBalance || 0,
        };
      }
    } else {
      await refreshFromSheets(true);
    }

    setActiveReceiptBalanceSnapshot(receiptSnapshot);
    setActiveReceiptTransaction(result.data.transaction);
    setActiveModal('RECEIPT');
  };

  // -------------------------------------------------------------
  // 6. Void / Cancel Receipt Handler (Firestore Transactional Safety)
  // -------------------------------------------------------------
  const handleCancelReceipt = async (transactionId: string, cancelReason: string) => {
    assertCurrentSchoolData(isOnline);
    if (!cancelReason.trim()) throw new Error('Cancellation reason is required.');
    const result = await cancelPaymentRepo(scriptUrl, transactionId, cancelReason.trim());
    if (!result.success) throw new Error(result.error || 'Unable to cancel the receipt.');
    await refreshFromSheets(true);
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
    const update = await updateStudentRepo(scriptUrl, {
      ...student,
      manualCategoryOverride,
      permissionExpiresAt,
      permissionReason: permissionReason ?? student.permissionReason,
    });
    if (!update.success) throw new Error(update.error || 'Unable to update student status.');
    // This is a one-student status change. The full bootstrap refresh used to
    // reload every sheet after every ID-card click, making the action feel stuck.
    setStudents((current) => current.map((item) => item.id === studentId
      ? { ...item, manualCategoryOverride, permissionExpiresAt, permissionReason: permissionReason ?? item.permissionReason }
      : item));
  };

  // -------------------------------------------------------------
  // 8. Fee Structure & Spot Fees Handler
  // -------------------------------------------------------------
  const handleSaveFeeStructures = async (
    studentId: string,
    newStructures: StudentFeeStructure[],
    isActive: boolean,
    studentNotes?: string,
    updatedStudent?: Student
  ) => {
    assertCurrentSchoolData(isOnline);
    const updatedStudents = students.map((s) => {
      if (s.id === studentId) {
        if (updatedStudent) return { ...updatedStudent, updatedAt: new Date().toISOString() };
        return {
          ...s,
          isActive,
          notes: studentNotes,
          updatedAt: new Date().toISOString(),
        };
      }
      return s;
    });

    const otherStructures = structures.filter((s) => s.studentId !== studentId);
    const updatedStructures = [...otherStructures, ...newStructures];

    const existingStudentInstallments = installments.filter((i) => i.studentId === studentId);
    const otherInstallments = installments.filter((i) => i.studentId !== studentId);
    const newInstallmentsList: Installment[] = [];

    newStructures.forEach((struct) => {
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
      const existingHeadInstallments = existingStudentInstallments
        .filter((ei) => ei.headName === struct.headName)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.installmentNumber - b.installmentNumber);
      let paidToCarryForward = existingHeadInstallments.reduce((sum, ei) => sum + Math.max(0, ei.paidAmount || 0), 0);

      generated.forEach((genInst) => {
        const existingPaidMatch = existingStudentInstallments.find(
          (ei) => ei.headName === genInst.headName && ei.installmentNumber === genInst.installmentNumber
        );
        const reconciledPaid = Math.min(genInst.amount, paidToCarryForward);
        paidToCarryForward -= reconciledPaid;
        const reconciledBal = Math.max(0, genInst.amount - reconciledPaid);
        const reconciledStatus: Installment['status'] =
          reconciledBal === 0 ? 'paid' : reconciledPaid > 0 ? 'partial' : 'unpaid';
        newInstallmentsList.push({
          ...genInst,
          id: existingPaidMatch?.id || genInst.id,
          paidAmount: reconciledPaid,
          balanceAmount: reconciledBal,
          status: reconciledStatus,
        });
      });
    });

    const targetStudent = updatedStudents.find((student) => student.id === studentId);
    if (targetStudent) {
      const studentResult = await updateStudentRepo(scriptUrl, targetStudent);
      if (!studentResult.success) throw new Error(studentResult.error || 'Unable to update student.');
    }
    const structureResult = await saveFeeStructureRepo(scriptUrl, newStructures, newInstallmentsList);
    if (!structureResult.success) throw new Error(structureResult.error || 'Unable to save fee structure.');
    await refreshFromSheets(true);
  };

  // -------------------------------------------------------------
  // 9. Single & Bulk Student Add Handlers
  // -------------------------------------------------------------
  const handleAddSingleStudent = async (
    newStudent: Student,
    feeStructure?: StudentFeeStructure
  ) => {
    assertCurrentSchoolData(isOnline);
    const structList = feeStructure ? [feeStructure] : [];
    const instList = feeStructure ? generateInstallments(
      feeStructure.id, newStudent.id, feeStructure.headName,
      feeStructure.committedFee, feeStructure.installmentsCount,
      activeSchoolId === 'SRI_GAYATRI' ? 5 : undefined, 10, activeSchoolId === 'SRI_GAYATRI' ? 2026 : undefined,
      activeSchoolId === 'SRI_GAYATRI' ? [5, 6, 7, 8, 9, 10, 11, 12, 13] : undefined,
    ) : [];
    const result = await addStudentRepo(scriptUrl, newStudent, structList, instList);
    if (!result.success) throw new Error(result.error || 'Unable to add student to the central database.');
    await refreshFromSheets(true);
  };

  const handleAddBulkStudents = async (
    newStudents: Student[],
    autoCommitClassFee: boolean,
    targetClassName: string
  ) => {
    assertCurrentSchoolData(isOnline);
    const classCfg = classConfigs.find(
      (c) => c.className.toLowerCase() === targetClassName.toLowerCase()
    );

    const newStructs: StudentFeeStructure[] = [];
    const newInsts: Installment[] = [];
    const startMonth = activeSchoolId === 'SRI_GAYATRI' ? 5 : undefined;
    const startYear = activeSchoolId === 'SRI_GAYATRI' ? 2026 : undefined;
    const installmentMonths = activeSchoolId === 'SRI_GAYATRI' ? [5, 6, 7, 8, 9, 10, 11, 12, 13] : undefined;
    const canAutoCommitClassFee = autoCommitClassFee && !!classCfg && activeSchoolId === 'KAKATIYA';
    if (canAutoCommitClassFee && classCfg) {
      newStudents.forEach((st) => {
        const struct: StudentFeeStructure = {
            id: `fs_bulk_${Date.now()}_${st.id}`,
            studentId: st.id,
            headName: 'School Tuition Fee',
            actualFee: classCfg.actualFee,
            committedFee: classCfg.actualFee,
            concession: 0,
            commitmentDate: asOfDate,
            installmentsCount: classCfg.defaultInstallments,
            isSpotFee: false,
        };
        newStructs.push(struct);
        newInsts.push(...generateInstallments(
            struct.id,
            st.id,
            struct.headName,
            struct.committedFee,
            struct.installmentsCount,
            startMonth,
            classCfg.defaultDueDayOfMonth,
            startYear,
            installmentMonths,
          ));
      });
    }
    const result = await bulkAddStudentsRepo(scriptUrl, newStudents, newStructs, newInsts);
    if (!result.success) throw new Error(result.error || 'Unable to add students to the central database.');
    await refreshFromSheets(true);
  };

  // -------------------------------------------------------------
  // 10. Google Sheets Push / Pull Sync
  // -------------------------------------------------------------
  const handlePushToSheets = async (): Promise<boolean> => {
    setSyncError('Direct overwrite is disabled to protect newer Google Sheets data. Use the verified migration tool.');
    return false;
  };

  const handlePullFromSheets = async (): Promise<boolean> => {
    return refreshFromSheets(true);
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
      alert('Data backup merged into Google Sheets. Records not in the backup were preserved.');
    } catch (error) {
      alert(`Backup was not imported: ${error instanceof Error ? error.message : 'Please check the file and try again.'}`);
    } finally {
      input.value = '';
    }
  };

  const handleResetDemoData = () => {
    if (
      confirm(
        'Are you sure you want to reset all data to the initial factory seed? All modifications will be replaced with clean demo records.'
      )
    ) {
      alert('Factory reset is disabled while Google Sheets is the live database. Existing school data was not changed.');
    }
  };

  const handleBulkImportStudents = async (
    newStudents: Student[],
    newStructures: StudentFeeStructure[],
    newInstallments: Installment[]
  ) => {
    assertCurrentSchoolData(isOnline);
    const result = await bulkAddStudentsRepo(scriptUrl, newStudents, newStructures, newInstallments);
    if (!result.success) throw new Error(result.error || 'Unable to import students.');
    await refreshFromSheets(true);
  };

  const handleDismissCrossCheckBanner = () => {
    setDismissedCrossCheckBanner(true);
    saveScreenPreference(appLocalKey('sfc_cross_check_dismissed'), 'true');
  };

  const todaysStats = useMemo(() => {
    const dayTxns = transactions.filter((tx) => !tx.isCancelled && tx.date.split(' ')[0] === asOfDate);
    let total = 0;
    let pendingSlips = 0;
    dayTxns.forEach((tx) => {
      total += tx.amount || 0;
      const summary = studentSummaries[tx.studentId];
      if (summary && summary.totalDue > 0 && !tx.permissionUpdated) {
        pendingSlips++;
      }
    });
    return {
      count: dayTxns.length,
      total,
      pendingSlips,
    };
  }, [transactions, asOfDate, studentSummaries]);

  const handleUpdateDailyTarget = async (target: number) => {
    assertCurrentSchoolData(isOnline);
    const result = await callAppsScriptAction(scriptUrl, 'saveDailyTarget', { dailyTarget: target });
    if (!result.success) throw new Error(result.error || 'Unable to update daily target.');
    await refreshFromSheets(true);
  };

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
    return result.data.expense;
  };

  const handleCancelCashExpense = async (expenseId: string) => {
    assertCurrentSchoolData(isOnline);
    const result = await cancelCashExpenseRepo(scriptUrl, expenseId);
    if (!result.success) throw new Error(result.error || 'Unable to cancel cash expense.');
    setCashExpenses((current) => current.map((item) => item.id === expenseId ? { ...item, isCancelled: true, cancelledAt: new Date().toISOString() } : item));
  };

  const handleAddCashExpenseHead = async (head: string) => {
    assertCurrentSchoolData(isOnline);
    const result = await addCashExpenseHeadRepo(scriptUrl, head);
    if (!result.success || !result.data?.heads) throw new Error(result.error || 'Unable to add expense head.');
    setCashExpenseHeads(Array.from(new Set([...DEFAULT_CASH_EXPENSE_HEADS, ...result.data.heads])));
  };

  const handleAddCashHandover = async (handover: Omit<CashHandover, 'createdAt' | 'updatedAt'>) => {
    assertCurrentSchoolData(isOnline);
    const result = await addCashHandoverRepo(scriptUrl, handover);
    if (!result.success) throw new Error(result.error || 'Unable to save cash handover.');
    await refreshFromSheets(true);
  };

  const handleCancelCashHandover = async (handoverId: string) => {
    assertCurrentSchoolData(isOnline);
    const result = await cancelCashHandoverRepo(scriptUrl, handoverId);
    if (!result.success) throw new Error(result.error || 'Unable to cancel cash handover.');
    await refreshFromSheets(true);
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
    if (student && permissionDate) {
      const update = await updateStudentRepo(scriptUrl, {
        ...student,
        manualCategoryOverride: slipGiven ? 'permission' : student.manualCategoryOverride,
        permissionExpiresAt: permissionDate,
        permissionReason: slipGiven ? `Permission slip issued till ${formatDate(permissionDate)}` : student.permissionReason,
      });
      if (!update.success) throw new Error(update.error || 'Unable to update student permission.');
    }
    setTransactions((current) => current.map((item) => item.id === txId
      ? { ...item, slipGiven, permissionUpdated: true, ...(permissionDate ? { permissionDate } : {}) }
      : item));
    if (student && permissionDate) {
      setStudents((current) => current.map((item) => item.id === student.id
        ? { ...item, manualCategoryOverride: slipGiven ? 'permission' : item.manualCategoryOverride, permissionExpiresAt: permissionDate, permissionReason: slipGiven ? `Permission slip issued till ${formatDate(permissionDate)}` : item.permissionReason }
        : item));
    }
  };

  return (
    <PasscodeGate
      schoolProfile={safeSchoolProfile}
      requiredPasscode={activeLoginPin}
      title={activeSchoolId === 'SRI_GAYATRI' ? 'Sri Gayatri School Fees ERP' : 'KTS Boduppal Fees ERP Software'}
      subtitle="Protected Area • Enter 4-digit PIN to access software"
    >
      <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors">
        {/* 1. Global Navigation Bar */}
      <Navbar
        schoolProfile={safeSchoolProfile}
        tolerance={tolerance}
        onUpdateTolerance={async (newTol) => {
          const previousTolerance = tolerance;
          setTolerance(newTol);
          try {
            const result = await saveSettingsRepo(scriptUrl, safeSchoolProfile, newTol, dailyTarget);
            if (!result.success) throw new Error(result.error || 'Unable to update tolerance.');
            revisionRef.current = undefined;
            await refreshFromSheets(true);
          } catch (error) {
            setTolerance(previousTolerance);
            throw error;
          }
        }}
        currentDate={asOfDate}
        onChangeDate={(newDate) => setAsOfDate(newDate)}
        onResetDate={() => setAsOfDate(getKolkataToday())}
        isSheetsConnected={isSheetsConnected}
        backendMode={isOnline ? 'GOOGLE_SHEETS' : 'LOCAL_CACHE'}
        isSyncing={isSyncing}
        lastSyncTime={lastSyncTime}
        syncError={syncError}
        onRefreshNow={() => refreshFromSheets(true)}
        onOpenSheetsSync={() => setActiveModal('SHEETS_SYNC')}
        onOpenBackupMigrate={() => setActiveModal('BACKUP_MIGRATE')}
        onOpenSettings={() => setActiveModal('SCHOOL_SETTINGS')}
        onOpenAddStudent={() => setActiveModal('ADD_STUDENT')}
        onOpenClassMaster={() => setActiveModal('CLASS_MASTER')}
        onOpenHelp={() => setActiveModal('HELP')}
        onOpenBulkUpload={() => setActiveModal('BULK_UPLOAD')}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onResetDemo={handleResetDemoData}
        theme={theme}
        onToggleTheme={() => {}}
        activeView={currentView}
        onToggleView={(v) => handleSetCurrentView(v)}
        onLogout={handleLogout}
        sriGayatriRole={sriGayatriRole}
        onOpenTodaysReceipts={() => setActiveModal('TODAYS_RECEIPTS')}
        todaysStats={todaysStats}
        flaggedReceiptCount={flaggedReceiptCount}
      />

      {/* Main Workspace Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {currentView === 'LEDGER' && hasCachedOperationalData && (
          <div
            role="status"
            aria-live="polite"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold sm:text-sm ${
              syncError
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : isSyncing
                  ? 'border-sky-200 bg-sky-50 text-sky-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            <span>
              {syncError
                ? `Could not check the latest school data. Showing saved data${lastSyncTime ? ` from ${new Date(lastSyncTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}` : ''}. Saving is paused.`
                : isSyncing
                  ? `Showing saved students · Updating recent payments${lastSyncTime ? ` (last checked ${new Date(lastSyncTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })})` : ''}...`
                  : `School data checked${lastSyncTime ? ` at ${new Date(lastSyncTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}` : ' just now'}.`}
            </span>
            {(syncError || isSyncing) && (
              <button
                type="button"
                onClick={() => void refreshFromSheets(true)}
                disabled={isSyncing}
                className="min-h-9 rounded-lg border border-current/20 bg-white/80 px-3 py-1.5 font-bold disabled:opacity-60"
              >
                {isSyncing ? 'Checking…' : 'Check again'}
              </button>
            )}
          </div>
        )}
        {/* Success Toast Banner */}
        {appliedSuccessToast && (
          <div className="bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-lg flex items-center justify-between gap-3 animate-fadeIn">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
              <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
              <span>
                Version 2.0 September master data successfully activated! (229 Students • ₹64,48,344 Committed • ₹21,98,847 Collections Realized).
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAppliedSuccessToast(false)}
              className="text-xs bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 rounded-lg font-bold"
            >
              Dismiss
            </button>
          </div>
        )}



        {/* View Switch: Cross-Check Room, Dedicated Financial Analytics Page, or Master Student Ledger */}
        {!isOnline && !hasCachedOperationalData && currentView !== 'SRI_GAYATRI_FINANCE' && currentView !== 'SCHOOL_ACCOUNTS' ? (
          <section role={isInitialLoading ? 'status' : 'alert'} aria-live="polite" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="font-bold text-slate-900">{isInitialLoading ? 'Loading student data…' : 'Student and fee data is not available yet'}</h2>
            <p className="mt-1 text-sm text-slate-600">{isInitialLoading ? 'The saved roster is not available on this device. We are checking the school sheet.' : 'No balances are being shown. Check the connection, then try again.'}</p>
            {!isInitialLoading && <button type="button" onClick={() => void refreshFromSheets(true)} disabled={isSyncing} className="mt-4 min-h-10 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">{isSyncing ? 'Checking…' : 'Try again'}</button>}
          </section>
        ) : <React.Suspense fallback={<div role="status" className="min-h-48 rounded-2xl border border-slate-200 bg-white p-6 text-sm font-semibold text-slate-600">Opening this page…</div>}>
        {(currentView === 'SRI_GAYATRI_FINANCE' || currentView === 'SCHOOL_ACCOUNTS') && activeSchoolId === 'SRI_GAYATRI' ? (
          <SriGayatriFinanceApp accessRole={sriGayatriRole || 'MANAGEMENT_EDIT'} loginPin={activeLoginPin} initialSection={currentView === 'SCHOOL_ACCOUNTS' ? 'expenses' : 'accounts'} />
        ) : currentView === 'CASH_EXPENSES' ? (
          <CashExpensesPage
            expenses={cashExpenses}
            expenseHeads={cashExpenseHeads}
            currencySymbol={safeSchoolProfile.currencySymbol}
            schoolName={safeSchoolProfile.schoolName}
            schoolPhone={safeSchoolProfile.phone}
            asOfDate={asOfDate}
            isSheetsConnected={isSheetsConnected && cashBackendReady}
            onSave={handleAddCashExpense}
            onCancel={handleCancelCashExpense}
            onAddExpenseHead={handleAddCashExpenseHead}
            readOnly={isReadOnlyRole && sriGayatriRole === 'MANAGEMENT_VIEW'}
            onBack={() => handleSetCurrentView('LEDGER')}
          />
        ) : currentView === 'CASH_CLOSING' ? (
          <CashClosingPage
            transactions={transactions}
            expenses={cashExpenses}
            handovers={cashHandovers}
            currencySymbol={safeSchoolProfile.currencySymbol}
            schoolName={safeSchoolProfile.schoolName}
            schoolPhone={safeSchoolProfile.phone}
            asOfDate={asOfDate}
            isSheetsConnected={isSheetsConnected && cashBackendReady}
            onSaveHandover={handleAddCashHandover}
            onCancelHandover={handleCancelCashHandover}
            onBack={() => handleSetCurrentView('LEDGER')}
          />
        ) : currentView === 'ANALYTICS' ? (
          <PasscodeGate
            schoolProfile={safeSchoolProfile}
            requiredPasscode={activeSchoolId === 'SRI_GAYATRI' ? activeLoginPin : '2027'}
            title="Financial Analytics & Fee Health"
            subtitle="Executive Fee Health & Analytics • Enter 4-digit PIN to access"
            onBackToLedger={() => handleSetCurrentView('LEDGER')}
          >
            <FinancialDashboard
              analytics={analytics!}
              studentSummaries={Object.values(studentSummaries)}
              schoolProfile={safeSchoolProfile}
              tolerance={tolerance}
              selectedStatusFilter={filters.selectedStatus}
              onSelectStatusFilter={(status) => setFilters((prev) => ({ ...prev, selectedStatus: status }))}
              selectedActionFilter={filters.selectedCategory}
              onSelectActionFilter={(cat) => setFilters((prev) => ({ ...prev, selectedCategory: cat }))}
              selectedClassFilter={filters.selectedClass}
              onSelectClassFilter={(cls) => setFilters((prev) => ({ ...prev, selectedClass: cls }))}
              classList={classList}
              onNavigateToLedger={() => handleSetCurrentView('LEDGER')}
            />
          </PasscodeGate>
        ) : currentView === 'FLAGGED_RECEIPTS' ? (
          <FlaggedReceiptsView
            transactions={transactions}
            schoolProfile={safeSchoolProfile}
            onBack={() => handleSetCurrentView('LEDGER')}
          />
        ) : (
          <div className="space-y-4">
            {/* Master Student Ledger Table */}
            <MasterStudentTable
              readOnly={isReadOnlyRole}
              isDataCurrent={isOnline}
              summaries={filteredStudentSummaries}
              schoolProfile={safeSchoolProfile}
              classList={classList}
              tolerance={tolerance}
              asOfDate={asOfDate}
              onEditStudent={isReadOnlyRole ? undefined : async (updatedStudent) => {
                assertCurrentSchoolData(isOnline);
                const result = await updateStudentRepo(scriptUrl, updatedStudent);
                if (!result.success) throw new Error(result.error || 'Unable to update student.');
                await refreshFromSheets(true);
              }}
              onOpenCollectModal={(student, initialFeeType = 'ALL') => {
                setSelectedStudentId(student.id);
                setCollectInitialFeeType(initialFeeType);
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
              onOpenReceiptModal={(txn) => {
                setActiveReceiptBalanceSnapshot(null);
                setActiveReceiptTransaction(txn);
                setActiveModal('RECEIPT');
              }}
              onOpenFeeStructureModal={(student) => {
                setSelectedStudentId(student.id);
                setActiveModal('FEE_STRUCTURE');
              }}
              onToggleStudentActive={async (studentId, currentActive) => {
                assertCurrentSchoolData(isOnline);
                const result = await setStudentActiveRepo(scriptUrl, studentId, !currentActive);
                if (!result.success) throw new Error(result.error || 'Unable to change student status.');
                await refreshFromSheets(true);
              }}
              onUpdateActionStatus={isReadOnlyRole ? undefined : handleSavePermission}
              onOpenAddStudent={canManageSchool ? () => setActiveModal('ADD_STUDENT') : undefined}
              onOpenBulkUpload={canManageSchool ? () => setActiveModal('BULK_UPLOAD') : undefined}
            />
          </div>
        )}
        </React.Suspense>}
      </main>

      {/* 4. Interactive Modals */}
      <React.Suspense fallback={activeModal !== 'NONE' ? <div role="status" className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/20 px-4"><div className="rounded-xl bg-white px-5 py-3 text-sm font-semibold text-slate-700 shadow-lg">Opening…</div></div> : null}>
      {activeModal === 'PAYMENT' && selectedStudent && selectedSummary && (
        <PaymentModal
          student={selectedStudent}
          summary={selectedSummary}
          schoolProfile={safeSchoolProfile}
          initialFeeType={collectInitialFeeType}
          currentDate={asOfDate}
          onClose={() => setActiveModal('NONE')}
          onSavePayment={handleSavePayment}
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
          onPrintReceipt={(txn) => {
            setActiveReceiptBalanceSnapshot(null);
            setActiveReceiptTransaction(txn);
            setActiveModal('RECEIPT');
          }}
          onCancelReceipt={handleCancelReceipt}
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
          onSaveStructures={handleSaveFeeStructures}
        />
      )}

      {activeModal === 'ADD_STUDENT' && (
        <AddStudentModal
          classList={classList}
          classConfigs={classConfigs}
          schoolProfile={safeSchoolProfile}
          onClose={() => setActiveModal('NONE')}
          onAddSingleStudent={handleAddSingleStudent}
          onAddBulkStudents={handleAddBulkStudents}
        />
      )}

      {activeModal === 'BULK_UPLOAD' && (
        <BulkUploadModal
          existingStudents={students}
          schoolProfile={safeSchoolProfile}
          onClose={() => setActiveModal('NONE')}
          onImportStudents={handleBulkImportStudents}
        />
      )}

      {activeModal === 'HELP' && (
        <HelpModal
          currencySymbol={safeSchoolProfile.currencySymbol}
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

      {activeModal === 'SHEETS_SYNC' && (
        <GoogleSheetsSyncModal
          scriptUrl={scriptUrl}
          spreadsheetUrl={spreadsheetUrl}
          isConnected={isSheetsConnected}
          lastSyncTime={lastSyncTime}
          onSaveScriptUrl={(url) => {
            setScriptUrl(url);
            saveGoogleScriptUrl(url);
            setIsSheetsConnected(!!url);
          }}
          onSaveSpreadsheetUrl={(url) => {
            setSpreadsheetUrl(url);
            saveSpreadsheetUrl(url);
          }}
          onPushSync={handlePushToSheets}
          onPullSync={handlePullFromSheets}
          onExportBackup={handleExportBackup}
          onImportBackup={handleImportBackup}
          onResetDemo={handleResetDemoData}
          onClose={() => setActiveModal('NONE')}
        />
      )}

      {activeModal === 'BACKUP_MIGRATE' && (
        <BackupMigrateSheetsModal
          scriptUrl={scriptUrl}
          spreadsheetUrl={spreadsheetUrl}
          onSaveScriptUrl={setScriptUrl}
          onSaveSpreadsheetUrl={setSpreadsheetUrl}
          onMigrationComplete={async () => { await refreshFromSheets(true); }}
          onClose={() => setActiveModal('NONE')}
        />
      )}

      {activeModal === 'SCHOOL_SETTINGS' && (
        <SchoolSettingsModal
          schoolProfile={safeSchoolProfile}
          tolerance={tolerance}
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

      {activeModal === 'TODAYS_RECEIPTS' && (
        <TodaysReceiptsModal
          readOnly={isReadOnlyRole}
          currentDate={asOfDate}
          onChangeDate={setAsOfDate}
          transactions={transactions}
          students={studentsForActiveScreens}
          studentSummaries={studentSummaries}
          schoolProfile={safeSchoolProfile}
          dailyTarget={dailyTarget}
          onUpdateDailyTarget={handleUpdateDailyTarget}
          dayCloseRecords={dayCloseRecords}
          onCloseDay={handleCloseDay}
          onReopenDay={handleReopenDay}
          onUpdateTransactionSlip={handleUpdateTransactionSlip}
          onOpenReceiptModal={(tx) => {
            setActiveReceiptBalanceSnapshot(null);
            setActiveReceiptTransaction(tx);
            setActiveModal('RECEIPT');
          }}
          onCancelReceipt={handleCancelReceipt}
          onClose={() => setActiveModal('NONE')}
        />
      )}
      </React.Suspense>
      {isInitialLoading && showSlowStartup && !hasCachedOperationalData && (
        <div role="status" aria-live="polite" className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/30 px-4 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-2xl border border-white/70 bg-white/95 p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <RefreshCw className="h-6 w-6 animate-spin" />
            </div>
            <h2 className="mt-4 text-base font-extrabold text-slate-900">Loading is taking a little longer</h2>
            <p className="mt-1 text-sm text-slate-600">Still checking for the latest school data.</p>
            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3 text-left">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Checking the latest school data</div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs font-semibold text-slate-700">
                <div className="rounded-lg bg-white p-3">Student ledger</div>
                <div className="rounded-lg bg-white p-3">Fee payments</div>
                <div className="rounded-lg bg-white p-3">Due dates and balances</div>
                <div className="rounded-lg bg-white p-3">School accounts</div>
              </div>
              <p className="mt-2 text-[10px] text-slate-500">Totals and date-based figures will appear after synchronization completes.</p>
            </div>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-200" style={{ width: `${((15 - startupCountdown) / 15) * 100}%` }} />
            </div>
            <p className="mt-2 text-xs font-semibold text-slate-500">Returning to the app in {startupCountdown}s</p>
          </div>
        </div>
      )}
      </div>
    </PasscodeGate>
  );
}

export default function App() {
  const [unlocked, setUnlocked] = useState(() => {
    try {
      const active = localStorage.getItem('sfc_active_school');
      const pins = active === 'SRI_GAYATRI' ? ['3025', '1111', '3027'] : ['2025'];
      return !!active && pins.some((pin) => sessionStorage.getItem(`sfc_passcode_auth_${pin}`) === 'true');
    } catch { return false; }
  });
  if (!unlocked) {
    return <SchoolWorkspaceGate onUnlock={(school, pin) => {
      const mainPin = school === 'SRI_GAYATRI' ? pin : '2025';
      try { localStorage.setItem('sfc_active_school', school); } catch { /* The shared backend remains the source of truth. */ }
      try {
        ['2025', '2027', '3025', '3027', '1111'].forEach((code) => sessionStorage.removeItem(`sfc_passcode_auth_${code}`));
        sessionStorage.removeItem('sfc_sg_login_pin');
        if (school === 'SRI_GAYATRI') sessionStorage.setItem('sfc_sg_login_pin', mainPin);
        sessionStorage.setItem(`sfc_passcode_auth_${mainPin}`, 'true');
      } catch { /* The user can still open the selected school for this session. */ }
      setUnlocked(true);
      window.location.reload();
    }} />;
  }
  return <AppWorkspace />;
}
