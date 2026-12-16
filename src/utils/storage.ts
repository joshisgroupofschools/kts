import {
  ClassFeeConfig,
  DayCloseRecord,
  FeeHeadDefinition,
  Installment,
  PaymentTransaction,
  SchoolProfile,
  Student,
  StudentFeeStructure,
  ToleranceConfig,
  BackendMode,
  CashExpense,
  CashHandover,
} from '../types';
import { lookupStandardClassFee } from '../data/trialSpreadsheetData';
import { DEFAULT_SCRIPT_WEBAPP_URL } from './googleSheetsScript';
import { getKolkataToday } from './dateUtils';

const CURRENT_DATA_VERSION = 'v2_kakatiya_actual_sept_2026';
export const getActiveSchoolId = (): 'KAKATIYA' | 'SRI_GAYATRI' => {
  try { return localStorage.getItem('sfc_active_school') === 'SRI_GAYATRI' ? 'SRI_GAYATRI' : 'KAKATIYA'; }
  catch { return 'KAKATIYA'; }
};
const CACHE_PREFIX = getActiveSchoolId() === 'SRI_GAYATRI' ? 'sfc_sg_' : '';
const DATA_VERSION_KEY = `${CACHE_PREFIX}sfc_app_data_version`;
const BACKEND_MODE_KEY = `${CACHE_PREFIX}sfc_backend_mode_v3`;

