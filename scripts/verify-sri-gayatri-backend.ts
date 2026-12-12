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
  SpreadsheetApp: { openById: () => spreadsheet },
  ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: (value: string) => ({ getContent: () => value, setMimeType() { return this; } }) },
  Session: { getActiveUser: () => ({ getEmail: () => 'isolated-test@example.invalid' }) },
  Utilities: { formatDate: () => '2026', getUuid: (() => { let serial = 0; return () => `isolated-uuid-${++serial}`; })() },
};
vm.runInNewContext(readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), context);
const api = context as typeof context & Record<string, any>;
const respond = (result: any) => JSON.parse(result.getContent());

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
if (snapshotEdit.success) throw new Error('Backend allowed changing an opening snapshot row.');
const auditRead = respond(api.gayatriGetFinanceData(spreadsheet));
if (!Array.isArray(auditRead.data.auditHistory) || auditRead.data.auditHistory.length !== 2) throw new Error(`Audit history is not returned to the frontend: ${JSON.stringify(auditRead.data.auditHistory)}`);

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
if ([...spreadsheet.sheets.keys()].some((name) => !name.startsWith('SG_'))) throw new Error('Sri Gayatri operations created a non-Sri-Gayatri tab.');

console.log('Sri Gayatri backend isolated create, validation, edit/cancel audit, forecast payment/idempotency/reopen, import confirmation/idempotency and SG-tab isolation passed.');
