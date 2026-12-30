import { readFileSync } from 'node:fs';
import vm from 'node:vm';

class MockSheet {
  rows: unknown[][];
  constructor(headers: string[] = []) { this.rows = headers.length ? [headers] : []; }
  getDataRange() { return { getValues: () => this.rows.map((row) => [...row]) }; }
  getLastColumn() { return this.rows[0]?.length || 0; }
  getLastRow() { return this.rows.length; }
  getRange(row: number, column: number, numRows = 1, numColumns = 1) {
    return {
      getValues: () => Array.from({ length: numRows }, (_, r) => Array.from({ length: numColumns }, (_, c) => this.rows[row - 1 + r]?.[column - 1 + c] ?? '')),
      setValues: (values: unknown[][]) => values.forEach((valuesRow, r) => { while (this.rows.length <= row - 1 + r) this.rows.push([]); valuesRow.forEach((value, c) => { this.rows[row - 1 + r][column - 1 + c] = value; }); }),
      setValue: (value: unknown) => { while (this.rows.length < row) this.rows.push([]); this.rows[row - 1][column - 1] = value; return { setFontWeight: () => ({ setBackground: () => ({}) }) }; },
      setFontWeight: () => ({ setBackground: () => ({}) }),
      setBackground: () => ({ setFontWeight: () => ({}) }),
    };
  }
  appendRow(row: unknown[]) { this.rows.push([...row]); }
  setFrozenRows() {}
}

class MockSpreadsheet {
  sheets = new Map<string, MockSheet>();
  getSheetByName(name: string) { return this.sheets.get(name) || null; }
  insertSheet(name: string) { const sheet = new MockSheet(); this.sheets.set(name, sheet); return sheet; }
}

const spreadsheet = new MockSpreadsheet();
const context = {
  console,
  SpreadsheetApp: { openById: () => spreadsheet, flush() {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {}, deleteProperty() {} }) },
  ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: (value: string) => ({ getContent: () => value, setMimeType() { return this; } }) },
  Session: { getActiveUser: () => ({ getEmail: () => 'isolated-test@example.invalid' }) },
  Utilities: { formatDate: () => '2026', getUuid: (() => { let serial = 0; return () => `isolated-uuid-${++serial}`; })() },
};
vm.runInNewContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), context);
const api = context as typeof context & Record<string, any>;
const respond = (result: any) => JSON.parse(result.getContent());

// Exercise the Kakatiya receipt slip update on isolated Sheets fixtures.
const slipSpreadsheet = new MockSpreadsheet();
api.configureSchool({ schoolId: 'KAKATIYA' });
api.ensureTabsExist(slipSpreadsheet);
api.upsertRows(slipSpreadsheet.getSheetByName('Transactions'), 1, [{
  id: 'isolated-slip-1', receiptNo: 'TEST-001', studentId: 'isolated-student',
  slipGiven: false, permissionUpdated: false, permissionDate: ''
}]);
const invalidSlipDate = respond(api.updateTransactionSlipHandler(slipSpreadsheet, {
  transactionId: 'isolated-slip-1', slipGiven: true, permissionDate: '2026-02-31'
}));
if (invalidSlipDate.success) throw new Error('Backend accepted an impossible permission date for a receipt slip.');
const validSlipDate = respond(api.updateTransactionSlipHandler(slipSpreadsheet, {
  transactionId: 'isolated-slip-1', slipGiven: true, permissionDate: '2026-12-24'
}));
if (!validSlipDate.success || validSlipDate.data.transaction.permissionDate !== '2026-12-24') throw new Error('Backend did not save the receipt permission date.');
const slipAudit = slipSpreadsheet.getSheetByName('AuditLog');
if (!slipAudit || slipAudit.rows.length !== 2 || slipAudit.rows[1][slipAudit.rows[0].indexOf('action')] !== 'UPDATE_TRANSACTION_SLIP') throw new Error('Receipt slip update was not audited.');

const first = { id: 'isolated-edit-1', date: '2026-12-09', entryType: 'SCHOOL_EXPENSE', category: 'Repairs', amount: 1000, channel: 'Cash', paidTo: 'Vendor', remarks: 'Original test entry' };
const add = respond(api.gayatriSaveEntry(spreadsheet, { entry: first }));
if (!add.success) throw new Error(`Isolated create failed: ${add.error}`);

