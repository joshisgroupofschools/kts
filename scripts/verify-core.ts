import assert from 'node:assert/strict';
import { countWorkingDaysExcludingSundays, getCollectionDeadlineTenth, getKolkataToday, parseDateOnly } from '../src/utils/dateUtils';
assert.equal(getKolkataToday(new Date('2026-12-15T19:00:00.000Z')), '2026-12-16');
assert.equal(getKolkataToday(new Date('2026-12-16T19:00:00.000Z')), '2026-12-17');
assert.deepEqual(parseDateOnly('2024-02-29'), { year: 2024, month: 2, day: 29 });
assert.equal(parseDateOnly('2026-02-29'), null);
assert.equal(parseDateOnly('2026-02-31'), null);
import { compareOfficialInstallmentOrder, formatWhatsAppReminderMessage, getSmsHref, normalizePhoneNumber, getInstallmentDisplayName } from '../src/utils/installmentFormatter';
import { calculateFifoAllocations, computeStudentFinancials, generateInstallments } from '../src/utils/feeCalculator';
import { normalizeInstallments, normalizeTransactions } from '../src/utils/normalizeCloudData';
import { computeSystemAnalytics, MONTH_WISE_OUTSTANDING_ORDER } from '../src/utils/analyticsEngine';
import { buildCashAccountEntries, buildDailyCashBalances, summarizeCashDays } from '../src/utils/cashAccounting';
import { lookupStandardClassFee } from '../src/data/trialSpreadsheetData';
import { computeStudentStatus, hasOverdueBeyondToleranceMonth } from '../src/utils/statusResolver';
import { assertCurrentSchoolData } from '../src/utils/writeFreshness';
import { getVerifiedCachedRevision, parseBackendRevision } from '../src/utils/syncRevision';

assert.equal(getKolkataToday(new Date('2026-09-25T20:00:00Z')), '2026-09-26');
assert.equal(getCollectionDeadlineTenth('2026-10-01'), '2026-10-10');
assert.equal(getCollectionDeadlineTenth('2026-10-10'), '2026-10-10');
assert.equal(getCollectionDeadlineTenth('2026-10-11'), '2026-11-10');
assert.equal(
  countWorkingDaysExcludingSundays(new Date('2026-10-01T00:00:00Z'), new Date('2026-10-10T00:00:00Z')),
  9,
);
assert.equal(normalizePhoneNumber('98765 43210'), '919876543210');
assert.equal(normalizePhoneNumber('12345'), '');
assert(getSmsHref('98765 43210', '*Hello*')?.includes('Hello'));
assert(!getSmsHref('98765 43210', '*Hello*')?.includes('%2A'));

const result = formatWhatsAppReminderMessage(
  { name: 'SAMPLE STUDENT', className: 'Class 6' },
  {
    totalDue: 18589,
    installments: [
      { headName: 'School Tuition Fee', installmentNumber: 1, totalInstallments: 7, dueDate: '2026-07-10', balanceAmount: 3974, status: 'partial' },
      { headName: 'Transport / Bus Fee', installmentNumber: 2, totalInstallments: 10, dueDate: '2026-07-10', balanceAmount: 1900, status: 'unpaid' },
      { headName: 'Old Arrears', installmentNumber: 1, totalInstallments: 7, dueDate: '2026-09-10', balanceAmount: 2716, status: 'unpaid' },
      { headName: 'School Tuition Fee', installmentNumber: 4, totalInstallments: 7, dueDate: '2026-10-10', balanceAmount: 9999, status: 'unpaid' },
    ],
  },
  { schoolName: 'Kakatiya School Boduppal' },
  '2026-09-25',
);

