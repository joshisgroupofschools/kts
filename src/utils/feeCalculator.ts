import {
  Installment,
  PaymentAllocation,
  PaymentTransaction,
  Student,
  StudentFeeStructure,
  StudentFinancialSummary,
  ToleranceConfig,
} from '../types';
import { computeStudentStatus, hasOverdueBeyondToleranceMonth } from './statusResolver';
import { getKolkataToday } from './dateUtils';
import { compareOfficialInstallmentOrder, getInstallmentDisplayName, normalizeFeeHead } from './installmentFormatter';

/**
 * Splits an amount evenly across N installments, with any remainder placed on earlier installments.
 * e.g. 25000 in 3 parts -> 8334, 8333, 8333
 * Head Defaults:
 * - School Tuition: 7 Installments (July 10 to January 10) -> startMonthIndex = 6 (July)
 * - Transport / Bus: 10 Installments (June 10 to March 10) -> startMonthIndex = 5 (June)
 * - Old Due Carryover: 3 Installments (February 10 to April 10) -> startMonthIndex = 1 (Feb)
 */
export function generateInstallments(
  feeStructureId: string,
  studentId: string,
  headName: string,
  totalAmount: number,
  installmentsCount?: number,
  startMonthIndex?: number,
  dueDayOfMonth: number = 10,
  academicYearStartYear: number = Number(getKolkataToday().slice(0, 4)) - (Number(getKolkataToday().slice(5, 7)) < 6 ? 1 : 0),
  explicitMonthIndexes?: number[]
): Installment[] {
  const head = normalizeFeeHead(headName);
  
  // Intelligent head-based defaults
  let finalCount = installmentsCount;
  let finalStartMonth = startMonthIndex;

  const selectedMonths = explicitMonthIndexes?.filter((month) => month >= 0 && month <= 14);

  if (head === 'Transport') {
    finalCount = selectedMonths?.length || installmentsCount || 10;
    finalStartMonth = 5; // June
  } else if (head === 'Old Fees') {
    finalCount = 3;
    finalStartMonth = 13; // February in the following calendar year
  } else if (head === 'Books') {
    finalCount = 1;
    finalStartMonth = 5;
  } else if (head.toLowerCase() === 'annual day fees') {
    finalCount = 1;
    finalStartMonth = 11; // December, after November and before December school fees.
  } else if (head === 'School Fees') {
    finalCount = selectedMonths?.length || 7;
    finalStartMonth = selectedMonths?.[0] ?? startMonthIndex ?? 6;
  } else {
    // School Tuition / Default
    finalCount = finalCount || 7;
    if (finalStartMonth === undefined) finalStartMonth = 6; // July
  }

  if (finalCount <= 0 || totalAmount <= 0) return [];

  const wholeAmount = Math.floor(totalAmount);
  const paise = Math.round((totalAmount - wholeAmount) * 100) / 100;
  const baseAmount = Math.floor(wholeAmount / finalCount);
  const remainder = wholeAmount % finalCount;

  const installments: Installment[] = [];

  for (let i = 0; i < finalCount; i++) {
    // Distribute remainder 1 by 1 into earlier installments
    const amount = baseAmount + (i < remainder ? 1 : 0) + (i === 0 ? paise : 0);

    // Calculate due date (monthly progression)
    const rawMonthIndex = (head === 'Transport' || head === 'School Fees') && selectedMonths?.length
      ? selectedMonths[i]
      : finalStartMonth + i;
    const month = rawMonthIndex % 12;
    const yearOffset = Math.floor(rawMonthIndex / 12);
    const year = academicYearStartYear + yearOffset;

    // Format YYYY-MM-DD
    const monthStr = String(month + 1).padStart(2, '0');
    const installmentDueDay = head.toLowerCase() === 'annual day fees' ? 9 : dueDayOfMonth;
    const dayStr = String(installmentDueDay).padStart(2, '0');
    const dueDate = `${year}-${monthStr}-${dayStr}`;

    installments.push({
      id: `inst_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
      feeStructureId,
      studentId,
      headName,
      installmentName: getInstallmentDisplayName(headName, i + 1, finalCount, dueDate),
      installmentNumber: i + 1,
      totalInstallments: finalCount,
      amount,
      dueDate,
      paidAmount: 0,
      balanceAmount: amount,
      status: 'unpaid',
    });
  }

  return installments;
}

/**
 * Computes FIFO Knock-off Allocation across all unpaid/partial installments.
 * Sorting Rules follow the official school collection structure:
 * Books, Transport June, School July, Transport July, ... Transport March, Old Fees Feb/Mar/Apr.
 */
export function calculateFifoAllocations(
  installments: Installment[],
  paymentAmount: number
): PaymentAllocation[] {
  if (paymentAmount <= 0) return [];

  // Filter only unpaid or partial installments
  const pending = installments
    .filter((inst) => inst.balanceAmount > 0)
    .map((inst) => ({ ...inst }))
    .sort((a, b) => compareOfficialInstallmentOrder(a, b) || b.balanceAmount - a.balanceAmount);

  let remainingToAllocate = paymentAmount;
  const allocations: PaymentAllocation[] = [];

  for (const inst of pending) {
    if (remainingToAllocate <= 0) break;

    const allocAmount = Math.min(inst.balanceAmount, remainingToAllocate);
    if (allocAmount > 0) {
      allocations.push({
        installmentId: inst.id,
        headName: inst.headName,
        installmentNumber: inst.installmentNumber,
        totalInstallments: inst.totalInstallments,
        dueDate: inst.dueDate,
        allocatedAmount: allocAmount,
      });
      remainingToAllocate -= allocAmount;
    }
  }

  return allocations;
}

/**
 * Applies a list of allocations to the student's installments list.
 */
export function applyAllocationsToInstallments(
  installments: Installment[],
  allocations: PaymentAllocation[]
): Installment[] {
  const allocMap = new Map<string, number>();
  allocations.forEach((a) => {
    allocMap.set(a.installmentId, (allocMap.get(a.installmentId) || 0) + a.allocatedAmount);
  });

  return installments.map((inst) => {
    const additionalPaid = allocMap.get(inst.id) || 0;
    if (additionalPaid <= 0) return inst;

    const newPaid = inst.paidAmount + additionalPaid;
    const newBalance = Math.max(0, inst.amount - newPaid);
    const status: Installment['status'] =
      newBalance === 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';

    return {
      ...inst,
      paidAmount: newPaid,
      balanceAmount: newBalance,
      status,
    };
  });
}

/**
 * Reverses a payment's allocations from installments (when voiding/cancelling a receipt).
 */
export function reverseAllocationsFromInstallments(
  installments: Installment[],
  allocations: PaymentAllocation[]
): Installment[] {
  const allocMap = new Map<string, number>();
  allocations.forEach((a) => {
    allocMap.set(a.installmentId, (allocMap.get(a.installmentId) || 0) + a.allocatedAmount);
  });

  return installments.map((inst) => {
    const deductPaid = allocMap.get(inst.id) || 0;
    if (deductPaid <= 0) return inst;

    const newPaid = Math.max(0, inst.paidAmount - deductPaid);
    const newBalance = Math.min(inst.amount, inst.amount - newPaid);
    const status: Installment['status'] =
      newBalance === 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';

    return {
      ...inst,
      paidAmount: newPaid,
      balanceAmount: newBalance,
      status,
    };
  });
}

/**
 * Computes Total Due Till Date vs Overall Due
 */
export function computeStudentFinancials(
  studentId: string,
  isActive: boolean,
  structures: StudentFeeStructure[],
  installments: Installment[],
  transactions: PaymentTransaction[],
  asOfDate: string = getKolkataToday()
) {
  const studentStructures = structures.filter((s) => s.studentId === studentId);
  const studentInstallments = installments.filter((i) => i.studentId === studentId);
  const studentTransactions = transactions.filter(
    (t) => t.studentId === studentId && !t.isCancelled
  );

  // Total Paid from active transactions
  const totalPaid = studentTransactions.reduce((sum, t) => sum + t.amount, 0);

  // If student is uncommitted (no fee structures defined)
  if (studentStructures.length === 0) {
    return {
      actualFees: 0,
      committedFees: 0,
      concession: 0,
      otherFees: 0,
      totalPayable: 0,
      totalPaid: totalPaid,
      totalDue: -totalPaid,
      dueTillDate: 0,
      expectedTillDate: 0,
      nextDueDate: null,
      hasUncommittedFee: true,
    };
  }

  // School Fee (Non-spot / main head)
  const schoolFeeStructures = studentStructures.filter(
    (s) => !s.isSpotFee && (s.headName.toLowerCase().includes('school') || s.headName.toLowerCase().includes('tuition') || s.headName.toLowerCase().includes('academic'))
  );
  
  // Other recurring fees (Transport, Old Due) - strictly excluding spot purchases like Books & Uniform/Dress
  const otherFeeStructures = studentStructures.filter(
    (s) => !s.isSpotFee && !s.headName.toLowerCase().includes('school') && !s.headName.toLowerCase().includes('tuition') && !s.headName.toLowerCase().includes('academic') && !s.headName.toLowerCase().includes('book') && !s.headName.toLowerCase().includes('dress') && !s.headName.toLowerCase().includes('uniform')
  );

  const actualFees = schoolFeeStructures.reduce((sum, s) => sum + s.actualFee, 0);
  const committedFees = schoolFeeStructures.reduce((sum, s) => sum + s.committedFee, 0);
  const concession = schoolFeeStructures.reduce((sum, s) => sum + s.concession, 0);
  const otherFees = otherFeeStructures.reduce((sum, s) => sum + s.committedFee, 0);

  const totalPayable = studentStructures.reduce((sum, s) => sum + s.committedFee, 0);
  const regularPaid = totalPaid;

  // If student is inactive: whatever paid shows, unpaid future dues disappear
  // Some old receipts do not say which months they paid, and a few of them are
  // recorded twice (once inside an opening receipt). For those students the
  // instalments say what is left; taking the receipts away would go too low.
  const monthsNotNamed = studentTransactions.some((t) => (t.allocations || []).reduce((sum, item) => sum + Number(item.allocatedAmount || 0), 0) < Number(t.amount || 0) - 0.01);
  let totalDue = monthsNotNamed && studentInstallments.length
    ? studentInstallments.reduce((sum, inst) => sum + Number(inst.balanceAmount || 0), 0)
    : totalPayable - regularPaid;
  if (!isActive) {
    totalDue = 0;
  }

  // Calculate Expected Till Date (from regular scheduled installments)
  const regularInstallments = studentInstallments.filter((inst) => {
    const h = (inst.headName || '').toLowerCase();
    return !h.includes('book') && !h.includes('dress') && !h.includes('uniform') && !h.includes('stationery') && !h.includes('kit');
  });

  const expectedTillDate = regularInstallments
    .filter((inst) => inst.dueDate <= asOfDate)
    .reduce((sum, inst) => sum + inst.amount, 0);

  // Calculate Due Till Date (sum of unpaid balance for regular installments due on or before today)
  let dueTillDate = regularInstallments
    .filter((inst) => inst.dueDate <= asOfDate)
    .reduce((sum, inst) => sum + inst.balanceAmount, 0);

  if (!isActive) {
    dueTillDate = 0;
  }

  // Find next upcoming due date and how much is due on that date
  const unpaidRegularInstallments = regularInstallments.filter((inst) => inst.balanceAmount > 0);
  let nextDueDate: string | null = null;
  let nextInstallmentBalance = 0;

  if (unpaidRegularInstallments.length > 0) {
    let nextInst: Installment | undefined;
    const upcoming = unpaidRegularInstallments
      .filter((inst) => inst.dueDate >= asOfDate)
      .sort(compareOfficialInstallmentOrder);

    if (upcoming.length > 0) {
      nextInst = upcoming[0];
    } else {
      const overdue = [...unpaidRegularInstallments].sort(compareOfficialInstallmentOrder);
      nextInst = overdue[0];
    }

    if (nextInst) {
      nextDueDate = nextInst.dueDate;
      const targetDueDate = nextInst.dueDate;
      nextInstallmentBalance = unpaidRegularInstallments
        .filter((inst) => inst.dueDate <= targetDueDate)
        .reduce((sum, inst) => sum + inst.balanceAmount, 0);
    }
  } else if (studentInstallments.some((inst) => inst.balanceAmount > 0)) {
    const otherUnpaid = studentInstallments.filter((inst) => inst.balanceAmount > 0);
    let nextInst: Installment | undefined;
    const upcoming = otherUnpaid
      .filter((inst) => inst.dueDate >= asOfDate)
      .sort(compareOfficialInstallmentOrder);

    if (upcoming.length > 0) {
      nextInst = upcoming[0];
    } else {
      const overdue = [...otherUnpaid].sort(compareOfficialInstallmentOrder);
      nextInst = overdue[0];
    }

    if (nextInst) {
      nextDueDate = nextInst.dueDate;
      const targetDueDate = nextInst.dueDate;
      nextInstallmentBalance = otherUnpaid
        .filter((inst) => inst.dueDate <= targetDueDate)
        .reduce((sum, inst) => sum + inst.balanceAmount, 0);
    }
  }

  // If student has an outstanding total due > 0 but nextInstallmentBalance is still 0,
  // ensure the next payment requirement reflects the pending balance
  if (totalDue > 0 && nextInstallmentBalance === 0) {
    nextInstallmentBalance = totalDue;
    if (!nextDueDate) {
      nextDueDate = asOfDate;
    }
  }

  return {
    actualFees,
    committedFees,
    concession,
    otherFees,
    totalPayable,
    totalPaid: regularPaid,
    totalDue,
    dueTillDate,
    expectedTillDate,
    nextDueDate,
    nextInstallmentBalance,
    hasUncommittedFee: false,
  };
}

export function computeStudentFinancialSummary(
  student: Student,
  structures: StudentFeeStructure[],
  installments: Installment[],
  transactions: PaymentTransaction[],
  tolerance: ToleranceConfig,
  asOfDate: string = getKolkataToday()
): StudentFinancialSummary {
  const fin = computeStudentFinancials(
    student.id,
    student.isActive,
    structures,
    installments,
    transactions,
    asOfDate
  );
  const studentInstallments = installments.filter((i) => i.studentId === student.id);
  const studentStructures = structures.filter((s) => s.studentId === student.id);
  const studentTransactions = transactions.filter((t) => t.studentId === student.id);

  const statusResult = computeStudentStatus(
    student,
    {
      dueTillDate: fin.dueTillDate,
      expectedTillDate: fin.expectedTillDate,
      totalPaid: fin.totalPaid,
      hasUncommittedFee: fin.hasUncommittedFee,
      hasOverdueBeyondToleranceMonth: hasOverdueBeyondToleranceMonth(studentInstallments, tolerance, asOfDate),
    },
    tolerance,
    asOfDate
  );

  return {
    student,
    actualFees: fin.actualFees,
    committedFees: fin.committedFees,
    concession: fin.concession,
    otherFees: fin.otherFees,
    totalPayable: fin.totalPayable,
    totalPaid: fin.totalPaid,
    totalDue: fin.totalDue,
    dueTillDate: fin.dueTillDate,
    expectedTillDate: fin.expectedTillDate,
    statusCategory: statusResult.statusCategory,
    actionTier: statusResult.actionTier,
    nextDueDate: fin.nextDueDate,
    nextInstallmentBalance: fin.nextInstallmentBalance,
    daysRemainingOnPermission: statusResult.daysRemainingOnPermission,
    isPermissionExpired: statusResult.isPermissionExpired,
    hasUncommittedFee: fin.hasUncommittedFee,
    installments: studentInstallments,
    structures: studentStructures,
    transactions: studentTransactions,
  };
}