const invalid = respond(api.gayatriSaveEntry(spreadsheet, { updateExisting: true, entry: { ...first, channel: 'Bogus', amount: -5 } }));
if (invalid.success) throw new Error('Backend accepted an invalid amount/payment mode.');
const invalidCalendarDate = respond(api.gayatriSaveEntry(spreadsheet, { entry: { ...first, id: 'invalid-date', date: '2026-02-31' } }));
if (invalidCalendarDate.success) throw new Error('Backend accepted an impossible calendar date.');
const missingPayee = respond(api.gayatriSaveEntry(spreadsheet, { entry: { ...first, id: 'missing-payee', paidTo: '' } }));
if (missingPayee.success) throw new Error('Backend accepted a school expense without a payee.');

const changed = { ...first, amount: 1250, remarks: 'Corrected test entry' };
const update = respond(api.gayatriSaveEntry(spreadsheet, { updateExisting: true, entry: changed }));
if (!update.success || update.data.entry.amount !== 1250) throw new Error(`Isolated update failed: ${update.error}`);
const audit = spreadsheet.getSheetByName('SG_FinanceAudit');
if (!audit || audit.rows.length !== 2) throw new Error('Edit did not write exactly one isolated audit row.');
const auditHeaders = audit.rows[0] as string[];
const auditRow = Object.fromEntries(auditHeaders.map((header, i) => [header, audit.rows[1][i]]));
if (auditRow.action !== 'UPDATE' || JSON.parse(String(auditRow.beforeJson)).amount !== 1000 || JSON.parse(String(auditRow.afterJson)).amount !== 1250) throw new Error('Audit row does not preserve both old and corrected values.');

const cancelled = respond(api.gayatriCancelEntry(spreadsheet, { entryId: first.id }));
if (!cancelled.success) throw new Error(`Isolated cancellation failed: ${cancelled.error}`);
if (Number(audit.rows.length) !== 3 || audit.rows[2][auditHeaders.indexOf('action')] !== 'CANCEL') throw new Error('Cancellation audit row was not recorded.');
if (JSON.parse(String(audit.rows[2][auditHeaders.indexOf('beforeJson')])).isCancelled) throw new Error('Cancellation audit did not preserve the original active state.');
if (JSON.parse(String(audit.rows[2][auditHeaders.indexOf('afterJson')])).isCancelled !== true) throw new Error('Cancellation audit did not preserve the cancelled state.');
const cancelledEdit = respond(api.gayatriSaveEntry(spreadsheet, { updateExisting: true, entry: changed }));
if (cancelledEdit.success) throw new Error('Backend allowed editing a cancelled transaction.');
const snapshotEntry = { ...first, id: 'isolated-snapshot', dateIsSnapshot: true, sourceRef: 'test opening', sourceKey: 'test:opening' };
const addedSnapshot = respond(api.gayatriSaveEntry(spreadsheet, { entry: snapshotEntry }));
if (!addedSnapshot.success) throw new Error('Could not create isolated opening snapshot fixture.');
const snapshotEdit = respond(api.gayatriSaveEntry(spreadsheet, { updateExisting: true, entry: { ...snapshotEntry, amount: 2000 } }));
if (!snapshotEdit.success || snapshotEdit.data.entry.amount !== 2000) throw new Error('Backend did not allow an audited edit of an opening snapshot row.');
const auditRead = respond(api.gayatriGetFinanceData(spreadsheet));
if (!Array.isArray(auditRead.data.auditHistory) || auditRead.data.auditHistory.length !== 3) throw new Error(`Audit history is not returned to the frontend: ${JSON.stringify(auditRead.data.auditHistory)}`);

