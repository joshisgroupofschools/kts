import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionTier,
  PaymentTransaction,
  SchoolProfile,
  StatusCategory,
  Student,
  StudentFinancialSummary,
  ToleranceConfig,
} from '../types';
import { formatCurrency, formatDate } from '../utils/numberToWords';
import { getInstallmentDisplayName, formatWhatsAppReminderMessage, getSmsHref, normalizePhoneNumber } from '../utils/installmentFormatter';
import { getStatusCategoryMeta } from '../utils/statusResolver';
import { getClassSortIndex } from '../utils/classOrder';
import { lookupStandardClassFee } from '../data/trialSpreadsheetData';
import { getKolkataToday } from '../utils/dateUtils';
import {
  Award,
  BookOpen,
  Calendar,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Flame,
  Info,
  MessageCircle,
  MoreHorizontal,
  Printer,
  Search,
  Settings,
  Shirt,
  Sparkles,
  UserCheck,
  UserX,
} from 'lucide-react';

export interface ColumnVisibilityState {
  sno: boolean;
  student: boolean;
  className: boolean;
  actualSchoolFee: boolean;
  discount: boolean;
  committedSchoolFee: boolean;
  oldFee: boolean;
  transportFee: boolean;
  netPayable: boolean;
  totalPaid: boolean;
  lastPaid: boolean;
  totalDue: boolean;
  payableTillDate: boolean;
  dueTillDate: boolean;
  permissionDate: boolean;
  feeHealth: boolean;
  actions: boolean;
}

const STORAGE_KEY = 'school_fee_column_prefs_v17';

const DEFAULT_COLUMNS: ColumnVisibilityState = {
  sno: false,
  student: true,
  className: true,
  actualSchoolFee: false,
  discount: false,
  committedSchoolFee: false,
  oldFee: false,
  transportFee: false,
  netPayable: false,
  totalPaid: true,
  lastPaid: true,
  totalDue: false,
  payableTillDate: false,
  dueTillDate: true,
  permissionDate: true,
  feeHealth: false,
  actions: true,
};

const COLUMN_LABELS: Record<keyof ColumnVisibilityState, string> = {
  sno: 'S.NO',
  student: 'Student Details',
  className: 'Class',
  actualSchoolFee: 'Actual School Fees',
  discount: 'Discount',
  committedSchoolFee: 'Committed School Fees',
  oldFee: 'Old Fees',
  transportFee: 'Transport Fees',
  netPayable: 'Net Payable',
  totalPaid: 'Total Paid',
  lastPaid: 'Last Paid',
  totalDue: 'Total Due',
  payableTillDate: 'Payable by now',
  dueTillDate: 'Due now',
  permissionDate: 'Permission till',
  feeHealth: 'Fee status',
  actions: 'Actions',
};

export type SortField =
  | 'sno'
  | 'name'
  | 'class'
  | 'actualSchoolFee'
  | 'discount'
  | 'committedSchoolFee'
  | 'oldFee'
  | 'transportFee'
  | 'netPayable'
  | 'totalPaid'
  | 'lastPaid'
  | 'totalDue'
  | 'payableTillDate'
  | 'dueTillDate'
  | 'permissionDate'
  | 'feeHealth';

export type ListTab = ActionTier | 'ALL' | 'NO_ID_CARD' | 'LEFT';
export interface StudentListFilters { selectedClass: string; selectedStatus: StatusCategory | 'ALL'; selectedCategory: ListTab }

interface MasterStudentTableProps {
  summaries: StudentFinancialSummary[];
  schoolProfile: SchoolProfile;
  classList?: string[];
  tolerance?: ToleranceConfig;
  asOfDate?: string;
  onOpenCollectModal: (student: Student) => void;
  onOpenPermissionModal: (student: Student) => void;
  onOpenLedgerModal: (student: Student) => void;
  onOpenReceiptModal: (transaction: PaymentTransaction) => void;
  onOpenFeeStructureModal: (student: Student) => void;
  onUpdateActionStatus?: (
    studentId: string,
    permissionExpiresAt: string | undefined,
    permissionReason: string | undefined,
    manualCategoryOverride: 'auto' | 'id_card' | 'permission' | 'action'
  ) => void | Promise<void>;
  filters: StudentListFilters;
  onChangeFilters: (change: Partial<StudentListFilters>) => void;
  readOnly?: boolean;
  isDataCurrent?: boolean;
}

// Helper to determine Books / Dress Category 1 status
export function getCategory1Status(item: StudentFinancialSummary): 'BOTH' | 'BOOKS' | 'DRESS' | 'NONE' {
  const structures = item.structures || [];
  const transactions = item.transactions || [];
  const installments = item.installments || [];

  const hasBooks =
    structures.some(
      (s) =>
        s.headName.toLowerCase().includes('book') ||
        s.headName.toLowerCase().includes('kit') ||
        s.headName.toLowerCase().includes('stationery')
    ) ||
    transactions.some(
      (t) =>
        !t.isCancelled &&
        (t.allocations.some(
          (a) =>
            a.headName.toLowerCase().includes('book') ||
            a.headName.toLowerCase().includes('kit') ||
            a.headName.toLowerCase().includes('stationery')
        ) ||
          (t.remarks &&
            (t.remarks.toLowerCase().includes('book') ||
              t.remarks.toLowerCase().includes('kit') ||
              t.remarks.toLowerCase().includes('stationery'))))
    ) ||
    installments.some(
      (ins) =>
        ins.headName.toLowerCase().includes('book') ||
        ins.headName.toLowerCase().includes('kit') ||
        ins.headName.toLowerCase().includes('stationery')
    );

  const hasDress =
    structures.some(
      (s) =>
        s.headName.toLowerCase().includes('dress') ||
        s.headName.toLowerCase().includes('uniform') ||
        s.headName.toLowerCase().includes('cloth')
    ) ||
    transactions.some(
      (t) =>
        !t.isCancelled &&
        (t.allocations.some(
          (a) =>
            a.headName.toLowerCase().includes('dress') ||
            a.headName.toLowerCase().includes('uniform') ||
            a.headName.toLowerCase().includes('cloth')
        ) ||
          (t.remarks &&
            (t.remarks.toLowerCase().includes('dress') ||
              t.remarks.toLowerCase().includes('uniform') ||
              t.remarks.toLowerCase().includes('cloth'))))
    ) ||
    installments.some(
      (ins) =>
        ins.headName.toLowerCase().includes('dress') ||
        ins.headName.toLowerCase().includes('uniform') ||
        ins.headName.toLowerCase().includes('cloth')
    );

  if (hasBooks && hasDress) return 'BOTH';
  if (hasBooks) return 'BOOKS';
  if (hasDress) return 'DRESS';
  return 'NONE';
}

// Helper to compute individual student headwise breakdown
export function getStudentFeeBreakdown(item: StudentFinancialSummary, hasStandardFeeBaseline = true) {
  const structures = item.structures || [];
  const schoolFeeStruct = structures.find(
    (s) =>
      !s.isSpotFee &&
      (s.headName.toLowerCase().includes('school') ||
        s.headName.toLowerCase().includes('tuition') ||
        s.headName.toLowerCase().includes('academic'))
  );
  const oldFeeStruct = structures.find(
    (s) =>
      s.headName.toLowerCase().includes('old') ||
      s.headName.toLowerCase().includes('due') ||
      s.headName.toLowerCase().includes('prev')
  );
  const transportFeeStruct = structures.find(
    (s) =>
      s.headName.toLowerCase().includes('transport') ||
      s.headName.toLowerCase().includes('bus') ||
      s.headName.toLowerCase().includes('van')
  );

  const stdClassFee = hasStandardFeeBaseline ? lookupStandardClassFee(item.student.className) : 0;
  const actualSchoolFee = !hasStandardFeeBaseline ? 0 :
    schoolFeeStruct && schoolFeeStruct.actualFee > 0
      ? schoolFeeStruct.actualFee
      : stdClassFee > 0
      ? stdClassFee
      : item.actualFees > 0
      ? item.actualFees
      : 48000;

  const committedSchoolFee = schoolFeeStruct
    ? schoolFeeStruct.committedFee
    : item.committedFees > 0
    ? item.committedFees
    : 0;

  const discount = !hasStandardFeeBaseline ? 0 :
    schoolFeeStruct && schoolFeeStruct.concession > 0
      ? schoolFeeStruct.concession
      : Math.max(0, actualSchoolFee - committedSchoolFee);

  const oldFee = oldFeeStruct ? oldFeeStruct.committedFee : 0;
  const transportFee = transportFeeStruct ? transportFeeStruct.committedFee : 0;

  // Net payable is sum of all committed fees
  const netPayable = item.totalPayable > 0
    ? item.totalPayable
    : committedSchoolFee + oldFee + transportFee;

  return {
    actualSchoolFee,
    discount,
    committedSchoolFee,
    oldFee,
    transportFee,
    netPayable,
    hasTransport: transportFee > 0,
    hasOldFee: oldFee > 0,
  };
}