assert.equal(result.totalSum, 8590);
assert.equal(result.totalBalance, 18589);
assert(result.message.includes('₹8,590 has been pending since July'));
assert(result.message.includes('Total pending balance: ₹18,589.'));
assert(!result.message.includes('₹9,999'));
assert(result.message.includes('Kakatiya School, Boduppal'));
assert(!result.message.includes('INSTALMENT'));
const validPermissionReminder = formatWhatsAppReminderMessage(
  { name: 'Permission Student', className: 'Class 6' },
  { totalDue: 100, installments: [{ headName: 'School Fees', installmentNumber: 1, totalInstallments: 7, dueDate: '2026-07-10', balanceAmount: 100, status: 'unpaid' }] },
  { schoolName: 'Kakatiya School Boduppal' },
  '2026-09-25',
  '2026-12-10',
  'ACTION_REQUIRED',
);
assert(validPermissionReminder.message.includes('On your request, you can clear the amount by 10/12/2026.'));
const expiredPermissionReminder = formatWhatsAppReminderMessage(
  { name: 'Expired Permission Student', className: 'Class 6' },
  { totalDue: 100, installments: [{ headName: 'School Fees', installmentNumber: 1, totalInstallments: 7, dueDate: '2026-07-10', balanceAmount: 100, status: 'unpaid' }] },
  { schoolName: 'Kakatiya School Boduppal' },
  '2026-12-11',
  '2026-12-10',
);
assert(expiredPermissionReminder.message.includes('You requested to pay by 10/12/2026, and that date has passed. Kindly clear the pending amount as soon as possible.'));
const noPermissionReminder = formatWhatsAppReminderMessage(
  { name: 'No Permission Student', className: 'Class 6' },
  { totalDue: 100, installments: [{ headName: 'School Fees', installmentNumber: 1, totalInstallments: 7, dueDate: '2026-07-10', balanceAmount: 100, status: 'unpaid' }] },
  { schoolName: 'Kakatiya School Boduppal' },
  '2026-12-11',
);
assert(!noPermissionReminder.message.includes('requested to pay'));
assert(!noPermissionReminder.message.includes('Please contact the school office'));
const idCardStudent = { isActive: true, permissionExpiresAt: '2026-11-29', manualCategoryOverride: 'id_card' } as any;
const idCardFinancials = { dueTillDate: 1000, expectedTillDate: 1000, totalPaid: 100, hasUncommittedFee: false };
assert.equal(computeStudentStatus(idCardStudent, idCardFinancials, { mode: 'fixed_amount', value: 500 }, '2026-11-29').actionTier, 'ID_CARD');
assert.equal(computeStudentStatus(idCardStudent, idCardFinancials, { mode: 'fixed_amount', value: 500 }, '2026-11-30').actionTier, 'ACTION_REQUIRED');
const novemberStartTolerance = { mode: 'month_until' as const, value: 11 };
assert.equal(hasOverdueBeyondToleranceMonth([{ dueDate: '2026-10-10', balanceAmount: 100 } as any], novemberStartTolerance, '2026-11-28'), true);
assert.equal(hasOverdueBeyondToleranceMonth([{ dueDate: '2026-11-10', balanceAmount: 100 } as any], novemberStartTolerance, '2026-11-28'), false);
assert.equal(getInstallmentDisplayName('Books', 1), 'BOOKS DUE');
assert.equal(getInstallmentDisplayName('Annual Day Fees', 1, 1, '2026-12-09'), 'ANNUAL DAY FEES – DECEMBER INSTALMENT 1/1');
if (hasOverdueBeyondToleranceMonth([{ balanceAmount: 100, dueDate: '2027-04-10' } as any], novemberStartTolerance, '2027-04-12')) throw new Error('April dues must be inside a tolerance that starts in November.');
const withPaise = generateInstallments('paise', 'student', 'School Tuition', 1000.5, 7, undefined, 10, 2026);
if (Math.abs(withPaise.reduce((sum, item) => sum + item.amount, 0) - 1000.5) > 0.001) throw new Error('Monthly parts must add up to the agreed fee.');
const annualDayInstallment = generateInstallments('annual-fee', 'student', 'Annual Day Fees', 1500, 1, undefined, 10, 2026)[0];
assert.equal(annualDayInstallment.amount, 1500);
assert.equal(annualDayInstallment.dueDate, '2026-12-09');
const gayatriJuneToFebruary = generateInstallments('sg-school-fee', 'sg-student', 'School Fees', 9000, 9, 5, 10, 2026, [5, 6, 7, 8, 9, 10, 11, 12, 13]);
assert.deepEqual(gayatriJuneToFebruary.map((row) => row.dueDate), ['2026-06-10', '2026-07-10', '2026-08-10', '2026-09-10', '2026-10-10', '2026-11-10', '2026-12-10', '2027-01-10', '2027-02-10']);
const kakatiyaDefaultTuition = generateInstallments('kts-tuition-fee', 'kts-student', 'School Tuition', 7000, 7, undefined, 10, 2026);
assert.deepEqual(kakatiyaDefaultTuition.map((row) => row.dueDate), ['2026-07-10', '2026-08-10', '2026-09-10', '2026-10-10', '2026-11-10', '2026-12-10', '2027-01-10']);
const novemberAnnualDecemberOrder = [
  { id: 'nov-school', headName: 'School Fees', installmentNumber: 5, totalInstallments: 7, dueDate: '2026-11-10', amount: 1000, balanceAmount: 1000 },
  { id: 'nov-transport', headName: 'Transport', installmentNumber: 6, totalInstallments: 10, dueDate: '2026-11-10', amount: 600, balanceAmount: 600 },
  { id: 'annual-day', headName: 'Annual Day Fees', installmentNumber: 1, totalInstallments: 1, dueDate: '2026-12-09', amount: 1500, balanceAmount: 1500 },
  { id: 'dec-school', headName: 'School Fees', installmentNumber: 6, totalInstallments: 7, dueDate: '2026-12-10', amount: 2000, balanceAmount: 2000 },
  { id: 'jan-school', headName: 'School Fees', installmentNumber: 7, totalInstallments: 7, dueDate: '2027-01-10', amount: 2000, balanceAmount: 2000 },
];
const novemberAnnualDecemberAllocation = calculateFifoAllocations(novemberAnnualDecemberOrder as any, 3100);
assert.deepEqual(
  novemberAnnualDecemberAllocation.map((allocation) => [allocation.installmentId, allocation.allocatedAmount]),
  [['nov-school', 1000], ['nov-transport', 600], ['annual-day', 1500]],
  'Payments must cover November dues, then Annual Day Fees, before the December school installment.',
);
assert.equal(getInstallmentDisplayName('Transport', 2, undefined, '2026-07-10'), 'TRANSPORT – JULY INSTALMENT 2/10');
assert.equal(getInstallmentDisplayName('Old Fees', 3, 3, '2027-04-10'), 'OLD FEES – APRIL INSTALMENT 3/3');
const allocationOrder = [
  { id: 'old', headName: 'Old Fees', dueDate: '2027-02-10', installmentNumber: 1, totalInstallments: 3, balanceAmount: 100 },
  { id: 'transport', headName: 'Transport', dueDate: '2027-03-10', installmentNumber: 10, totalInstallments: 10, balanceAmount: 100 },
  { id: 'books', headName: 'Books', dueDate: '2026-06-10', installmentNumber: 1, totalInstallments: 1, balanceAmount: 100 },
];
const allocated = calculateFifoAllocations(allocationOrder as any, 250);
assert.deepEqual(allocated.map(a => [a.installmentId, a.allocatedAmount]), [['books', 100], ['transport', 100], ['old', 50]]);
assert.equal(allocated[1].totalInstallments, 10);
const officialSchedule = [
  ...generateInstallments('books', 'student', 'Books', 21000, undefined, undefined, 10, 2026),
  ...generateInstallments('transport', 'student', 'Transport', 21000, undefined, undefined, 10, 2026),
  ...generateInstallments('school', 'student', 'School Fees', 21000, undefined, undefined, 10, 2026),
  ...generateInstallments('old', 'student', 'Old Fees', 21000, undefined, undefined, 10, 2026),
];
assert.equal(officialSchedule.length, 21);
assert.deepEqual(officialSchedule.filter(i => i.headName === 'Old Fees').map(i => i.dueDate),
  ['2027-02-10', '2027-03-10', '2027-04-10']);