function readCacheValue(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeCacheValue(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch (error) {
    console.warn(`Could not save browser cache for ${key}; live Google Sheets data remains authoritative.`, error);
  }
}

export function getBackendMode(): BackendMode {
  const stored = readCacheValue(BACKEND_MODE_KEY);
  if (stored === 'GOOGLE_SHEETS' || stored === 'LOCAL_CACHE') {
    return stored as BackendMode;
  }
  return 'GOOGLE_SHEETS';
}

export function saveBackendMode(mode: BackendMode) {
  writeCacheValue(BACKEND_MODE_KEY, mode);
}

const STORAGE_KEYS = {
  STUDENTS: `${CACHE_PREFIX}sfc_students_v2`,
  FEE_STRUCTURES: `${CACHE_PREFIX}sfc_fee_structures_v2`,
  INSTALLMENTS: `${CACHE_PREFIX}sfc_installments_v2`,
  PAYMENTS: `${CACHE_PREFIX}sfc_payments_v2`,
  CLASS_CONFIGS: `${CACHE_PREFIX}sfc_class_configs_v2`,
  FEE_HEADS: `${CACHE_PREFIX}sfc_fee_heads_v2`,
  SCHOOL_PROFILE: `${CACHE_PREFIX}sfc_school_profile_v2`,
  TOLERANCE: `${CACHE_PREFIX}sfc_tolerance_v2`,
  SHEETS_SCRIPT_URL: `${CACHE_PREFIX}sfc_sheets_script_url_v2`,
  SPREADSHEET_URL: `${CACHE_PREFIX}sfc_spreadsheet_url_v2`,
  SIMULATED_DATE: `${CACHE_PREFIX}sfc_simulated_date_v2`,
  DAY_CLOSE_RECORDS: `${CACHE_PREFIX}sfc_day_close_records_v2`,
  DAILY_TARGET: `${CACHE_PREFIX}sfc_daily_collection_target_v2`,
  CASH_EXPENSES: `${CACHE_PREFIX}sfc_cash_expenses_v1`,
  CASH_EXPENSE_HEADS: `${CACHE_PREFIX}sfc_cash_expense_heads_v1`,
  CASH_HANDOVERS: `${CACHE_PREFIX}sfc_cash_handovers_v1`,
};

export const DEFAULT_SPREADSHEET_URL = 'https://docs.google.com/spreadsheets/d/1mdQ2KDmMlfKs1vnYeiG0R0ZmPNrnPJF4w3qaUetXyQQ/edit?gid=0#gid=0';

export const DEFAULT_SCHOOL_PROFILE: SchoolProfile = {
  schoolName: 'Kakatiya School Boduppal',
  tagline: '',
  affiliationNo: '',
  address: 'Boduppal, Hyderabad, Telangana',
  phone: '',
  email: 'accounts@kakatiyaschool.edu.in',
  academicYear: '2026-2027',
  receiptPrefix: 'KSB',
  nextReceiptSequence: 104,
  currencySymbol: '₹',
  receiptDisclaimer: 'Fees once paid are non-refundable and non-transferable under any circumstances. Please retain this receipt for future reference.',
  enabledReceiptFields: {
    showRollNo: true,
    showParentName: true,
    showPhone: true,
    showRemarks: true,
    showInstallmentBreakdown: true,
    showSignatures: true,
    showDualCopy: true,
  },
  mandatoryStudentFields: {
    rollNo: true,
    parentName: true,
    phone: true,
    address: false,
    section: true,
  },
};

export const getDefaultSchoolProfile = (): SchoolProfile => getActiveSchoolId() === 'SRI_GAYATRI'
  ? { ...DEFAULT_SCHOOL_PROFILE, schoolName: 'Sri Gayatri School', address: '', phone: '7396463633', email: '', receiptPrefix: 'SGS', nextReceiptSequence: 1, mandatoryStudentFields: { rollNo: false, parentName: false, phone: false, address: false, section: false } }
  : DEFAULT_SCHOOL_PROFILE;

export const DEFAULT_TOLERANCE: ToleranceConfig = {
  mode: 'fixed_amount',
  value: 500, // ₹500 default tolerance threshold
};

export const DEFAULT_CLASS_CONFIGS: ClassFeeConfig[] = [
  { id: 'cls_nursery', className: 'Nursery', actualFee: 30000, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_lkg', className: 'LKG', actualFee: 31200, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_ukg', className: 'UKG', actualFee: 32400, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_1', className: 'Class 1', actualFee: 34800, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_2', className: 'Class 2', actualFee: 36000, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_3', className: 'Class 3', actualFee: 37200, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_4', className: 'Class 4', actualFee: 38400, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_5', className: 'Class 5', actualFee: 39600, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_6', className: 'Class 6', actualFee: 42000, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_7', className: 'Class 7', actualFee: 43200, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_8', className: 'Class 8', actualFee: 44400, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_9', className: 'Class 9', actualFee: 45600, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
  { id: 'cls_10', className: 'Class 10', actualFee: 48000, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 },
];

export const DEFAULT_FEE_HEADS: FeeHeadDefinition[] = [
  { id: 'head_school', headName: 'School Tuition Fee', isMandatory: true, description: 'Core academic tuition fee' },
  { id: 'head_transport', headName: 'Transport / Bus Fee', isMandatory: false, description: 'Optional route transportation fee' },
  { id: 'head_old_due', headName: 'Old Due Carryover', isMandatory: false, description: 'Previous year pending due carryover' },
  { id: 'head_books', headName: 'Books & Stationery', isMandatory: false, description: 'Annual books and notebook kit' },
  { id: 'head_uniform', headName: 'Uniform & Accessories', isMandatory: false, description: 'Standard school uniform set' },
  { id: 'head_lab', headName: 'Science & Computer Lab', isMandatory: false, description: 'Lab & technology maintenance fee' },
  { id: 'head_spot', headName: 'Spot / Miscellaneous Fee', isMandatory: false, isSpotFee: true, description: 'On-the-spot fee additions (events, fines, trips)' },
];

// Empty local fallback: production records are loaded from Google Sheets.
export function getInitialSeedData() {
  return {
    students: [],
    structures: [],
    installments: [],
    transactions: [],
    classConfigs: DEFAULT_CLASS_CONFIGS,
    feeHeads: DEFAULT_FEE_HEADS,
    schoolProfile: getDefaultSchoolProfile(),
    tolerance: DEFAULT_TOLERANCE,
  };
}

// -------------------------------------------------------------
// Getters & Setters for individual entities
// -------------------------------------------------------------
export function getStoredStudents(): Student[] {
  const raw = readCacheValue(STORAGE_KEYS.STUDENTS);
  if (!raw) {
    // Initialize only the missing student cache. Do not overwrite other
    // locally cached records when recovering from a missing students key.
    writeCacheValue(STORAGE_KEYS.STUDENTS, '[]');
    writeCacheValue(DATA_VERSION_KEY, CURRENT_DATA_VERSION);
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    writeCacheValue(DATA_VERSION_KEY, CURRENT_DATA_VERSION);
    return parsed.map((s: Student) => ({
      ...s,
      isActive: s.isActive !== false,
      parentName:
        s.parentName && (s.parentName.toLowerCase().startsWith('parent of') || s.parentName.trim().toLowerCase() === 'parent')
          ? ''
          : (s.parentName || ''),
    }));
  } catch {
    return [];
  }
}

export function saveStudents(students: Student[]) {
  writeCacheValue(STORAGE_KEYS.STUDENTS, JSON.stringify(students));
}

export function getStoredStructures(): StudentFeeStructure[] {
  const raw = readCacheValue(STORAGE_KEYS.FEE_STRUCTURES);
  if (!raw) return getInitialSeedData().structures;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return getInitialSeedData().structures;
    // Reconcile standard actual fees for school tuition structures
    const students = getStoredStudents();
    const studentClassMap = new Map<string, string>();
    students.forEach((s) => studentClassMap.set(s.id, s.className));

    return parsed.map((s: StudentFeeStructure) => {
      const isSchoolHead = s.headName.toLowerCase().includes('school') || s.headName.toLowerCase().includes('tuition');
      // Sri Gayatri has no supplied standard class fee schedule. Keep its
      // per-student source values intact instead of applying Kakatiya rates.
      if (isSchoolHead && getActiveSchoolId() === 'KAKATIYA') {
        const className = studentClassMap.get(s.studentId) || '';
        const stdFee = lookupStandardClassFee(className);
        if (stdFee > 0) {
          const actualFee = stdFee;
          const concession = Math.max(0, actualFee - s.committedFee);
          return {
            ...s,
            actualFee,
            concession,
            installmentsCount: s.installmentsCount || 7,
          };
        }
      }
      return s;
    });
  } catch {
    return [];
  }
}

export function saveStructures(structures: StudentFeeStructure[]) {
  writeCacheValue(STORAGE_KEYS.FEE_STRUCTURES, JSON.stringify(structures));
}

export function getStoredInstallments(): Installment[] {
  const raw = readCacheValue(STORAGE_KEYS.INSTALLMENTS);
  if (!raw) return getInitialSeedData().installments;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return getInitialSeedData().installments;
    return parsed;
  } catch {
    return [];
  }
}