const savedForecast = respond(api.gayatriSaveForecast(spreadsheet, { forecast: { id: 'isolated-forecast', month: '2027-01', category: 'Rent', description: 'Isolated rent forecast', amount: 2500, status: 'PENDING' } }));
if (!savedForecast.success) throw new Error(`Could not create isolated forecast: ${savedForecast.error}`);
const payment = { forecastId: 'isolated-forecast', date: '2027-01-05', channel: 'Cash', paidTo: 'Test landlord', remarks: 'Isolated forecast payment' };
const paidForecast = respond(api.gayatriPayForecast(spreadsheet, payment));
if (!paidForecast.success || paidForecast.data.forecast.paymentAttempt !== 1) throw new Error(`Isolated forecast payment failed: ${paidForecast.error}`);
const duplicatePayment = respond(api.gayatriPayForecast(spreadsheet, payment));
if (!duplicatePayment.success || !duplicatePayment.data.duplicateDetected) throw new Error('Repeated forecast payment was not idempotently rejected.');
const cancelledPayment = respond(api.gayatriCancelEntry(spreadsheet, { entryId: paidForecast.data.entry.id }));
if (!cancelledPayment.success) throw new Error('Could not cancel the isolated forecast payment.');
const forecastAfterCancel = spreadsheet.getSheetByName('SG_Forecasts');
const forecastRows = api.getSheetDataAsJson(forecastAfterCancel);
if (forecastRows[0].status !== 'PENDING' || forecastRows[0].paidEntryId) throw new Error('Cancelling a forecast payment did not reopen its forecast.');
const repaidForecast = respond(api.gayatriPayForecast(spreadsheet, payment));
if (!repaidForecast.success || repaidForecast.data.forecast.paymentAttempt !== 2 || repaidForecast.data.entry.id === paidForecast.data.entry.id) throw new Error('Reopened forecast did not create a new unique payment attempt.');

// An old page must not reopen a paid expense.
if (respond(api.gayatriSaveForecast(spreadsheet, { forecast: { id: 'isolated-forecast', month: '2027-01', category: 'Rent', description: 'Old page', amount: 2500, status: 'PENDING' } })).success) throw new Error('A paid forecast was opened again by an old page.');
// The save stopped after the expense was written: the next try finishes it with the same expense.
const forecastTab = spreadsheet.getSheetByName('SG_Forecasts');
api.upsertRows(forecastTab, 1, [{ ...repaidForecast.data.forecast, status: 'PENDING', paidEntryId: '', paymentAttempt: 1 }]);
const finishedForecast = respond(api.gayatriPayForecast(spreadsheet, payment));
if (!finishedForecast.success || finishedForecast.data.entry.id !== repaidForecast.data.entry.id || finishedForecast.data.forecast.status !== 'PAID') throw new Error('A half saved forecast payment could not be finished.');
if (api.getSheetDataAsJson(spreadsheet.getSheetByName('SG_FinanceEntries')).filter((row: any) => row.projectedExpenseId === 'isolated-forecast' && String(row.isCancelled) !== 'true').length !== 1) throw new Error('A half saved forecast payment was counted twice.');
// An edit keeps the count of earlier payments.
respond(api.gayatriCancelEntry(spreadsheet, { entryId: repaidForecast.data.entry.id }));
const editedForecast = respond(api.gayatriSaveForecast(spreadsheet, { forecast: { id: 'isolated-forecast', month: '2027-01', category: 'Rent', description: 'Edited', amount: 2600, status: 'PENDING' } }));
if (!editedForecast.success || Number(editedForecast.data.forecast.paymentAttempt) !== 2) throw new Error('An edited forecast lost its payment count.');
const paidAfterEdit = respond(api.gayatriPayForecast(spreadsheet, payment));
if (!paidAfterEdit.success || paidAfterEdit.data.entry.id === repaidForecast.data.entry.id) throw new Error('An edited forecast could not be paid.');

// Online books money goes to the handover list by itself, and leaves it when the entry becomes cash.
api.configureSchool({ schoolId: 'SRI_GAYATRI' });
(context as any).CacheService = { getScriptCache: () => ({ get: () => null, put() {}, remove() {} }) };
const booksEntry = { id: 'isolated-books', date: '2026-12-20', entryType: 'BOOKS_COLLECTION', category: 'Books', amount: 700, channel: 'Online', paidTo: 'Parent', remarks: 'Isolated books' };
const handoverOf = () => api.getSheetDataAsJson(spreadsheet.getSheetByName('SG_FinanceEntries')).find((row: any) => row.sourceKey === 'AUTO-ONLINE:ENTRY:isolated-books');
if (!respond(api.gayatriSaveEntry(spreadsheet, { entry: booksEntry })).success || Number(handoverOf()?.amount) !== 700) throw new Error('Online books money was not handed over by itself.');
if (!respond(api.gayatriSaveEntry(spreadsheet, { updateExisting: true, entry: { ...booksEntry, channel: 'Cash' } })).success || String(handoverOf()?.isCancelled) !== 'true') throw new Error('The automatic handover stayed after the money was changed to cash.');
api.configureSchool({ schoolId: 'KAKATIYA' });

