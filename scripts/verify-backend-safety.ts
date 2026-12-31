// Sign-in, money safety and the Edunidhi export. All records are invented.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

class Sheet {
  rows: any[][] = [];
  constructor(private book: Book) {}
  private write() { if (this.book.writesLeft-- <= 0) throw new Error('Google stopped'); }
  getDataRange() { return { getValues: () => this.rows.map((row) => [...row]) }; }
  getLastColumn() { return this.rows[0]?.length || 0; }
  getLastRow() { return this.rows.length; }
  getRange(row: number, column: number, count = 1, width = 1) {
    return {
      getValues: () => Array.from({ length: count }, (_, r) => Array.from({ length: width }, (_, c) => this.rows[row - 1 + r]?.[column - 1 + c] ?? '')),
      setValues: (values: any[][]) => { this.write(); values.forEach((line, r) => { this.rows[row - 1 + r] ||= []; line.forEach((value, c) => { this.rows[row - 1 + r][column - 1 + c] = value; }); }); },
      setValue: (value: any) => { this.write(); (this.rows[row - 1] ||= [])[column - 1] = value; return { setFontWeight: () => ({ setBackground: () => ({}) }) }; },
      setFontWeight: () => ({ setBackground: () => ({}) }), clearContent: () => ({}),
    };
  }
  appendRow(row: any[]) { this.write(); this.rows.push([...row]); }
  deleteRow(row: number) { this.write(); this.rows.splice(row - 1, 1); }
  setFrozenRows() {}
}
class Book {
  writesLeft = Infinity;
  tabs = new Map<string, Sheet>();
  getSheetByName(name: string) { return this.tabs.get(name) || null; }
  insertSheet(name: string) { const tab = new Sheet(this); this.tabs.set(name, tab); return tab; }
}

const book = new Book();
const properties = new Map<string, string>();
const cache = new Map<string, string>();
let opened = 0;
let locks = 0;
let onOpen = () => {};
const bytes = (buffer: Buffer) => [...buffer].map((value) => (value > 127 ? value - 256 : value));
const lock = { tryLock: () => { locks++; return true; }, waitLock() {}, releaseLock() {} };
const context: any = {
  console,
  SpreadsheetApp: { openById: () => { opened++; onOpen(); return book; }, flush() {} },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (value: string) => ({ getContent: () => value, setMimeType() { return this; } }) },
  LockService: { getScriptLock: () => lock, getUserLock: () => lock },
  CacheService: { getScriptCache: () => ({ get: (key: string) => cache.get(key) ?? null, put: (key: string, value: string) => cache.set(key, value), remove: (key: string) => cache.delete(key) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (key: string) => properties.get(key) ?? null, setProperty: (key: string, value: string) => properties.set(key, String(value)), deleteProperty: (key: string) => properties.delete(key) }) },
  Session: { getActiveUser: () => ({ getEmail: () => '' }) },
  Utilities: {
    DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, getUuid: () => crypto.randomUUID(), formatDate: () => '2026',
    computeDigest: (_: number, value: string) => bytes(crypto.createHash('sha256').update(value).digest()),
    computeHmacSha256Signature: (value: string, key: string) => bytes(crypto.createHmac('sha256', key).update(value).digest()),
    base64EncodeWebSafe: (value: string) => Buffer.from(value).toString('base64url'),
    base64DecodeWebSafe: (value: string) => [...Buffer.from(value, 'base64url')],
    newBlob: (value: number[]) => ({ getDataAsString: () => Buffer.from(value).toString() }),
  },
};
// Test keys replace the real SHA-256 values; the real keys are never needed.
const sha = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
const ownerKey = 'o'.repeat(64);
const exportKey = 'e'.repeat(64);
const source = readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8')
  .replace(/OWNER_KEY_SHA256 = '[a-f0-9]{64}'/, `OWNER_KEY_SHA256 = '${sha(ownerKey)}'`)
  .replace(/EXPORT_KEY_SHA256 = '[a-f0-9]{64}'/, `EXPORT_KEY_SHA256 = '${sha(exportKey)}'`);