assert.equal(officialSchedule.reduce((sum, i) => sum + i.amount, 0), 84000);
assert.deepEqual(
  [...officialSchedule].sort(compareOfficialInstallmentOrder).map(i => getInstallmentDisplayName(i.headName, i.installmentNumber, i.totalInstallments, i.dueDate)),
  [
    'BOOKS DUE',
    'TRANSPORT – JUNE INSTALMENT 1/10',
    'SCHOOL FEES – JULY INSTALMENT 1/7',
    'TRANSPORT – JULY INSTALMENT 2/10',
    'SCHOOL FEES – AUGUST INSTALMENT 2/7',
    'TRANSPORT – AUGUST INSTALMENT 3/10',
    'SCHOOL FEES – SEPTEMBER INSTALMENT 3/7',
    'TRANSPORT – SEPTEMBER INSTALMENT 4/10',
    'SCHOOL FEES – OCTOBER INSTALMENT 4/7',
    'TRANSPORT – OCTOBER INSTALMENT 5/10',
    'SCHOOL FEES – NOVEMBER INSTALMENT 5/7',
    'TRANSPORT – NOVEMBER INSTALMENT 6/10',
    'SCHOOL FEES – DECEMBER INSTALMENT 6/7',
    'TRANSPORT – DECEMBER INSTALMENT 7/10',
    'SCHOOL FEES – JANUARY INSTALMENT 7/7',
    'TRANSPORT – JANUARY INSTALMENT 8/10',
    'TRANSPORT – FEBRUARY INSTALMENT 9/10',
    'TRANSPORT – MARCH INSTALMENT 10/10',
    'OLD FEES – FEBRUARY INSTALMENT 1/3',
    'OLD FEES – MARCH INSTALMENT 2/3',
    'OLD FEES – APRIL INSTALMENT 3/3',
  ],
);
const restored = normalizeTransactions([{ allocations: [{ installmentId: 'transport', installmentNumber: 1, allocatedAmount: 100 }] }], allocationOrder as any);
assert.equal(restored[0].allocations[0].installmentNumber, 10);
assert.equal(restored[0].allocations[0].dueDate, '2027-03-10');

