import { calculateGayatriFinance, normalizeGayatriFinanceDate, validateGayatriFinanceEntry } from '../src/utils/sriGayatriFinance';
import { compareGayatriBooksImport } from '../src/utils/sriGayatriImport';
import type { GayatriFinanceData, GayatriFinanceEntry } from '../src/types/sriGayatriFinance';

const initial: GayatriFinanceData = {
  openingAsOf: '2026-12-08',
  studentOpening: [
    { id: 'active', studentName: 'Active roster total', className: '', isActive: true, committedFees: 1_340_740, cashPaid: 238_605, onlinePaid: 609_590, totalPaid: 848_195 },
    { id: 'cancelled', studentName: 'Cancelled roster total', className: '', isActive: false, committedFees: 0, cashPaid: 13_200, onlinePaid: 0, totalPaid: 13_200 },
  ],
  feeTransactions: [],
  booksCollections: [{ id: 'books', cashPaid: 35_965, onlinePaid: 116_238 }],
  entries: [
    { id: 'school-expenses', date: '2026-12-08', dateIsSnapshot: true, entryType: 'SCHOOL_EXPENSE', category: 'Historical school expense total', amount: 197_610, channel: 'Cash', remarks: 'Aggregate used only by the reconciliation verification fixture.' },
    { id: 'jag-investment', date: '2026-12-08', dateIsSnapshot: true, historicalSettled: true, entryType: 'INVESTOR_CONTRIBUTION', category: 'Historical investment opening total', amount: 1_242_389, channel: 'Unknown', investor: 'Jagadish', remarks: 'Opening reconciliation fixture.' },
    { id: 'raj-investment', date: '2026-12-08', dateIsSnapshot: true, historicalSettled: true, entryType: 'INVESTOR_CONTRIBUTION', category: 'Historical investment opening total', amount: 1_612_076, channel: 'Unknown', investor: 'Rajesh', remarks: 'Opening reconciliation fixture.' },
    { id: 'jai-investment', date: '2026-12-08', dateIsSnapshot: true, historicalSettled: true, entryType: 'INVESTOR_CONTRIBUTION', category: 'Historical investment opening total', amount: 2_217_045, channel: 'Unknown', investor: 'Jaipal', remarks: 'Opening reconciliation fixture.' },
    { id: 'jag-expenses', date: '', historicalSettled: true, contributionAlreadyRecorded: true, entryType: 'INVESTOR_EXPENSE', category: 'Historical itemized investor expenses', amount: 827_389, channel: 'Unknown', investor: 'Jagadish', holder: 'Jagadish', remarks: 'Opening reconciliation fixture.' },
    { id: 'raj-expenses', date: '', historicalSettled: true, contributionAlreadyRecorded: true, entryType: 'INVESTOR_EXPENSE', category: 'Historical itemized investor expenses', amount: 2_227_076, channel: 'Unknown', holder: 'Rajesh', remarks: 'Opening reconciliation fixture.' },
    { id: 'jai-expenses', date: '', historicalSettled: true, contributionAlreadyRecorded: true, entryType: 'INVESTOR_EXPENSE', category: 'Historical itemized investor expenses', amount: 2_017_045, channel: 'Unknown', investor: 'Jaipal', holder: 'Jaipal', remarks: 'Opening reconciliation fixture.' },
    { id: 'jag-transfer-to-raj', date: '', historicalSettled: true, entryType: 'INVESTOR_TRANSFER', category: 'Historical investor transfer', amount: 415_000, channel: 'Unknown', investor: 'Jagadish', holder: 'Jagadish', transferTo: 'Rajesh', remarks: 'Opening pool attribution fixture.' },
    { id: 'jai-transfer-to-raj', date: '', historicalSettled: true, entryType: 'INVESTOR_TRANSFER', category: 'Historical investor transfer', amount: 200_000, channel: 'Unknown', investor: 'Jaipal', holder: 'Jaipal', transferTo: 'Rajesh', remarks: 'Opening pool attribution fixture.' },
    { id: 'joshi', date: '2026-12-08', dateIsSnapshot: true, entryType: 'SCHOOL_HANDOVER', category: 'Opening cash handover', amount: 25_000, channel: 'Cash', investor: 'Jagadish', holder: 'Jagadish', remarks: 'Opening fixture.' },
    { id: 'rajesh-cash', date: '2026-12-08', dateIsSnapshot: true, entryType: 'SCHOOL_HANDOVER', category: 'Opening cash handover', amount: 50_000, channel: 'Cash', investor: 'Rajesh', holder: 'Rajesh', remarks: 'Opening fixture.' },
    { id: 'rajesh-online', date: '2026-12-08', dateIsSnapshot: true, entryType: 'SCHOOL_HANDOVER', category: 'Opening online handover', amount: 667_449, channel: 'Online', investor: 'Rajesh', holder: 'Rajesh', remarks: 'Opening fixture.' },
    { id: 'jaipal-online', date: '2026-12-08', dateIsSnapshot: true, entryType: 'SCHOOL_HANDOVER', category: 'Opening online handover', amount: 58_379, channel: 'Online', investor: 'Jaipal', holder: 'Jaipal', remarks: 'Opening fixture.' },
  ],
  forecasts: [
    { id: 'acquisition', month: '2026-12', category: 'Acquisition', description: 'Shaam payment', amount: 2_000_000, status: 'PENDING' },
    { id: 'dec', month: '2026-12', category: 'Running cost', description: 'December running cost', amount: 222_381, status: 'PENDING' },
    ...['2027-01', '2027-02', '2027-03', '2027-04', '2027-05'].map((month) => ({ id: month, month, category: 'Running cost', description: `${month} running cost`, amount: 220_000, status: 'PENDING' as const })),
  ],
};