vm.runInNewContext(source, context);
const post = (action: string, payload: any = {}) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ action, schoolId: 'KAKATIYA', ...payload }) } }).getContent());
const get = (parameter: any) => JSON.parse(context.doGet({ parameter }).getContent());
const rows = (tab: string) => { context.configureSchool({ schoolId: 'KAKATIYA' }); return context.getSheetDataAsJson(book.getSheetByName(tab)) as any[]; };
const inst = (id: string) => rows('Installments').find((row) => row.id === id);
const paid = () => Object.fromEntries(rows('Installments').map((row) => [row.id, Number(row.paidAmount)]));

// ---- Students, payments ----
const month = (id: string, dueDate: string, headName = 'School Fees', amount = 1000) => ({ id, feeStructureId: `f-${headName}`, studentId: 's1', headName, installmentName: '', installmentNumber: 1, totalInstallments: 3, amount, dueDate, paidAmount: 0, balanceAmount: amount, status: 'unpaid' });
const plan = [month('jun', '2026-06-10'), month('jul', '2026-07-10'), month('feb', '2027-02-10'), month('old', '2026-06-10', 'Old Due', 500)];
assert.equal(post('addStudent', { student: { id: 's1', rollNo: '1', name: 'Student One', className: 'Class 1', isActive: true }, structures: [{ id: 'f-School Fees', studentId: 's1', headName: 'School Fees', committedFee: 3000 }, { id: 'f-Old Due', studentId: 's1', headName: 'Old Due', committedFee: 500 }], installments: plan }).success, true);
assert.equal(post('addStudent', { student: { id: 's2', rollNo: '1', name: 'Two' } }).success, false, 'a roll number is used once');
assert.equal(post('bulkAddStudents', { students: [{ id: 's3', rollNo: '3', name: 'A' }, { id: 's4', rollNo: '3', name: 'B' }] }).success, false);
assert.equal(rows('Students').length, 1, 'a refused list adds nobody');
assert.equal(post('addStudent', { student: { id: 's2', rollNo: '2', name: 'Two' } }).success, true);
assert.equal(post('updateStudent', { patch: true, student: { id: 's2', rollNo: '1' } }).success, false);
assert.equal(post('updateStudent', { patch: true, student: { id: 's2', notes: 'new' } }).data.student.name, 'Two', 'a small change keeps every other field');

const pay = (id: string, amount: number, allocations: [string, number][], extra = {}) => post('recordPayment', { transaction: { id, studentId: 's1', date: '2026-12-28 10:00', amount, paymentMode: 'Cash', allocations: allocations.map(([installmentId, allocatedAmount]) => ({ installmentId, allocatedAmount, headName: '' })), ...extra } });
const revision = () => Number(properties.get('DATA_REVISION') || 1);
let before = revision();
assert.equal(pay('bad', 1000, [['jul', 1000]]).success, false, 'June is paid before July');
assert.equal(revision(), before, 'a refused change does not make every screen reload');
const first = pay('t1', 1500, [['jun', 1000], ['jul', 500]]);
assert.equal(first.success, true, first.error);
assert.equal(first.previousRevision, before);
assert.equal(first.revision, before + 1);
assert.deepEqual(first.data.installments.map((row: any) => [row.id, row.balanceAmount]), [['jun', 0], ['jul', 500]]);
assert.equal(first.data.transaction.allocations.length, 2);
assert.equal(pay('t1', 1500, [['jun', 1000], ['jul', 500]]).data.duplicateDetected, true);
assert.deepEqual(paid(), { jun: 1000, jul: 500, feb: 0, old: 0 }, 'sending the same payment again takes money once');
assert.equal(pay('t1', 900, [['jul', 500], ['feb', 400]]).success, false);