const normalizedTransaction = normalizeTransactions([{
  id: 'txn-1', receiptNo: 1122, studentId: 'student-1', studentName: 'Test',
  studentRollNo: 7, studentClass: 'Class 1', date: '2026-08-22T04:30:00.000Z',
  amount: 500, paymentMode: 'Cash', allocations: [], isCancelled: false,
}])[0];
assert.equal(normalizedTransaction.receiptNo, '1122');
assert.equal(normalizedTransaction.studentRollNo, '7');
assert.equal(normalizedTransaction.date, '2026-08-22 10:00');

const normalizedInstallment = normalizeInstallments([{
  id: 'inst-1', feeStructureId: 'fee-1', studentId: 'student-1', headName: 'School Tuition Fee',
  installmentNumber: 1, totalInstallments: 1, amount: 500, dueDate: '2026-07-09T18:30:00.000Z',
  paidAmount: 0, balanceAmount: 500, status: 'unpaid',
}])[0];
assert.equal(normalizedInstallment.dueDate, '2026-07-10');

assert.deepEqual(
  MONTH_WISE_OUTSTANDING_ORDER.map((row) => row.key),
  [
    'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER',
    'NOVEMBER', 'DECEMBER', 'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL',
  ]
);
assert.equal(MONTH_WISE_OUTSTANDING_ORDER[0].rowLabel, 'JUNE');
assert.equal(MONTH_WISE_OUTSTANDING_ORDER[9].rowLabel, 'MARCH');

assert.equal(lookupStandardClassFee('Class 1'), 34800);

const inactiveStudentAnalytics = computeSystemAnalytics(
  [{ id: 'inactive-student', name: 'Example Student', rollNo: '1', className: 'Class 1', classId: 'c1', section: 'A', isActive: false, admissionDate: '2026-06-01', createdAt: '', updatedAt: '' } as any],
  [],
  [],
  [{ id: 'inactive-txn', receiptNo: 'TEST-1', studentId: 'inactive-student', studentName: 'Example Student', studentRollNo: '1', studentClass: 'Class 1', date: '2026-09-30', amount: 1200, paymentMode: 'Cash', isCancelled: false } as any],
  { mode: 'fixed_amount', value: 0 },
  '2026-09-30',
);
assert.equal(inactiveStudentAnalytics.totalCollectedTillDate, 1200, 'Non-cancelled receipts remain in totals after a student is inactive');