const refusedImport = respond(api.gayatriCommitImport(spreadsheet, { importId: 'isolated-batch', reviewConfirmed: false }));
if (refusedImport.success) throw new Error('Backend accepted a historical import without review confirmation.');
const openingFixture = { id: 'isolated-opening-student', sourceKey: 'test:student:1', studentName: 'Isolated fixture', className: 'Test', isActive: true, committedFees: 100, cashPaid: 0, onlinePaid: 0, totalPaid: 0 };
const existingBooks = spreadsheet.insertSheet('SG_BooksDressHistory');
existingBooks.appendRow(['id', 'date', 'receiptReference', 'cashPaid', 'onlinePaid', 'remarks', 'sourceRef', 'sourceKey']);
existingBooks.appendRow(['live-book-1', '', 'BOOK-100', 250, 750, 'Pre-existing exact receipt', '', '']);
existingBooks.appendRow(['live-book-2', '', 'BOOK-OLD', 0, 80, 'Undated unmatched receipt', '', '']);
const approvedImport = respond(api.gayatriCommitImport(spreadsheet, {
  importId: 'isolated-batch', sourceName: 'test only', sourceHash: 'fixture-hash', openingAsOf: '2026-12-08', reviewConfirmed: true,
  studentOpening: [openingFixture], booksCollections: [
    { id: 'workbook-exact-book', receiptReference: 'BOOK-100', cashPaid: 250, onlinePaid: 750, sourceKey: 'test:book:exact' },
    { id: 'workbook-new-book', receiptReference: 'BOOK-101', cashPaid: 500, onlinePaid: 0, sourceKey: 'test:book:new' },
  ], entries: [], forecasts: [],
}));
if (!approvedImport.success || approvedImport.data.counts.studentOpening.added !== 1) throw new Error('Isolated confirmed import did not add its fixture.');
if (approvedImport.data.counts.booksCollections.added !== 1 || approvedImport.data.counts.booksCollections.skippedDuplicate !== 1 || existingBooks.rows.length !== 4) throw new Error('Historical book import duplicated a receipt number already present in the books ledger.');
const verificationIndex = (existingBooks.rows[0] as string[]).indexOf('needsVerification');
if (verificationIndex < 0 || existingBooks.rows[2][verificationIndex] !== true) throw new Error('Unmatched undated live books receipts were not flagged for date verification.');
const duplicateImport = respond(api.gayatriCommitImport(spreadsheet, {
  importId: 'isolated-batch', sourceName: 'test only', sourceHash: 'fixture-hash', openingAsOf: '2026-12-08', reviewConfirmed: true,
  studentOpening: [{ ...openingFixture, committedFees: 999 }], booksCollections: [], entries: [], forecasts: [],
}));
if (!duplicateImport.success || !duplicateImport.data.alreadyImported) throw new Error('Repeated import was not detected.');
const openingSheet = spreadsheet.getSheetByName('SG_FeeOpening');
const openingRecord = Object.fromEntries((openingSheet.rows[0] as string[]).map((header, i) => [header, openingSheet.rows[1][i]]));
if (openingRecord.committedFees !== 100 || openingSheet.rows.length !== 2) throw new Error('Duplicate import overwrote or duplicated the opening student.');
const metadata = { id: 'isolated-receipt-ref-1', studentId: openingFixture.id, sourceKey: openingFixture.sourceKey, receiptNumbers: '11, 12', paymentDates: '2026-06-01, 2026-07-01', sourceRef: 'Isolated workbook row 1' };
const savedMetadata = respond(api.gayatriStoreStudentReceiptReferences(spreadsheet, { reviewConfirmed: true, references: [metadata] }));
if (!savedMetadata.success || savedMetadata.data.added !== 1) throw new Error(`Isolated receipt metadata save failed: ${savedMetadata.error}`);
const repeatedMetadata = respond(api.gayatriStoreStudentReceiptReferences(spreadsheet, { reviewConfirmed: true, references: [metadata] }));
if (!repeatedMetadata.success || repeatedMetadata.data.skipped !== 1 || repeatedMetadata.data.saved !== 0) throw new Error('Receipt metadata import is not idempotent.');
const beforeBadMetadata = openingSheet.rows.map((row) => [...row]);
const rejectedMetadata = respond(api.gayatriStoreStudentReceiptReferences(spreadsheet, { reviewConfirmed: true, references: [{ ...metadata, studentId: 'not-a-student' }] }));
if (rejectedMetadata.success || openingSheet.rows.length !== beforeBadMetadata.length || JSON.stringify(openingSheet.rows) !== JSON.stringify(beforeBadMetadata)) throw new Error('Invalid receipt metadata changed the student fee records.');
const readMetadata = respond(api.gayatriGetFinanceData(spreadsheet));
if (!Array.isArray(readMetadata.data.studentReceiptReferences) || readMetadata.data.studentReceiptReferences.length !== 1 || readMetadata.data.studentReceiptReferences[0].receiptNumbers !== metadata.receiptNumbers) throw new Error('Receipt reference metadata is not returned by the finance data API.');
if ([...spreadsheet.sheets.keys()].some((name) => !name.startsWith('SG_'))) throw new Error('Sri Gayatri operations created a non-Sri-Gayatri tab.');