// Google may stop after any single write. The next save completes the receipt.
for (let stopAfter = 0; stopAfter < 9; stopAfter++) {
  const start = paid();
  const id = `stop${stopAfter}`;
  before = revision();
  book.writesLeft = stopAfter;
  const answer = pay(id, 700, [['jul', 500], ['feb', 200]]);
  book.writesLeft = Infinity;
  if (!answer.success) { assert.ok(revision() > before); assert.equal(pay(id, 700, [['jul', 500], ['feb', 200]]).success, true); }
  assert.deepEqual(paid(), { jun: 1000, jul: 1000, feb: 200, old: 0 }, `stopped after ${stopAfter} writes`);
  assert.equal(rows('Transactions').filter((row) => row.id === id).length, 1);
  assert.equal(rows('PaymentAllocations').filter((row) => row.transactionId === id).length, 2);
  book.writesLeft = stopAfter;
  const cancelled = post('cancelPayment', { transactionId: id, reason: 'test' });
  book.writesLeft = Infinity;
  if (!cancelled.success) assert.equal(post('cancelPayment', { transactionId: id, reason: 'test' }).success, true);
  assert.deepEqual(paid(), start, 'cancelling gives back exactly what was paid');
}
const numbers = rows('Transactions').map((row) => row.receiptNo);
assert.equal(new Set(numbers).size, numbers.length, 'every receipt has its own number');

// ---- Fee plan edits ----
assert.equal(pay('t2', 2000, [['jul', 500], ['feb', 1000], ['old', 500]]).success, true);
const smaller = [month('jun', '2026-06-10'), month('jul', '2026-07-10'), month('feb', '2027-02-10'), month('mar', '2027-03-10')];
assert.equal(post('saveFeeStructure', { structures: [{ id: 'f-School Fees', studentId: 's1', headName: 'School Fees', committedFee: 4000 }], installments: smaller }).success, true);
assert.deepEqual(paid(), { jun: 1000, jul: 1000, feb: 1000, mar: 500 }, 'money of a removed fee pays the next instalment');
assert.equal(inst('mar').status, 'partial');
assert.equal(post('cancelPayment', { transactionId: 't2', reason: 'test' }).success, true);
assert.deepEqual(paid(), { jun: 1000, jul: 500, feb: 0, mar: 0 }, 'cancelling after a plan edit gives back all of it');
// A receipt that was never split over instalments gives nothing back.
context.configureSchool({ schoolId: 'KAKATIYA' });
context.upsertRows(book.getSheetByName('Transactions'), 1, [{ id: 'loose', studentId: 's1', amount: 300, date: '2026-12-01', paymentMode: 'Cash', isCancelled: false }]);
assert.equal(post('cancelPayment', { transactionId: 'loose', reason: 'test' }).success, true);
assert.deepEqual(paid(), { jun: 1000, jul: 500, feb: 0, mar: 0 });
assert.equal(post('importChunk', { fullBackup: true, data: { students: rows('Students'), structures: [], installments: [], transactions: [] } }).success, false, 'an old backup cannot undo newer receipts');

// Removing a child's last fee really removes it, and nobody else's.
const others = rows('Installments').length;
assert.equal(post('saveFeeStructure', { studentId: 'solo', structures: [{ id: 'f-solo', studentId: 'solo', headName: 'Uniform', committedFee: 500 }], installments: [{ ...month('jun', '2026-06-10'), id: 'i-solo', studentId: 'solo' }] }).success, true);
assert.equal(rows('Installments').length, others + 1);
assert.equal(post('saveFeeStructure', { studentId: 'solo', structures: [], installments: [] }).success, true);
assert.equal(rows('Installments').length, others);
assert.equal(rows('FeeStructures').some((row) => row.studentId === 'solo'), false);

// ---- Reading ----
opened = 0; locks = 0;
const same = post('getChanges', { since: revision() });
assert.equal(same.data.unchanged, true);
assert.deepEqual([opened, locks], [0, 0], 'nothing changed: no workbook, no waiting');
let reads = 0;
onOpen = () => { if (++reads === 1) properties.set('DATA_REVISION', String(revision() + 1)); };
assert.equal(post('getBootstrapData').revision, revision(), 'a copy read during a change is read again');
assert.equal(reads, 2);
onOpen = () => {};
assert.equal(get({ action: 'cancelPayment', transactionId: 't1' }).success, false, 'a link cannot change records');
assert.equal(get({ action: 'getBootstrapData' }).success, true);