export function saveInstallments(installments: Installment[]) {
  writeCacheValue(STORAGE_KEYS.INSTALLMENTS, JSON.stringify(installments));
}

export function getStoredTransactions(): PaymentTransaction[] {
  const raw = readCacheValue(STORAGE_KEYS.PAYMENTS);
  if (!raw) return getInitialSeedData().transactions;
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveTransactions(transactions: PaymentTransaction[]) {
  writeCacheValue(STORAGE_KEYS.PAYMENTS, JSON.stringify(transactions));
}

export function getStoredClassConfigs(): ClassFeeConfig[] {
  const raw = readCacheValue(STORAGE_KEYS.CLASS_CONFIGS);
  if (!raw) return DEFAULT_CLASS_CONFIGS;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_CLASS_CONFIGS;
    return parsed.map((cfg: ClassFeeConfig) => {
      const stdFee = lookupStandardClassFee(cfg.className);
      return {
        ...cfg,
        actualFee: stdFee > 0 ? stdFee : cfg.actualFee,
        defaultInstallments: 7,
      };
    });
  } catch {
    return DEFAULT_CLASS_CONFIGS;
  }
}

export function saveClassConfigs(configs: ClassFeeConfig[]) {
  writeCacheValue(STORAGE_KEYS.CLASS_CONFIGS, JSON.stringify(configs));
}

export function getStoredFeeHeads(): FeeHeadDefinition[] {
  const raw = readCacheValue(STORAGE_KEYS.FEE_HEADS);
  if (!raw) return DEFAULT_FEE_HEADS;
  try {
    return JSON.parse(raw);
  } catch {
    return DEFAULT_FEE_HEADS;
  }
}

export function saveFeeHeads(feeHeads: FeeHeadDefinition[]) {
  writeCacheValue(STORAGE_KEYS.FEE_HEADS, JSON.stringify(feeHeads));
}

export function getStoredSchoolProfile(): SchoolProfile {
  const raw = readCacheValue(STORAGE_KEYS.SCHOOL_PROFILE);
  const defaults = getDefaultSchoolProfile();
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      ...defaults,
      ...parsed,
      currencySymbol: parsed.currencySymbol || defaults.currencySymbol,
      enabledReceiptFields: { ...defaults.enabledReceiptFields, ...(parsed.enabledReceiptFields || {}) },
      mandatoryStudentFields: { ...defaults.mandatoryStudentFields, ...(parsed.mandatoryStudentFields || {}) },
    };
  } catch {
    return defaults;
  }
}

export function saveSchoolProfile(profile: SchoolProfile) {
  const defaults = getDefaultSchoolProfile();
  const safeProfile = { ...defaults, ...profile, currencySymbol: profile?.currencySymbol || defaults.currencySymbol };
  writeCacheValue(STORAGE_KEYS.SCHOOL_PROFILE, JSON.stringify(safeProfile));
}