const legacyReadSpreadsheet = new MockSpreadsheet();
const legacyTransactionSheet = new MockSheet(['id', 'date', 'amount', 'paymentMode', 'cashAmount', 'onlineAmount', 'studentId', 'studentName', 'studentRollNo', 'receiptNo', 'referenceNo', 'collectedBy', 'isCancelled']);
legacyTransactionSheet.appendRow(['sgopening_005', '2026-12-10 12:00', 23000, 'Other', 14700, 8300, 'student-5', 'SAMPLE CHILD A', 5, 'SGS-2026-00005', 'LEGACY MERGED', 'Workbook opening balance', false]);
legacyReadSpreadsheet.sheets.set('SG_Transactions', legacyTransactionSheet);
api.configureSchool({ schoolId: 'SRI_GAYATRI' });
const legacyRead = respond(api.gayatriGetFinanceData(legacyReadSpreadsheet));
const returnedLegacy = legacyRead.data.feeTransactions[0];
if (returnedLegacy.referenceNo !== 'LEGACY MERGED' || returnedLegacy.collectedBy !== 'Workbook opening balance' || returnedLegacy.studentRollNo !== '5') throw new Error('Finance data API omitted fields needed to distinguish merged legacy receipts from new receipts.');

const repairSpreadsheet = new MockSpreadsheet();
repairSpreadsheet.insertSheet('SG_FinanceImportBatches').appendRow(['id', 'importedAt', 'sourceName', 'sourceHash', 'recordCountsJson', 'reviewConfirmed']);
repairSpreadsheet.getSheetByName('SG_FinanceImportBatches')!.appendRow(['approved-opening', 'now', 'test', 'hash', '{}', true]);
const repairSheet = new MockSheet(['id', 'month', 'category', 'description', 'amount', 'status', 'paidEntryId', 'paymentAttempt', 'updatedAt']);
const months = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'];
months.forEach((month, index) => {
  repairSheet.appendRow([`SG-FC-${month}-SALARIES`, month, 'Salaries', 'salary', index === 0 ? 142381 : 140000, 'PENDING', '', '', '']);
  repairSheet.appendRow([`SG-FC-${month}-RENT`, month, 'Rent', 'rent', 5000, 'PENDING', '', '', '']);
  repairSheet.appendRow([`SG-FC-${month}-MISCELLANEOUS`, month, 'Miscellaneous', 'misc', 5000, 'PENDING', '', '', '']);
});
repairSheet.appendRow(['SG-FC-SCHOOL-ACQUISITION', '2026-12', 'School acquisition', 'acquisition', 2000000, 'PENDING', '', '', '']);
repairSpreadsheet.sheets.set('SG_Forecasts', repairSheet);
const forecastRepair = respond(api.gayatriRepairOpeningForecasts(repairSpreadsheet, { reviewConfirmed: true }));
if (!forecastRepair.success || forecastRepair.data.forecasts !== 25 || forecastRepair.data.pendingTotal !== 3322381) throw new Error(`Isolated forecast repair failed: ${forecastRepair.error}`);
const repeatedRepair = respond(api.gayatriRepairOpeningForecasts(repairSpreadsheet, { reviewConfirmed: true }));
if (!repeatedRepair.success || !repeatedRepair.data.alreadyRepaired) throw new Error('Forecast repair was not idempotent.');
const unsafeSpreadsheet = new MockSpreadsheet();
unsafeSpreadsheet.insertSheet('SG_FinanceImportBatches').appendRow(['id']);
unsafeSpreadsheet.insertSheet('SG_Forecasts').appendRow(['id', 'month', 'category', 'description', 'amount', 'status', 'paidEntryId']);
unsafeSpreadsheet.getSheetByName('SG_Forecasts')!.appendRow(['paid-row', '2027-01', 'Rent', 'paid', 100, 'PAID', 'entry']);
const unsafeRepair = respond(api.gayatriRepairOpeningForecasts(unsafeSpreadsheet, { reviewConfirmed: true }));
if (unsafeRepair.success || unsafeSpreadsheet.getSheetByName('SG_Forecasts')!.rows.length !== 2) throw new Error('Forecast repair changed a sheet outside its strict safe state.');