// ---- Edunidhi ----
assert.equal(post('getEdunidhiFollowupSnapshot', { accessToken: 'x'.repeat(64) }).success, false);
const copy = post('getEdunidhiFollowupSnapshot', { accessToken: exportKey });
assert.equal(copy.data.transactions.find((row: any) => row.id === 't1').allocatedAmount, 1500);
assert.equal(copy.data.transactions.find((row: any) => row.id === 't1').paidFor, 'School Fees (Jun, Jul)', 'what the receipt was paid for');
assert.equal(copy.data.transactions.find((row: any) => row.id === 't1').split.reduce((sum: number, part: any) => sum + part[1], 0), 1500, 'the split adds up to the receipt');
assert.equal(copy.data.transactions.find((row: any) => row.id === 'loose').split.length, 0);
assert.equal(copy.data.transactions.find((row: any) => row.id === 'loose').allocatedAmount, 0);
assert.equal(post('getEdunidhiFollowupSnapshot', { accessToken: exportKey, knownRevision: copy.data.revision }).unchanged, true);

// ---- Cash accounts ----
{
  const spend = (id: string, extra = {}) => post('addCashExpense', { expense: { id, date: '2026-12-20', amount: 100, paidTo: 'Vendor', expenseHead: 'Maintenance', remarks: 'Test', entryType: 'EXPENSE', ...extra } });
  assert.equal(spend('c1', { channel: 'Online' }).data.expense.channel, 'Cash', 'money spent is always cash');
  assert.equal(spend('c2', { entryType: 'GAIN', channel: 'Online' }).data.expense.channel, 'Online');
  assert.equal(spend('c3', { entryType: 'GAIN' }).data.expense.channel, 'Cash');
  assert.equal(spend('c2', { entryType: 'GAIN', channel: 'Online' }).data.duplicateDetected, true, 'sending again saves once');
  assert.equal(spend('c4', { channel: 'Card' }).success, false);
  assert.equal(spend('c5', { date: '2099-01-01' }).success, false, 'a date that has not come is refused');
  assert.equal(spend('c6', { date: '2026-11-13' }).success, true, 'an old expense can be kept on record');
  assert.equal(spend('c7', { date: '2026-11-13', entryType: 'GAIN' }).success, false);
  assert.equal(rows('CashExpenses').map((row) => `${row.id} ${row.channel}`).join(), 'c1 Cash,c2 Online,c3 Cash,c6 Cash');
  const receipt = rows('Transactions').find((row) => row.id === 't1');
  assert.equal(post('splitReceiptMoney', { transactionId: 't1', cashAmount: 1000, onlineAmount: 400 }).success, false, 'the parts must add up');
  assert.equal(post('splitReceiptMoney', { transactionId: 'none', cashAmount: 1, onlineAmount: 0 }).success, false);
  assert.equal(post('splitReceiptMoney', { transactionId: 't1', cashAmount: 1000, onlineAmount: 500 }).success, true);
  const after = rows('Transactions').find((row) => row.id === 't1');
  assert.equal(JSON.stringify({ ...after, cashAmount: '', onlineAmount: '' }), JSON.stringify({ ...receipt, cashAmount: '', onlineAmount: '' }), 'nothing else on the receipt changes');
  assert.equal(`${after.cashAmount} ${after.onlineAmount}`, '1000 500');
  const give = (id: string, extra = {}) => post('addCashHandover', { handover: { id, date: '2026-12-20', amount: 500, recipient: 'Mr. Rajesh', channel: 'Cash', ...extra } });
  assert.equal(give('h1').data.handover.voucherNo, 'HND-001');
  assert.equal(give('h2', { date: '2099-01-01' }).success, false);
  assert.equal(post('cancelCashHandover', { handoverId: 'h1' }).success, true);
  assert.equal(String(rows('CashHandovers')[0].isCancelled), 'true', 'a cancelled handover stays in the list');
  assert.equal(post('cancelCashExpense', { expenseId: 'c2' }).success, true);
}