export function getStoredToleranceConfig(): ToleranceConfig {
  const raw = readCacheValue(STORAGE_KEYS.TOLERANCE);
  if (!raw) return DEFAULT_TOLERANCE;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_TOLERANCE;
    return {
      ...DEFAULT_TOLERANCE,
      ...parsed,
      mode: parsed.mode || DEFAULT_TOLERANCE.mode,
      value: typeof parsed.value === 'number' ? parsed.value : DEFAULT_TOLERANCE.value,
    };
  } catch {
    return DEFAULT_TOLERANCE;
  }
}

export function saveToleranceConfig(tolerance: ToleranceConfig) {
  const safeTolerance = {
    ...DEFAULT_TOLERANCE,
    ...tolerance,
  };
  writeCacheValue(STORAGE_KEYS.TOLERANCE, JSON.stringify(safeTolerance));
}

export function getSpreadsheetUrl(): string {
  const stored = readCacheValue(STORAGE_KEYS.SPREADSHEET_URL);
  if (!stored || stored.includes('1POcQ-_RTdHe8YMVV87O99ZcFIG3UN8pC07MdefnqT8w')) {
    return DEFAULT_SPREADSHEET_URL;
  }
  return stored;
}

export function saveSpreadsheetUrl(url: string) {
  writeCacheValue(STORAGE_KEYS.SPREADSHEET_URL, url);
}

export function getGoogleScriptUrl(): string {
  const stored = readCacheValue(STORAGE_KEYS.SHEETS_SCRIPT_URL);
  if (stored) return stored;
  return DEFAULT_SCRIPT_WEBAPP_URL;
}

export function saveGoogleScriptUrl(url: string) {
  writeCacheValue(STORAGE_KEYS.SHEETS_SCRIPT_URL, url);
}

// -------------------------------------------------------------
// JSON Backup Export & Restore
// -------------------------------------------------------------
export function exportDataAsJson(data: any) {
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fee_software_backup_${getKolkataToday()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function restoreDataFromJson(file: File): Promise<any | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const json = JSON.parse(e.target?.result as string);
        resolve(json);
      } catch (err) {
        alert('Invalid JSON backup file.');
        resolve(null);
      }
    };
    reader.onerror = () => {
      alert('Could not read the selected backup file.');
      resolve(null);
    };
    reader.readAsText(file);
  });
}

// -------------------------------------------------------------
// Day Close Records & Daily Target
// -------------------------------------------------------------
export function getDayCloseRecords(): Record<string, DayCloseRecord> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DAY_CLOSE_RECORDS);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveDayCloseRecords(records: Record<string, DayCloseRecord>) {
  try {
    localStorage.setItem(STORAGE_KEYS.DAY_CLOSE_RECORDS, JSON.stringify(records));
  } catch (err) {
    console.error('Failed to save day close records:', err);
  }
}

export function getStoredCashExpenses(): CashExpense[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CASH_EXPENSES);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCashExpenses(expenses: CashExpense[]) {
  try {
    localStorage.setItem(STORAGE_KEYS.CASH_EXPENSES, JSON.stringify(expenses));
  } catch (err) {
    console.error('Failed to save cached cash expenses:', err);
  }
}

export function getStoredCashExpenseHeads(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CASH_EXPENSE_HEADS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCashExpenseHeads(heads: string[]) {
  try {
    localStorage.setItem(STORAGE_KEYS.CASH_EXPENSE_HEADS, JSON.stringify(heads));
  } catch (err) {
    console.error('Failed to save cached cash expense heads:', err);
  }
}

export function getStoredCashHandovers(): CashHandover[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CASH_HANDOVERS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCashHandovers(handovers: CashHandover[]) {
  try {
    localStorage.setItem(STORAGE_KEYS.CASH_HANDOVERS, JSON.stringify(handovers));
  } catch (err) {
    console.error('Failed to save cached cash handovers:', err);
  }
}

export function getDailyCollectionTarget(): number {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DAILY_TARGET);
    if (raw) {
      const val = parseFloat(raw);
      if (!isNaN(val) && val > 0) return val;
    }
  } catch {
    // fallback
  }
  return 50000; // Default ₹50,000 daily collection target
}

export function saveDailyCollectionTarget(target: number) {
  try {
    localStorage.setItem(STORAGE_KEYS.DAILY_TARGET, String(target));
  } catch (err) {
    console.error('Failed to save daily collection target:', err);
  }
}