export type AcademicMonth =
  | 'ALL'
  | 'JUNE'
  | 'JULY'
  | 'AUGUST'
  | 'SEPTEMBER'
  | 'OCTOBER'
  | 'NOVEMBER'
  | 'DECEMBER'
  | 'JANUARY'
  | 'FEBRUARY'
  | 'MARCH'
  | 'APRIL';

export interface AcademicMonthInfo {
  key: AcademicMonth;
  label: string;
  shortLabel: string;
  monthIndex: number;
}

export const ACADEMIC_MONTHS: AcademicMonthInfo[] = [
  { key: 'JUNE', label: 'June 2026', shortLabel: 'June', monthIndex: 6 },
  { key: 'JULY', label: 'July 2026', shortLabel: 'July', monthIndex: 7 },
  { key: 'AUGUST', label: 'August 2026', shortLabel: 'August', monthIndex: 8 },
  { key: 'SEPTEMBER', label: 'September 2026', shortLabel: 'September', monthIndex: 9 },
  { key: 'OCTOBER', label: 'October 2026', shortLabel: 'October', monthIndex: 10 },
  { key: 'NOVEMBER', label: 'November 2026', shortLabel: 'November', monthIndex: 11 },
  { key: 'DECEMBER', label: 'December 2026', shortLabel: 'December', monthIndex: 12 },
  { key: 'JANUARY', label: 'January 2027', shortLabel: 'January', monthIndex: 1 },
  { key: 'FEBRUARY', label: 'February 2027', shortLabel: 'February', monthIndex: 2 },
  { key: 'MARCH', label: 'March 2027', shortLabel: 'March', monthIndex: 3 },
  { key: 'APRIL', label: 'April 2027', shortLabel: 'April', monthIndex: 4 },
];

export function getStudentMonthDue(item: StudentFinancialSummary, monthKey: AcademicMonth): {
  hasDue: boolean;
  dueAmount: number;
  monthName: string;
} {
  if (monthKey === 'ALL') {
    return {
      hasDue: item.totalDue > 0,
      dueAmount: Math.max(0, item.totalDue),
      monthName: 'All Months',
    };
  }

  const monthInfo = ACADEMIC_MONTHS.find((m) => m.key === monthKey);
  if (!monthInfo) {
    return { hasDue: false, dueAmount: 0, monthName: '' };
  }

  // Check installments scheduled in this specific calendar month
  const matchingInstallments = (item.installments || []).filter((inst) => {
    if (!inst.dueDate) return false;
    const parts = inst.dueDate.split('-');
    if (parts.length < 2) return false;
    const m = parseInt(parts[1], 10);
    return m === monthInfo.monthIndex;
  });

  const installmentDue = item.student.isActive === false ? 0 : matchingInstallments.reduce(
    (sum, inst) => sum + (inst.balanceAmount > 0 ? inst.balanceAmount : 0),
    0
  );

  return {
    hasDue: installmentDue > 0,
    dueAmount: installmentDue,
    monthName: monthInfo.label,
  };
}

function getLastPaidTransaction(item: StudentFinancialSummary): PaymentTransaction | undefined {
  return item.transactions
    .filter((transaction) => !transaction.isCancelled && Number(transaction.amount) > 0)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-1)[0];
}

function getOldestStudentMonthDue(item: StudentFinancialSummary): {
  hasDue: boolean;
  dueAmount: number;
  monthKey: string;
} {
  for (const month of ACADEMIC_MONTHS) {
    const due = getStudentMonthDue(item, month.key);
    if (due.hasDue) {
      return { hasDue: true, dueAmount: due.dueAmount, monthKey: month.key };
    }
  }
  return { hasDue: false, dueAmount: 0, monthKey: '' };
}

const filterClass = (active: boolean) => `min-h-10 max-w-[46%] cursor-pointer rounded-lg border px-2.5 text-sm font-semibold outline-none focus:border-emerald-600 disabled:opacity-40 sm:max-w-none ${active ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white text-slate-700'}`;