const oldFeeAnalytics = computeSystemAnalytics(
  [{ id: 'old-student', name: 'Old Student', rollNo: '1', className: 'Class 1', classId: 'c1', section: 'A', isActive: true, admissionDate: '2026-06-01', createdAt: '', updatedAt: '' } as any],
  [{ id: 'old-structure', studentId: 'old-student', headName: 'Old Due Carryover', actualFee: 300, committedFee: 300, concession: 0, installmentsCount: 3, isSpotFee: false } as any],
  [
    { id: 'old-1', feeStructureId: 'old-structure', studentId: 'old-student', headName: 'Old Due Carryover', installmentNumber: 1, totalInstallments: 3, amount: 100, dueDate: '2027-02-10', paidAmount: 25, balanceAmount: 75, status: 'partial' },
    { id: 'old-2', feeStructureId: 'old-structure', studentId: 'old-student', headName: 'Old Due Carryover', installmentNumber: 2, totalInstallments: 3, amount: 100, dueDate: '2027-03-10', paidAmount: 0, balanceAmount: 100, status: 'unpaid' },
    { id: 'old-3', feeStructureId: 'old-structure', studentId: 'old-student', headName: 'Old Due Carryover', installmentNumber: 3, totalInstallments: 3, amount: 100, dueDate: '2027-04-10', paidAmount: 0, balanceAmount: 100, status: 'unpaid' },
  ] as any,
  [{ id: 'old-txn', receiptNo: '1', studentId: 'old-student', studentName: 'Old Student', studentRollNo: '1', studentClass: 'Class 1', date: '2026-09-30 10:00', amount: 25, paymentMode: 'Cash', allocations: [{ installmentId: 'old-1', headName: 'Old Due Carryover', installmentNumber: 1, totalInstallments: 3, dueDate: '2027-02-10', allocatedAmount: 25 }], isCancelled: false }],
  { mode: 'fixed_amount', value: 0 },
  '2026-09-30',
);
const oldFeeHead = oldFeeAnalytics.headWiseBifurcation.find((head) => head.headName === 'Old Due Carryover');
assert.equal(oldFeeHead?.totalCommitted, 300);
assert.equal(oldFeeHead?.totalCollected, 25);
assert.equal(oldFeeHead?.totalBalanceDue, 275);
assert.equal((oldFeeHead?.totalCollected || 0) + (oldFeeHead?.totalBalanceDue || 0), oldFeeHead?.totalCommitted);

const octoberRunRate = computeSystemAnalytics(
  [{ id: 'runrate-student', name: 'Run Rate Student', rollNo: '1', className: 'Class 1', classId: 'c1', section: 'A', isActive: true, admissionDate: '2026-06-01', createdAt: '', updatedAt: '' } as any],
  [],
  [{ id: 'runrate-inst', feeStructureId: 'runrate-structure', studentId: 'runrate-student', headName: 'School Fees', installmentNumber: 1, totalInstallments: 7, amount: 9000, dueDate: '2026-09-10', paidAmount: 0, balanceAmount: 9000, status: 'unpaid' } as any],
  [],
  { mode: 'fixed_amount', value: 0 },
  '2026-10-01',
);
assert.equal(octoberRunRate.dailyTargetRunRate.nextDueDate, '2026-10-10');
assert.equal(octoberRunRate.dailyTargetRunRate.collectionDeadline, '2026-10-10');
assert.equal(octoberRunRate.dailyTargetRunRate.daysRemainingInCycle, 9);

console.log('Core date, cloud normalization, collection reporting, month-wise order, and WhatsApp verification passed.');
assertCurrentSchoolData(true);
let staleWriteBlocked = false;
try { assertCurrentSchoolData(false); } catch (error) { staleWriteBlocked = error instanceof Error && error.message.includes('latest school data'); }
if (!staleWriteBlocked) throw new Error('A staff write was not blocked while school data was stale.');
console.log('Cached roster remains viewable while stale-data writes are rejected.');
assert.equal(getVerifiedCachedRevision('2871', true, '2026-12-22T09:30:00.000Z'), 2871);
assert.equal(getVerifiedCachedRevision('2871', false, '2026-12-22T09:30:00.000Z'), undefined);
assert.equal(getVerifiedCachedRevision('2871', true, undefined), undefined);
assert.equal(getVerifiedCachedRevision('not-a-revision', true, '2026-12-22T09:30:00.000Z'), undefined);
assert.equal(parseBackendRevision('2872'), 2872);
assert.equal(parseBackendRevision('NaN'), undefined);
console.log('Cached revision fast-check is enabled only with a complete, previously verified roster.');