// ---- Sign-in ----
const owner = (command: string, extra = {}) => post('ownerControl', { proof: ownerKey, command, ...extra });
assert.equal(post('ownerControl', { proof: 'x'.repeat(64), command: 'status' }).success, false);
assert.equal(post('login', { pin: '1234' }).success, false);
assert.equal(owner('require', { required: true }).success, false, 'the check starts only when every passcode is set');
assert.equal(owner('setPasscodes', { passcodes: [
  { school: 'KAKATIYA', role: 'STAFF', pin: '4101' }, { school: 'KAKATIYA', role: 'MANAGEMENT', pin: '4102' },
  { school: 'SRI_GAYATRI', role: 'MANAGEMENT_EDIT', pin: '4201' }, { school: 'SRI_GAYATRI', role: 'MANAGEMENT_VIEW', pin: '4202' }, { school: 'SRI_GAYATRI', role: 'PRINCIPAL', pin: '4203' },
] }).success, true);
// Salts and hashes are random and can hold any four digits, so leave them out.
assert.ok(![...properties.values()].some((value) => /"pin"|4101/.test(String(value).replace(/[A-Za-z0-9+/=_-]{24,}/g, ''))), 'passcodes are not stored as text');
assert.equal(owner('require', { required: true }).data.required, true);
for (const refused of [post('getBootstrapData'), post('getChanges', { since: revision() }), post('cancelPayment', { transactionId: 't1' }), get({ action: 'getBootstrapData' }), post('getBootstrapData', { sessionToken: 'a.b' })]) assert.equal(refused.authRequired, true);
assert.equal(post('getEdunidhiFollowupSnapshot', { accessToken: exportKey }).success, true, 'Edunidhi keeps its own key');
const login = (schoolId: string, pin: string, deviceToken = '') => post('login', { schoolId, pin, deviceToken });
const staff = login('KAKATIYA', '4101').data;
assert.equal(staff.role, 'STAFF');
assert.equal(login('SRI_GAYATRI', '4101').success, false);
assert.equal(post('getBootstrapData', { sessionToken: staff.sessionToken }).success, true);
assert.equal(post('getBootstrapData', { schoolId: 'SRI_GAYATRI', sessionToken: staff.sessionToken }).authRequired, true, 'one school cannot open the other');
assert.equal(post('changePasscode', { sessionToken: staff.sessionToken, role: 'STAFF', newPin: '5555' }).success, false);
const viewer = login('SRI_GAYATRI', '4202').data.sessionToken;
assert.equal(post('getBootstrapData', { schoolId: 'SRI_GAYATRI', sessionToken: viewer }).success, true);
assert.equal(post('recordPayment', { schoolId: 'SRI_GAYATRI', sessionToken: viewer }).success, false);
const principal = login('SRI_GAYATRI', '4203').data.sessionToken;
const entry = { id: 'x1', date: '2026-12-20', entryType: 'SCHOOL_EXPENSE', category: 'Repairs', amount: 10, channel: 'Cash', paidTo: 'Vendor', remarks: 'Test' };
const finance = (action: string, payload: any) => post(action, { schoolId: 'SRI_GAYATRI', sessionToken: principal, ...payload });
assert.equal(finance('addGayatriFinanceEntry', { entry }).success, true);
assert.equal(finance('addGayatriFinanceEntry', { entry: { ...entry, id: 'x2', entryType: 'INVESTOR_CONTRIBUTION', investor: 'Rajesh' } }).success, false);
assert.equal(finance('saveGayatriForecast', { forecast: {} }).success, false);
assert.equal(finance('payGayatriForecast', { forecastId: 'x' }).success, false);
assert.equal(finance('importChunk', {}).success, false, 'the principal cannot restore or import');
assert.equal(finance('changePasscode', { role: 'PRINCIPAL', newPin: '7777' }).success, false);
// Investor records stay on the server for the principal; management sees them.
const manager = login('SRI_GAYATRI', '4201').data.sessionToken;
assert.equal(post('addGayatriFinanceEntry', { schoolId: 'SRI_GAYATRI', sessionToken: manager, entry: { ...entry, id: 'x3', entryType: 'INVESTOR_CONTRIBUTION', investor: 'Rajesh' } }).success, true);
const kinds = (sessionToken: string) => post('getGayatriFinanceData', { schoolId: 'SRI_GAYATRI', sessionToken }).data.entries.map((row: any) => row.entryType);
assert.ok(kinds(manager).includes('INVESTOR_CONTRIBUTION'));
assert.deepEqual([...new Set(kinds(principal))], ['SCHOOL_EXPENSE']);
assert.deepEqual([finance('getGayatriFinanceData', {}).data.forecasts.length, finance('getGayatriFinanceData', {}).data.auditHistory.length], [0, 0]);
assert.equal(finance('cancelGayatriFinanceEntry', { entryId: 'x3', reason: 'Test' }).success, false);
assert.equal(finance('updateGayatriFinanceEntry', { entry: { ...entry, id: 'x3' } }).success, false, 'an investor record cannot be turned into an expense');
// Edunidhi's own login opens Sri Gayatri without a second passcode.
const fromEdunidhi = (payload: any) => post('openEdunidhiSession', { schoolId: 'SRI_GAYATRI', accessToken: exportKey, role: 'MANAGEMENT_EDIT', ...payload });
for (const refused of [{ accessToken: 'x'.repeat(64) }, { accessToken: '' }, { schoolId: 'KAKATIYA' }, { schoolId: 'KAKATIYA', role: 'PRINCIPAL' }, { role: 'STAFF' }, { role: 'MANAGEMENT' }, { role: 'MANAGEMENT_VIEW' }, { role: '' }]) assert.equal(fromEdunidhi(refused).success, false);
const kakatiya = fromEdunidhi({ schoolId: 'KAKATIYA', role: 'MANAGEMENT' }).data;
assert.deepEqual([kakatiya.schoolId, kakatiya.role], ['KAKATIYA', 'MANAGEMENT']);
assert.equal(post('getBootstrapData', { sessionToken: kakatiya.sessionToken }).success, true);
// Kakatiya's own Edunidhi login is the accountant: fees yes, passcodes no.
const accountant = fromEdunidhi({ schoolId: 'KAKATIYA', role: 'STAFF' }).data;
assert.deepEqual([accountant.schoolId, accountant.role], ['KAKATIYA', 'STAFF']);
assert.equal(post('getBootstrapData', { sessionToken: accountant.sessionToken }).success, true);
assert.doesNotMatch(String(post('recordPayment', { sessionToken: accountant.sessionToken }).error || ''), /sign.?in/i);
assert.equal(post('changePasscode', { sessionToken: accountant.sessionToken, role: 'STAFF', newPin: '5555' }).success, false);
assert.equal(post('getBootstrapData', { schoolId: 'SRI_GAYATRI', sessionToken: accountant.sessionToken }).authRequired, true);
assert.equal(post('getBootstrapData', { schoolId: 'SRI_GAYATRI', sessionToken: kakatiya.sessionToken }).authRequired, true, 'one school never opens the other');
const opened1 = fromEdunidhi({}).data, opened2 = fromEdunidhi({ role: 'PRINCIPAL' }).data;
assert.deepEqual([opened1.schoolId, opened1.role, opened2.role], ['SRI_GAYATRI', 'MANAGEMENT_EDIT', 'PRINCIPAL']);
assert.equal(post('getBootstrapData', { schoolId: 'SRI_GAYATRI', sessionToken: opened1.sessionToken }).success, true);
assert.equal(post('getBootstrapData', { schoolId: 'KAKATIYA', sessionToken: opened1.sessionToken }).authRequired, true);
for (const action of ['recordPayment', 'cancelPayment', 'saveFeeStructure', 'addStudent', 'updateStudent']) assert.doesNotMatch(String(post(action, { schoolId: 'SRI_GAYATRI', sessionToken: opened2.sessionToken }).error || ''), /This sign-in/, `the principal may use ${action}`);
assert.match(post('recordPayment', { schoolId: 'SRI_GAYATRI', sessionToken: viewer }).error, /only view/);
const management = login('KAKATIYA', '4102').data.sessionToken;
assert.equal(post('changePasscode', { sessionToken: management, role: 'STAFF', newPin: '4102' }).success, false, 'two sign-ins cannot share a passcode');
assert.equal(post('changePasscode', { sessionToken: management, role: 'STAFF', newPin: '6101' }).success, true);
assert.equal(post('getBootstrapData', { sessionToken: staff.sessionToken }).authRequired, true, 'the old sign-in ends');
assert.equal(login('KAKATIYA', '4101').success, false);
assert.equal(login('KAKATIYA', '6101').success, true);
for (let i = 0; i < 12; i++) login('KAKATIYA', '0000');
assert.match(login('KAKATIYA', '6101').error, /15 minutes/);
assert.equal(login('KAKATIYA', '6101', staff.deviceToken).success, true, 'the office computer is not locked out by a stranger');
console.log('KTS sign-in, money safety and Edunidhi export verified.');