const bookFlagSpreadsheet = new MockSpreadsheet();
const bookFlagSheet = new MockSheet(['id', 'date', 'receiptReference', 'cashPaid', 'onlinePaid', 'remarks', 'sourceRef', 'sourceKey', 'needsVerification']);
bookFlagSheet.appendRow(['approved-book', '2026-11-01', 'A1', 100, 0, 'approved', '', '', false]);
bookFlagSheet.appendRow(['unmatched-book-a', '', '17', 0, 0, 'undated', '', '', false]);
bookFlagSheet.appendRow(['unmatched-book-b', '', '94', 580, 0, 'undated', '', '', false]);
bookFlagSpreadsheet.sheets.set('SG_BooksDressHistory', bookFlagSheet);
const flagged = respond(api.gayatriFlagBooksForVerification(bookFlagSpreadsheet, { reviewConfirmed: true, approvedReceiptReferences: ['A1'] }));
if (!flagged.success || flagged.data.flagged !== 2 || flagged.data.amountExcluded !== 580) throw new Error(`Isolated books verification flag failed: ${flagged.error}`);
const repeatedFlag = respond(api.gayatriFlagBooksForVerification(bookFlagSpreadsheet, { reviewConfirmed: true, approvedReceiptReferences: ['A1'] }));
if (!repeatedFlag.success || repeatedFlag.data.changed !== 0) throw new Error('Books verification flag was not idempotent.');
if (bookFlagSheet.rows[2][1] !== '' || bookFlagSheet.rows[3][1] !== '' || bookFlagSheet.rows[3][3] !== 580) throw new Error('Books verification changed an undated record amount/date.');
const unsafeBookSpreadsheet = new MockSpreadsheet();
const unsafeBookSheet = new MockSheet(['id', 'date', 'receiptReference', 'cashPaid', 'onlinePaid', 'needsVerification']);
unsafeBookSheet.appendRow(['unexpected', '', '99', 100, 0, false]);
unsafeBookSpreadsheet.sheets.set('SG_BooksDressHistory', unsafeBookSheet);
const unsafeFlag = respond(api.gayatriFlagBooksForVerification(unsafeBookSpreadsheet, { reviewConfirmed: true, approvedReceiptReferences: [] }));
if (unsafeFlag.success || unsafeBookSheet.rows[1][5] !== false) throw new Error('Books safety check changed an unexpected record.');

console.log('Backend isolated receipt slip date validation/audit, Gayatri create/edit/cancel, forecast payment/idempotency/reopen, import confirmation/idempotency, safe forecast repair, books verification flags and SG-tab isolation passed.');