function assertEqual(label: string, actual: number, expected: number) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

const s = calculateGayatriFinance(initial);
const calculateInFuture = (data: GayatriFinanceData) => calculateGayatriFinance(data, 6, '2026-12-13');
const bookMatch = compareGayatriBooksImport(
  [
    { id: 'book-1', receiptReference: '001', cashPaid: 100, onlinePaid: 0 },
    { id: 'book-2', receiptReference: '002', cashPaid: 0, onlinePaid: 200 },
  ],
  [
    { id: 'existing-book-1', receiptReference: '001', cashPaid: 100, onlinePaid: 0 },
    { id: 'extra-book-1', receiptReference: '003', cashPaid: 50, onlinePaid: 0 },
    { id: 'extra-book-2', receiptReference: '004', cashPaid: 0, onlinePaid: 30 },
  ],
);
assertEqual('Existing exact books receipts identified', bookMatch.exactMatches, 1);
assertEqual('New books receipts identified', bookMatch.newReceipts, 1);
assertEqual('Unmatched existing books amount preserved and exposed', bookMatch.unmatchedExistingAmount, 80);
assertEqual('Active committed fees', s.activeCommittedFees, 1_340_740);
assertEqual('School fees collected', s.feesCollected, 861_395);
assertEqual('Cancelled student collections', s.cancelledStudentCollections, 13_200);
assertEqual('Active fees pending', s.activeFeesPending, 492_545);
assertEqual('Books and dress', s.booksAndDress, 152_203);
assertEqual('Total received', s.totalCollectionsReceived, 1_013_598);
assertEqual('Expected gross collections', s.expectedGrossCollections, 1_506_143);
assertEqual('Cash collected', s.cashCollected, 287_770);
assertEqual('Online collected', s.onlineCollected, 725_828);
assertEqual('Cash with principal', s.cashInSchool, 15_160);
assertEqual('Online balance', s.onlineInSchool, 0);
assertEqual('Opening cash balance', s.openingCashInSchool, 15_160);
assertEqual('Opening online balance', s.openingOnlineInSchool, 0);
assertEqual('School expenses', s.cashExpenses, 197_610);
assertEqual('Investor funded expenses', s.investorFundedExpenses, 5_071_510);
assertEqual('Jagadish funded expenses including Rajesh-held pool allocation', s.investorExpenseAttribution.Jagadish, 1_242_389);
assertEqual('Rajesh funded expenses including his own share of paid pool', s.investorExpenseAttribution.Rajesh, 1_612_076);
assertEqual('Jaipal funded expenses including Rajesh-held pool allocation', s.investorExpenseAttribution.Jaipal, 2_217_045);
assertEqual('Shared Rajesh-paid historical expense pool', s.investorExpensePools.find((pool) => pool.holder === 'Rajesh')!.amount, 2_227_076);
assertEqual('Rajesh pool allocation from Jagadish transfer', s.investorExpensePools.find((pool) => pool.holder === 'Rajesh')!.allocations.Jagadish, 415_000);
assertEqual('Rajesh pool allocation from Rajesh own funds', s.investorExpensePools.find((pool) => pool.holder === 'Rajesh')!.allocations.Rajesh, 1_612_076);
assertEqual('Rajesh pool allocation from Jaipal transfer', s.investorExpensePools.find((pool) => pool.holder === 'Rajesh')!.allocations.Jaipal, 200_000);
assertEqual('Sum of source attributed project expenses', Object.values(s.investorExpenseAttribution).reduce((sum, amount) => sum + amount, 0), s.investorFundedExpenses);
assertEqual('All opening investors have no unassigned expense source', s.unattributedInvestorExpenses, 0);
assertEqual('Gross investor accounts tally to contribution ledger', s.investors.reduce((sum, row) => sum + row.grossInvested, 0), s.grossInvestorInvestment);
assertEqual('School expense/refund detail tally', initial.entries.filter((entry) => ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType)).reduce((sum, entry) => sum + entry.amount, 0), s.cashExpenses + s.onlineExpenses);
assertEqual('Individual school handovers tally', initial.entries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER').reduce((sum, entry) => sum + entry.amount, 0), s.schoolCollectionsTaken);
assertEqual('Pending forecast rows tally', initial.forecasts.filter((row) => row.status === 'PENDING').reduce((sum, row) => sum + row.amount, 0), s.pendingForecasts);
if (s.reconciliationChecks.some((check) => check.status !== 'OK')) throw new Error('Cross-section opening financial reconciliation has a mismatch.');
const unassignedExpense = calculateInFuture({ ...initial, entries: [...initial.entries, { id: 'unassigned-investor-expense', date: '2026-12-09', entryType: 'INVESTOR_EXPENSE', category: 'Unknown funder test', amount: 1234, channel: 'Unknown', holder: 'Rajesh', remarks: 'Unassigned source test.' }] });
assertEqual('Unassigned source is visible instead of silently attributed', unassignedExpense.unattributedInvestorExpenses, 1234);
if (unassignedExpense.reconciliationChecks.find((check) => check.label === 'Unattributed investor expenses')?.status !== 'REVIEW') throw new Error('Unassigned investor funding source did not fail reconciliation.');
const noTransferEffect = calculateInFuture({ ...initial, entries: initial.entries.filter((entry) => !['jag-transfer-to-raj', 'jai-transfer-to-raj'].includes(entry.id)) });
assertEqual('Transfers do not count as expenses', noTransferEffect.investorFundedExpenses, s.investorFundedExpenses);
assertEqual('Actual expenditure', s.totalActualExpenses, 5_269_120);
assertEqual('Pending forecast', s.pendingForecasts, 3_322_381);
assertEqual('Projected project expenditure', s.projectedProjectExpenditure, 8_591_501);
const missingYearExpenses = [
  { id: 'legacy-september-emi', date: '26-Sep', entryType: 'INVESTOR_EXPENSE' as const, category: 'EMI 7', amount: 37_350, channel: 'Unknown' as const, investor: 'Rajesh' as const, holder: 'Rajesh' as const, historicalSettled: true, contributionAlreadyRecorded: true, remarks: 'Legacy source date has no year.' },
  { id: 'legacy-september-current-bill', date: '26-Sep', entryType: 'INVESTOR_EXPENSE' as const, category: 'Current Bill', amount: 2_852, channel: 'Unknown' as const, investor: 'Rajesh' as const, holder: 'Rajesh' as const, historicalSettled: true, contributionAlreadyRecorded: true, remarks: 'Legacy source date has no year.' },
];
assertEqual('Legacy no-year date defaults to 2026-09-26', Number(normalizeGayatriFinanceDate('26-Sep') === '2026-09-26'), 1);
const unnormalizedExpenseDates = calculateGayatriFinance({ ...initial, entries: [...initial.entries, ...missingYearExpenses] }, 6, '2026-12-08');
assertEqual('No-year investor expenses remain included in opening cutoff', unnormalizedExpenseDates.investorFundedExpenses, 5_111_712);
assertEqual('No-year investor expenses raise project expenditure by the exact ledger amount', unnormalizedExpenseDates.totalActualExpenses, 5_309_322);
const forecastsCancelledAfterOpening = initial.forecasts.map((row) => row.id === 'dec'
  ? { ...row, status: 'CANCELLED' as const, updatedAt: '2026-12-15T20:53:41.588Z' }
  : row);
const historicalForecastView = calculateGayatriFinance({ ...initial, forecasts: forecastsCancelledAfterOpening }, 6, '2026-12-08');
const currentForecastView = calculateGayatriFinance({ ...initial, forecasts: forecastsCancelledAfterOpening }, 6, '2026-12-15');
assertEqual('Forecasts cancelled after opening remain in 08-Dec historical position', historicalForecastView.pendingForecasts, 3_322_381);
assertEqual('Historical project expenditure remains at approved opening total', historicalForecastView.projectedProjectExpenditure, 8_591_501);
assertEqual('Historical remaining investment remains at approved opening figure', historicalForecastView.remainingInvestment, 2_814_676);
assertEqual('Forecasts cancelled by 15-Dec are excluded from current position', currentForecastView.pendingForecasts, 3_100_000);
const postCutoffForecastPayment: GayatriFinanceEntry = { id: 'post-cutoff-forecast-payment', date: '2026-12-13', entryType: 'SCHOOL_EXPENSE', category: 'Salaries', amount: 222_381, channel: 'Cash', paidTo: 'Test payroll', remarks: 'Post-cutoff scenario', projectedExpenseId: 'dec' };
const forecastPaidAfterCutoff = calculateGayatriFinance({ ...initial, entries: [...initial.entries, postCutoffForecastPayment], forecasts: initial.forecasts.map((row) => row.id === 'dec' ? { ...row, status: 'PAID' as const, paidEntryId: postCutoffForecastPayment.id } : row) });
assertEqual('Post-cutoff forecast payment leaves 08-Dec pending forecast unchanged', forecastPaidAfterCutoff.pendingForecasts, s.pendingForecasts);
assertEqual('Post-cutoff forecast payment leaves 08-Dec project position unchanged', forecastPaidAfterCutoff.projectedProjectExpenditure, s.projectedProjectExpenditure);
const openingForecastPayment = { ...postCutoffForecastPayment, id: 'opening-forecast-payment', date: '2026-12-08' };
const forecastPaidByCutoff = calculateGayatriFinance({ ...initial, entries: [...initial.entries, openingForecastPayment], forecasts: initial.forecasts.map((row) => row.id === 'dec' ? { ...row, status: 'PAID' as const, paidEntryId: openingForecastPayment.id } : row) });
assertEqual('Forecast paid by cutoff moves from pending to actual once', forecastPaidByCutoff.projectedProjectExpenditure, s.projectedProjectExpenditure);
assertEqual('Net investment required', s.netInvestmentRequired, 7_085_358);
assertEqual('School collections taken', s.schoolCollectionsTaken, 800_828);
assertEqual('Net investment made', s.netInvestmentMade, 4_270_682);
assertEqual('Remaining investment', s.remainingInvestment, 2_814_676);
assertEqual('Monthly average', s.investors.reduce((sum, row) => sum + row.monthlyAverage, 0), 469_113);
assertEqual('Jagadish required share', s.investors.find((row) => row.name === 'Jagadish')!.requiredInvestment, 1_771_340);
assertEqual('Rajesh required share', s.investors.find((row) => row.name === 'Rajesh')!.requiredInvestment, 1_771_339);
assertEqual('Jaipal required share', s.investors.find((row) => row.name === 'Jaipal')!.requiredInvestment, 3_542_679);
assertEqual('Independent remaining funding check', s.reconciliationChecks.find((row) => row.label === 'Independent remaining-funding check')!.actual, 2_814_676);
if (s.reconciliationChecks.some((row) => row.status !== 'OK')) throw new Error('Opening reconciliation contains an unexpected warning.');
const pendingBooksDate = calculateInFuture({ ...initial, booksCollections: [...initial.booksCollections, { id: 'undated-extra-books', cashPaid: 0, onlinePaid: 580, needsVerification: true }] });
assertEqual('Undated books receipts flagged for review do not contaminate approved opening totals', pendingBooksDate.booksAndDress, s.booksAndDress);
assertEqual('Undated books review row does not create a false online balance', pendingBooksDate.onlineInSchool, 0);

// A new fee receipt changes received and pending balances, while expected gross stays fixed.
const feeAfter = calculateInFuture({ ...initial, feeTransactions: [{ id: 'fee-1', date: '2026-12-09', amount: 10_000, paymentMode: 'Cash' }] });
assertEqual('New fee increases received', feeAfter.totalCollectionsReceived, 1_023_598);
assertEqual('New fee decreases pending', feeAfter.activeFeesPending, 482_545);
assertEqual('New fee leaves expected gross fixed', feeAfter.expectedGrossCollections, s.expectedGrossCollections);
assertEqual('New cash appears in school balance', feeAfter.cashInSchool, 25_160);
assertEqual('New cash receipt leaves 08-Dec opening unchanged', feeAfter.openingCashInSchool, 15_160);

const splitFee = calculateInFuture({ ...initial, feeTransactions: [{ id: 'split-fee', date: '2026-12-09', amount: 10_000, paymentMode: 'Cash + UPI', cashAmount: 6_000, onlineAmount: 4_000 }] });
assertEqual('Split fee is not counted twice as cash', splitFee.cashInSchool, 21_160);
assertEqual('Split fee online portion is tracked', splitFee.onlineInSchool, 4_000);

const legacyBaseRows = [
  { studentName: 'VIRINCHIT MANIKANTA NAVULURI', roll: '5', total: 19_000, cash: 10_700, online: 8_300, current: 23_000, currentCash: 14_700, currentOnline: 8_300 },
  { studentName: 'SRIHARSHA', roll: '6', total: 8_000, cash: 6_100, online: 1_900, current: 12_000, currentCash: 10_100, currentOnline: 1_900 },
  { studentName: 'AYANK D.CHOWDANAR', roll: '7', total: 19_000, cash: 0, online: 19_000, current: 24_000, currentCash: 0, currentOnline: 24_000 },
  { studentName: 'G.RISHITHA', roll: '15', total: 19_000, cash: 16_000, online: 3_000, current: 24_000, currentCash: 16_000, currentOnline: 8_000 },
  { studentName: 'G.KOUSHIK', roll: '16', total: 16_000, cash: 14_000, online: 2_000, current: 21_000, currentCash: 14_000, currentOnline: 7_000 },
  { studentName: 'SRIMANI', roll: '19', total: 9_000, cash: 4_000, online: 5_000, current: 13_000, currentCash: 8_000, currentOnline: 5_000 },
  { studentName: 'M.JESHWIN', roll: '39', total: 13_000, cash: 8_000, online: 5_000, current: 19_000, currentCash: 8_000, currentOnline: 11_000 },
  { studentName: 'MOHAMMAD ADBUL AARHAN', roll: '46', total: 18_000, cash: 0, online: 18_000, current: 22_000, currentCash: 0, currentOnline: 22_000 },
  { studentName: 'MOHAMMAD ADBUL AARYAN', roll: '47', total: 18_000, cash: 0, online: 18_000, current: 22_000, currentCash: 0, currentOnline: 22_000 },
];
const legacyFixture: GayatriFinanceData = {
  openingAsOf: '2026-12-08',
  studentOpening: legacyBaseRows.map((row) => ({ id: `SG-OPEN-STUDENT-${row.roll}`, studentName: row.studentName, className: '', isActive: true, committedFees: row.total, totalPaid: row.total, cashPaid: row.cash, onlinePaid: row.online })),
  feeTransactions: legacyBaseRows.map((row) => ({ id: `legacy-${row.roll}`, date: row.roll === '5' || row.roll === '7' || row.roll === '46' || row.roll === '47' ? '2026-12-10' : '2026-12-09', amount: row.current, paymentMode: 'Other', cashAmount: row.currentCash, onlineAmount: row.currentOnline, studentRollNo: row.roll, studentName: row.studentName, referenceNo: 'LEGACY MERGED', collectedBy: 'Workbook opening balance' })),
  booksCollections: [], entries: [], forecasts: [],
};
const legacyAfter = calculateInFuture(legacyFixture);
const legacyBefore = calculateInFuture({ ...legacyFixture, feeTransactions: [] });
const legacyAtOpening = calculateGayatriFinance(legacyFixture);
assertEqual('08-Dec opening statement excludes all later merged fee rows', legacyAtOpening.feesCollected, legacyBefore.feesCollected);
assertEqual('08-Dec opening cash remains unchanged by later receipts', legacyAtOpening.cashInSchool, legacyBefore.cashInSchool);
assertEqual('08-Dec opening online remains unchanged by later receipts', legacyAtOpening.onlineInSchool, legacyBefore.onlineInSchool);
assertEqual('Legacy merged totals contribute only amounts above each student opening balance', legacyAfter.feesCollected, 180_000);
assertEqual('Legacy merged row cash delta is counted once', legacyAfter.cashCollected - legacyBefore.cashCollected, 12_000);
assertEqual('Legacy merged row online delta is counted once', legacyAfter.onlineCollected - legacyBefore.onlineCollected, 29_000);
assertEqual('Legacy merged row total subsequent delta is ₹41,000', legacyAfter.totalCollectionsReceived - legacyBefore.totalCollectionsReceived, 41_000);

// Paying an already forecast cost moves it from pending to actual without changing total project cost.
const movedEntries = [...initial.entries, { id: 'paid-rent', date: '2026-12-10', entryType: 'SCHOOL_EXPENSE', category: 'Rent', amount: 10_000, channel: 'Cash', remarks: 'Paid forecast', projectedExpenseId: 'dec' } as GayatriFinanceEntry];
const forecastAfter = calculateInFuture({ ...initial, entries: movedEntries, forecasts: initial.forecasts.map((row) => row.id === 'dec' ? { ...row, amount: row.amount - 10_000 } : row) });
assertEqual('Paid forecast does not duplicate project cost', forecastAfter.projectedProjectExpenditure, s.projectedProjectExpenditure);

// Transfers move custody only. They do not create extra investment or project expenditure.
const transfer: GayatriFinanceEntry = { id: 'transfer', date: '2026-12-11', entryType: 'INVESTOR_TRANSFER', category: 'Investor transfer', amount: 10_000, channel: 'Online', investor: 'Jagadish', holder: 'Jagadish', transferTo: 'Rajesh', remarks: 'Transfer for school payment' };
const transferAfter = calculateInFuture({ ...initial, entries: [...initial.entries, transfer] });
assertEqual('Investor transfer does not increase gross investment', transferAfter.grossInvestorInvestment, s.grossInvestorInvestment);
assertEqual('Investor transfer does not increase project cost', transferAfter.projectedProjectExpenditure, s.projectedProjectExpenditure);
assertEqual('Investor transfer does not change investor funding need', transferAfter.remainingInvestment, s.remainingInvestment);

const entry = (overrides: Partial<GayatriFinanceEntry> & Pick<GayatriFinanceEntry, 'id' | 'entryType' | 'amount'>): GayatriFinanceEntry => ({
  date: '2026-12-09', category: 'Isolated scenario', channel: 'Cash', remarks: 'Automated isolated scenario test',
  ...overrides,
});

// New admission changes the committed and pending fee totals without touching opening rows.
const newStudent = { id: 'new-student', studentName: 'Test only', className: 'Nursery', isActive: true, committedFees: 27_000, cashPaid: 0, onlinePaid: 0, totalPaid: 0 };
const admissionAfter = calculateInFuture({ ...initial, studentOpening: [...initial.studentOpening, newStudent] });
assertEqual('New admission increases committed fees', admissionAfter.activeCommittedFees, s.activeCommittedFees + 27_000);
assertEqual('New admission increases pending fees', admissionAfter.activeFeesPending, s.activeFeesPending + 27_000);

// Cancelling an admission removes its committed amount from recoverable dues while preserving received history.
const cancelledAdmission = { id: 'cancelled-admission', studentName: 'Cancelled test only', className: 'Nursery', isActive: false, committedFees: 0, cashPaid: 0, onlinePaid: 0, totalPaid: 2_000 };
const cancellationAfter = calculateInFuture({ ...initial, studentOpening: [...initial.studentOpening, cancelledAdmission] });
assertEqual('Cancelled admission collections retained', cancellationAfter.feesCollected, s.feesCollected + 2_000);
assertEqual('Cancelled admission excluded from recoverable dues', cancellationAfter.activeFeesPending, s.activeFeesPending);

const refund = entry({ id: 'refund-test', entryType: 'REFUND', amount: 5_390 });
const refundAfter = calculateInFuture({ ...initial, entries: [...initial.entries, refund] });
assertEqual('Refund counted once as cash expense', refundAfter.cashExpenses, s.cashExpenses + 5_390);
assertEqual('Refund counted once in project expenses', refundAfter.totalActualExpenses, s.totalActualExpenses + 5_390);

const books = entry({ id: 'books-test', entryType: 'BOOKS_COLLECTION', amount: 3_000, channel: 'Online' });
const booksAfter = calculateInFuture({ ...initial, entries: [...initial.entries, books] });
assertEqual('New books collection updates books total', booksAfter.booksAndDress, s.booksAndDress + 3_000);
assertEqual('New books collection updates online balance', booksAfter.onlineInSchool, s.onlineInSchool + 3_000);

const misc = entry({ id: 'misc-test', entryType: 'MISC_COLLECTION', amount: 1_500, channel: 'Cash' });
const miscAfter = calculateInFuture({ ...initial, entries: [...initial.entries, misc] });
assertEqual('Miscellaneous gain updates gross collections', miscAfter.totalCollectionsReceived, s.totalCollectionsReceived + 1_500);
assertEqual('Miscellaneous gain updates cash in school', miscAfter.cashInSchool, s.cashInSchool + 1_500);

const schoolExpense = entry({ id: 'school-expense-test', entryType: 'SCHOOL_EXPENSE', amount: 2_000 });
const schoolExpenseAfter = calculateInFuture({ ...initial, entries: [...initial.entries, schoolExpense] });
assertEqual('Unplanned school expense updates actual expenditure', schoolExpenseAfter.totalActualExpenses, s.totalActualExpenses + 2_000);
assertEqual('Unplanned school expense updates remaining investment', schoolExpenseAfter.remainingInvestment, s.remainingInvestment + 2_000);
assertEqual('Unplanned cash expense updates school cash', schoolExpenseAfter.cashInSchool, s.cashInSchool - 2_000);

const handover = entry({ id: 'handover-test', entryType: 'SCHOOL_HANDOVER', amount: 3_000, investor: 'Rajesh', holder: 'Rajesh' });
const handoverAfter = calculateInFuture({ ...initial, entries: [...initial.entries, handover] });
assertEqual('New handover increases collections taken once', handoverAfter.schoolCollectionsTaken, s.schoolCollectionsTaken + 3_000);
assertEqual('New handover decreases school cash', handoverAfter.cashInSchool, s.cashInSchool - 3_000);

const investorExpense = entry({ id: 'investor-expense-test', entryType: 'INVESTOR_EXPENSE', amount: 1_000, channel: 'Unknown', investor: 'Rajesh', holder: 'Rajesh' });
const investorExpenseAfter = calculateInFuture({ ...initial, entries: [...initial.entries, investorExpense] });
assertEqual('Investor-paid expense increases project expenditure once', investorExpenseAfter.totalActualExpenses, s.totalActualExpenses + 1_000);
assertEqual('Investor-paid expense counts as new contribution once', investorExpenseAfter.grossInvestorInvestment, s.grossInvestorInvestment + 1_000);
assertEqual('Investor-paid expense does not double count remaining need', investorExpenseAfter.remainingInvestment, s.remainingInvestment);
const priorContribution = entry({ id: 'prior-contribution-test', entryType: 'INVESTOR_CONTRIBUTION', amount: 10_000, investor: 'Rajesh', holder: 'Rajesh' });
const paidFromPriorContribution = { ...investorExpense, id: 'prior-funded-expense-test', contributionAlreadyRecorded: true };
const priorFundedExpenseAfter = calculateInFuture({ ...initial, entries: [...initial.entries, priorContribution, paidFromPriorContribution] });
assertEqual('Expense paid from prior contribution is not counted as fresh investment', priorFundedExpenseAfter.grossInvestorInvestment, s.grossInvestorInvestment + 10_000);
assertEqual('Expense paid from prior contribution still increases actual expenditure', priorFundedExpenseAfter.totalActualExpenses, s.totalActualExpenses + 1_000);
assertEqual('Prior contribution custody falls by the expense', priorFundedExpenseAfter.unspentInvestorFunds, 9_000);

const onlineHandover = entry({ id: 'online-handover-test', entryType: 'SCHOOL_HANDOVER', amount: 2_000, channel: 'Online', investor: 'Rajesh', holder: 'Rajesh' });
const onlineHandoverAfter = calculateInFuture({ ...initial, entries: [...initial.entries, onlineHandover] });
assertEqual('Online handover decreases online school balance', onlineHandoverAfter.onlineInSchool, s.onlineInSchool - 2_000);
assertEqual('Online handover increases school collections taken once', onlineHandoverAfter.schoolCollectionsTaken, s.schoolCollectionsTaken + 2_000);

// A correction recalculates from the changed entry; cancellation removes its effect.
const correctionBase = { ...initial, entries: [...initial.entries, schoolExpense] };
const correctedExpense = { ...schoolExpense, amount: 2_500, remarks: 'Corrected in isolated test' };
const correctedAfter = calculateInFuture({ ...initial, entries: [...initial.entries, correctedExpense] });
assertEqual('Corrected transaction updates expenditure by corrected amount', correctedAfter.totalActualExpenses, s.totalActualExpenses + 2_500);
const cancelledExpenseAfter = calculateInFuture({ ...initial, entries: [...initial.entries, { ...schoolExpense, isCancelled: true }] });
assertEqual('Cancelled transaction excluded from totals', cancelledExpenseAfter.totalActualExpenses, s.totalActualExpenses);
assertEqual('Control fixture remains unchanged', calculateInFuture(correctionBase).totalActualExpenses, s.totalActualExpenses + 2_000);

const freshContribution = entry({ id: 'contribution-test', entryType: 'INVESTOR_CONTRIBUTION', amount: 10_000, investor: 'Rajesh', holder: 'Rajesh' });
const movement = entry({ id: 'transfer-test', entryType: 'INVESTOR_TRANSFER', amount: 4_000, investor: 'Rajesh', holder: 'Rajesh', transferTo: 'Jaipal' });
const custodyAfter = calculateInFuture({ ...initial, entries: [...initial.entries, freshContribution, movement] });
assertEqual('Internal transfer leaves total unspent funds unchanged', custodyAfter.unspentInvestorFunds, calculateInFuture({ ...initial, entries: [...initial.entries, freshContribution] }).unspentInvestorFunds);
assertEqual('Internal transfer leaves gross investment unchanged', custodyAfter.grossInvestorInvestment, s.grossInvestorInvestment + 10_000);

const paidForecast = initial.forecasts.find((row) => row.id === 'dec')!;
const paidForecastExpense = entry({ id: 'forecast-payment-test', entryType: 'SCHOOL_EXPENSE', amount: paidForecast.amount, projectedExpenseId: paidForecast.id });
const paidForecastAfter = calculateInFuture({
  ...initial,
  entries: [...initial.entries, paidForecastExpense],
  forecasts: initial.forecasts.map((row) => row.id === paidForecast.id ? { ...row, status: 'PAID' as const } : row),
});
assertEqual('Paid forecast moves to actual without duplication', paidForecastAfter.projectedProjectExpenditure, s.projectedProjectExpenditure);

const invalidTransfer = entry({ id: 'invalid-transfer', entryType: 'INVESTOR_TRANSFER', amount: 1_000, investor: 'Rajesh', holder: 'Rajesh', transferTo: 'Rajesh' });
if (!validateGayatriFinanceEntry(invalidTransfer)) throw new Error('Same-investor transfer should fail validation.');
if (validateGayatriFinanceEntry({ ...schoolExpense, paidTo: 'Test vendor' })) throw new Error('Valid school expense should pass validation.');
if (!validateGayatriFinanceEntry({ ...schoolExpense, date: '2026-02-31' })) throw new Error('Invalid calendar date should fail validation.');
if (!validateGayatriFinanceEntry(schoolExpense)) throw new Error('School expense without a payee should fail validation.');

console.log('Sri Gayatri finance reconciliation, transaction scenarios, correction/cancellation and validation checks passed.');
