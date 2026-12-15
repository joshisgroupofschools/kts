export type GayatriInvestor = 'Jagadish' | 'Rajesh' | 'Jaipal';
export type GayatriChannel = 'Cash' | 'Online' | 'Other' | 'Unknown';

export interface GayatriFinanceAudit {
  id: string;
  entryId: string;
  action: 'UPDATE' | 'CANCEL';
  changedAt: string;
  changedBy?: string;
  beforeJson: string;
  afterJson: string;
  changeSummary: string;
}
export type GayatriEntryType =
  | 'MISC_COLLECTION'
  | 'BOOKS_COLLECTION'
  | 'SCHOOL_EXPENSE'
  | 'REFUND'
  | 'INVESTOR_CONTRIBUTION'
  | 'INVESTOR_EXPENSE'
  | 'SCHOOL_HANDOVER'
  | 'INVESTOR_TRANSFER';

export interface GayatriStudentOpening {
  id: string;
  studentName: string;
  className: string;
  isActive: boolean;
  committedFees: number;
  cashPaid: number;
  onlinePaid: number;
  totalPaid: number;
  remarks?: string;
  sourceRef?: string;
  sourceKey?: string;
}

export interface GayatriStudentReceiptReference {
  id: string;
  studentId: string;
  sourceKey: string;
  receiptNumbers: string;
  paymentDates: string;
  sourceRef?: string;
}

export interface GayatriStudentChange {
  id: string;
  studentId: string;
  effectiveDate: string;
  isActive?: boolean;
  committedFees?: number;
  remarks?: string;
  sourceRef?: string;
  sourceKey?: string;
}

export interface GayatriBooksCollection {
  id: string;
  date?: string;
  effectiveAsOfDate?: string;
  receiptReference?: string;
  cashPaid: number;
  onlinePaid: number;
  remarks?: string;
  sourceRef?: string;
  sourceKey?: string;
  needsVerification?: boolean;
}

export interface GayatriFinanceEntry {
  id: string;
  date: string;
  entryType: GayatriEntryType;
  category: string;
  amount: number;
  channel: GayatriChannel;
  paidTo?: string;
  receivedFrom?: string;
  investor?: GayatriInvestor;
  transferTo?: GayatriInvestor;
  holder?: GayatriInvestor;
  againstDate?: string;
  remarks: string;
  sourceRef?: string;
  sourceKey?: string;
  dateIsSnapshot?: boolean;
  projectedExpenseId?: string;
  contributionAlreadyRecorded?: boolean;
  historicalSettled?: boolean;
  needsVerification?: boolean;
  isCancelled?: boolean;
  cancelledAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GayatriForecast {
  id: string;
  month: string;
  category: string;
  description: string;
  amount: number;
  status: 'PENDING' | 'PAID' | 'CANCELLED';
  paidEntryId?: string;
  paymentAttempt?: number;
  updatedAt?: string;
}

export interface GayatriFinanceData {
  openingAsOf: string;
  accountingCutoff?: string;
  studentOpening: GayatriStudentOpening[];
  studentChanges?: GayatriStudentChange[];
  studentReceiptReferences?: GayatriStudentReceiptReference[];
  feeTransactions: Array<{ id: string; date: string; amount: number; paymentMode: string; cashAmount?: number; onlineAmount?: number; studentId?: string; studentName?: string; studentRollNo?: string; receiptNo?: string; referenceNo?: string; collectedBy?: string; idempotencyKey?: string; isCancelled?: boolean }>;
  booksCollections: GayatriBooksCollection[];
  entries: GayatriFinanceEntry[];
  forecasts: GayatriForecast[];
  auditHistory?: GayatriFinanceAudit[];
}

export interface GayatriFinanceSummary {
  activeCommittedFees: number;
  feesCollected: number;
  cancelledStudentCollections: number;
  activeFeesCollected: number;
  activeFeesPending: number;
  booksAndDress: number;
  miscellaneousCollections: number;
  totalCollectionsReceived: number;
  expectedGrossCollections: number;
  cashCollected: number;
  onlineCollected: number;
  cashExpenses: number;
  onlineExpenses: number;
  cashHandovers: number;
  onlineHandovers: number;
  cashInSchool: number;
  onlineInSchool: number;
  openingCashInSchool: number;
  openingOnlineInSchool: number;
  investorFundedExpenses: number;
  investorExpenseAttribution: Record<GayatriInvestor, number>;
  investorExpensePools: Array<{
    holder: GayatriInvestor;
    amount: number;
    entryCount: number;
    allocations: Record<GayatriInvestor, number>;
  }>;
  unattributedInvestorExpenses: number;
  totalActualExpenses: number;
  pendingForecasts: number;
  projectedProjectExpenditure: number;
  netInvestmentRequired: number;
  grossInvestorInvestment: number;
  schoolCollectionsTaken: number;
  netInvestmentMade: number;
  remainingInvestment: number;
  unspentInvestorFunds: number;
  reconciliationChecks: Array<{ label: string; expected: number; actual: number; difference: number; status: 'OK' | 'REVIEW' }>;
  investors: Array<{
    name: GayatriInvestor;
    share: number;
    grossInvested: number;
    collectionsTaken: number;
    netInvested: number;
    requiredInvestment: number;
    remainingInvestment: number;
    monthlyAverage: number;
    unspentFunds: number;
  }>;
}
