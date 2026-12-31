import {
  GayatriFinanceData,
  GayatriFinanceEntry,
  GayatriFinanceSummary,
  GayatriInvestor,
  GayatriStudentOpening,
  GayatriForecast,
} from '../types/sriGayatriFinance';

const INVESTOR_SHARES: Record<GayatriInvestor, number> = {
  Jagadish: 0.25,
  Rajesh: 0.25,
  Jaipal: 0.5,
};

const INVESTORS: GayatriInvestor[] = ['Jagadish', 'Rajesh', 'Jaipal'];
const MONTH_NUMBERS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const FINANCE_ENTRY_TYPES: GayatriFinanceEntry['entryType'][] = [
  'MISC_COLLECTION', 'BOOKS_COLLECTION', 'SCHOOL_EXPENSE', 'REFUND',
  'INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER',
];

export function validateGayatriFinanceEntry(entry: GayatriFinanceEntry): string | null {
  const hasSourceDate = !entry.date && !!entry.sourceRef?.trim() && !!entry.sourceKey?.trim();
  if (!entry.id?.trim()) return 'A transaction ID is required.';
  const date = String(entry.date || '');
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  const validDate = !!parsedDate && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date;
  if (!hasSourceDate && !validDate) return 'Enter a valid transaction date.';
  if (!FINANCE_ENTRY_TYPES.includes(entry.entryType)) return 'Choose a valid transaction type.';
  if (!Number.isFinite(Number(entry.amount)) || Number(entry.amount) <= 0) return 'Amount must be greater than zero.';
  if (!String(entry.category || '').trim()) return 'Category is required.';
  if (!String(entry.remarks || '').trim()) return 'Remarks are required.';
  if (!['Cash', 'Online', 'Other', 'Unknown'].includes(entry.channel)) return 'Choose a valid payment mode.';
  if (['MISC_COLLECTION', 'BOOKS_COLLECTION', 'SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType) && !String(entry.paidTo || '').trim()) return 'Paid to / received from is required.';
  const investorEntry = ['INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'].includes(entry.entryType);
  if (investorEntry && !INVESTORS.includes(entry.investor as GayatriInvestor)) return 'Choose a valid investor.';
  if (entry.entryType === 'INVESTOR_TRANSFER') {
    if (!INVESTORS.includes(entry.transferTo as GayatriInvestor)) return 'Choose a transfer recipient.';
    if (entry.investor === entry.transferTo) return 'Choose two different investors for a transfer.';
    if (!INVESTORS.includes(entry.holder as GayatriInvestor)) return 'Choose who currently holds the transferred money.';
  }
  if (entry.entryType === 'INVESTOR_EXPENSE' && !INVESTORS.includes(entry.holder as GayatriInvestor)) return 'Choose who paid this expense.';
  return null;
}

const active = (entry: GayatriFinanceEntry) => !entry.isCancelled;

export function normalizeGayatriFinanceDate(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${String(Number(iso[2])).padStart(2, '0')}-${String(Number(iso[3])).padStart(2, '0')}`;
  const numeric = raw.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (numeric) {
    const year = Number(numeric[3] || 2026);
    return `${year < 100 ? 2000 + year : year}-${String(Number(numeric[2])).padStart(2, '0')}-${String(Number(numeric[1])).padStart(2, '0')}`;
  }
  const namedMonth = raw.match(/^(\d{1,2})[-/\s]([A-Za-z]{3,9})(?:[-/\s](\d{2,4}))?$/);
  if (namedMonth) {
    const month = MONTH_NUMBERS[namedMonth[2].toLowerCase().slice(0, 3)];
    if (!month) return raw;
    const year = Number(namedMonth[3] || 2026);
    return `${year < 100 ? 2000 + year : year}-${String(month).padStart(2, '0')}-${String(Number(namedMonth[1])).padStart(2, '0')}`;
  }
  return raw;
}

export function isGayatriForecastPendingAtCutoff(
  forecast: GayatriForecast,
  cutoff: string,
  paidForecastIds: ReadonlySet<string>,
) {
  if (forecast.status === 'PENDING') return true;
  if (forecast.status === 'PAID') return !paidForecastIds.has(forecast.id);
  return forecast.status === 'CANCELLED'
    && !!forecast.updatedAt
    && forecast.updatedAt.slice(0, 10) > cutoff;
}
const amountOf = (entry: GayatriFinanceEntry) => Math.max(0, Number(entry.amount) || 0);
const isCash = (mode: string) => mode.toLowerCase() === 'cash';
const isOnline = (mode: string) => ['online', 'upi', 'bank transfer', 'bank', 'link payment'].includes(mode.toLowerCase());

export function getGayatriStudentBalances(data: GayatriFinanceData, cutoff = data.accountingCutoff || data.openingAsOf): GayatriStudentOpening[] {
  const rows = new Map(data.studentOpening.map((student) => [student.id, { ...student }]));
  const byRoll = new Map<string, GayatriStudentOpening>();
  data.studentOpening.forEach((student) => {
    const match = String(student.id).match(/^SG-OPEN-STUDENT-(\d+)$/);
    if (match) byRoll.set(match[1], rows.get(student.id)!);
  });
  (data.studentChanges || [])
    .filter((change) => String(change.effectiveDate || '') <= cutoff)
    .sort((a, b) => String(a.effectiveDate).localeCompare(String(b.effectiveDate)))
    .forEach((change) => {
      const student = rows.get(change.studentId);
      if (!student) return;
      if (change.isActive !== undefined) student.isActive = change.isActive;
      if (change.committedFees !== undefined) student.committedFees = Number(change.committedFees) || 0;
      if (change.remarks) student.remarks = change.remarks;
    });

  data.feeTransactions
    .filter((transaction) => {
      const date = String(transaction.date || '').slice(0, 10);
      return !transaction.isCancelled
        && date >= data.openingAsOf
        && date <= cutoff
        && String(transaction.referenceNo || '').trim().toUpperCase() !== 'LEGACY MERGED';
    })
    .forEach((transaction) => {
      const roll = String(transaction.studentRollNo || '').replace(/^0+/, '');
      const student = rows.get(String(transaction.studentId || '')) || byRoll.get(roll);
      if (!student) return;
      const amount = Math.max(0, Number(transaction.amount) || 0);
      const hasSplit = (Number(transaction.cashAmount) || 0) > 0 || (Number(transaction.onlineAmount) || 0) > 0;
      const cash = hasSplit ? Number(transaction.cashAmount) || 0 : isCash(transaction.paymentMode) ? amount : 0;
      const online = hasSplit ? Number(transaction.onlineAmount) || 0 : isOnline(transaction.paymentMode) ? amount : 0;
      student.cashPaid += cash;
      student.onlinePaid += online;
      student.totalPaid += amount;
    });
  return [...rows.values()];
}

function allocateInvestorTargets(total: number): Record<GayatriInvestor, number> {
  const jagadish = Math.round(total * INVESTOR_SHARES.Jagadish);
  const rajesh = Math.floor(total * INVESTOR_SHARES.Rajesh);
  return { Jagadish: jagadish, Rajesh: rajesh, Jaipal: total - jagadish - rajesh };
}

export function calculateGayatriFinance(data: GayatriFinanceData, monthsRemaining = 6, accountingCutoff = data.accountingCutoff || data.openingAsOf): GayatriFinanceSummary {
  const cutoff = String(accountingCutoff || data.openingAsOf).slice(0, 10);
  const entryIsWithinCutoff = (entry: GayatriFinanceEntry) => normalizeGayatriFinanceDate(entry.date)
    ? normalizeGayatriFinanceDate(entry.date) <= cutoff
    : !!(entry.dateIsSnapshot || entry.historicalSettled);
  const feeOpening = getGayatriStudentBalances(data, cutoff);
  const feeOpeningSnapshot = data.studentOpening;
  const activeRows = feeOpening.filter((row) => row.isActive);
  const cancelledRows = feeOpening.filter((row) => !row.isActive);
  const openingCommitted = activeRows.reduce((sum, row) => sum + (Number(row.committedFees) || 0), 0);
  const openingFeesPaid = feeOpeningSnapshot.reduce((sum, row) => sum + (Number(row.totalPaid) || 0), 0);
  const cancelledCollections = cancelledRows.reduce((sum, row) => sum + (Number(row.totalPaid) || 0), 0);

  const openingByRoll = new Map(data.studentOpening.map((row) => [String(row.id).replace(/^SG-OPEN-STUDENT-/, ''), row]));
  const openingByName = new Map<string, typeof feeOpening[number]>();
  data.studentOpening.forEach((row) => {
    const name = row.studentName.trim().toLocaleLowerCase();
    if (!openingByName.has(name)) openingByName.set(name, row);
    else openingByName.set(name, undefined as unknown as typeof row);
  });
  const detailedStudentIds = new Set(data.feeTransactions
    .filter((row) => String(row.referenceNo || '').trim().toUpperCase() !== 'LEGACY MERGED'
      && String(row.date || '').slice(0, 10) >= data.openingAsOf
      && String(row.date || '').slice(0, 10) <= cutoff
      && row.studentId)
    .map((row) => String(row.studentId)));
  const liveFeeTransactions = data.feeTransactions
    .filter((row) => {
      const date = String(row.date || '').slice(0, 10);
      const isLegacyMerged = String(row.referenceNo || '').trim().toUpperCase() === 'LEGACY MERGED';
      return !row.isCancelled
        && (date > data.openingAsOf || (date === data.openingAsOf && !isLegacyMerged))
        && date <= cutoff
        && !(isLegacyMerged && detailedStudentIds.has(String(row.studentId || '')));
    })
    .map((row) => {
      const legacyMerged = String(row.referenceNo || '').trim().toUpperCase() === 'LEGACY MERGED'
        && String(row.collectedBy || '').trim().toLowerCase() === 'workbook opening balance';
      if (!legacyMerged) return row;
      const opening = (row.studentRollNo && openingByRoll.get(String(row.studentRollNo).trim()))
        || (row.studentName && openingByName.get(row.studentName.trim().toLocaleLowerCase()));
      if (!opening) return row;
      const cashAmount = Math.max(0, (Number(row.cashAmount) || 0) - (Number(opening.cashPaid) || 0));
      const onlineAmount = Math.max(0, (Number(row.onlineAmount) || 0) - (Number(opening.onlinePaid) || 0));
      return { ...row, amount: cashAmount + onlineAmount, cashAmount, onlineAmount };
    });
  const liveFees = liveFeeTransactions.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const feeCollected = openingFeesPaid + liveFees;
  const studentIds = new Set(feeOpening.map((row) => row.id));
  const isOpeningStudent = (row: typeof liveFeeTransactions[number]) => {
    if (row.studentId && studentIds.has(String(row.studentId))) return true;
    const roll = String(row.studentRollNo || '').replace(/^0+/, '');
    return !!roll && studentIds.has(`SG-OPEN-STUDENT-${roll}`);
  };
  const unmatchedLiveFees = liveFeeTransactions.filter((row) => !isOpeningStudent(row) || String(row.referenceNo || '').trim().toUpperCase() === 'LEGACY MERGED').reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const activeFeesCollected = activeRows.reduce((sum, row) => sum + (Number(row.totalPaid) || 0), 0) + unmatchedLiveFees;
  const activeFeesPending = openingCommitted - activeFeesCollected;

  const entries = data.entries.filter((entry) => active(entry) && entryIsWithinCutoff(entry));
  const verifiedBooks = data.booksCollections.filter((row) => {
    if (row.needsVerification) return false;
    const effectiveDate = String(row.date || row.effectiveAsOfDate || '').slice(0, 10);
    return !effectiveDate || effectiveDate <= cutoff;
  });
  const historicBooksCash = verifiedBooks.reduce((sum, row) => sum + (Number(row.cashPaid) || 0), 0);
  const historicBooksOnline = verifiedBooks.reduce((sum, row) => sum + (Number(row.onlinePaid) || 0), 0);
  const booksCash = historicBooksCash + entries.filter((entry) => entry.entryType === 'BOOKS_COLLECTION' && entry.channel === 'Cash').reduce((sum, entry) => sum + amountOf(entry), 0);
  const booksOnline = historicBooksOnline + entries.filter((entry) => entry.entryType === 'BOOKS_COLLECTION' && isOnline(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);
  const booksAndDress = booksCash + booksOnline;
  const liveCashFees = liveFeeTransactions.reduce((sum, row) => {
    const cashAmount = Number(row.cashAmount) || 0;
    const onlineAmount = Number(row.onlineAmount) || 0;
    const hasSplit = cashAmount > 0 || onlineAmount > 0;
    return sum + (hasSplit ? cashAmount : isCash(row.paymentMode) ? Number(row.amount) || 0 : 0);
  }, 0);
  const liveOnlineFees = liveFeeTransactions.reduce((sum, row) => {
    const cashAmount = Number(row.cashAmount) || 0;
    const onlineAmount = Number(row.onlineAmount) || 0;
    const hasSplit = cashAmount > 0 || onlineAmount > 0;
    return sum + (hasSplit ? onlineAmount : isOnline(row.paymentMode) ? Number(row.amount) || 0 : 0);
  }, 0);
  const openingCashFees = feeOpeningSnapshot.reduce((sum, row) => sum + (Number(row.cashPaid) || 0), 0);
  const openingOnlineFees = feeOpeningSnapshot.reduce((sum, row) => sum + (Number(row.onlinePaid) || 0), 0);

  const sumType = (type: GayatriFinanceEntry['entryType'], channel?: string) => entries
    .filter((entry) => entry.entryType === type && (!channel || entry.channel === channel))
    .reduce((sum, entry) => sum + amountOf(entry), 0);
  const miscCash = entries.filter((entry) => entry.entryType === 'MISC_COLLECTION' && entry.channel === 'Cash').reduce((sum, entry) => sum + amountOf(entry), 0);
  const miscOnline = entries.filter((entry) => entry.entryType === 'MISC_COLLECTION' && isOnline(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);
  const miscellaneousCollections = sumType('MISC_COLLECTION');
  const cashExpenses = sumType('SCHOOL_EXPENSE', 'Cash') + sumType('REFUND', 'Cash');
  const onlineExpenses = entries.filter((entry) => ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType) && isOnline(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);
  const cashHandovers = sumType('SCHOOL_HANDOVER', 'Cash');
  const onlineHandovers = entries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER' && isOnline(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);

  const openingBooksCash = verifiedBooks.filter((row) => {
    const effectiveDate = String(row.date || row.effectiveAsOfDate || '').slice(0, 10);
    return effectiveDate ? effectiveDate <= data.openingAsOf : !row.date;
  }).reduce((sum, row) => sum + (Number(row.cashPaid) || 0), 0);
  const openingBooksOnline = verifiedBooks.filter((row) => {
    const effectiveDate = String(row.date || row.effectiveAsOfDate || '').slice(0, 10);
    return effectiveDate ? effectiveDate <= data.openingAsOf : !row.date;
  }).reduce((sum, row) => sum + (Number(row.onlinePaid) || 0), 0);
  const openingMiscCash = entries.filter((entry) => entry.entryType === 'MISC_COLLECTION' && entry.dateIsSnapshot && isCash(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);
  const openingMiscOnline = entries.filter((entry) => entry.entryType === 'MISC_COLLECTION' && entry.dateIsSnapshot && isOnline(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);
  const isOpeningEntry = (entry: GayatriFinanceEntry) => entry.dateIsSnapshot || !entry.date || entry.date <= data.openingAsOf;
  const openingSchoolCashExpenses = entries.filter((entry) => isOpeningEntry(entry) && ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType) && isCash(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);
  const openingSchoolOnlineExpenses = entries.filter((entry) => isOpeningEntry(entry) && ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType) && isOnline(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);
  const openingCashHandovers = entries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER' && isOpeningEntry(entry) && isCash(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);
  const openingOnlineHandovers = entries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER' && isOpeningEntry(entry) && isOnline(entry.channel)).reduce((sum, entry) => sum + amountOf(entry), 0);

  const cashCollected = openingCashFees + booksCash + liveCashFees + miscCash;
  const onlineCollected = openingOnlineFees + booksOnline + liveOnlineFees + miscOnline;
  const cashInSchool = cashCollected - cashExpenses - cashHandovers;
  const onlineInSchool = onlineCollected - onlineExpenses - onlineHandovers;
  const openingCashInSchool = openingCashFees + openingBooksCash + openingMiscCash - openingSchoolCashExpenses - openingCashHandovers;
  const openingOnlineInSchool = openingOnlineFees + openingBooksOnline + openingMiscOnline - openingSchoolOnlineExpenses - openingOnlineHandovers;

  const investorExpenses = entries.filter((entry) => entry.entryType === 'INVESTOR_EXPENSE');
  const investorContributions = entries.filter((entry) => entry.entryType === 'INVESTOR_CONTRIBUTION');
  const investorFundedExpenses = investorExpenses.reduce((sum, entry) => sum + amountOf(entry), 0);
  const investorExpenseAttribution: Record<GayatriInvestor, number> = { Jagadish: 0, Rajesh: 0, Jaipal: 0 };
  const investorExpensePools: GayatriFinanceSummary['investorExpensePools'] = [];
  let unattributedInvestorExpenses = 0;
  const historicalUnassignedByHolder = new Map<GayatriInvestor, GayatriFinanceEntry[]>();
  investorExpenses.forEach((entry) => {
    if (INVESTORS.includes(entry.investor as GayatriInvestor)) {
      investorExpenseAttribution[entry.investor as GayatriInvestor] += amountOf(entry);
      return;
    }
    if (entry.historicalSettled && entry.contributionAlreadyRecorded && INVESTORS.includes(entry.holder as GayatriInvestor)) {
      const holder = entry.holder as GayatriInvestor;
      historicalUnassignedByHolder.set(holder, [...(historicalUnassignedByHolder.get(holder) || []), entry]);
      return;
    }
    unattributedInvestorExpenses += amountOf(entry);
  });
  historicalUnassignedByHolder.forEach((poolEntries, holder) => {
    const poolAmount = poolEntries.reduce((sum, entry) => sum + amountOf(entry), 0);
    const allocations: Record<GayatriInvestor, number> = { Jagadish: 0, Rajesh: 0, Jaipal: 0 };
    let remainingPool = poolAmount;
    // Historical PDF rows identify who paid the expense, while transfer rows identify
    // who originally supplied that holder's shared funding pool. Keep the itemized rows
    // intact; attribute the pool at holder level because the PDF does not link funders
    // to individual receipts.
    const sourceTransfers = entries
      .filter((entry) => entry.entryType === 'INVESTOR_TRANSFER' && entry.historicalSettled && entry.transferTo === holder && entry.investor && entry.investor !== holder)
      .reduce((totals, entry) => {
        const source = entry.investor as GayatriInvestor;
        totals[source] += amountOf(entry);
        return totals;
      }, { Jagadish: 0, Rajesh: 0, Jaipal: 0 } as Record<GayatriInvestor, number>);
    INVESTORS.forEach((source) => {
      const allocated = Math.min(remainingPool, sourceTransfers[source]);
      allocations[source] += allocated;
      investorExpenseAttribution[source] += allocated;
      remainingPool -= allocated;
    });
    allocations[holder] += remainingPool;
    investorExpenseAttribution[holder] += remainingPool;
    investorExpensePools.push({ holder, amount: poolAmount, entryCount: poolEntries.length, allocations });
  });
  const totalInvestorContributions = investorContributions.reduce((sum, entry) => sum + amountOf(entry), 0);
  const notPreviouslyContributedExpenses = investorExpenses.filter((entry) => !entry.contributionAlreadyRecorded).reduce((sum, entry) => sum + amountOf(entry), 0);
  const grossInvestorInvestment = totalInvestorContributions + notPreviouslyContributedExpenses;
  const schoolCollectionsTaken = sumType('SCHOOL_HANDOVER');
  const netInvestmentMade = grossInvestorInvestment - schoolCollectionsTaken;
  const totalSchoolExpenses = cashExpenses + onlineExpenses + entries
    .filter((entry) => ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType) && !['Cash', 'Online'].includes(entry.channel))
    .reduce((sum, entry) => sum + amountOf(entry), 0);
  const totalActualExpenses = totalSchoolExpenses + investorFundedExpenses;
  const paidForecastsByCutoff = new Set(entries.filter((entry) => entry.projectedExpenseId).map((entry) => entry.projectedExpenseId as string));
  const pendingForecasts = data.forecasts.filter((row) => isGayatriForecastPendingAtCutoff(row, cutoff, paidForecastsByCutoff)).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const projectedProjectExpenditure = totalActualExpenses + pendingForecasts;

  const totalCollectionsReceived = feeCollected + booksAndDress + miscellaneousCollections;
  const expectedGrossCollections = openingCommitted + cancelledCollections + booksAndDress + miscellaneousCollections;
  const netInvestmentRequired = projectedProjectExpenditure - expectedGrossCollections;
  const remainingInvestment = netInvestmentRequired - netInvestmentMade;
  const targets = allocateInvestorTargets(netInvestmentRequired);

  // Contributions and direct investor expenses are attributed to the original funder.
  // Transfers only move custody; they never add to investment or expenditure.
  const investorRows = INVESTORS.map((name) => {
    const fundedExpense = investorExpenses.filter((entry) => entry.investor === name && !entry.contributionAlreadyRecorded).reduce((sum, entry) => sum + amountOf(entry), 0);
    const contributionEntries = investorContributions.filter((entry) => entry.investor === name);
    const contribution = contributionEntries.reduce((sum, entry) => sum + amountOf(entry), 0);
    const collectionsTaken = entries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER' && entry.investor === name).reduce((sum, entry) => sum + amountOf(entry), 0);
    const transfersIn = entries.filter((entry) => entry.entryType === 'INVESTOR_TRANSFER' && entry.transferTo === name && !entry.historicalSettled).reduce((sum, entry) => sum + amountOf(entry), 0);
    const transfersOut = entries.filter((entry) => entry.entryType === 'INVESTOR_TRANSFER' && entry.holder === name && !entry.historicalSettled).reduce((sum, entry) => sum + amountOf(entry), 0);
    const paidByHolder = investorExpenses.filter((entry) => entry.holder === name && entry.contributionAlreadyRecorded && !entry.historicalSettled).reduce((sum, entry) => sum + amountOf(entry), 0);
    const availableContributions = contributionEntries.filter((entry) => !entry.historicalSettled && !!entry.holder).reduce((sum, entry) => sum + amountOf(entry), 0);
    const unspentFunds = availableContributions + transfersIn - transfersOut - paidByHolder;
    const grossInvested = fundedExpense + contribution;
    const netInvested = grossInvested - collectionsTaken;
    return {
      name,
      share: INVESTOR_SHARES[name],
      grossInvested,
      collectionsTaken,
      netInvested,
      requiredInvestment: targets[name],
      remainingInvestment: targets[name] - netInvested,
      monthlyAverage: monthsRemaining > 0 ? Math.round((targets[name] - netInvested) / monthsRemaining) : 0,
      unspentFunds,
    };
  });

  const independentlyCalculatedRemaining = pendingForecasts - activeFeesPending - cashInSchool - onlineInSchool - investorRows.reduce((sum, row) => sum + row.unspentFunds, 0);
  const checks = [
    { label: 'Fee cash/online split', expected: feeCollected, actual: openingCashFees + openingOnlineFees + liveCashFees + liveOnlineFees },
    { label: 'Cash account', expected: cashCollected - cashExpenses - cashHandovers, actual: cashInSchool },
    { label: 'Online account', expected: onlineCollected - onlineExpenses - onlineHandovers, actual: onlineInSchool },
    { label: 'Investor account total', expected: grossInvestorInvestment - schoolCollectionsTaken, actual: investorRows.reduce((sum, row) => sum + row.netInvested, 0) },
    { label: 'Investor expense detail allocation', expected: investorFundedExpenses, actual: Object.values(investorExpenseAttribution).reduce((sum, amount) => sum + amount, 0) + unattributedInvestorExpenses },
    { label: 'Unattributed investor expenses', expected: 0, actual: unattributedInvestorExpenses },
    { label: 'Investor account gross total', expected: grossInvestorInvestment, actual: investorRows.reduce((sum, row) => sum + row.grossInvested, 0) },
    { label: 'School expense ledger total', expected: totalSchoolExpenses, actual: entries.filter((entry) => ['SCHOOL_EXPENSE', 'REFUND'].includes(entry.entryType)).reduce((sum, entry) => sum + amountOf(entry), 0) },
    { label: 'School handover detail total', expected: schoolCollectionsTaken, actual: entries.filter((entry) => entry.entryType === 'SCHOOL_HANDOVER').reduce((sum, entry) => sum + amountOf(entry), 0) },
    { label: 'Cash transaction balance', expected: cashCollected - cashExpenses - cashHandovers, actual: cashInSchool },
    { label: 'Online transaction balance', expected: onlineCollected - onlineExpenses - onlineHandovers, actual: onlineInSchool },
    { label: 'Pending forecast records', expected: pendingForecasts, actual: data.forecasts.filter((row) => row.status === 'PENDING').reduce((sum, row) => sum + (Number(row.amount) || 0), 0) },
    { label: 'Investor funding shares', expected: netInvestmentRequired, actual: investorRows.reduce((sum, row) => sum + row.requiredInvestment, 0) },
    { label: 'Project cost', expected: totalActualExpenses + pendingForecasts, actual: projectedProjectExpenditure },
    { label: 'Independent remaining-funding check', expected: remainingInvestment, actual: independentlyCalculatedRemaining },
  ].map((check) => ({ ...check, difference: check.actual - check.expected, status: Math.abs(check.actual - check.expected) < 0.5 ? 'OK' as const : 'REVIEW' as const }));

  return {
    activeCommittedFees: openingCommitted,
    feesCollected: feeCollected,
    cancelledStudentCollections: cancelledCollections,
    activeFeesCollected,
    activeFeesPending,
    booksAndDress,
    miscellaneousCollections,
    totalCollectionsReceived,
    expectedGrossCollections,
    cashCollected,
    onlineCollected,
    cashExpenses,
    onlineExpenses,
    cashHandovers,
    onlineHandovers,
    cashInSchool,
    onlineInSchool,
    openingCashInSchool,
    openingOnlineInSchool,
    investorFundedExpenses,
    investorExpenseAttribution,
    investorExpensePools,
    unattributedInvestorExpenses,
    totalActualExpenses,
    pendingForecasts,
    projectedProjectExpenditure,
    netInvestmentRequired,
    grossInvestorInvestment,
    schoolCollectionsTaken,
    netInvestmentMade,
    remainingInvestment,
    unspentInvestorFunds: investorRows.reduce((sum, row) => sum + row.unspentFunds, 0),
    reconciliationChecks: checks,
    investors: investorRows,
  };
}

/** The short list the office chooses from. */
export const GAYATRI_SPEND_TYPES = ['Salary', 'Rapido and travel', 'Stationery and printing', 'Cleaning and garbage', 'Repairs', 'Water and electricity', 'Pooja and functions', 'Food and tea', 'Taxes and municipality', 'Training and workshop', 'Fee refund', 'Other'];
const SPEND_WORDS: Array<[RegExp, string]> = [
  [/refund/, 'Fee refund'], [/salar|\(sal\)/, 'Salary'], [/rapido|uber|transport|field exp/, 'Rapido and travel'], [/water bill|electric|current bill|water can/, 'Water and electricity'],
  [/pooja|flower|coconut|bonal|ganesh|nimarj|independ|teachers day|gifts|smoke bomb|tent|function|orentation|orientation|panthul/, 'Pooja and functions'],
  [/garb|clean|sanit|mosq|ant powder|house keep/, 'Cleaning and garbage'], [/tax|muncip|municip|meo office/, 'Taxes and municipality'], [/workshop|training/, 'Training and workshop'],
  [/plumb|repair|mestri|wash basin|iron rod|cctv|cells/, 'Repairs'], [/tea|snack|chocolate|sweet|glasses/, 'Food and tea'], [/station|register|rigester|marker|chart|paper|printer|print/, 'Stationery and printing'],
];
/** Old entries were typed freely ("GARBBAGE", "UBER CHARGERS"). This only groups them for reading; nothing saved changes. */
export function gayatriSpendType(category: string): string {
  const text = String(category || '').trim(), known = GAYATRI_SPEND_TYPES.find((name) => name.toLowerCase() === text.toLowerCase());
  return known || SPEND_WORDS.find(([words]) => words.test(text.toLowerCase()))?.[1] || 'Other';
}