// What is left for the year. An old receipt without months can be a repeat of
// an opening receipt, so there the instalments decide.
{
  const fee = [{ studentId: 'a', headName: 'School Fees', committedFee: 27000, actualFee: 27000, concession: 0 }] as any;
  const months = [{ studentId: 'a', headName: 'School Fees', dueDate: '2026-12-10', amount: 27000, paidAmount: 20000, balanceAmount: 7000 }] as any;
  const paid = (...rows: [number, number][]) => rows.map(([amount, named], index) => ({ id: String(index), studentId: 'a', amount, allocations: named ? [{ allocatedAmount: named }] : [] })) as any;
  const left = (rows: any) => computeStudentFinancials('a', true, fee, months, rows, '2026-12-28').totalDue;
  assert.equal(left(paid([20000, 0], [5000, 0])), 7000, 'a repeated old receipt does not lower the balance');
  assert.equal(left(paid([20000, 20000])), 7000);
  assert.equal(left(paid([20000, 20000], [1000, 1000])), 6000, 'a receipt with months always counts');
}

assert.deepEqual(normalizeTransactions([{ id: 'sgopening_022', amount: 20000 }, { id: 'SG-15DEC-FEE-168', amount: 5000 }, { id: 'pay_1', amount: 5000 }]).map((row) => row.id), ['sgopening_022', 'pay_1'], 'a payment already inside the opening receipt is listed once');

// Cash accounts: money received counts where it came in, and the register starts on 14 Nov with 3,155.
{
  const fee = (date: string, amount: number, paymentMode: string, extra = {}) => ({ date: `${date} 10:00`, amount, paymentMode, isCancelled: false, ...extra }) as any;
  const entry = (id: string, date: string, amount: number, extra = {}) => ({ id, date, amount, voucherNo: id, paidTo: 'X', expenseHead: 'Maintenance', remarks: '', createdAt: date, updatedAt: '', ...extra }) as any;
  const fees = [fee('2026-11-14', 1000, 'Cash'), fee('2026-11-15', 500, 'UPI'), fee('2026-11-15', 900, 'Cash', { isCancelled: true }), fee('2026-11-17', 5000, 'Cash', { cashAmount: 4500, onlineAmount: 500 })];
  const expenses = [entry('a', '2026-11-13', 700), entry('b', '2026-11-15', 200), entry('c', '2026-11-15', 300, { entryType: 'GAIN' }), entry('d', '2026-11-16', 400, { entryType: 'GAIN', channel: 'Online' }), entry('e', '2026-11-16', 50, { isCancelled: 'TRUE' })];
  const handovers = [entry('f', '2026-11-16', 2000, { recipient: 'Mr. Rajesh', channel: 'Cash', voucherNo: 'HND-001' }), entry('g', '2026-11-16', 100, { recipient: 'Mr. Joshi', channel: 'Online', voucherNo: '' })];
  const cash = buildDailyCashBalances(fees, expenses, handovers, '2026-11-17', 'Cash');
  const online = buildDailyCashBalances(fees, expenses, handovers, '2026-11-17', 'Online');
  assert.deepEqual(cash.map((row) => row.closing), [4155, 4255, 2255, 6755]);
  assert.deepEqual(online.map((row) => row.closing), [0, 500, 800, 1300], 'online money received stays out of cash');
  assert.deepEqual(summarizeCashDays(cash, '2026-11-15', '2026-11-16'), { opening: 4155, feesReceived: 0, miscGains: 300, expenses: 200, handover: 2000, closing: 2255 });
  const list = buildCashAccountEntries(expenses, handovers);
  assert.equal(list.length, 7);
  assert.equal(list.find((item) => item.id === 'g')!.voucherNo, 'HND-002');
  assert.equal(list.find((item) => item.id === 'a')!.beforeStart, true);
  assert.equal(list.find((item) => item.id === 'e')!.cancelled, true);
}