export const MasterStudentTable: React.FC<MasterStudentTableProps> = ({
  summaries: allSummaries,
  schoolProfile,
  classList = [],
  tolerance,
  asOfDate,
  onOpenCollectModal,
  onOpenPermissionModal,
  onOpenLedgerModal,
  onOpenReceiptModal,
  onOpenFeeStructureModal,
  filters,
  onChangeFilters,
  onUpdateActionStatus,
  readOnly = false,
  isDataCurrent = true,
}) => {
  const hasStandardFeeBaseline = !String(schoolProfile?.schoolName || '').toLowerCase().includes('sri gayatri');
  const currencySymbol = schoolProfile?.currencySymbol || '₹';
  const todayDateStr = asOfDate || getKolkataToday();
  const [searchQuery, setSearchQuery] = useState('');
  const { selectedCategory: selectedTier, selectedStatus, selectedClass } = filters;
  // Children who left are only on their own tab, never in the counts or totals.
  const classSummaries = useMemo(() => allSummaries.filter((s) => selectedClass === 'ALL' || s.student.className === selectedClass), [allSummaries, selectedClass]);
  const summaries = useMemo(() => classSummaries.filter((s) => (s.student.isActive === false) === (selectedTier === 'LEFT')), [classSummaries, selectedTier]);
  const [selectedDueMonth, setSelectedDueMonth] = useState<AcademicMonth>('ALL');
  const [monthSubFilter, setMonthSubFilter] = useState<'ALL' | 'X' | 'Y'>('ALL');
  const [sortBy, setSortBy] = useState<SortField>('dueTillDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const pageSize = 0; // Continuous full view without clumsy rows dropdown
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [showColumnMenu, setShowColumnMenu] = useState<boolean>(false);
  const [permissionDateDrafts, setPermissionDateDrafts] = useState<Record<string, string>>({});
  const [idCardSelectionDrafts, setIdCardSelectionDrafts] = useState<Record<string, boolean>>({});
  const [idCardPendingIds, setIdCardPendingIds] = useState<Record<string, boolean>>({});

  // Precomputed Workflow Tier counts
  const tierCounts = useMemo(() => {
    const active = classSummaries.filter((s) => s.student.isActive !== false);
    const count = (tier: ActionTier) => active.filter((s) => s.actionTier === tier).length;
    return { ALL: active.length, ACTION_REQUIRED: count('ACTION_REQUIRED'), PERMISSION_SLIP: count('PERMISSION_SLIP'), ID_CARD: count('ID_CARD'), NO_ID_CARD: active.length - count('ID_CARD'), LEFT: classSummaries.length - active.length };
  }, [classSummaries]);

  // Precomputed Status counts
  const statusCounts = useMemo(() => {
    return {
      all: summaries.length,
      strongGreen: summaries.filter((s) => s.statusCategory === 'STRONG_GREEN').length,
      lightGreen: summaries.filter((s) => s.statusCategory === 'LIGHT_GREEN').length,
      lightYellow: summaries.filter((s) => s.statusCategory === 'LIGHT_YELLOW').length,
      lightRed: summaries.filter((s) => s.statusCategory === 'LIGHT_RED').length,
      strongRed: summaries.filter((s) => s.statusCategory === 'STRONG_RED').length,
    };
  }, [summaries]);

  // Persistent column visibility
  const [columns, setColumns] = useState<ColumnVisibilityState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_COLUMNS, ...JSON.parse(saved), permissionDate: true };
      }
    } catch {
      // ignore
    }
    return DEFAULT_COLUMNS;
  });

  const columnMenuRef = useRef<HTMLDivElement>(null);

  // Close column menu and status dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (columnMenuRef.current && !columnMenuRef.current.contains(event.target as Node)) {
        setShowColumnMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const exportVisibleColumns = async () => {
    const XLSX = await import('xlsx');
    const selected = (Object.keys(COLUMN_LABELS) as (keyof ColumnVisibilityState)[]).filter((key) => columns[key]);
    const rows = sortedSummaries.map((item, index) => {
      const fee = getStudentFeeBreakdown(item, hasStandardFeeBaseline);
      const values: Record<string, string | number> = {};
      selected.forEach((key) => {
        if (key === 'sno') values[COLUMN_LABELS[key]] = index + 1;
        else if (key === 'student') values[COLUMN_LABELS[key]] = item.student.name;
        else if (key === 'className') values[COLUMN_LABELS[key]] = item.student.className;
        else if (key === 'actualSchoolFee') values[COLUMN_LABELS[key]] = hasStandardFeeBaseline ? fee.actualSchoolFee : 'Not supplied';
        else if (key === 'discount') values[COLUMN_LABELS[key]] = hasStandardFeeBaseline ? fee.discount : 'Not supplied';
        else if (key === 'committedSchoolFee') values[COLUMN_LABELS[key]] = fee.committedSchoolFee;
        else if (key === 'oldFee') values[COLUMN_LABELS[key]] = fee.oldFee;
        else if (key === 'transportFee') values[COLUMN_LABELS[key]] = fee.transportFee;
        else if (key === 'netPayable') values[COLUMN_LABELS[key]] = fee.netPayable;
        else if (key === 'totalPaid') values[COLUMN_LABELS[key]] = item.totalPaid;
        else if (key === 'lastPaid') {
          const transaction = getLastPaidTransaction(item);
          values[COLUMN_LABELS[key]] = transaction ? `${formatCurrency(transaction.amount, currencySymbol)}\n${formatDate(transaction.date.split(' ')[0])}` : '';
        }
        else if (key === 'totalDue') values[COLUMN_LABELS[key]] = item.totalDue;
        else if (key === 'payableTillDate') values[COLUMN_LABELS[key]] = item.expectedTillDate;
        else if (key === 'dueTillDate') values[COLUMN_LABELS[key]] = item.dueTillDate;
        else if (key === 'permissionDate') values[COLUMN_LABELS[key]] = item.student.permissionExpiresAt || (item.actionTier === 'ID_CARD' ? 'ID card' : 'Action');
        else if (key === 'feeHealth') values[COLUMN_LABELS[key]] = getStatusCategoryMeta(item.statusCategory, tolerance, currencySymbol).label;
        else if (key === 'actions') return;
      });
      return values;
    });
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Student Ledger');
    XLSX.writeFile(book, `${hasStandardFeeBaseline ? 'kakatiya' : 'sri_gayatri'}_students_${todayDateStr}.xlsx`);
  };

  const handleToggleColumn = (col: keyof ColumnVisibilityState) => {
    const updated = { ...columns, [col]: !columns[col] };
    setColumns(updated);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const handleResetColumns = () => {
    setColumns(DEFAULT_COLUMNS);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_COLUMNS));
    } catch {
      // ignore
    }
  };

  const handleSelectAllColumns = () => {
    const allVisible = Object.fromEntries(Object.keys(DEFAULT_COLUMNS).map((key) => [key, true])) as unknown as ColumnVisibilityState;
    setColumns(allVisible);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(allVisible));
    } catch {
      // ignore
    }
  };

  // Filter students based on search query, status, workflow tier, and monthwise due (with exclusive toggle)
  const filteredSummaries = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return summaries.filter((item) => {
      const student = item.student;

      // Workflow Tier filter (ID Card / Permission Slip / Action Required)
      if (selectedTier === 'NO_ID_CARD' && item.actionTier === 'ID_CARD') {
        return false;
      }
      if (selectedTier !== 'ALL' && selectedTier !== 'NO_ID_CARD' && selectedTier !== 'LEFT' && item.actionTier !== selectedTier) {
        return false;
      }

      // Status Category filter (Cleared / Within Tolerance / Deficit / Unpaid)
      if (selectedStatus !== 'ALL' && item.statusCategory !== selectedStatus) {
        return false;
      }

      // Monthwise Due filter (June to March)
      if (selectedDueMonth !== 'ALL') {
        const monthDue = getStudentMonthDue(item, selectedDueMonth);
        if (!monthDue.hasDue) return false;

        const currentMonthIdx = ACADEMIC_MONTHS.findIndex((m) => m.key === selectedDueMonth);
        const priorMonths = currentMonthIdx > 0 ? ACADEMIC_MONTHS.slice(0, currentMonthIdx) : [];
        const hasPriorDue = priorMonths.some((pm) => getStudentMonthDue(item, pm.key).hasDue);

        if (monthSubFilter === 'X') {
          if (hasPriorDue) return false;
        } else if (monthSubFilter === 'Y') {
          if (!hasPriorDue) return false;
        }
      }

      if (!q) return true;

      const matchesBasic =
        student.name.toLowerCase().includes(q) ||
        student.rollNo.toLowerCase().includes(q) ||
        student.className.toLowerCase().includes(q) ||
        (student.section && student.section.toLowerCase().includes(q)) ||
        (student.parentName && student.parentName.toLowerCase().includes(q)) ||
        (student.phone && student.phone.includes(q)) ||
        (student.address && student.address.toLowerCase().includes(q));

      if (matchesBasic) return true;

      // Smart fee head search (e.g. "transport", "bus", "old", "concession", "book", "dress")
      if (item.structures && item.structures.length > 0) {
        const matchesHead = item.structures.some((s) => {
          const headLower = s.headName.toLowerCase();
          if (headLower.includes(q)) return true;
          if (
            (q.includes('trans') || q.includes('bus')) &&
            (headLower.includes('transport') || headLower.includes('bus'))
          ) {
            return true;
          }
          if (
            (q.includes('old') || q.includes('prev')) &&
            (headLower.includes('old') || headLower.includes('due') || headLower.includes('prev'))
          ) {
            return true;
          }
          if (
            (q.includes('book') || q.includes('kit')) &&
            (headLower.includes('book') || headLower.includes('kit'))
          ) {
            return true;
          }
          if (
            (q.includes('dress') || q.includes('uniform')) &&
            (headLower.includes('dress') || headLower.includes('uniform'))
          ) {
            return true;
          }
          return false;
        });
        if (matchesHead) return true;
      }

      if ((q.includes('concession') || q.includes('discount')) && item.concession > 0) {
        return true;
      }

      return false;
    });
  }, [summaries, searchQuery, selectedTier, selectedStatus, selectedDueMonth, monthSubFilter]);

  // Precomputed counts of students due per month (June to March) with total and exclusive bifurcation
  const monthDueCounts = useMemo(() => {
    const counts: Record<AcademicMonth, { total: number; exclusive: number }> = {
      ALL: {
        total: summaries.filter((s) => s.totalDue > 0).length,
        exclusive: summaries.filter((s) => s.totalDue > 0).length,
      },
      JUNE: { total: 0, exclusive: 0 },
      JULY: { total: 0, exclusive: 0 },
      AUGUST: { total: 0, exclusive: 0 },
      SEPTEMBER: { total: 0, exclusive: 0 },
      OCTOBER: { total: 0, exclusive: 0 },
      NOVEMBER: { total: 0, exclusive: 0 },
      DECEMBER: { total: 0, exclusive: 0 },
      JANUARY: { total: 0, exclusive: 0 },
      FEBRUARY: { total: 0, exclusive: 0 },
      MARCH: { total: 0, exclusive: 0 },
      APRIL: { total: 0, exclusive: 0 },
    };

    ACADEMIC_MONTHS.forEach((m, idx) => {
      const priorMonths = ACADEMIC_MONTHS.slice(0, idx);
      let total = 0;
      let exclusive = 0;

      summaries.forEach((s) => {
        const res = getStudentMonthDue(s, m.key);
        if (res.hasDue) {
          total++;
          const hasPrior = priorMonths.some((pm) => getStudentMonthDue(s, pm.key).hasDue);
          if (!hasPrior) {
            exclusive++;
          }
        }
      });

      counts[m.key] = { total, exclusive };
    });

    return counts;
  }, [summaries]);

  // Exclusive vs Non-Exclusive Breakdown X and Y for selected month
  const monthBreakdownXY = useMemo(() => {
    if (selectedDueMonth === 'ALL') return null;
    const mInfo = ACADEMIC_MONTHS.find(m => m.key === selectedDueMonth);
    const mIdx = ACADEMIC_MONTHS.findIndex(m => m.key === selectedDueMonth);
    const priorMonths = ACADEMIC_MONTHS.slice(0, mIdx);

    let countX = 0;
    let amountX = 0;
    let countY = 0;
    let amountY = 0;

    summaries.forEach((s) => {
      const res = getStudentMonthDue(s, selectedDueMonth);
      if (res.hasDue) {
        const hasPrior = priorMonths.some(pm => getStudentMonthDue(s, pm.key).hasDue);
        if (!hasPrior) {
          countX++;
          amountX += res.dueAmount;
        } else {
          countY++;
          amountY += res.dueAmount;
        }
      }
    });

    return {
      monthLabel: mInfo?.label || selectedDueMonth,
      countX,
      amountX,
      countY,
      amountY,
      totalCount: countX + countY,
      totalAmount: amountX + amountY,
    };
  }, [summaries, selectedDueMonth]);

  // Total amount due in the selected month across filtered students
  const totalMonthDueAmount = useMemo(() => {
    if (selectedDueMonth === 'ALL') {
      return filteredSummaries.reduce((sum, s) => sum + (s.totalDue > 0 ? s.totalDue : 0), 0);
    }
    return filteredSummaries.reduce((sum, s) => {
      const res = getStudentMonthDue(s, selectedDueMonth);
      return sum + res.dueAmount;
    }, 0);
  }, [filteredSummaries, selectedDueMonth]);

  // Sort summaries on any column
  const sortedSummaries = useMemo(() => {
    return [...filteredSummaries].sort((a, b) => {
      const aBk = getStudentFeeBreakdown(a, hasStandardFeeBaseline);
      const bBk = getStudentFeeBreakdown(b, hasStandardFeeBaseline);
      let diff = 0;

      switch (sortBy) {
        case 'sno': {
          const numA = parseInt(a.student.rollNo.replace(/\D/g, ''), 10) || 0;
          const numB = parseInt(b.student.rollNo.replace(/\D/g, ''), 10) || 0;
          diff = numA !== numB ? numA - numB : a.student.rollNo.localeCompare(b.student.rollNo);
          break;
        }
        case 'name':
          diff = a.student.name.localeCompare(b.student.name);
          break;
        case 'class': {
          const rankDiff = getClassSortIndex(a.student.className) - getClassSortIndex(b.student.className);
          diff = rankDiff !== 0 ? rankDiff : a.student.className.localeCompare(b.student.className);
          break;
        }
        case 'actualSchoolFee':
          diff = aBk.actualSchoolFee - bBk.actualSchoolFee;
          break;
        case 'discount':
          diff = aBk.discount - bBk.discount;
          break;
        case 'committedSchoolFee':
          diff = aBk.committedSchoolFee - bBk.committedSchoolFee;
          break;
        case 'oldFee':
          diff = aBk.oldFee - bBk.oldFee;
          break;
        case 'transportFee':
          diff = aBk.transportFee - bBk.transportFee;
          break;
        case 'netPayable':
          diff = (a.totalPayable || aBk.netPayable) - (b.totalPayable || bBk.netPayable);
          break;
        case 'totalPaid':
          diff = a.totalPaid - b.totalPaid;
          break;
        case 'lastPaid': {
          const dateA = getLastPaidTransaction(a)?.date || '';
          const dateB = getLastPaidTransaction(b)?.date || '';
          diff = dateA.localeCompare(dateB);
          break;
        }
        case 'totalDue':
          diff = a.totalDue - b.totalDue;
          break;
        case 'payableTillDate':
          diff = (a.expectedTillDate || 0) - (b.expectedTillDate || 0);
          break;
        case 'dueTillDate':
          diff = a.dueTillDate - b.dueTillDate;
          break;
        case 'permissionDate': {
          const dateA = a.student.permissionExpiresAt || '9999-12-31';
          const dateB = b.student.permissionExpiresAt || '9999-12-31';
          diff = dateA.localeCompare(dateB);
          if (dateA === dateB) {
            const rollA = parseInt(a.student.rollNo.replace(/\D/g, ''), 10) || 0;
            const rollB = parseInt(b.student.rollNo.replace(/\D/g, ''), 10) || 0;
            diff = rollA - rollB;
          }
          break;
        }
        case 'feeHealth': {
          const rankMap: Record<string, number> = {
            STRONG_GREEN: 1,
            LIGHT_GREEN: 2,
            LIGHT_YELLOW: 3,
            LIGHT_RED: 4,
            STRONG_RED: 5,
          };
          diff = (rankMap[a.statusCategory] || 3) - (rankMap[b.statusCategory] || 3);
          break;
        }
        default:
          diff = a.dueTillDate - b.dueTillDate;
          break;
      }

      return sortOrder === 'asc' ? diff : -diff;
    });
  }, [filteredSummaries, sortBy, sortOrder, hasStandardFeeBaseline]);

  // Pagination calculation
  const totalPages = pageSize === 0 ? 1 : Math.ceil(sortedSummaries.length / pageSize) || 1;
  const paginatedSummaries = useMemo(() => {
    if (pageSize === 0) return sortedSummaries;
    const start = (currentPage - 1) * pageSize;
    return sortedSummaries.slice(start, start + pageSize);
  }, [sortedSummaries, currentPage, pageSize]);

  // Filtered Totals for accountant verification
  const tableTotals = useMemo(() => {
    return filteredSummaries.reduce(
      (acc, curr) => {
        const bk = getStudentFeeBreakdown(curr, hasStandardFeeBaseline);
        acc.actualSchoolFee += bk.actualSchoolFee || 0;
        acc.discount += bk.discount || 0;
        acc.committedSchoolFee += bk.committedSchoolFee || 0;
        acc.oldFee += bk.oldFee || 0;
        acc.transportFee += bk.transportFee || 0;
        acc.netPayable += curr.totalPayable || bk.netPayable || 0;
        acc.totalPaid += curr.totalPaid || 0;
        acc.totalDue += curr.totalDue || 0;
        acc.payableTillDate += curr.expectedTillDate || 0;
        acc.dueTillDate += curr.dueTillDate || 0;
        return acc;
      },
      {
        actualSchoolFee: 0,
        discount: 0,
        committedSchoolFee: 0,
        oldFee: 0,
        transportFee: 0,
        netPayable: 0,
        totalPaid: 0,
        totalDue: 0,
        payableTillDate: 0,
        dueTillDate: 0,
      }
    );
  }, [filteredSummaries, hasStandardFeeBaseline]);

  const handleSort = (field: SortField) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortOrder('desc');
    }
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setCurrentPage(1);
  };


  const totalVisibleCols = Object.values(columns).filter(Boolean).length;

  const renderSortIndicator = (field: SortField) => {
    if (sortBy !== field) return null;
    return (
      <span className="text-emerald-600 dark:text-emerald-400 font-bold ml-1">
        {sortOrder === 'asc' ? '↑' : '↓'}
      </span>
    );
  };

  return (
    <div
      id="master-student-table-container"
      className="flex flex-col rounded-2xl border border-slate-200 bg-white"
    >
      <div className="no-print rounded-t-2xl border-b border-slate-200">
        <div role="tablist" aria-label="Student lists" className="flex gap-1 overflow-x-auto border-b border-slate-200 px-2 [scrollbar-width:none]">
          {([['ALL', 'All students'], ['ACTION_REQUIRED', 'Action needed'], ['PERMISSION_SLIP', 'On permission'], ['ID_CARD', 'ID card'], ['NO_ID_CARD', 'Without ID card'], ['LEFT', 'Left school']] as [ListTab, string][]).filter(([key]) => key !== 'LEFT' || tierCounts.LEFT > 0 || selectedTier === 'LEFT').map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={selectedTier === key} onClick={() => { onChangeFilters({ selectedCategory: key }); if (key === 'LEFT') { onChangeFilters({ selectedStatus: 'ALL' }); setSelectedDueMonth('ALL'); } }}
              className={`flex min-h-12 shrink-0 cursor-pointer items-center gap-2 border-b-[3px] px-3 text-sm font-bold ${selectedTier === key ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-500 hover:text-slate-900'}`}>
              {label}<span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${selectedTier === key ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'}`}>{tierCounts[key]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 p-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input id="input-search-students" type="search" aria-label="Search students" placeholder="Name, roll no, phone or parent" value={searchQuery} onChange={handleSearchChange} className="field-input" style={{ paddingLeft: '2.25rem' }} />
          </div>
          <select aria-label="Class" value={selectedClass} onChange={(event) => onChangeFilters({ selectedClass: event.target.value })} className={filterClass(selectedClass !== 'ALL')}>
            <option value="ALL">All classes</option>
            {classList.filter((name) => name === selectedClass || allSummaries.some((s) => s.student.className === name)).map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label="Due month" value={selectedDueMonth} disabled={selectedTier === 'LEFT'} onChange={(event) => { setSelectedDueMonth(event.target.value as AcademicMonth); setMonthSubFilter('ALL'); setCurrentPage(1); }} className={filterClass(selectedDueMonth !== 'ALL')}>
            <option value="ALL">Any due month</option>
            {ACADEMIC_MONTHS.map((m) => <option key={m.key} value={m.key}>{m.shortLabel} due ({monthDueCounts[m.key].total})</option>)}
          </select>
          <select aria-label="Fee status" value={selectedStatus} disabled={selectedTier === 'LEFT'} onChange={(event) => onChangeFilters({ selectedStatus: event.target.value as StatusCategory | 'ALL' })} className={filterClass(selectedStatus !== 'ALL')}>
            <option value="ALL">Any fee status</option>
            <option value="STRONG_GREEN">Nothing due ({statusCounts.strongGreen})</option>
            <option value="LIGHT_GREEN">{getStatusCategoryMeta('LIGHT_GREEN', tolerance, currencySymbol).label} ({statusCounts.lightGreen})</option>
            <option value="LIGHT_YELLOW">{getStatusCategoryMeta('LIGHT_YELLOW', tolerance, currencySymbol).label} ({statusCounts.lightYellow})</option>
            <option value="LIGHT_RED">Nothing paid yet ({statusCounts.lightRed})</option>
            <option value="STRONG_RED">Fee not set ({statusCounts.strongRed})</option>
          </select>
          {(selectedClass !== 'ALL' || selectedDueMonth !== 'ALL' || selectedStatus !== 'ALL' || searchQuery) && <button type="button" onClick={() => { onChangeFilters({ selectedClass: 'ALL', selectedStatus: 'ALL' }); setSelectedDueMonth('ALL'); setMonthSubFilter('ALL'); setSearchQuery(''); }} className="min-h-10 cursor-pointer rounded-lg px-3 text-sm font-bold text-emerald-800 hover:bg-emerald-50">Clear</button>}
          <div className="ml-auto hidden items-center gap-2 sm:flex">
            <button type="button" onClick={exportVisibleColumns} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"><FileSpreadsheet className="h-4 w-4" />Excel</button>

            {/* Column Visibility Dropdown */}

            <div className="relative" ref={columnMenuRef}>
              <button
                id="btn-toggle-columns-menu"
                type="button"
                onClick={() => setShowColumnMenu(!showColumnMenu)}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                title="Customize columns visibility"
              >
                <Eye className="w-3.5 h-3.5 text-slate-500" />
                <span>Columns</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {showColumnMenu && (
                <div className="absolute right-0 top-full mt-1.5 w-72 bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-40 p-3 text-xs text-slate-800 dark:text-slate-200 animate-fadeIn">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-700">
                    <div className="flex items-center gap-1.5">
                      <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-bold text-slate-900 dark:text-white">Column Visibility</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handleSelectAllColumns}
                        className="text-[10.5px] text-emerald-600 dark:text-emerald-400 hover:underline font-bold cursor-pointer"
                      >
                        All
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={handleResetColumns}
                        className="text-[10.5px] text-slate-500 hover:underline font-medium cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
                    {(Object.keys(COLUMN_LABELS) as (keyof ColumnVisibilityState)[]).map((colKey) => (
                      <label
                        key={colKey}
                        className={`flex items-center justify-between px-2 py-1 rounded cursor-pointer select-none transition-colors ${
                          columns[colKey]
                            ? 'bg-slate-50 dark:bg-slate-800/60 font-medium'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {columns[colKey] ? (
                            <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                          )}
                          <span>{COLUMN_LABELS[colKey]}</span>
                        </div>
                        <input
                          type="checkbox"
                          checked={columns[colKey]}
                          onChange={() => handleToggleColumn(colKey)}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-700 text-[10px] text-slate-400 dark:text-slate-500 flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      <Check className="w-3 h-3 text-emerald-500" />
                      <span>Saved automatically</span>
                    </div>
                    <span>{totalVisibleCols} visible</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {selectedDueMonth !== 'ALL' && monthBreakdownXY && (
        <div className="no-print flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
          <span className="mr-1 font-semibold text-slate-700">{monthBreakdownXY.monthLabel}: {formatCurrency(monthBreakdownXY.totalAmount, currencySymbol)} due</span>
          {([['ALL', 'Everyone', monthBreakdownXY.totalCount, monthBreakdownXY.totalAmount], ['X', 'Only this month due', monthBreakdownXY.countX, monthBreakdownXY.amountX], ['Y', 'Earlier months also due', monthBreakdownXY.countY, monthBreakdownXY.amountY]] as ['ALL' | 'X' | 'Y', string, number, number][]).map(([key, label, count, amount]) => (
            <button key={key} type="button" aria-pressed={monthSubFilter === key} onClick={() => setMonthSubFilter(key)} className={`min-h-9 cursor-pointer rounded-full border px-3 text-sm font-semibold ${monthSubFilter === key ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'}`}>{label} · {count} · {formatCurrency(amount, currencySymbol)}</button>
          ))}
        </div>
      )}

      {/* Mobile collection cards: keep the balance and next action in view without sideways table scrolling. */}
      <div className="divide-y divide-slate-200 sm:hidden" aria-label="Student fee collection list">
        {paginatedSummaries.map((item) => {
          const { student } = item;
          const latestPayment = getLastPaidTransaction(item);
          const phone = normalizePhoneNumber(student.phone);
          const canSendReminder = isDataCurrent && item.dueTillDate > 0.01 && !!phone;
          const reminder = canSendReminder
            ? formatWhatsAppReminderMessage(student, item, schoolProfile, asOfDate, student.permissionExpiresAt, item.actionTier)
            : null;
          const primaryActionLabel = item.dueTillDate > 0.01 ? 'Collect fee' : 'Collect advance';
          const actionLabel = item.actionTier === 'ACTION_REQUIRED'
            ? 'Action needed'
            : item.actionTier === 'PERMISSION_SLIP' ? 'On permission' : 'ID card';
          return (
            <article key={`mobile-${student.id}`} className="p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words text-sm font-bold text-slate-900 dark:text-white">{student.name}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {student.className}{student.section ? ` - ${student.section}` : ''}{student.rollNo ? ` · #${student.rollNo}` : ''}
                  </p>
                  {student.phone && <a href={`tel:${normalizePhoneNumber(student.phone)}`} onClick={(event) => event.stopPropagation()} className="mt-1 inline-block min-h-8 py-1 text-xs font-semibold text-sky-700 underline underline-offset-2">{student.phone}</a>}
                </div>
                <span className={`shrink-0 rounded-md border px-2 py-1 text-xs font-bold ${item.actionTier === 'ACTION_REQUIRED' ? 'border-rose-200 bg-rose-50 text-rose-800' : item.actionTier === 'PERMISSION_SLIP' ? 'border-indigo-200 bg-indigo-50 text-indigo-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{!student.isActive ? 'Left school' : item.dueTillDate <= 0.01 ? 'Nothing due' : actionLabel}</span>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-rose-50 px-2.5 py-2 dark:bg-rose-950/30">
                  <div className="text-xs font-semibold text-rose-700 dark:text-rose-300">Due now</div>
                  <div className="mt-0.5 text-sm font-black tabular-nums text-rose-800 dark:text-rose-200">{formatCurrency(item.dueTillDate, currencySymbol)}</div>
                </div>
                <div className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-slate-800/70">
                  <div className="text-xs font-semibold text-slate-500">Full balance</div>
                  <div className="mt-0.5 text-sm font-black tabular-nums text-slate-800 dark:text-slate-100">{formatCurrency(item.totalDue, currencySymbol)}</div>
                </div>
              </div>

              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                {student.permissionExpiresAt
                  ? item.isPermissionExpired ? `Permission expired on ${formatDate(student.permissionExpiresAt)}` : `Permission valid till ${formatDate(student.permissionExpiresAt)}`
                  : item.dueTillDate > 0.01 ? 'No permission date' : 'Nothing due now'}
                {item.nextDueDate ? ` · Next due ${formatDate(item.nextDueDate)}` : ''}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Last paid: {latestPayment ? `${formatCurrency(latestPayment.amount, currencySymbol)} on ${formatDate(latestPayment.date.split(' ')[0])}` : 'nothing yet'}
              </p>

              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => readOnly || !isDataCurrent || !student.isActive ? onOpenLedgerModal(student) : onOpenCollectModal(student)} className="min-h-11 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white active:bg-emerald-800">
                  {readOnly || !isDataCurrent || !student.isActive ? 'Open ledger' : primaryActionLabel}
                </button>
                {!readOnly && <button type="button" disabled={!isDataCurrent} onClick={() => onOpenPermissionModal(student)} title={!isDataCurrent ? 'Wait until the latest school data has been checked.' : undefined} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {isDataCurrent ? item.actionTier === 'ID_CARD' ? 'ID card / permission' : 'Give permission' : 'Please wait'}
                </button>}
                {reminder && <a href={`https://wa.me/${phone}?text=${encodeURIComponent(reminder.message)}`} target="_blank" rel="noreferrer" className="min-h-11 rounded-lg bg-emerald-50 px-3 py-3 text-center text-xs font-bold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">WhatsApp</a>}
                {reminder && getSmsHref(student.phone, reminder.message) && <a href={getSmsHref(student.phone, reminder.message)!} className="min-h-11 rounded-lg bg-sky-50 px-3 py-3 text-center text-xs font-bold text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">SMS</a>}
              </div>
            </article>
          );
        })}
      </div>

      {/* Full sortable table for tablet and desktop. */}
      <div className="hidden overflow-x-auto sm:block">
        <table id="table-students-master" className="w-full min-w-[980px] border-collapse text-left text-sm">
          <thead>
            <tr className="h-11 bg-slate-50 text-slate-600 select-none border-b border-slate-200 text-xs">
              {/* 1. S.NO */}
              {columns.sno && (
                <th
                  className="px-3 py-2 text-center w-12 cursor-pointer hover:text-slate-900"
                  onClick={() => handleSort('sno')}
                  title="Sort by Serial Number"
                >
                  <div className="flex items-center justify-center gap-0.5">
                    <span>S.NO</span>
                    {renderSortIndicator('sno')}
                  </div>
                </th>
              )}

              {/* 2. Student Details */}
              {columns.student && (
                <th
                  className="px-3 py-2 cursor-pointer hover:text-slate-900 min-w-[240px]"
                  onClick={() => handleSort('name')}
                  title="Sort by Student Name"
                >
                  <div className="flex items-center gap-1">
                    <span>Student</span>
                    {renderSortIndicator('name')}
                  </div>
                </th>
              )}

              {/* 3. Class */}
              {columns.className && (
                <th
                  className="px-3 py-2 cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('class')}
                  title="Sort by Class"
                >
                  <div className="flex items-center gap-1">
                    <span>Class</span>
                    {renderSortIndicator('class')}
                  </div>
                </th>
              )}

              {/* 4. Actual School Fees */}
              {columns.actualSchoolFee && (
                <th
                  className="px-3 py-2 text-right font-semibold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('actualSchoolFee')}
                  title="Sort by Actual Standard School Fees"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Actual School Fees</span>
                    {renderSortIndicator('actualSchoolFee')}
                  </div>
                </th>
              )}

              {/* 5. Discount */}
              {columns.discount && (
                <th
                  className="px-3 py-2 text-right font-semibold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('discount')}
                  title="Sort by Discount / Concession"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Discount</span>
                    {renderSortIndicator('discount')}
                  </div>
                </th>
              )}

              {/* 6. Committed School Fees */}
              {columns.committedSchoolFee && (
                <th
                  className="px-3 py-2 text-right font-bold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('committedSchoolFee')}
                  title="Sort by Committed School Fees"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Committed School Fees</span>
                    {renderSortIndicator('committedSchoolFee')}
                  </div>
                </th>
              )}

              {/* 7. Old Fees */}
              {columns.oldFee && (
                <th
                  className="px-3 py-2 text-right font-semibold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('oldFee')}
                  title="Sort by Old / Previous Year Due Fees"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Old Fees</span>
                    {renderSortIndicator('oldFee')}
                  </div>
                </th>
              )}

              {/* 8. Transport Fees */}
              {columns.transportFee && (
                <th
                  className="px-3 py-2 text-right font-semibold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('transportFee')}
                  title="Sort by Transport Fees"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Transport Fees</span>
                    {renderSortIndicator('transportFee')}
                  </div>
                </th>
              )}

              {/* 9. Net Payable */}
              {columns.netPayable && (
                <th
                  className="px-3 py-2 text-right font-bold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('netPayable')}
                  title="Sort by Net Payable (Committed School Fees + Old Fees + Transport Fees)"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Net Payable</span>
                    {renderSortIndicator('netPayable')}
                  </div>
                </th>
              )}

              {/* 10. Total Paid */}
              {columns.totalPaid && (
                <th
                  className="px-3 py-2 text-right font-bold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('totalPaid')}
                  title="Sort by Total Paid"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Total Paid</span>
                    {renderSortIndicator('totalPaid')}
                  </div>
                </th>
              )}

              {columns.lastPaid && (
                <th
                  className="px-3 py-2 text-right font-bold cursor-pointer whitespace-nowrap"
                  onClick={() => handleSort('lastPaid')}
                  title="Sort by most recent successful payment"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Last Paid</span>
                    {renderSortIndicator('lastPaid')}
                  </div>
                </th>
              )}

              {/* 11. Total Due */}
              {columns.totalDue && (
                <th
                  className="px-3 py-2 text-right font-bold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('totalDue')}
                  title="Sort by Total Remaining Due"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Total Due</span>
                    {renderSortIndicator('totalDue')}
                  </div>
                </th>
              )}

              {/* Payable till date */}
              {columns.payableTillDate && (
                <th
                  className="px-3 py-2 text-right font-bold cursor-pointer whitespace-nowrap"
                  onClick={() => handleSort('payableTillDate')}
                  title="Total scheduled installments payable till date (hover to see bifurcation)"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Payable by now</span>
                    {renderSortIndicator('payableTillDate')}
                  </div>
                </th>
              )}

              {/* 12. Due till date */}
              {columns.dueTillDate && (
                <th
                  className="px-3 py-2 text-right font-bold cursor-pointer whitespace-nowrap"
                  onClick={() => handleSort('dueTillDate')}
                  title="Sort by Overdue amount matured as of today"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>Due now</span>
                    {renderSortIndicator('dueTillDate')}
                  </div>
                </th>
              )}

              {columns.permissionDate && <th className="sticky top-0 z-20 px-3 py-2 text-center font-bold whitespace-nowrap cursor-pointer" onClick={() => handleSort('permissionDate')}><span>Permission till</span>{renderSortIndicator('permissionDate')}</th>}

              {/* 13. Fee health & Action */}
              {columns.feeHealth && (
                <th
                  className="px-3 py-2 text-center font-bold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  onClick={() => handleSort('feeHealth')}
                  title="Sort by Fee Health Status"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Fee status</span>
                    {renderSortIndicator('feeHealth')}
                  </div>
                </th>
              )}

              {/* 14. Actions */}
              {columns.actions && <th className="px-3 py-2 text-center whitespace-nowrap">Actions</th>}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {paginatedSummaries.length === 0 ? (
              <tr>
                <td colSpan={totalVisibleCols} className="py-12 text-center text-slate-400">
                  <div className="flex flex-col items-center justify-center gap-2">
                    {selectedDueMonth !== 'ALL' ? (
                      <CalendarClock className="w-8 h-8 text-rose-400" />
                    ) : (
                      <Search className="w-8 h-8 text-slate-300" />
                    )}
                    <p className="text-sm font-semibold text-slate-700">
                      No students here
                    </p>
                    <p className="text-xs text-slate-500">
                      Nobody matches what you chose above.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDueMonth('ALL');
                        setSearchQuery('');
                        onChangeFilters({ selectedClass: 'ALL', selectedStatus: 'ALL', selectedCategory: 'ALL' });
                      }}
                      className="text-xs text-emerald-600 hover:underline font-bold cursor-pointer"
                    >
                      Show all students
                    </button>
                  </div>
                </td>
              </tr>
            ) : (
              paginatedSummaries.map((item, index) => {
                const { student, statusCategory } = item;
                const optimisticPermissionDate = permissionDateDrafts[student.id] ?? student.permissionExpiresAt;
                const actionTier = Object.prototype.hasOwnProperty.call(idCardSelectionDrafts, student.id)
                  ? idCardSelectionDrafts[student.id]
                    ? 'ID_CARD'
                    : statusCategory === 'STRONG_GREEN' ? 'ID_CARD' : optimisticPermissionDate && optimisticPermissionDate >= todayDateStr ? 'PERMISSION_SLIP' : 'ACTION_REQUIRED'
                  : item.actionTier;
                const statusMeta = getStatusCategoryMeta(statusCategory, tolerance, currencySymbol);
                const latestTransaction = getLastPaidTransaction(item);
                const lastPaidTransaction = getLastPaidTransaction(item);
                const serialNumber =
                  pageSize === 0 ? index + 1 : (currentPage - 1) * pageSize + index + 1;

                const bk = getStudentFeeBreakdown(item, hasStandardFeeBaseline);

                // Row click handler to automatically trigger fee collection
                const handleRowClick = () => {
                  if (readOnly || !isDataCurrent || !student.isActive) onOpenLedgerModal(student);
                  else onOpenCollectModal(student);
                };

  const cellPadding = 'py-2.5';

                return (
                  <tr
                    key={student.id}
                    id={`row-student-${student.id}`}
                    onClick={handleRowClick}
                    className={`align-middle transition-colors cursor-pointer text-slate-800 hover:bg-emerald-50/50 group ${
                      !student.isActive ? 'text-slate-500' : ''
                    }`}
                    
                  >
                    {/* 1. S.NO */}
                    {columns.sno && (
                      <td
                        className={`${cellPadding} px-2 text-center font-mono text-slate-400 text-xs font-medium`}
                      >
                        {serialNumber}
                      </td>
                    )}

                    {/* 2. Student Details */}
                    {columns.student && (
                      <td className={`${cellPadding} px-3`}>
                        <div className="flex flex-col">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-900 text-sm">
                              {student.name}
                            </span>
                            {bk.hasTransport && (
                              <span className="rounded bg-slate-100 px-1.5 text-xs font-semibold text-slate-600">Bus</span>
                            )}
                            {bk.hasOldFee && (
                              <span className="rounded bg-amber-100 px-1.5 text-xs font-semibold text-amber-900">Old fee</span>
                            )}
                            {!student.isActive && (
                              <span className="rounded bg-slate-200 px-1.5 text-xs font-semibold text-slate-700">
                                Left school
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2.5 text-[13px] text-slate-500">
                            <span className="font-mono font-semibold text-slate-700">
                              {student.rollNo}
                            </span>
                            {student.parentName &&
                              !student.parentName.toLowerCase().startsWith('parent of') &&
                              student.parentName.trim().toLowerCase() !== 'parent' && (
                                <>
                                  <span className="order-last w-full">{student.parentName}</span>
                                </>
                              )}
                            {student.phone && (
                              <>
                                <a
                                  href={`tel:${student.phone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-slate-700 hover:underline"
                                  title="Call parent"
                                >
                                  {student.phone}
                                </a>
                              </>
                            )}
                          </div>
                          {(() => {
                            const dueByMonth = new Map<string, number>();
                            item.installments.filter((inst) => inst.balanceAmount > 0 && inst.dueDate <= todayDateStr).forEach((inst) => {
                              const monthName = inst.headName.toLowerCase().includes('annual day fees')
                                ? 'Annual Day'
                                : new Date(inst.dueDate + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short' });
                              dueByMonth.set(monthName, (dueByMonth.get(monthName) || 0) + inst.balanceAmount);
                            });
                            const dues = [...dueByMonth.entries()];
                            return dues.length > 0 ? <div className="mt-0.5 text-[13px] text-slate-500">{dues.map(([month, amount]) => `${month} ${formatCurrency(amount, currencySymbol)}`).join(' · ')}</div> : null;
                          })()}
                        </div>
                      </td>
                    )}

                    {/* 3. Class */}
                    {columns.className && (
                      <td className={`${cellPadding} px-3 whitespace-nowrap`}>
                        <span className="font-bold text-slate-900">
                          {student.className}
                        </span>
                        {student.section && (
                          <span className="text-slate-500 text-xs ml-1">
                            - {student.section}
                          </span>
                        )}
                      </td>
                    )}

                    {/* 4. Actual School Fees */}
                    {columns.actualSchoolFee && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-medium text-slate-500`}
                      >
                        {hasStandardFeeBaseline ? formatCurrency(bk.actualSchoolFee, currencySymbol) : 'Not supplied'}
                      </td>
                    )}

                    {/* 5. Discount */}
                    {columns.discount && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-medium text-emerald-700`}
                      >
                        {hasStandardFeeBaseline ? (bk.discount > 0 ? formatCurrency(bk.discount, currencySymbol) : '—') : 'Not supplied'}
                      </td>
                    )}

                    {/* 6. Committed School Fees */}
                    {columns.committedSchoolFee && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-semibold text-slate-900`}
                      >
                        {formatCurrency(bk.committedSchoolFee, currencySymbol)}
                      </td>
                    )}

                    {/* 7. Old Fees */}
                    {columns.oldFee && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-medium text-rose-700`}
                      >
                        {bk.oldFee > 0 ? formatCurrency(bk.oldFee, currencySymbol) : '—'}
                      </td>
                    )}

                    {/* 8. Transport Fees */}
                    {columns.transportFee && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-medium text-amber-700`}
                      >
                        {bk.transportFee > 0 ? formatCurrency(bk.transportFee, currencySymbol) : '—'}
                      </td>
                    )}

                    {/* 9. Net Payable */}
                    {columns.netPayable && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-bold text-slate-900 `}
                      >
                        {formatCurrency(bk.netPayable, currencySymbol)}
                      </td>
                    )}

                    {/* 10. Total Paid */}
                    {columns.totalPaid && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-bold text-emerald-700`}
                      >
                        {formatCurrency(item.totalPaid, currencySymbol)}
                      </td>
                    )}

                    {columns.lastPaid && (
                      <td className={`${cellPadding} px-3 text-right whitespace-nowrap`}>
                        {lastPaidTransaction ? (
                          <div className="flex flex-col items-end leading-4">
                            <span className="font-mono font-bold text-emerald-700">{formatCurrency(lastPaidTransaction.amount, currencySymbol)}</span>
                            <span className="text-xs text-slate-500">{formatDate(lastPaidTransaction.date.split(' ')[0])}</span>
                          </div>
                        ) : <span className="text-slate-400">—</span>}
                      </td>
                    )}

                    {/* 11. Total Due */}
                    {columns.totalDue && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-bold text-slate-800`}
                      >
                        {formatCurrency(item.totalDue, currencySymbol)}
                      </td>
                    )}

                    {/* Payable till date */}
                    {columns.payableTillDate && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-bold text-slate-600 `}
                        title={`Scheduled payable till selected date: ${formatCurrency(item.expectedTillDate, currencySymbol)}`}
                      >
                        {formatCurrency(item.expectedTillDate, currencySymbol)}
                      </td>
                    )}

                    {/* 12. Due till date */}
                    {columns.dueTillDate && (
                      <td
                        className={`${cellPadding} px-3 text-right font-mono font-bold text-rose-700 `}
                      >
                        {formatCurrency(item.dueTillDate, currencySymbol)}
                      </td>
                    )}

                    {columns.permissionDate && (() => {
                      const hasDue = item.dueTillDate > 0.01;
                      const withinTolerance = hasDue && item.statusCategory === 'LIGHT_GREEN';
                      const permissionActive = !!student.permissionExpiresAt && student.permissionExpiresAt >= todayDateStr;
                      const idCardSelected = idCardSelectionDrafts[student.id] ?? (student.manualCategoryOverride === 'id_card' && (!student.permissionExpiresAt || student.permissionExpiresAt >= todayDateStr));
                      const displayedPermissionDate = permissionDateDrafts[student.id] ?? student.permissionExpiresAt ?? '';
                      const permissionInput = <input type="date" disabled={!isDataCurrent} required={hasDue && !idCardSelected} aria-required={hasDue && !idCardSelected} title={!isDataCurrent ? 'Wait until the latest school data has been checked.' : idCardSelected ? 'ID Card valid through the next fee due date' : hasDue ? 'Permission date is required unless ID Card is selected' : 'Permission valid until'} aria-label={`Permission date for ${student.name}`} value={displayedPermissionDate} onClick={(event) => { event.stopPropagation(); try { event.currentTarget.showPicker?.(); } catch { /* Native picker may already be open or unavailable. */ } }} onChange={(event) => {
                        event.stopPropagation();
                        const selectedDate = event.currentTarget.value;
                        setPermissionDateDrafts((drafts) => ({ ...drafts, [student.id]: selectedDate }));
                        void (async () => {
                          try {
                            if (!onUpdateActionStatus) throw new Error('Permission date saving is unavailable.');
                            await onUpdateActionStatus(student.id, selectedDate || undefined, undefined, selectedDate ? 'permission' : 'auto');
                            setPermissionDateDrafts((drafts) => { const next = { ...drafts }; delete next[student.id]; return next; });
                          } catch (error) {
                            setPermissionDateDrafts((drafts) => { const next = { ...drafts }; delete next[student.id]; return next; });
                            window.alert(error instanceof Error ? error.message : 'Unable to save permission date.');
                          }
                        })();
                      }} className="h-9 w-[138px] cursor-pointer rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-800 disabled:cursor-not-allowed disabled:opacity-50" />;
                      const idToggle = <button type="button" role="switch" aria-checked={idCardSelected} disabled={!isDataCurrent || !onUpdateActionStatus || !!idCardPendingIds[student.id]} title={!isDataCurrent ? 'Wait until the latest school data has been checked.' : idCardSelected ? 'ID Card valid through the next fee due date; click to remove' : 'Issue ID Card through the next fee due date'} onClick={(event) => {
                        event.stopPropagation();
                        const selected = !idCardSelected;
                        const idCardUntil = item.nextDueDate && item.nextDueDate >= todayDateStr ? item.nextDueDate : hasDue ? todayDateStr : undefined;
                        setIdCardSelectionDrafts((drafts) => ({ ...drafts, [student.id]: selected }));
                        setIdCardPendingIds((pending) => ({ ...pending, [student.id]: true }));
                        setPermissionDateDrafts((drafts) => ({ ...drafts, [student.id]: selected ? idCardUntil || '' : '' }));
                        void (async () => {
                          try {
                            if (!onUpdateActionStatus) throw new Error('ID Card status saving is unavailable.');
                            await onUpdateActionStatus(student.id, selected ? idCardUntil : undefined, undefined, selected ? 'id_card' : 'auto');
                          } catch (error) {
                            setIdCardSelectionDrafts((drafts) => { const next = { ...drafts }; delete next[student.id]; return next; });
                            window.alert(error instanceof Error ? error.message : 'Unable to update ID Card status.');
                          } finally {
                            setIdCardSelectionDrafts((drafts) => { const next = { ...drafts }; delete next[student.id]; return next; });
                            setIdCardPendingIds((pending) => { const next = { ...pending }; delete next[student.id]; return next; });
                            setPermissionDateDrafts((drafts) => { const next = { ...drafts }; delete next[student.id]; return next; });
                          }
                        })();
                      }} className={`inline-flex h-9 min-w-[84px] items-center justify-center rounded border px-2 text-xs font-bold transition-colors duration-150 disabled:cursor-wait disabled:opacity-80 ${idCardSelected ? 'border-emerald-700 bg-emerald-600 text-white' : 'border-emerald-300 bg-white text-emerald-800'}`}>{idCardPendingIds[student.id] ? 'Saving…' : idCardSelected ? 'ID Card ✓' : 'ID Card'}</button>;
                      if (readOnly || !onUpdateActionStatus) return <td className={`${cellPadding} px-2 text-center align-middle text-xs font-semibold`}>{idCardSelected ? 'ID card' : permissionActive ? formatDate(student.permissionExpiresAt || '') : hasDue ? <span className="text-rose-700">Action needed</span> : '—'}</td>;
                      return <td className={`${cellPadding} px-2 text-center align-middle`} onClick={(event) => event.stopPropagation()}>
                        {!hasDue ? <div className="flex justify-center">{idToggle}</div> : withinTolerance || idCardSelected ? <div className="flex flex-col items-center gap-1">{permissionInput}{idToggle}</div> : permissionActive ? <div className="flex justify-center">{permissionInput}</div> : <div className="flex flex-col items-center gap-1"><span className="text-xs font-bold text-rose-700">Action needed</span>{permissionInput}</div>}
                      </td>;
                    })()}
                    {/* 13. Fee Health & Action */}
                    {columns.feeHealth && (
                      <td className={`${cellPadding} px-3 text-center whitespace-nowrap`}>
                        <div className="inline-flex flex-col items-center gap-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold border ${statusMeta.bgClass}`}
                            title={statusMeta.label}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`}></span>
                            {statusMeta.label}
                          </span>

                          {actionTier === 'ID_CARD' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold text-[9px]">
                              <Award className="w-2.5 h-2.5 text-emerald-600" />
                              ID Card
                            </span>
                          )}

                          {actionTier === 'PERMISSION_SLIP' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 font-bold text-[9px]">
                              <CalendarClock className="w-2.5 h-2.5 text-indigo-600" />
                              Till {formatDate(student.permissionExpiresAt || '')}
                            </span>
                          )}

                          {actionTier === 'ACTION_REQUIRED' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-bold text-[9px] bg-rose-100 text-rose-900">
                              <Flame className="w-2.5 h-2.5 text-rose-600" />
                              Action
                            </span>
                          )}
                        </div>
                      </td>
                    )}

                    {/* 14. Actions */}
                    {columns.actions && (
                      <td
                        className={`${cellPadding} px-3`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center gap-1 relative">
                          {!readOnly && student.isActive && <button type="button" disabled={!isDataCurrent} onClick={(e) => { e.stopPropagation(); onOpenCollectModal(student); }} className="mr-1 inline-flex h-9 cursor-pointer items-center rounded-lg bg-emerald-700 px-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-40">Collect</button>}
                          {/* 1. Full Student Ledger Statement */}
                          <button
                            id={`btn-ledger-${student.id}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenLedgerModal(student);
                            }}
                            className="inline-flex h-9 w-9 items-center justify-center rounded bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 transition-colors cursor-pointer"
                            title="Open ledger" aria-label="Open ledger"
                          >
                            <FileSpreadsheet className="h-4 w-4" />
                          </button>
                          {/* 4. Settings (Edit Student Details & Fee Structure) */}
                          {!readOnly && <button
                            id={`btn-settings-${student.id}`}
                            type="button"
                            disabled={!isDataCurrent}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenFeeStructureModal(student);
                            }}
                            className="inline-flex h-9 w-9 items-center justify-center rounded bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            title="Edit student and fees" aria-label="Edit student and fees"
                          >
                            <Settings className="h-4 w-4" />
                          </button>}

                          {/* 5. Print Receipt */}
                          <button
                            id={`btn-receipt-${student.id}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (latestTransaction) {
                                onOpenReceiptModal(latestTransaction);
                              } else {
                                alert('No payment transactions on record yet for this student.');
                              }
                            }}
                            disabled={!latestTransaction}
                            className="inline-flex h-9 w-9 items-center justify-center rounded bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                            title={
                              latestTransaction
                                ? `Last receipt ${latestTransaction.receiptNo}`
                                : 'No payments recorded'
                            }
                          >
                            <Printer className="h-4 w-4" />
                          </button>
                          {/* 4. WhatsApp and SMS Reminders */}
                          {student.phone && (() => {
                            const { message, hasDue } = formatWhatsAppReminderMessage(student, item, schoolProfile, asOfDate, student.permissionExpiresAt, item.actionTier);
                            const phoneNum = normalizePhoneNumber(student.phone);
                            if (!isDataCurrent || !hasDue || !phoneNum) return null;
                            return <><a href={`https://wa.me/${phoneNum}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex h-9 w-9 items-center justify-center rounded bg-emerald-50 text-emerald-700" title="WhatsApp reminder"><MessageCircle className="h-4 w-4" /></a><a href={getSmsHref(student.phone, message) || undefined} onClick={(e) => e.stopPropagation()} className="inline-flex h-9 w-9 items-center justify-center rounded bg-sky-50 text-sky-700" title="SMS reminder"><MessageCircle className="h-4 w-4" /></a></>;
                          })()}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>

          {/* Reconciliation Summary Footer */}
          {filteredSummaries.length > 0 && (
            <tfoot>
          <tr className="bg-slate-100 font-bold text-slate-900 border-t-2 border-slate-300">
                {/* 1. S.NO & Details & Class spanning label */}
                {columns.sno && <td className="py-1.5 px-2 text-center text-slate-400 font-mono text-xs font-semibold">Σ</td>}
                {columns.student && (
                  <td className="py-1.5 px-2 text-sm font-bold">
                    {filteredSummaries.length} students
                  </td>
                )}
                {columns.className && <td className="py-1.5 px-2"></td>}

                {/* 4. Actual School Fees Total */}
                {columns.actualSchoolFee && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs text-slate-600">
                    {hasStandardFeeBaseline ? formatCurrency(tableTotals.actualSchoolFee, currencySymbol) : 'Not supplied'}
                  </td>
                )}

                {/* 5. Discount Total */}
                {columns.discount && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs text-emerald-700">
                    {hasStandardFeeBaseline ? formatCurrency(tableTotals.discount, currencySymbol) : 'Not supplied'}
                  </td>
                )}

                {/* 6. Committed School Fees Total */}
                {columns.committedSchoolFee && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs font-bold">
                    {formatCurrency(tableTotals.committedSchoolFee, currencySymbol)}
                  </td>
                )}

                {/* 7. Old Fees Total */}
                {columns.oldFee && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs text-rose-700">
                    {formatCurrency(tableTotals.oldFee, currencySymbol)}
                  </td>
                )}

                {/* 8. Transport Fees Total */}
                {columns.transportFee && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs text-amber-700">
                    {formatCurrency(tableTotals.transportFee, currencySymbol)}
                  </td>
                )}

                {/* 9. Net Payable Total */}
                {columns.netPayable && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs font-bold  text-slate-900">
                    {formatCurrency(tableTotals.netPayable, currencySymbol)}
                  </td>
                )}

                {/* 10. Total Paid Total */}
                {columns.totalPaid && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs text-emerald-700 font-bold">
                    {formatCurrency(tableTotals.totalPaid, currencySymbol)}
                  </td>
                )}

                {columns.lastPaid && <td className="py-1.5 px-2"></td>}

                {/* 11. Total Due Total */}
                {columns.totalDue && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs font-bold text-slate-800">
                    {formatCurrency(tableTotals.totalDue, currencySymbol)}
                  </td>
                )}

                {/* Payable till date Total */}
                {columns.payableTillDate && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs font-bold text-slate-600 ">
                    {formatCurrency(tableTotals.payableTillDate, currencySymbol)}
                  </td>
                )}

                {/* 12. Due till date Total */}
                {columns.dueTillDate && (
                  <td className="py-1.5 px-2 text-right font-mono text-xs font-bold text-rose-700 ">
                    {formatCurrency(tableTotals.dueTillDate, currencySymbol)}
                  </td>
                )}
                {columns.permissionDate && <td className="" />}

                {/* 13. Fee Health */}
                {columns.feeHealth && <td className="py-1.5 px-2"></td>}

                {/* 14. Actions */}
                {columns.actions && <td className="py-1.5 px-2"></td>}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

    </div>
  );
};
