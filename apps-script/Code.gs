/**
 * =========================================================================
 * SMART SCHOOL FEE COLLECTION SYSTEM - PRODUCTION BACKEND SCRIPT (Code.gs)
 * =========================================================================
 *
 * Instructions for Deployment:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Delete all existing code in Code.gs, paste this entire file, and click Save (Ctrl+S / Cmd+S).
 * 3. Click 'Deploy' -> 'New deployment' -> Select type: 'Web app'.
 *    - Description: "School Fee Backend v4"
 *    - Execute as: "Me"
 *    - Who has access: "Anyone"
 * 4. Click 'Deploy', authorize permissions, and copy the Web App URL (ends with /exec).
 * 5. Paste the Web App URL in your Fee Management Software under Settings / Sheets Sync.
 * =========================================================================
 */

var TAB_NAMES = {
  STUDENTS: 'Students',
  FEE_STRUCTURES: 'FeeStructures',
  INSTALLMENTS: 'Installments',
  TRANSACTIONS: 'Transactions',
  PAYMENT_ALLOCATIONS: 'PaymentAllocations',
  CLASS_CONFIGS: 'ClassConfigs',
  FEE_HEADS: 'FeeHeads',
  SETTINGS: 'Settings',
  DAY_CLOSE_RECORDS: 'DayCloseRecords',
  RECEIPT_COUNTER: 'ReceiptCounter',
  AUDIT_LOG: 'AuditLog',
  MIGRATION_REPORT: 'MigrationReport',
  CASH_EXPENSES: 'CashExpenses',
  CASH_EXPENSE_HEADS: 'CashExpenseHeads',
  CASH_HANDOVERS: 'CashHandovers',
  LEGACY_PAYMENT_HISTORY: 'LegacyPaymentHistory',
  BOOKS_DRESS_HISTORY: 'BooksDressHistory'
};

var BASE_TAB_NAMES = JSON.parse(JSON.stringify(TAB_NAMES));
var ACTIVE_SCHOOL_ID = 'KAKATIYA';
var REVISION_PROPERTY_KEY = 'DATA_REVISION';

function configureSchool(payload) {
  var schoolId = payload && payload.schoolId ? String(payload.schoolId) : 'KAKATIYA';
  if (schoolId !== 'KAKATIYA' && schoolId !== 'SRI_GAYATRI') {
    throw new Error('Unknown school workspace.');
  }
  ACTIVE_SCHOOL_ID = schoolId;
  REVISION_PROPERTY_KEY = schoolId === 'KAKATIYA' ? 'DATA_REVISION' : 'DATA_REVISION_SRI_GAYATRI';
  TAB_NAMES = JSON.parse(JSON.stringify(BASE_TAB_NAMES));
  if (schoolId === 'SRI_GAYATRI') {
    Object.keys(TAB_NAMES).forEach(function(key) {
      TAB_NAMES[key] = 'SG_' + TAB_NAMES[key];
    });
  }
  return schoolId;
}

var TARGET_SPREADSHEET_ID = '1mdQ2KDmMlfKs1vnYeiG0R0ZmPNrnPJF4w3qaUetXyQQ';

function doGet(e) {
  var params = e && e.parameter ? e.parameter : {};
  var action = params.action || 'getBootstrapData';
  // A link can only read. Every change needs a POST from the signed-in page.
  if (READ_ACTIONS.indexOf(action) < 0) return failure_('This link cannot change school records.');
  return handleRequest_(action, params);
}

function doPost(e) {
  // Easebuzz sends its replies as a form, not as our own JSON.
  if (LinkPay.isReply(e)) return LinkPay.reply(e);
  if (!e || !e.postData || !e.postData.contents) return failure_('No POST body provided.');
  var payload = null;
  try { payload = JSON.parse(e.postData.contents); } catch (parseErr) {}
  if (!payload || typeof payload !== 'object') return failure_('Invalid JSON payload.');
  return handleRequest_(String(payload.action || 'getBootstrapData'), payload);
}

var READ_ACTIONS = ['healthCheck', 'getBootstrapData', 'getChanges', 'getGayatriFinanceData', 'verifyMigration'];

function failure_(error, extra) {
  return createJsonResponse(Object.assign({ success: false, error: error, serverTime: new Date().toISOString() }, extra || {}));
}

function handleRequest_(action, payload) {
  try {
    var schoolId = configureSchool(payload);
    if (action === 'healthCheck') return createJsonResponse({ success: true, message: 'Google Sheets Apps Script API is operational.', schoolId: schoolId, revision: getRevision(), serverTime: new Date().toISOString() });
    if (action === 'getEdunidhiFollowupSnapshot') return getEdunidhiFollowupSnapshot_(payload);
    if (action === 'openEdunidhiSession') return openEdunidhiSession_(payload);
    if (action === 'login') return loginHandler_(payload);
    if (action === 'ownerControl') return ownerControlHandler_(payload);
    delete payload.accountsDept_;
    if (MONEY_ACTIONS.indexOf(action) >= 0) return moneyRequest_(action, payload);
    if (LinkPay.isPublic(action)) return LinkPay.parent(action, payload);

    var access = checkAccess_(action, payload);
    if (access.error) return failure_(access.error, { authRequired: access.authRequired === true });
    ACTIVE_OPERATOR = access.role || 'SYSTEM';
    if (action === 'changePasscode') return changePasscodeHandler_(payload, access);
    if (LinkPay.isOffice(action)) return LinkPay.office(action, payload, access.role);
    if (READ_ACTIONS.indexOf(action) >= 0) return handleRead_(action, payload);
    return handleWrite_(action, payload);
  } catch (globalErr) {
    return failure_(globalErr.toString());
  }
}

function handleRead_(action, payload) {
  // The usual background check: nothing changed. It answers without waiting
  // for a payment being saved and without opening the workbook.
  if (action === 'getChanges') {
    var currentRevision = getRevision();
    if (String(payload.since || '') === String(currentRevision)) {
      return createJsonResponse({ success: true, data: { unchanged: true, revision: currentRevision }, revision: currentRevision, serverTime: new Date().toISOString() });
    }
  }
  return readConsistently_(function(revision) {
    var ss = SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
    if (action === 'getGayatriFinanceData') {
      if (ACTIVE_SCHOOL_ID !== 'SRI_GAYATRI') return failure_('Sri Gayatri finance actions require the Sri Gayatri workspace.');
      return gayatriGetFinanceData(ss, payload.schoolRole_ === 'PRINCIPAL');
    }
    return action === 'verifyMigration' ? verifyMigrationHandler(ss) : getBootstrapData(ss, revision);
  });
}

// Reading takes many seconds, so it does not hold the lock that payments need.
// A copy is only used when no change was saved while it was being read.
function readConsistently_(read) {
  var lock = LockService.getScriptLock();
  for (var attempt = 0; attempt < 2; attempt++) {
    var before = getRevision();
    var result = read(before);
    if (!lock.tryLock(15000)) break;
    var unchanged;
    try { unchanged = getRevision() === before; } finally { lock.releaseLock(); }
    if (unchanged) return result;
  }
  if (!lock.tryLock(30000)) return failure_('Another change is being saved. Please try again.', { retryable: true });
  try { return read(getRevision()); } finally { lock.releaseLock(); }
}

function handleWrite_(action, payload) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return failure_('Another change is being saved. Please try again.', { retryable: true });
  var changed = true;
  try {
    var ss = SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
    if (finishPendingMoney_(ss)) bumpRevision();
    var previousRevision = getRevision();
    ensureTabsOnce_(ss);
    if (payload.schoolRole_ === 'PRINCIPAL' && !principalMayChange_(ss, action, payload)) { changed = false; return failure_('This sign-in cannot change the investor accounts.'); }
    var response = handleAction(action, payload, ss);
    var body = JSON.parse(response.getContent());
    changed = body.success === true;
    if (!changed) return response;
    SpreadsheetApp.flush();
    body.previousRevision = previousRevision;
    body.revision = bumpRevision();
    changed = false;
    return createJsonResponse(body);
  } catch (writeError) {
    return failure_(writeError.toString());
  } finally {
    // A stopped save may have written some rows: every screen must reload.
    if (changed) { try { SpreadsheetApp.flush(); } catch (ignoreFlush) {} bumpRevision(); }
    try { lock.releaseLock(); } catch (ignoreRelease) {}
  }
}

// Tab headings change only with a new version of this script.
function ensureTabsOnce_(ss) {
  var cache = CacheService.getScriptCache(), key = 'tabs_v39_' + ACTIVE_SCHOOL_ID;
  if (cache.get(key)) return;
  ensureTabsExist(ss);
  cache.put(key, '1', 21600);
}

// -------------------------------------------------------------------------
// Sign-in. Passcodes and the signing secret are in Script Properties only.
// -------------------------------------------------------------------------
var ACTIVE_OPERATOR = 'SYSTEM';
var OWNER_KEY_SHA256 = '3e3cb19347e4b0e58fc0c40cd2f1259d2916ff093fae5d386d8e55415f589d79';
var EDUNIDHI_EXPORT_KEY_SHA256 = '0a15408880934729fd73e62b3bbe28d15b361f33cee1d6d5da433d198f961c56';
var SCHOOL_ROLES = { KAKATIYA: ['STAFF', 'MANAGEMENT'], SRI_GAYATRI: ['MANAGEMENT_EDIT', 'MANAGEMENT_VIEW', 'PRINCIPAL'] };
// The principal does everything in Sri Gayatri except the investor accounts.
var PRINCIPAL_ENTRY_TYPES = ['SCHOOL_EXPENSE', 'REFUND', 'MISC_COLLECTION', 'BOOKS_COLLECTION'];
var PRINCIPAL_FINANCE_ACTIONS = ['addGayatriFinanceEntry', 'updateGayatriFinanceEntry', 'cancelGayatriFinanceEntry'];
var PRINCIPAL_ACTIONS = PRINCIPAL_FINANCE_ACTIONS.concat(['addStudent', 'updateStudent', 'setStudentActive', 'savePermission', 'bulkAddStudents', 'saveFeeStructure', 'recordPayment', 'cancelPayment', 'updateTransactionSlip', 'saveClassConfig', 'saveFeeHead', 'saveSettings', 'linkList', 'linkStudent', 'linkCheck', 'linkReceived', 'linkAssign', 'linkClose', 'linkAcknowledge']);
var SESSION_HOURS = 16;

function hex_(bytes) { return bytes.map(function(value) { return ('0' + (value & 255).toString(16)).slice(-2); }).join(''); }
function sha256_(text) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8)); }
function hmac_(text, secret) { return hex_(Utilities.computeHmacSha256Signature(String(text), String(secret), Utilities.Charset.UTF_8)); }
function sameText_(left, right) {
  left = String(left || ''); right = String(right || '');
  if (!right || left.length !== right.length) return false;
  var difference = 0;
  for (var i = 0; i < right.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

function accessConfig_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('ACCESS_CONFIG') || '{}') || {}; } catch (error) { return { required: true, broken: true }; }
}
function saveAccessConfig_(config) { PropertiesService.getScriptProperties().setProperty('ACCESS_CONFIG', JSON.stringify(config)); }
function pinHash_(config, schoolId, pin) { return hmac_('pin|' + schoolId + '|' + pin, config.secret); }
function accessUser_(config, schoolId, role) {
  return (config.users || []).filter(function(user) { return user.school === schoolId && user.role === role; })[0] || null;
}

function sessionToken_(config, user) {
  var body = Utilities.base64EncodeWebSafe(JSON.stringify({ s: user.school, r: user.role, v: user.version, e: Date.now() + SESSION_HOURS * 3600000 }));
  return body + '.' + hmac_('session|' + body, config.secret);
}

function readSession_(config, token) {
  var parts = String(token || '').split('.');
  if (parts.length !== 2 || !config.secret || !sameText_(parts[1], hmac_('session|' + parts[0], config.secret))) return null;
  try {
    var data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
    var user = accessUser_(config, data.s, data.r);
    return user && user.version === data.v && Number(data.e) > Date.now() ? { school: data.s, role: data.r } : null;
  } catch (error) { return null; }
}

function checkAccess_(action, payload) {
  var config = accessConfig_(), session = readSession_(config, payload.sessionToken);
  delete payload.schoolRole_;
  if (!session) {
    if (config.required || payload.sessionToken || action === 'changePasscode') return { error: 'Please sign in again.', authRequired: true };
    return { role: '' };
  }
  if (session.school !== ACTIVE_SCHOOL_ID) return { error: 'Please sign in to this school.', authRequired: true };
  payload.schoolRole_ = session.role;
  if (READ_ACTIONS.indexOf(action) < 0) {
    if (session.role === 'MANAGEMENT_VIEW') return { error: 'This sign-in can only view records.' };
    if (session.role === 'PRINCIPAL' && PRINCIPAL_ACTIONS.indexOf(action) < 0) return { error: 'This sign-in cannot change the investor accounts.' };
  }
  return { role: session.role };
}

function principalMayChange_(ss, action, payload) {
  if (PRINCIPAL_FINANCE_ACTIONS.indexOf(action) < 0) return PRINCIPAL_ACTIONS.indexOf(action) >= 0;
  var id = action === 'cancelGayatriFinanceEntry' ? payload.entryId : (payload.entry || {}).id;
  if (action !== 'cancelGayatriFinanceEntry' && PRINCIPAL_ENTRY_TYPES.indexOf(String((payload.entry || {}).entryType || '')) < 0) return false;
  var saved = gayatriFindById(gayatriGetSheetData(ss, 'SG_FinanceEntries'), id);
  return !saved || PRINCIPAL_ENTRY_TYPES.indexOf(String(saved.entryType || '')) >= 0;
}

// Ten wrong passcodes stop new attempts for fifteen minutes. A computer that
// signed in before has its own count, so a stranger cannot lock the office out.
// Edunidhi has already checked its own passcode, so its server can open the
// school for that person. Kakatiya's own login opens it as the accountant.
var EDUNIDHI_ROLES = { SRI_GAYATRI: ['MANAGEMENT_EDIT', 'PRINCIPAL'], KAKATIYA: ['MANAGEMENT', 'STAFF'] };
function openEdunidhiSession_(payload) {
  var supplied = String(payload.accessToken || ''), role = String(payload.role || '');
  if (supplied.length < 32 || !sameText_(sha256_(supplied), EDUNIDHI_EXPORT_KEY_SHA256) || EDUNIDHI_ROLES[ACTIVE_SCHOOL_ID].indexOf(role) < 0) return failure_('Edunidhi sign-in denied.');
  var config = accessConfig_(), user = accessUser_(config, ACTIVE_SCHOOL_ID, role);
  if (!config.secret || !user) return failure_('Sign-in is not set up yet.');
  return createJsonResponse({ success: true, data: { schoolId: user.school, role: user.role, sessionToken: sessionToken_(config, user) }, serverTime: new Date().toISOString() });
}

function loginHandler_(payload) {
  var config = accessConfig_(), pin = String(payload.pin || ''), known = String(payload.deviceToken || '').split('.');
  if (!config.secret || !(config.users || []).length) return failure_('Sign-in is not set up yet.');
  var device = known.length === 2 && sameText_(known[1], hmac_('device|' + known[0], config.secret)) ? known[0] : '';
  var cache = CacheService.getScriptCache(), key = 'login_' + ACTIVE_SCHOOL_ID + '_' + (device || 'new'), lock = LockService.getUserLock();
  if (!lock.tryLock(20000)) return failure_('Please try again.', { retryable: true });
  try {
    var wrong = Number(cache.get(key) || 0);
    if (wrong >= 10) return failure_('Too many wrong passcodes. Please wait 15 minutes.');
    var hash = /^\d{4}$/.test(pin) ? pinHash_(config, ACTIVE_SCHOOL_ID, pin) : '';
    var user = config.users.filter(function(item) { return item.school === ACTIVE_SCHOOL_ID && sameText_(hash, item.hash); })[0];
    if (!user) { cache.put(key, String(wrong + 1), 900); return failure_('Wrong passcode.'); }
    if (device) cache.remove(key);
    if (!device) device = Utilities.getUuid().replace(/-/g, '');
    return createJsonResponse({ success: true, data: { schoolId: user.school, role: user.role, sessionToken: sessionToken_(config, user), deviceToken: device + '.' + hmac_('device|' + device, config.secret) }, serverTime: new Date().toISOString() });
  } finally { lock.releaseLock(); }
}

function setPasscode_(config, schoolId, role, pin) {
  if ((SCHOOL_ROLES[schoolId] || []).indexOf(role) < 0) return 'Unknown sign-in.';
  if (!/^\d{4}$/.test(String(pin || ''))) return 'A passcode has 4 digits.';
  var hash = pinHash_(config, schoolId, String(pin)), user = accessUser_(config, schoolId, role);
  if ((config.users || []).some(function(item) { return item.school === schoolId && item.role !== role && item.hash === hash; })) return 'Another sign-in of this school uses this passcode.';
  if (!user) { user = { school: schoolId, role: role }; config.users = (config.users || []).concat([user]); }
  user.hash = hash;
  // Everyone signed in with the old passcode has to sign in again.
  user.version = Date.now();
  return '';
}

function changePasscodeHandler_(payload, access) {
  if (access.role !== 'MANAGEMENT' && access.role !== 'MANAGEMENT_EDIT') return failure_('Only management can change passcodes.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return failure_('Please try again.', { retryable: true });
  try {
    var config = accessConfig_(), role = String(payload.role || ''), error = setPasscode_(config, ACTIVE_SCHOOL_ID, role, payload.newPin);
    if (error) return failure_(error);
    saveAccessConfig_(config);
    try { logAudit(SpreadsheetApp.openById(TARGET_SPREADSHEET_ID), { action: 'CHANGE_PASSCODE', entityType: 'SIGN_IN', entityId: role, afterSummary: 'Passcode changed' }); } catch (ignoreAudit) {}
    return createJsonResponse({ success: true, data: { role: role, sessionToken: role === access.role ? sessionToken_(config, accessUser_(config, ACTIVE_SCHOOL_ID, role)) : '' }, message: 'Passcode changed.', serverTime: new Date().toISOString() });
  } finally { lock.releaseLock(); }
}

// Used only by the owner's tool. The key itself is never stored here.
function ownerControlHandler_(payload) {
  if (String(payload.proof || '').length < 32 || !sameText_(sha256_(payload.proof), OWNER_KEY_SHA256)) return failure_('Access denied.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return failure_('Please try again.');
  try {
    var config = accessConfig_(), command = String(payload.command || '');
    if (command === 'setPasscodes') {
      if (!config.secret) config.secret = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid();
      var list = Array.isArray(payload.passcodes) ? payload.passcodes : [];
      for (var i = 0; i < list.length; i++) {
        var error = setPasscode_(config, String(list[i].school), String(list[i].role), list[i].pin);
        if (error) return failure_(error);
      }
      saveAccessConfig_(config);
    } else if (command === 'require') {
      var complete = Object.keys(SCHOOL_ROLES).every(function(school) { return SCHOOL_ROLES[school].every(function(role) { return accessUser_(config, school, role); }); });
      if (payload.required === true && !complete) return failure_('Set every passcode first.');
      config.required = payload.required === true;
      saveAccessConfig_(config);
    } else if (command !== 'status') return failure_('Unknown control command.');
    return createJsonResponse({ success: true, data: { required: config.required === true, signIns: (config.users || []).map(function(user) { return user.school + ':' + user.role; }), pendingMoney: Object.keys(SCHOOL_ROLES).filter(function(school) { return PropertiesService.getScriptProperties().getProperty('PENDING_MONEY_' + school); }) }, serverTime: new Date().toISOString() });
  } finally { lock.releaseLock(); }
}

// -------------------------------------------------------------------------
// Read-only fee export for Edunidhi. It never writes to the workbook.
// -------------------------------------------------------------------------
function pickFields_(rows, fields) {
  return rows.map(function(row) { var item = {}; fields.forEach(function(field) { item[field] = row[field]; }); return item; });
}

function getEdunidhiFollowupSnapshot_(payload) {
  var schoolToken = PropertiesService.getScriptProperties().getProperty('EDUNIDHI_FOLLOWUP_TOKEN_' + ACTIVE_SCHOOL_ID) || '';
  var supplied = String(payload.accessToken || '');
  if (supplied.length < 32 || !(sameText_(supplied, schoolToken) || sameText_(sha256_(supplied), EDUNIDHI_EXPORT_KEY_SHA256))) return failure_('Follow-up export access denied.');
  var known = String(payload.knownRevision || '').trim(), now = getRevision();
  if (known && known === String(now)) return createJsonResponse({ success: true, unchanged: true, data: { schemaVersion: 1, schoolId: ACTIVE_SCHOOL_ID, revision: now }, serverTime: new Date().toISOString() });
  return readConsistently_(function(revision) {
    var ss = SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
    var rows = function(tab) { return getSheetDataAsJson(ss.getSheetByName(tab)); };
    var students = pickFields_(rows(TAB_NAMES.STUDENTS), ['id', 'rollNo', 'name', 'classId', 'className', 'section', 'parentName', 'phone', 'altPhone', 'isActive', 'permissionExpiresAt', 'manualCategoryOverride']);
    if (!students.length) return failure_('The source school roster is empty; no snapshot was returned.');
    var installmentRows = rows(TAB_NAMES.INSTALLMENTS), feeHeads = {}, feeMonths = {}, allocated = {}, paidFor = {}, split = {};
    installmentRows.forEach(function(row) { feeHeads[row.id] = row.headName;
      var month = /^\d{4}-(\d{2})-\d{2}/.exec(String(row.dueDate || ''));
      if (month && Number(row.totalInstallments) > 1) feeMonths[row.id] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month[1]) - 1];
    });
    rows(TAB_NAMES.PAYMENT_ALLOCATIONS).forEach(function(row) {
      allocated[row.transactionId] = (allocated[row.transactionId] || 0) + Number(row.allocatedAmount || 0);
      // Which instalment got how much, so Edunidhi can show which month's fee came when.
      if (Number(row.allocatedAmount) > 0) (split[row.transactionId] || (split[row.transactionId] = [])).push([row.installmentId, Number(row.allocatedAmount)]);
      // What the receipt was paid for: "School Tuition Fee (Aug, Sep)".
      var head = String(row.headName || feeHeads[row.installmentId] || '').trim();
      if (!(Number(row.allocatedAmount) > 0) || !head) return;
      var heads = paidFor[row.transactionId] || (paidFor[row.transactionId] = {}), months = heads[head] || (heads[head] = []);
      if (feeMonths[row.installmentId] && months.indexOf(feeMonths[row.installmentId]) < 0) months.push(feeMonths[row.installmentId]);
    });
    var paidForText = function(heads) { return Object.keys(heads || {}).map(function(head) { return head + (heads[head].length ? ' (' + heads[head].join(', ') + ')' : ''); }).join(', '); };
    var transactions = pickFields_(rows(TAB_NAMES.TRANSACTIONS), ['id', 'receiptNo', 'studentId', 'studentName', 'studentRollNo', 'studentClass', 'date', 'amount', 'paymentMode', 'isCancelled', 'status', 'permissionDate', 'slipGiven', 'permissionUpdated']);
    transactions.forEach(function(row) { row.allocatedAmount = allocated[row.id] || 0; row.paidFor = paidForText(paidFor[row.id]); row.split = split[row.id] || []; });
    var settings = rows(TAB_NAMES.SETTINGS), academicYear = '';
    try { academicYear = JSON.parse(settings[0].schoolProfileJson).academicYear || ''; } catch (ignoredProfile) {}
    return createJsonResponse({
      success: true,
      data: {
        schemaVersion: 1, schoolId: ACTIVE_SCHOOL_ID, revision: revision, syncedAt: new Date().toISOString(), academicYear: academicYear, students: students,
        structures: pickFields_(rows(TAB_NAMES.FEE_STRUCTURES), ['id', 'studentId', 'headName', 'actualFee', 'committedFee', 'concession', 'isSpotFee', 'installmentsCount']),
        installments: pickFields_(installmentRows, ['id', 'feeStructureId', 'studentId', 'headName', 'installmentName', 'installmentNumber', 'totalInstallments', 'amount', 'dueDate', 'paidAmount', 'balanceAmount', 'status']),
        transactions: transactions
      },
      message: 'Read-only follow-up snapshot.', serverTime: new Date().toISOString()
    });
  });
}

function handleAction(action, payload, openWorkbook) {
  configureSchool(payload);
  var ss = openWorkbook || SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
  if (/Gayatri/.test(action)) {
    if (ACTIVE_SCHOOL_ID !== 'SRI_GAYATRI') return failure_('Sri Gayatri finance actions require the Sri Gayatri workspace.');
    return handleGayatriFinanceAction(ss, action, payload || {});
  }

  switch (action) {
    case 'addStudent':
      return addStudentHandler(ss, payload);

    case 'updateStudent':
      return updateStudentHandler(ss, payload);

    case 'setStudentActive':
      return setStudentActiveHandler(ss, payload);

    case 'savePermission':
      return savePermissionHandler(ss, payload);

    case 'bulkAddStudents':
      return bulkAddStudentsHandler(ss, payload);

    case 'saveFeeStructure':
      return saveFeeStructureHandler(ss, payload);

    case 'recordPayment':
      return recordPaymentHandler(ss, payload);

    case 'cancelPayment':
      return cancelPaymentHandler(ss, payload);

    case 'splitReceiptMoney':
      return splitReceiptMoneyHandler(ss, payload);

    case 'updateTransactionSlip':
      return updateTransactionSlipHandler(ss, payload);

    case 'saveClassConfig':
      return saveClassConfigHandler(ss, payload);

    case 'saveFeeHead':
      return saveFeeHeadHandler(ss, payload);

    case 'saveSettings':
      return saveSettingsHandler(ss, payload);

    case 'saveDailyTarget':
      return saveDailyTargetHandler(ss, payload);

    case 'closeDay':
      return closeDayHandler(ss, payload);

    case 'addCashExpense':
      return addCashExpenseHandler(ss, payload);

    case 'deleteCashExpense':
    case 'cancelCashExpense':
      return cancelCashExpenseHandler(ss, payload);

    case 'addCashExpenseHead':
      return addCashExpenseHeadHandler(ss, payload);

    case 'updateCashExpense':
      return updateCashExpenseHandler(ss, payload);

    case 'addCashHandover':
      return addCashHandoverHandler(ss, payload);

    case 'updateCashHandover':
      return createJsonResponse({ success: false, error: 'Saved handovers are final. Cancel the handover to correct it.', serverTime: new Date().toISOString() });

    case 'cancelCashHandover':
      return cancelCashHandoverHandler(ss, payload);

    case 'saveCashCount':
      return saveCashCountHandler_(ss, payload);

    case 'moneyConfirm':
    case 'moneyMissing':
    case 'moneyPutBack':
      return payload.accountsDept_ === true ? moneyWrite_(ss, action, payload) : failure_('Only the Accounts Dept can do this.');

    case 'reopenDay':
      return reopenDayHandler(ss, payload);

    case 'importChunk':
      return importChunkHandler(ss, payload);

    default:
      return createJsonResponse({ success: false, error: 'Unknown action: ' + action, serverTime: new Date().toISOString() });
  }
}

// -------------------------------------------------------------------------
// Tab Setup & Helpers
// -------------------------------------------------------------------------
function ensureTabsExist(ss) {
  var schema = {};
  schema[TAB_NAMES.STUDENTS] = ['id', 'rollNo', 'name', 'classId', 'className', 'section', 'parentName', 'phone', 'altPhone', 'address', 'admissionDate', 'isActive', 'notes', 'permissionExpiresAt', 'permissionReason', 'manualCategoryOverride', 'createdAt', 'updatedAt'];
  schema[TAB_NAMES.FEE_STRUCTURES] = ['id', 'studentId', 'headName', 'actualFee', 'committedFee', 'concession', 'concessionReason', 'commitmentReceiptNo', 'commitmentDate', 'installmentsCount', 'isSpotFee', 'remarks'];
  schema[TAB_NAMES.INSTALLMENTS] = ['id', 'feeStructureId', 'studentId', 'headName', 'installmentName', 'installmentNumber', 'totalInstallments', 'amount', 'dueDate', 'paidAmount', 'balanceAmount', 'status'];
  var transactionHeaders = ['id', 'receiptNo', 'studentId', 'studentName', 'studentRollNo', 'studentClass', 'date', 'amount', 'paymentMode', 'referenceNo', 'remarks', 'isCancelled', 'cancellationReason', 'cancelledAt', 'collectedBy', 'permissionDate', 'slipGiven', 'permissionUpdated', 'status', 'idempotencyKey'];
  if (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI') transactionHeaders.push('cashAmount', 'onlineAmount');
  schema[TAB_NAMES.TRANSACTIONS] = transactionHeaders;
  schema[TAB_NAMES.PAYMENT_ALLOCATIONS] = ['id', 'transactionId', 'installmentId', 'studentId', 'headName', 'allocatedAmount', 'createdAt'];
  schema[TAB_NAMES.CLASS_CONFIGS] = ['id', 'className', 'actualFee', 'defaultInstallments', 'defaultDueDayOfMonth', 'startMonth'];
  schema[TAB_NAMES.FEE_HEADS] = ['id', 'headName', 'isMandatory', 'isSpotFee', 'description'];
  schema[TAB_NAMES.SETTINGS] = ['id', 'schoolProfileJson', 'toleranceJson', 'dailyTarget'];
  schema[TAB_NAMES.DAY_CLOSE_RECORDS] = ['id', 'date', 'closedAt', 'closedBy', 'target', 'totalAchieved', 'achievedPercent', 'cashTotal', 'upiTotal', 'otherTotal', 'totalReceiptsCount', 'notes'];
  schema[TAB_NAMES.RECEIPT_COUNTER] = ['id', 'nextReceiptSequence', 'lastReceiptNo', 'updatedAt'];
  schema[TAB_NAMES.AUDIT_LOG] = ['eventId', 'timestamp', 'action', 'entityType', 'entityId', 'studentId', 'receiptNo', 'operator', 'deviceId', 'beforeSummary', 'afterSummary', 'success', 'errorMessage'];
  schema[TAB_NAMES.MIGRATION_REPORT] = ['id', 'timestamp', 'chunkIndex', 'recordsProcessed', 'summaryJson', 'verified'];
  if (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI') {
    schema[TAB_NAMES.LEGACY_PAYMENT_HISTORY] = ['id', 'studentId', 'studentName', 'className', 'committedFees', 'cashPaid', 'onlinePaid', 'totalPaid', 'balance', 'receiptNumbers', 'receiptDates', 'sourceRemarks', 'importedAt'];
    schema[TAB_NAMES.BOOKS_DRESS_HISTORY] = ['id', 'receiptReference', 'cashPaid', 'onlinePaid', 'totalPaid', 'remarks'];
  }

  for (var tabName in schema) {
    var sheet = ss.getSheetByName(tabName);
    if (!sheet) {
      sheet = ss.insertSheet(tabName);
      sheet.appendRow(schema[tabName]);
      sheet.getRange(1, 1, 1, schema[tabName].length).setFontWeight('bold').setBackground('#f1f5f9');
      sheet.setFrozenRows(1);
    } else {
      var existingHeaders = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0].map(String);
      var missingHeaders = schema[tabName].filter(function(header) {
        return existingHeaders.indexOf(header) === -1;
      });
      if (missingHeaders.length > 0) {
        sheet.getRange(1, existingHeaders.length + 1, 1, missingHeaders.length).setValues([missingHeaders]);
        sheet.getRange(1, 1, 1, existingHeaders.length + missingHeaders.length).setFontWeight('bold').setBackground('#f1f5f9');
      }
    }
  }
}

function escapeFormula(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean' || typeof val === 'number') return val;
  var str = String(val);
  if (/^[=+-@]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function getRevision() {
  return Number(PropertiesService.getScriptProperties().getProperty(REVISION_PROPERTY_KEY) || 1);
}

function bumpRevision() {
  var next = getRevision() + 1;
  PropertiesService.getScriptProperties().setProperty(REVISION_PROPERTY_KEY, String(next));
  return next;
}

function parseRowValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' && val.indexOf("'") === 0) {
    return val.substring(1);
  }
  return val;
}

function getSheetDataAsJson(sheet) {
  if (!sheet) return [];
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  var headers = data[0];
  var result = [];

  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    if (!row[0] && row[0] !== 0) continue; // Skip empty rows
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var key = headers[c];
      var rawVal = parseRowValue(row[c]);
      if (rawVal === 'true') rawVal = true;
      if (rawVal === 'false') rawVal = false;
      obj[key] = rawVal;
    }
    result.push(obj);
  }
  return result;
}

function upsertRows(sheet, idColumnIndex, rows) {
  if (!rows || rows.length === 0) return;
  // Only the headings and the ID column are read, not the whole tab.
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var ids = sheet.getRange(1, idColumnIndex, sheet.getLastRow(), 1).getValues();
  var idToRowIndex = {};

  for (var r = 1; r < ids.length; r++) {
    var idVal = String(parseRowValue(ids[r][0])).trim();
    if (idVal) {
      idToRowIndex[idVal] = r + 1; // 1-based row index in sheet
    }
  }

  for (var i = 0; i < rows.length; i++) {
    var item = rows[i];
    var rowId = String(item[headers[idColumnIndex - 1]] || item.id || item.eventId || '').trim();
    var rowArray = [];
    for (var h = 0; h < headers.length; h++) {
      var key = headers[h];
      rowArray.push(escapeFormula(item[key]));
    }

    if (rowId && idToRowIndex[rowId]) {
      var targetRow = idToRowIndex[rowId];
      sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowArray]);
    } else {
      sheet.appendRow(rowArray);
      if (rowId) {
        idToRowIndex[rowId] = sheet.getLastRow();
      }
    }
  }
}

function normalizeFeeHeadForOrder(headName) {
  var value = String(headName || '').toLowerCase();
  if (/(book|stationery)/.test(value)) return 'Books';
  if (/(transport|bus|\bvan\b)/.test(value)) return 'Transport';
  if (/(old|previous|arrear|carryover)/.test(value)) return 'Old Fees';
  if (/(school|tuition|academic)/.test(value)) return 'School Fees';
  return String(headName || '').trim() || 'Fees';
}

function officialInstallmentOrder(item) {
  var head = normalizeFeeHeadForOrder(item.headName);
  var dueDate = String(item.dueDate || '');
  var month = Number(dueDate.slice(5, 7));
  var installmentNumber = Number(item.installmentNumber || 0);
  if (head === 'Books') return 0;
  if (String(head).toLowerCase() === 'annual day fees') return 115;
  if (head === 'Transport') {
    var transportOrder = { 6: 10, 7: 30, 8: 50, 9: 70, 10: 90, 11: 110, 12: 130, 1: 150, 2: 160, 3: 170 };
    return transportOrder[month] || 900;
  }
  if (head === 'School Fees') {
    var schoolOrder = { 6: 15, 7: 20, 8: 40, 9: 60, 10: 80, 11: 100, 12: 120, 1: 140, 2: 155, 3: 165 };
    return schoolOrder[month] || 890;
  }
  if (head === 'Old Fees') return 1000 + installmentNumber;
  return 9999;
}

function compareOfficialInstallments(a, b) {
  var orderDiff = officialInstallmentOrder(a) - officialInstallmentOrder(b);
  if (orderDiff) return orderDiff;
  var dateDiff = String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
  if (dateDiff) return dateDiff;
  return Number(a.installmentNumber || 0) - Number(b.installmentNumber || 0);
}

function calculateOfficialFifoAllocationsForStudent(allInstallments, studentId, paymentAmount) {
  var pending = [];
  for (var i = 0; i < allInstallments.length; i++) {
    var inst = allInstallments[i];
    if (String(inst.studentId) === String(studentId) && Number(inst.balanceAmount || 0) > 0) {
      pending.push(inst);
    }
  }
  pending.sort(compareOfficialInstallments);

  var remaining = Number(paymentAmount || 0);
  var allocations = [];
  for (var p = 0; p < pending.length && remaining > 0; p++) {
    var current = pending[p];
    var amount = Math.min(Number(current.balanceAmount || 0), remaining);
    if (amount > 0) {
      allocations.push({
        installmentId: current.id,
        headName: current.headName,
        installmentNumber: Number(current.installmentNumber || 1),
        totalInstallments: Number(current.totalInstallments || 1),
        dueDate: current.dueDate,
        allocatedAmount: amount
      });
      remaining -= amount;
    }
  }
  return allocations;
}

function allocationsMatchOfficialFifo(clientAllocations, officialAllocations) {
  if (clientAllocations.length !== officialAllocations.length) return false;
  for (var i = 0; i < officialAllocations.length; i++) {
    if (String(clientAllocations[i].installmentId) !== String(officialAllocations[i].installmentId)) return false;
    if (Math.abs(Number(clientAllocations[i].allocatedAmount || 0) - Number(officialAllocations[i].allocatedAmount || 0)) > 0.01) return false;
  }
  return true;
}

function deleteRowsByStudentIdsExceptIds(sheet, studentIds, keepIds) {
  if (!sheet || !studentIds || studentIds.length === 0) return;
  var studentIdSet = {};
  var keepIdSet = {};
  studentIds.forEach(function(id) { if (id) studentIdSet[String(id)] = true; });
  (keepIds || []).forEach(function(id) { if (id) keepIdSet[String(id)] = true; });
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return;
  var headers = data[0];
  var studentIdCol = headers.indexOf('studentId');
  var idCol = headers.indexOf('id');
  if (studentIdCol < 0 || idCol < 0) return;
  for (var r = data.length - 1; r >= 1; r--) {
    var rowStudentId = String(parseRowValue(data[r][studentIdCol]) || '').trim();
    var rowId = String(parseRowValue(data[r][idCol]) || '').trim();
    if (studentIdSet[rowStudentId] && !keepIdSet[rowId]) sheet.deleteRow(r + 1);
  }
}

function logAudit(ss, entry) {
  try {
    var sheet = ss.getSheetByName(TAB_NAMES.AUDIT_LOG);
    if (!sheet) return;
    var row = [
      escapeFormula(entry.eventId || 'evt_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7)),
      escapeFormula(entry.timestamp || new Date().toISOString()),
      escapeFormula(entry.action || ''),
      escapeFormula(entry.entityType || ''),
      escapeFormula(entry.entityId || ''),
      escapeFormula(entry.studentId || ''),
      escapeFormula(entry.receiptNo || ''),
      escapeFormula(entry.operator || ACTIVE_OPERATOR),
      escapeFormula(entry.deviceId || 'WEB'),
      escapeFormula(entry.beforeSummary || ''),
      escapeFormula(entry.afterSummary || ''),
      entry.success !== false,
      escapeFormula(entry.errorMessage || '')
    ];
    sheet.appendRow(row);
  } catch (e) {}
}

// -------------------------------------------------------------------------
// Action Handlers
// -------------------------------------------------------------------------
function getBootstrapData(ss, revision) {
  var students = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.STUDENTS));
  var structures = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.FEE_STRUCTURES));
  var installments = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.INSTALLMENTS));
  var transactions = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.TRANSACTIONS));
  var rawAllocations = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS));
  var classConfigs = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.CLASS_CONFIGS));
  var feeHeads = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.FEE_HEADS));
  var settingsList = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.SETTINGS));
  var dayClosesList = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.DAY_CLOSE_RECORDS));
  var counterList = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.RECEIPT_COUNTER));
  // Cash-book tabs are intentionally read-only on bootstrap: do not create any
  // new tabs or modify the spreadsheet merely by opening the app.
  var cashExpenses = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.CASH_EXPENSES));
  var cashHandovers = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.CASH_HANDOVERS));
  var cashExpenseHeads = getCashExpenseHeadNames(ss);
  var cashCounts = getSheetDataAsJson(ss.getSheetByName(moneyTab_('CashCounts')));

  // Map Allocations back to Transactions
  var allocationInstallments = {};
  for (var ai = 0; ai < installments.length; ai++) {
    allocationInstallments[installments[ai].id] = installments[ai];
  }
  var allocMap = {};
  for (var a = 0; a < rawAllocations.length; a++) {
    var alc = rawAllocations[a];
    var linkedInstallment = allocationInstallments[alc.installmentId] || {};
    if (!allocMap[alc.transactionId]) allocMap[alc.transactionId] = [];
    allocMap[alc.transactionId].push({
      installmentId: alc.installmentId,
      headName: alc.headName,
      installmentNumber: Number(alc.installmentNumber || linkedInstallment.installmentNumber || 1),
      totalInstallments: Number(alc.totalInstallments || linkedInstallment.totalInstallments || 0),
      dueDate: alc.dueDate || linkedInstallment.dueDate || '',
      allocatedAmount: Number(alc.allocatedAmount || 0)
    });
  }

  for (var t = 0; t < transactions.length; t++) {
    var txn = transactions[t];
    txn.amount = Number(txn.amount || 0);
    txn.isCancelled = (txn.isCancelled === true || txn.isCancelled === 'true');
    txn.allocations = allocMap[txn.id] || [];
  }

  for (var i = 0; i < installments.length; i++) {
    var inst = installments[i];
    inst.amount = Number(inst.amount || 0);
    inst.paidAmount = Number(inst.paidAmount || 0);
    inst.balanceAmount = Number(inst.balanceAmount || 0);
    inst.installmentNumber = Number(inst.installmentNumber || 1);
    inst.totalInstallments = Number(inst.totalInstallments || 1);
  }

  for (var s = 0; s < structures.length; s++) {
    var st = structures[s];
    st.actualFee = Number(st.actualFee || 0);
    st.committedFee = Number(st.committedFee || 0);
    st.concession = Number(st.concession || 0);
    st.installmentsCount = Number(st.installmentsCount || 1);
    st.isSpotFee = (st.isSpotFee === true || st.isSpotFee === 'true');
  }

  for (var stU = 0; stU < students.length; stU++) {
    var stu = students[stU];
    stu.isActive = (stu.isActive !== false && stu.isActive !== 'false');
  }

  var dayCloseRecords = {};
  for (var d = 0; d < dayClosesList.length; d++) {
    var dc = dayClosesList[d];
    dayCloseRecords[dc.date || dc.id] = dc;
  }

  var schoolProfile = null;
  var tolerance = null;
  var dailyTarget = 20000;

  if (settingsList.length > 0) {
    var cfg = settingsList[0];
    if (cfg.schoolProfileJson) {
      try { schoolProfile = JSON.parse(cfg.schoolProfileJson); } catch (e) {}
    }
    if (cfg.toleranceJson) {
      try { tolerance = JSON.parse(cfg.toleranceJson); } catch (e) {}
    }
    if (cfg.dailyTarget) dailyTarget = Number(cfg.dailyTarget);
  }

  var nextReceiptSequence = ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 1 : 1029;
  if (counterList.length > 0 && counterList[0].nextReceiptSequence) {
    nextReceiptSequence = Number(counterList[0].nextReceiptSequence);
  }

  if (schoolProfile && typeof schoolProfile === 'object') {
    schoolProfile.nextReceiptSequence = nextReceiptSequence;
  }

  return createJsonResponse({
    success: true,
    data: {
      students: students,
      structures: structures,
      installments: installments,
      transactions: transactions,
      classConfigs: classConfigs,
      feeHeads: feeHeads,
      schoolProfile: schoolProfile,
      tolerance: tolerance,
      dailyTarget: dailyTarget,
      dayCloseRecords: dayCloseRecords,
      cashExpenses: cashExpenses,
      cashExpenseHeads: cashExpenseHeads,
      cashHandovers: cashHandovers,
      cashCounts: cashCounts,
      cashAccountingVersion: 7,
      nextReceiptSequence: nextReceiptSequence,
      syncedAt: new Date().toISOString(),
      revision: revision
    },
    message: 'Bootstrap data loaded from Google Sheets successfully.',
    revision: revision,
    serverTime: new Date().toISOString()
  });
}

function addStudentHandler(ss, payload) {
  var student = payload.student;
  var structures = payload.structures || [];
  var installments = payload.installments || [];

  if (!student || !student.id) {
    return createJsonResponse({ success: false, error: 'Student data and student.id are required.', serverTime: new Date().toISOString() });
  }

  var studentsSheet = ss.getSheetByName(TAB_NAMES.STUDENTS);
  var existingStudents = getSheetDataAsJson(studentsSheet);

  for (var i = 0; i < existingStudents.length; i++) {
    if (existingStudents[i].id === student.id) {
      return createJsonResponse({ success: false, error: 'Student ID ' + student.id + ' already exists.', serverTime: new Date().toISOString() });
    }
    if (student.rollNo && String(existingStudents[i].rollNo).trim().toLowerCase() === String(student.rollNo).trim().toLowerCase()) {
      return createJsonResponse({ success: false, error: 'Admission / Roll No. ' + student.rollNo + ' is already assigned to another student.', serverTime: new Date().toISOString() });
    }
  }

  student.createdAt = student.createdAt || new Date().toISOString();
  student.updatedAt = new Date().toISOString();

  upsertRows(studentsSheet, 1, [student]);
  if (structures.length > 0) upsertRows(ss.getSheetByName(TAB_NAMES.FEE_STRUCTURES), 1, structures);
  if (installments.length > 0) upsertRows(ss.getSheetByName(TAB_NAMES.INSTALLMENTS), 1, installments);

  logAudit(ss, {
    eventId: 'evt_add_stu_' + Date.now(),
    action: 'ADD_STUDENT',
    entityType: 'STUDENT',
    entityId: student.id,
    studentId: student.id,
    afterSummary: student.name + ' (' + student.className + ' - ' + student.rollNo + ')',
    success: true
  });

  return createJsonResponse({
    success: true,
    data: { student: student, structures: structures, installments: installments },
    message: 'Student ' + student.name + ' added successfully to Google Sheets.',
    serverTime: new Date().toISOString()
  });
}

var OFFICIAL_SPLIT = [{}];
function recordPaymentHandler(ss, payload) {
  var txn = payload.transaction;
  var idempotencyKey = payload.idempotencyKey || (txn ? txn.idempotencyKey : null) || (txn ? txn.id : null);

  if (!txn || !txn.studentId || !txn.amount || txn.amount <= 0) {
    return createJsonResponse({ success: false, error: 'Valid payment transaction with amount > 0 is required.', serverTime: new Date().toISOString() });
  }

  var txnsSheet = ss.getSheetByName(TAB_NAMES.TRANSACTIONS);
  var existingTxns = getSheetDataAsJson(txnsSheet);

  // 1. Idempotency Check
  if (idempotencyKey) {
    for (var i = 0; i < existingTxns.length; i++) {
      if (existingTxns[i].idempotencyKey === idempotencyKey || existingTxns[i].id === idempotencyKey) {
        var existingTransaction = existingTxns[i];
        var isExistingCancelled = existingTransaction.isCancelled === true || String(existingTransaction.isCancelled).toLowerCase() === 'true';
        if (isExistingCancelled) {
          return createJsonResponse({ success: true, data: { transaction: existingTransaction, duplicateDetected: true }, message: 'Payment was already cancelled.', serverTime: new Date().toISOString() });
        }
        if (String(existingTransaction.studentId) !== String(txn.studentId) || Math.abs(Number(existingTransaction.amount || 0) - Number(txn.amount || 0)) > 0.01) {
          return failure_('This payment number is already attached to a different payment. Refresh the page and check the student.');
        }
        return createJsonResponse({
          success: true,
          data: { transaction: existingTransaction, duplicateDetected: true },
          message: 'Payment was already recorded.',
          serverTime: new Date().toISOString()
        });
      }
    }
  }

  // 2. Load & Validate Installments
  var instSheet = ss.getSheetByName(TAB_NAMES.INSTALLMENTS);
  var allInstallments = getSheetDataAsJson(instSheet);
  var instMap = {};
  for (var k = 0; k < allInstallments.length; k++) {
    instMap[allInstallments[k].id] = allInstallments[k];
  }

  var allocations = txn.allocations || [];
  if (!allocations || allocations.length === 0) {
    return createJsonResponse({ success: false, error: 'Payment must allocate amount to at least one installment.', serverTime: new Date().toISOString() });
  }

  var officialAllocations = calculateOfficialFifoAllocationsForStudent(allInstallments, txn.studentId, txn.amount);
  // Link payments leave the split to the server. No page can send this object.
  if (allocations === OFFICIAL_SPLIT) {
    var officialSum = officialAllocations.reduce(function(sum, item) { return sum + Number(item.allocatedAmount); }, 0);
    if (Math.abs(officialSum - Number(txn.amount)) > 0.01) return failure_('This is more than the fees left to pay.', { data: { expectedAllocations: officialAllocations } });
    allocations = txn.allocations = officialAllocations;
  }
  if (!allocationsMatchOfficialFifo(allocations, officialAllocations)) {
    return createJsonResponse({
      success: false,
      error: 'The dues changed on another computer. Refresh and collect again.',
      data: { expectedAllocations: officialAllocations },
      serverTime: new Date().toISOString()
    });
  }

  var seenInstIds = {};
  var sumAllocated = 0;
  var paidChanges = [];

  for (var a = 0; a < allocations.length; a++) {
    var alc = allocations[a];
    if (seenInstIds[alc.installmentId]) {
      return createJsonResponse({ success: false, error: 'Duplicate installment allocation detected for ID: ' + alc.installmentId, serverTime: new Date().toISOString() });
    }
    seenInstIds[alc.installmentId] = true;

    var inst = instMap[alc.installmentId];
    if (!inst) {
      return createJsonResponse({ success: false, error: 'Installment not found: ' + alc.installmentId, serverTime: new Date().toISOString() });
    }
    if (inst.studentId !== txn.studentId) {
      return createJsonResponse({ success: false, error: 'Installment ' + alc.installmentId + ' does not belong to student ' + txn.studentId, serverTime: new Date().toISOString() });
    }

    var currentBalance = Number(inst.balanceAmount !== undefined ? inst.balanceAmount : (inst.amount - (inst.paidAmount || 0)));
    var alcAmt = Number(alc.allocatedAmount || 0);

    if (alcAmt <= 0) {
      return createJsonResponse({ success: false, error: 'Every installment allocation must be greater than zero.', serverTime: new Date().toISOString() });
    }

    if (alcAmt > currentBalance + 0.01) {
      return createJsonResponse({ success: false, error: 'Allocated amount ₹' + alcAmt + ' exceeds installment balance ₹' + currentBalance, serverTime: new Date().toISOString() });
    }

    sumAllocated += alcAmt;

    var paidBefore = Number(inst.paidAmount || 0);
    paidChanges.push([inst.id, paidBefore, Math.round((paidBefore + alcAmt) * 100) / 100]);
  }

  if (Math.abs(sumAllocated - Number(txn.amount)) > 0.01) {
    return createJsonResponse({ success: false, error: 'Total allocated amount (₹' + sumAllocated + ') does not equal payment amount (₹' + txn.amount + ').', serverTime: new Date().toISOString() });
  }

  // 3. Increment Receipt Counter
  var counterSheet = ss.getSheetByName(TAB_NAMES.RECEIPT_COUNTER);
  var counterRows = getSheetDataAsJson(counterSheet);
  var nextSeq = ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 1 : 1029;
  if (counterRows.length > 0 && counterRows[0].nextReceiptSequence) {
    nextSeq = Number(counterRows[0].nextReceiptSequence);
  }

  for (var receiptIndex = 0; receiptIndex < existingTxns.length; receiptIndex++) {
    var existingReceipt = String(existingTxns[receiptIndex].receiptNo || '');
    var receiptMatch = existingReceipt.match(/(\d+)$/);
    if (receiptMatch) nextSeq = Math.max(nextSeq, Number(receiptMatch[1]) + 1);
  }

  var paymentDateText = String(txn.date || '');
  var paymentYearMatch = paymentDateText.match(/^(\d{4})-/);
  var receiptYear = paymentYearMatch ? paymentYearMatch[1] : Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy');
  var prefix = (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 'SGS-' : 'KSB-') + receiptYear + '-';
  var receiptNo = prefix + String(nextSeq).padStart(5, '0');

  txn.receiptNo = receiptNo;
  txn.status = 'COMMITTED';
  txn.idempotencyKey = idempotencyKey || txn.id;
  txn.isCancelled = false;

  var savedInstallments = saveMoneyChange_(ss, { transaction: txn, allocations: allocations.map(function(row) { return [row.installmentId, String(row.headName || ''), Number(row.allocatedAmount)]; }), paid: paidChanges });

  // The next number is always checked against the saved receipts as well.
  upsertRows(counterSheet, 1, [{
    id: 'main_counter',
    nextReceiptSequence: nextSeq + 1,
    lastReceiptNo: receiptNo,
    updatedAt: new Date().toISOString()
  }]);

  logAudit(ss, {
    eventId: 'evt_pay_' + txn.id,
    action: 'RECORD_PAYMENT',
    entityType: 'TRANSACTION',
    entityId: txn.id,
    studentId: txn.studentId,
    receiptNo: receiptNo,
    afterSummary: 'Recorded payment ₹' + txn.amount + ' via ' + txn.paymentMode,
    success: true
  });

  return createJsonResponse({
    success: true,
    data: { transaction: txn, installments: savedInstallments, nextReceiptSequence: nextSeq + 1 },
    message: 'Payment recorded successfully with Receipt No. ' + receiptNo,
    serverTime: new Date().toISOString()
  });
}

// -------------------------------------------------------------------------
// Saving money. A receipt, its fee split and the instalment balances are on
// different tabs. The whole change is noted first, so if Google stops in the
// middle, the next save completes it exactly once.
// -------------------------------------------------------------------------
function installmentStatus_(balance, paid) { return balance <= 0.01 ? 'paid' : (paid > 0 ? 'partial' : 'unpaid'); }

function setInstallmentPaid_(inst, paid) {
  var amount = Number(inst.amount || 0);
  inst.paidAmount = Math.min(Math.max(0, amount), Math.max(0, Math.round(paid * 100) / 100));
  inst.balanceAmount = Math.max(0, Math.round((amount - inst.paidAmount) * 100) / 100);
  inst.status = installmentStatus_(inst.balanceAmount, inst.paidAmount);
  return inst;
}

// change: { transaction, allocations: [allocation rows], paid: [[instalment ID, before, after]] }
function saveMoneyChange_(ss, change) {
  change.transaction = Object.assign({}, change.transaction);
  delete change.transaction.allocations;
  PropertiesService.getScriptProperties().setProperty('PENDING_MONEY_' + ACTIVE_SCHOOL_ID, JSON.stringify(change));
  return finishPendingMoney_(ss);
}

function finishPendingMoney_(ss) {
  var key = 'PENDING_MONEY_' + ACTIVE_SCHOOL_ID, store = PropertiesService.getScriptProperties(), text = store.getProperty(key);
  if (!text) return null;
  var change = JSON.parse(text), txn = change.transaction;
  upsertRows(ss.getSheetByName(TAB_NAMES.TRANSACTIONS), 1, [txn]);
  if (change.allocations.length) upsertRows(ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS), 1, change.allocations.map(function(row) {
    return { id: 'alc_' + txn.id + '_' + row[0], transactionId: txn.id, installmentId: row[0], studentId: txn.studentId, headName: row[1], allocatedAmount: row[2], createdAt: txn.date || new Date().toISOString() };
  }));
  var paid = {}, updated = [];
  change.paid.forEach(function(row) { paid[String(row[0])] = row; });
  var sheet = ss.getSheetByName(TAB_NAMES.INSTALLMENTS);
  getSheetDataAsJson(sheet).forEach(function(inst) {
    var row = paid[String(inst.id)];
    if (!row) return;
    // Already written before the stop: leave it.
    if (Math.abs(Number(inst.paidAmount || 0) - row[1]) < 0.01) setInstallmentPaid_(inst, row[2]);
    updated.push(inst);
  });
  upsertRows(sheet, 1, updated);
  if (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI') {
    var online = Number(txn.onlineAmount || 0);
    if (!online && ['online', 'upi', 'bank', 'bank transfer'].indexOf(String(txn.paymentMode || '').toLowerCase()) >= 0) online = Number(txn.amount || 0);
    if (txn.isCancelled || online > 0) gayatriSyncOnlineHandover(ss, { sourceKey: 'AUTO-ONLINE:FEE:' + String(txn.id), sourceRef: String(txn.receiptNo || txn.id), date: String(txn.date || '').slice(0, 10), amount: txn.isCancelled ? 0 : online, category: 'School fee online receipt', cancelled: !!txn.isCancelled });
  }
  SpreadsheetApp.flush();
  store.deleteProperty(key);
  return updated;
}

// Money already paid stays with its own fee; what is left over (a fee was
// removed or reduced) pays the other instalments in the usual order.
function carryPaidMoney_(previous, next) {
  var pool = {}, spare = 0;
  previous.forEach(function(inst) { pool[inst.headName] = (pool[inst.headName] || 0) + Math.max(0, Number(inst.paidAmount || 0)); });
  var ordered = next.slice().sort(compareOfficialInstallments);
  ordered.forEach(function(inst) {
    var used = Math.min(Number(inst.amount || 0), pool[inst.headName] || 0);
    if (used > 0) pool[inst.headName] -= used;
    setInstallmentPaid_(inst, used);
  });
  Object.keys(pool).forEach(function(head) { spare += pool[head]; });
  ordered.forEach(function(inst) {
    var used = Math.min(inst.balanceAmount, spare);
    if (used > 0.004) { spare -= used; setInstallmentPaid_(inst, inst.paidAmount + used); }
  });
  return Math.round(spare * 100) / 100;
}

function cancelPaymentHandler(ss, payload) {
  var transactionId = payload.transactionId;
  var reason = payload.reason || 'Cancelled by admin';

  if (!transactionId) {
    return createJsonResponse({ success: false, error: 'transactionId is required.', serverTime: new Date().toISOString() });
  }

  var txnsSheet = ss.getSheetByName(TAB_NAMES.TRANSACTIONS);
  var txns = getSheetDataAsJson(txnsSheet);
  var targetTxn = null;

  for (var i = 0; i < txns.length; i++) {
    if (txns[i].id === transactionId) {
      targetTxn = txns[i];
      break;
    }
  }

  if (!targetTxn) {
    return createJsonResponse({ success: false, error: 'Transaction not found: ' + transactionId, serverTime: new Date().toISOString() });
  }

  var alreadyCancelled = targetTxn.isCancelled === true || String(targetTxn.isCancelled).toLowerCase() === 'true';

  if (alreadyCancelled) return createJsonResponse({ success: true, data: { transaction: targetTxn, installments: [] }, message: 'Receipt was already cancelled.', serverTime: new Date().toISOString() });

  // Take this receipt's money off the instalments it paid. After a fee plan
  // was edited, the same money may be on other instalments: those paid last
  // give it back. Money that never reached an instalment is not taken twice.
  var active = {};
  txns.forEach(function(txn) { if (!(txn.isCancelled === true || String(txn.isCancelled).toLowerCase() === 'true')) active[String(txn.id)] = true; });
  var studentAllocations = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS)).filter(function(row) { return String(row.studentId) === String(targetTxn.studentId) && active[String(row.transactionId)]; });
  var insts = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.INSTALLMENTS)).filter(function(row) { return String(row.studentId) === String(targetTxn.studentId); });
  var before = {}, after = {}, totalPaid = 0, totalAllocated = 0, remaining = 0;
  insts.forEach(function(inst) { before[inst.id] = after[inst.id] = Number(inst.paidAmount || 0); totalPaid += before[inst.id]; });
  studentAllocations.forEach(function(row) {
    var amount = Number(row.allocatedAmount || 0);
    totalAllocated += amount;
    if (String(row.transactionId) !== String(transactionId)) return;
    var taken = Math.min(after[row.installmentId] || 0, amount);
    if (taken > 0) after[row.installmentId] -= taken;
    remaining += amount - taken;
  });
  remaining = Math.max(0, remaining - Math.max(0, totalAllocated - totalPaid));
  insts.sort(compareOfficialInstallments).reverse().forEach(function(inst) {
    var taken = Math.min(after[inst.id], remaining);
    if (taken > 0) { after[inst.id] -= taken; remaining -= taken; }
  });

  targetTxn.isCancelled = true;
  targetTxn.cancellationReason = reason;
  targetTxn.cancelledAt = new Date().toISOString();
  targetTxn.status = 'CANCELLED';
  var savedInstallments = saveMoneyChange_(ss, { transaction: targetTxn, allocations: [], paid: insts.filter(function(inst) { return Math.abs(after[inst.id] - before[inst.id]) > 0.004; }).map(function(inst) { return [inst.id, before[inst.id], Math.round(after[inst.id] * 100) / 100]; }) });
  logAudit(ss, {
    eventId: 'evt_cancel_' + transactionId,
    action: 'CANCEL_PAYMENT',
    entityType: 'TRANSACTION',
    entityId: transactionId,
    studentId: targetTxn.studentId,
    receiptNo: targetTxn.receiptNo,
    afterSummary: 'Cancelled receipt ' + targetTxn.receiptNo + ' (Reason: ' + reason + ')',
    success: true
  });

  return createJsonResponse({
    success: true,
    data: { transaction: targetTxn, installments: savedInstallments },
    message: 'Receipt ' + targetTxn.receiptNo + ' cancelled and installment balances restored.',
    serverTime: new Date().toISOString()
  });
}

function rollKey_(student) { return String(student.rollNo === null || student.rollNo === undefined ? '' : student.rollNo).trim().toLowerCase(); }

function duplicateRoll_(savedRows, students) {
  var owner = {};
  savedRows.forEach(function(row) { if (rollKey_(row)) owner[rollKey_(row)] = String(row.id); });
  for (var i = 0; i < students.length; i++) {
    var roll = rollKey_(students[i]);
    if (roll && owner[roll] && owner[roll] !== String(students[i].id)) return String(students[i].rollNo);
    if (roll) owner[roll] = String(students[i].id);
  }
  return '';
}

function updateStudentHandler(ss, payload) {
  var student = payload.student;
  if (!student || !student.id) {
    return createJsonResponse({ success: false, error: 'Student data and student.id required.', serverTime: new Date().toISOString() });
  }
  var sheet = ss.getSheetByName(TAB_NAMES.STUDENTS), rows = getSheetDataAsJson(sheet);
  var saved = rows.filter(function(row) { return String(row.id) === String(student.id); })[0];
  if (!saved) return failure_('Student not found.');
  // The page sends only the fields it changed, so two computers cannot undo
  // each other's work. An older page sends the whole student.
  if (payload.patch === true) student = Object.assign({}, saved, student);
  if (rollKey_(student) !== rollKey_(saved) && duplicateRoll_(rows, [student])) return failure_('Admission / Roll No. ' + student.rollNo + ' is already assigned to another student.');
  student.updatedAt = new Date().toISOString();
  upsertRows(sheet, 1, [student]);
  return createJsonResponse({ success: true, data: { student: student }, message: 'Student updated.', serverTime: new Date().toISOString() });
}

function setStudentActiveHandler(ss, payload) {
  var studentId = payload.studentId;
  var isActive = payload.isActive;
  var studentsSheet = ss.getSheetByName(TAB_NAMES.STUDENTS);
  var students = getSheetDataAsJson(studentsSheet);

  for (var i = 0; i < students.length; i++) {
    if (students[i].id === studentId) {
      students[i].isActive = isActive;
      students[i].updatedAt = new Date().toISOString();
      upsertRows(studentsSheet, 1, [students[i]]);
      return createJsonResponse({ success: true, data: { student: students[i] }, message: 'Student active status set to ' + isActive, serverTime: new Date().toISOString() });
    }
  }
  return createJsonResponse({ success: false, error: 'Student not found.', serverTime: new Date().toISOString() });
}

function savePermissionHandler(ss, payload) {
  var studentId = payload.studentId;
  var permissionExpiresAt = payload.permissionExpiresAt;
  var permissionReason = payload.permissionReason;
  var studentsSheet = ss.getSheetByName(TAB_NAMES.STUDENTS);
  var students = getSheetDataAsJson(studentsSheet);

  for (var i = 0; i < students.length; i++) {
    if (students[i].id === studentId) {
      students[i].permissionExpiresAt = permissionExpiresAt;
      students[i].permissionReason = permissionReason;
      students[i].updatedAt = new Date().toISOString();
      upsertRows(studentsSheet, 1, [students[i]]);
      return createJsonResponse({ success: true, data: { student: students[i] }, message: 'Permission updated until ' + permissionExpiresAt, serverTime: new Date().toISOString() });
    }
  }
  return createJsonResponse({ success: false, error: 'Student not found.', serverTime: new Date().toISOString() });
}

function bulkAddStudentsHandler(ss, payload) {
  var students = payload.students || [];
  var structures = payload.structures || [];
  var installments = payload.installments || [];

  var saved = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.STUDENTS));
  var savedIds = {};
  saved.forEach(function(row) { savedIds[String(row.id)] = true; });
  if (students.some(function(student) { return !student || !student.id || savedIds[String(student.id)]; })) return failure_('A student in this list is already saved. Nothing was added.');
  var duplicate = duplicateRoll_(saved, students);
  if (duplicate) return failure_('Admission / Roll No. ' + duplicate + ' is already assigned to another student. Nothing was added.');

  if (students.length > 0) upsertRows(ss.getSheetByName(TAB_NAMES.STUDENTS), 1, students);
  if (structures.length > 0) upsertRows(ss.getSheetByName(TAB_NAMES.FEE_STRUCTURES), 1, structures);
  if (installments.length > 0) upsertRows(ss.getSheetByName(TAB_NAMES.INSTALLMENTS), 1, installments);

  return createJsonResponse({
    success: true,
    data: { count: students.length },
    message: 'Bulk added ' + students.length + ' students to Google Sheets.',
    serverTime: new Date().toISOString()
  });
}

function saveFeeStructureHandler(ss, payload) {
  var structures = payload.structures || (payload.structure ? [payload.structure] : []);
  var installments = payload.installments || [];
  var studentIds = {};
  // Also when the last fee was removed and both lists are empty.
  if (payload.studentId) studentIds[String(payload.studentId)] = true;
  structures.forEach(function(structure) {
    if (structure && structure.studentId) studentIds[String(structure.studentId)] = true;
  });
  installments.forEach(function(installment) {
    if (installment && installment.studentId) studentIds[String(installment.studentId)] = true;
  });
  var studentIdList = Object.keys(studentIds);
  var structureSheet = ss.getSheetByName(TAB_NAMES.FEE_STRUCTURES);
  var installmentSheet = ss.getSheetByName(TAB_NAMES.INSTALLMENTS);
  var studentIdLookup = {};
  studentIdList.forEach(function(id) { studentIdLookup[String(id)] = true; });
  var previousStructures = getSheetDataAsJson(structureSheet).filter(function(row) { return studentIdLookup[String(row.studentId)]; });
  var previousInstallments = getSheetDataAsJson(installmentSheet).filter(function(row) { return studentIdLookup[String(row.studentId)]; });
  studentIdList.forEach(function(id) {
    var own = function(row) { return String(row.studentId) === id; }, previous = previousInstallments.filter(own);
    if (previous.length) carryPaidMoney_(previous, installments.filter(own));
  });
  try {
    // Save both replacement sets before pruning so a failed write cannot leave
    // a partially replaced fee plan. If any step fails, restore the old rows.
    if (structures.length > 0) upsertRows(structureSheet, 1, structures);
    if (installments.length > 0) upsertRows(installmentSheet, 1, installments);
    if (studentIdList.length > 0) {
      deleteRowsByStudentIdsExceptIds(structureSheet, studentIdList, structures.map(function(row) { return row.id; }));
      deleteRowsByStudentIdsExceptIds(installmentSheet, studentIdList, installments.map(function(row) { return row.id; }));
    }
  } catch (saveError) {
    try {
      if (previousStructures.length > 0) upsertRows(structureSheet, 1, previousStructures);
      if (previousInstallments.length > 0) upsertRows(installmentSheet, 1, previousInstallments);
      if (studentIdList.length > 0) {
        deleteRowsByStudentIdsExceptIds(structureSheet, studentIdList, previousStructures.map(function(row) { return row.id; }));
        deleteRowsByStudentIdsExceptIds(installmentSheet, studentIdList, previousInstallments.map(function(row) { return row.id; }));
      }
    } catch (rollbackError) {
      throw new Error('Fee plan save failed and automatic rollback also failed. Please retry saving the same fee plan. Original error: ' + saveError.toString() + '; rollback error: ' + rollbackError.toString());
    }
    throw saveError;
  }
  return createJsonResponse({ success: true, message: 'Fee structures & installments saved.', serverTime: new Date().toISOString() });
}

// A receipt paid partly in cash and partly online. Its total, date, number and
// months never change here, only how the same money came in.
function splitReceiptMoneyHandler(ss, payload) {
  var fail = function(message) { return createJsonResponse({ success: false, error: message, serverTime: new Date().toISOString() }); };
  if (ACTIVE_SCHOOL_ID !== 'KAKATIYA' || payload.schoolRole_ === 'STAFF') return fail('Only management can change this.');
  var sheet = ss.getSheetByName(TAB_NAMES.TRANSACTIONS);
  var txn = getSheetDataAsJson(sheet).filter(function(row) { return String(row.id) === String(payload.transactionId || ''); })[0];
  if (!txn) return fail('Receipt was not found.');
  if (String(txn.isCancelled).toLowerCase() === 'true') return fail('This receipt is cancelled.');
  var cash = Number(payload.cashAmount), online = Number(payload.onlineAmount);
  if (!(cash >= 0) || !(online >= 0) || !isFinite(cash + online) || Math.round((cash + online) * 100) !== Math.round(Number(txn.amount) * 100)) return fail('Cash and online must add up to the receipt.');
  ensureCashSheetColumns(sheet, ['cashAmount', 'onlineAmount']);
  var before = 'Cash ' + Number(txn.cashAmount || 0) + '; online ' + Number(txn.onlineAmount || 0) + '; paid by ' + txn.paymentMode;
  txn.cashAmount = cash;
  txn.onlineAmount = online;
  upsertRows(sheet, 1, [txn]);
  logAudit(ss, { action: 'SPLIT_RECEIPT_MONEY', entityType: 'TRANSACTION', entityId: txn.id, studentId: txn.studentId, receiptNo: txn.receiptNo, beforeSummary: before, afterSummary: 'Cash ' + cash + '; online ' + online, success: true });
  return createJsonResponse({ success: true, data: { transaction: txn }, message: 'Receipt updated.', serverTime: new Date().toISOString() });
}

function updateTransactionSlipHandler(ss, payload) {
  var transactionId = payload.transactionId;
  var slipGiven = payload.slipGiven;
  var hasPermissionDate = Object.prototype.hasOwnProperty.call(payload, 'permissionDate');
  var permissionDate = String(payload.permissionDate || '').trim();
  if (hasPermissionDate && permissionDate) {
    var parsedPermissionDate = new Date(permissionDate + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(permissionDate) || isNaN(parsedPermissionDate.getTime()) || parsedPermissionDate.toISOString().slice(0, 10) !== permissionDate) {
      return createJsonResponse({ success: false, error: 'Enter a valid permission date.', serverTime: new Date().toISOString() });
    }
  }
  var txnsSheet = ss.getSheetByName(TAB_NAMES.TRANSACTIONS);
  var txns = getSheetDataAsJson(txnsSheet);

  for (var i = 0; i < txns.length; i++) {
    if (txns[i].id === transactionId) {
      var beforeSummary = 'Slip given: ' + String(txns[i].slipGiven === true) + '; permission date: ' + String(txns[i].permissionDate || 'none');
      txns[i].slipGiven = slipGiven;
      txns[i].permissionUpdated = true;
      if (hasPermissionDate) txns[i].permissionDate = permissionDate;
      upsertRows(txnsSheet, 1, [txns[i]]);
      logAudit(ss, {
        action: 'UPDATE_TRANSACTION_SLIP',
        entityType: 'TRANSACTION',
        entityId: transactionId,
        studentId: txns[i].studentId,
        receiptNo: txns[i].receiptNo,
        beforeSummary: beforeSummary,
        afterSummary: 'Slip given: ' + String(slipGiven === true) + '; permission date: ' + String(txns[i].permissionDate || 'none'),
        success: true
      });
      return createJsonResponse({ success: true, data: { transaction: txns[i] }, message: 'Transaction slip updated.', serverTime: new Date().toISOString() });
    }
  }
  return createJsonResponse({ success: false, error: 'Transaction not found.', serverTime: new Date().toISOString() });
}

function saveClassConfigHandler(ss, payload) {
  var classConfigs = payload.classConfigs || (payload.classConfig ? [payload.classConfig] : []);
  if (classConfigs.length > 0) upsertRows(ss.getSheetByName(TAB_NAMES.CLASS_CONFIGS), 1, classConfigs);
  return createJsonResponse({ success: true, message: 'Class fee configs saved.', serverTime: new Date().toISOString() });
}

function saveFeeHeadHandler(ss, payload) {
  var feeHeads = payload.feeHeads || (payload.feeHead ? [payload.feeHead] : []);
  if (feeHeads.length > 0) upsertRows(ss.getSheetByName(TAB_NAMES.FEE_HEADS), 1, feeHeads);
  return createJsonResponse({ success: true, message: 'Fee heads saved.', serverTime: new Date().toISOString() });
}

function saveSettingsHandler(ss, payload) {
  var schoolProfile = payload.schoolProfile;
  var tolerance = payload.tolerance;
  var dailyTarget = payload.dailyTarget || 20000;

  var settingsSheet = ss.getSheetByName(TAB_NAMES.SETTINGS);
  var rowObj = {
    id: 'main_settings',
    schoolProfileJson: schoolProfile ? JSON.stringify(schoolProfile) : '',
    toleranceJson: tolerance ? JSON.stringify(tolerance) : '',
    dailyTarget: dailyTarget
  };
  upsertRows(settingsSheet, 1, [rowObj]);

  if (schoolProfile && schoolProfile.nextReceiptSequence) {
    upsertRows(ss.getSheetByName(TAB_NAMES.RECEIPT_COUNTER), 1, [{
      id: 'main_counter',
      nextReceiptSequence: Number(schoolProfile.nextReceiptSequence),
      updatedAt: new Date().toISOString()
    }]);
  }

  return createJsonResponse({ success: true, message: 'Settings saved to Google Sheets.', serverTime: new Date().toISOString() });
}

function saveDailyTargetHandler(ss, payload) {
  var dailyTarget = payload.dailyTarget;
  var settingsSheet = ss.getSheetByName(TAB_NAMES.SETTINGS);
  var rows = getSheetDataAsJson(settingsSheet);
  var settingsObj = rows.length > 0 ? rows[0] : { id: 'main_settings' };
  settingsObj.dailyTarget = dailyTarget;
  upsertRows(settingsSheet, 1, [settingsObj]);
  return createJsonResponse({ success: true, message: 'Daily target updated.', serverTime: new Date().toISOString() });
}

function ensureCashExpenseSheet(ss) {
  var sheet = ss.getSheetByName(TAB_NAMES.CASH_EXPENSES);
  if (!sheet) {
    sheet = ss.insertSheet(TAB_NAMES.CASH_EXPENSES);
    var headers = ['id', 'voucherNo', 'date', 'amount', 'paidTo', 'expenseHead', 'remarks', 'createdAt', 'updatedAt', 'isDeleted', 'deletedAt', 'isCancelled', 'cancelledAt', 'entryType', 'channel'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.setFrozenRows(1);
  } else if (!sheet.getLastColumn()) {
    var emptyHeaders = ['id', 'voucherNo', 'date', 'amount', 'paidTo', 'expenseHead', 'remarks', 'createdAt', 'updatedAt', 'isDeleted', 'deletedAt', 'isCancelled', 'cancelledAt', 'entryType', 'channel'];
    sheet.appendRow(emptyHeaders);
    sheet.getRange(1, 1, 1, emptyHeaders.length).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.setFrozenRows(1);
  } else {
    ensureCashSheetColumns(sheet, ['isDeleted', 'deletedAt', 'isCancelled', 'cancelledAt', 'entryType', 'channel']);
  }
  return sheet;
}

function ensureCashSheetColumns(sheet, columns) {
  var lastColumn = sheet.getLastColumn();
  if (!lastColumn) return;
  var headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  columns.forEach(function(column) {
    if (headers.indexOf(column) < 0) {
      lastColumn += 1;
      sheet.getRange(1, lastColumn).setValue(column).setFontWeight('bold').setBackground('#f1f5f9');
      headers.push(column);
    }
  });
}

function ensureCashExpenseHeadsSheet(ss) {
  var sheet = ss.getSheetByName(TAB_NAMES.CASH_EXPENSE_HEADS);
  if (!sheet) {
    sheet = ss.insertSheet(TAB_NAMES.CASH_EXPENSE_HEADS);
    var headers = ['id', 'head', 'createdAt'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.setFrozenRows(1);
  } else if (!sheet.getLastColumn()) {
    var emptyHeaders = ['id', 'head', 'createdAt'];
    sheet.appendRow(emptyHeaders);
    sheet.getRange(1, 1, 1, emptyHeaders.length).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getCashExpenseHeadNames(ss) {
  var heads = ['Maintenance', 'Stationery', 'Transport', 'Miscellaneous'];
  var rows = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.CASH_EXPENSE_HEADS));
  rows.forEach(function(row) { if (String(row.head || '').trim()) heads.push(String(row.head).trim()); });
  var seen = {};
  return heads.filter(function(head) {
    var key = String(head).toLocaleLowerCase();
    if (seen[key]) return false;
    seen[key] = true;
    return true;
  });
}

function ensureCashHandoverSheet(ss) {
  var sheet = ss.getSheetByName(TAB_NAMES.CASH_HANDOVERS);
  var headers = ['id', 'voucherNo', 'date', 'againstDate', 'recipient', 'amount', 'channel', 'remarks', 'createdAt', 'updatedAt', 'isCancelled', 'cancelledAt'];
  if (!sheet) {
    sheet = ss.insertSheet(TAB_NAMES.CASH_HANDOVERS);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.setFrozenRows(1);
  } else if (!sheet.getLastColumn()) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.setFrozenRows(1);
  } else {
    ensureCashSheetColumns(sheet, headers.slice(1));
  }
  return sheet;
}

function isValidCashDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

// A date that has not come yet is always a typing mistake, and it hides a second
// copy of an entry until that day. The clock is India's.
function isFutureCashDate(value) {
  return String(value) > new Date(Date.now() + 19800000).toISOString().slice(0, 10);
}

// The cash register starts on 14 Nov 2026 with 3,155 in hand. An expense dated
// before that is kept on record only: the starting balance is already after it.
function validateCashExpense(ss, expense) {
  var heads = getCashExpenseHeadNames(ss);
  var entryType = String(expense && expense.entryType || 'EXPENSE').toUpperCase();
  return expense && isValidCashDate(expense.date) && String(expense.date) >= (entryType === 'EXPENSE' ? '2026-11-01' : '2026-11-14') && Number(expense.amount) > 0 &&
    isFinite(Number(expense.amount)) && String(expense.paidTo || '').trim() &&
    ['EXPENSE', 'GAIN'].indexOf(entryType) >= 0 && ['Cash', 'Online'].indexOf(String(expense.channel || 'Cash')) >= 0 && heads.indexOf(String(expense.expenseHead || '')) >= 0 && String(expense.remarks || '').trim();
}

function addCashExpenseHandler(ss, payload) {
  var expense = payload.expense || {};
  if (!validateCashExpense(ss, expense)) {
    return createJsonResponse({ success: false, error: 'Date, positive amount, Paid To, Expense Head, and Remarks are required.', serverTime: new Date().toISOString() });
  }
  if (isFutureCashDate(expense.date)) return createJsonResponse({ success: false, error: 'This date has not come yet. Please check the date.', serverTime: new Date().toISOString() });
  var sheet = ensureCashExpenseSheet(ss);
  var existing = getSheetDataAsJson(sheet);
  var duplicate = existing.filter(function(row) { return String(row.id) === String(expense.id || ''); })[0];
  if (duplicate) return createJsonResponse({ success: true, data: { expense: duplicate, duplicateDetected: true }, message: 'Expense was already saved.', serverTime: new Date().toISOString() });
  var entryType = String(expense.entryType || 'EXPENSE').toUpperCase();
  var entryPrefix = entryType === 'GAIN' ? 'GAIN-' : 'EXP-';
  var maxVoucherNumber = existing.reduce(function(maximum, row) {
    var match = String(row.voucherNo || '').match(new RegExp('^' + entryPrefix + '(\\d+)$', 'i'));
    return match ? Math.max(maximum, Number(match[1])) : maximum;
  }, 0);
  var now = new Date().toISOString();
  expense.id = expense.id || Utilities.getUuid();
  expense.voucherNo = entryPrefix + String(maxVoucherNumber + 1).padStart(3, '0');
  expense.amount = Number(expense.amount);
  expense.entryType = entryType;
  // Money spent is always cash. Money received can be cash or online.
  expense.channel = entryType === 'GAIN' && expense.channel === 'Online' ? 'Online' : 'Cash';
  expense.paidTo = String(expense.paidTo).trim();
  expense.remarks = String(expense.remarks || '').trim();
  expense.createdAt = now;
  expense.updatedAt = now;
  expense.isDeleted = false;
  expense.isCancelled = false;
  upsertRows(sheet, 1, [expense]);
  return createJsonResponse({ success: true, data: { expense: expense }, message: 'Cash expense saved.', serverTime: now });
}

function updateCashExpenseHandler(ss, payload) {
  return createJsonResponse({ success: false, error: 'Saved vouchers are final. Cancel the voucher and create a new one to correct it.', serverTime: new Date().toISOString() });
}

function cancelCashExpenseHandler(ss, payload) {
  var expenseId = String(payload.expenseId || '');
  var sheet = ss.getSheetByName(TAB_NAMES.CASH_EXPENSES);
  if (!sheet || !expenseId) return createJsonResponse({ success: false, error: 'Cash expense was not found.', serverTime: new Date().toISOString() });
  ensureCashSheetColumns(sheet, ['isDeleted', 'deletedAt', 'isCancelled', 'cancelledAt']);
  var existing = getSheetDataAsJson(sheet).filter(function(row) { return String(row.id) === expenseId; })[0];
  if (!existing) return createJsonResponse({ success: false, error: 'Cash expense was not found.', serverTime: new Date().toISOString() });
  if (existing.isCancelled === true || String(existing.isCancelled).toLowerCase() === 'true' || existing.isDeleted === true || String(existing.isDeleted).toLowerCase() === 'true') {
    return createJsonResponse({ success: true, message: 'Cash expense was already cancelled.', serverTime: new Date().toISOString() });
  }
  var now = new Date().toISOString();
  existing.isCancelled = true;
  existing.cancelledAt = now;
  existing.updatedAt = now;
  upsertRows(sheet, 1, [existing]);
  return createJsonResponse({ success: true, data: { expense: existing }, message: 'Cash expense cancelled.', serverTime: now });
}

function addCashExpenseHeadHandler(ss, payload) {
  var head = String(payload.head || '').trim().replace(/\s+/g, ' ');
  if (!head || head.length > 60) return createJsonResponse({ success: false, error: 'Enter an expense head of 1 to 60 characters.', serverTime: new Date().toISOString() });
  var heads = getCashExpenseHeadNames(ss);
  var existing = heads.filter(function(item) { return item.toLocaleLowerCase() === head.toLocaleLowerCase(); })[0];
  if (existing) return createJsonResponse({ success: true, data: { heads: heads }, message: 'Expense head already exists.', serverTime: new Date().toISOString() });
  var now = new Date().toISOString();
  var id = Utilities.getUuid();
  upsertRows(ensureCashExpenseHeadsSheet(ss), 1, [{ id: id, head: head, createdAt: now }]);
  heads.push(head);
  return createJsonResponse({ success: true, data: { heads: heads }, message: 'Expense head added.', serverTime: now });
}

function validateCashHandover(handover) {
  var channel = String(handover && handover.channel || 'Cash');
  return handover && isValidCashDate(handover.date) && String(handover.date) >= '2026-11-16' && Number(handover.amount) > 0 &&
    isFinite(Number(handover.amount)) && ['Mr. Joshi', 'Mr. Rajesh'].indexOf(String(handover.recipient || '')) >= 0 &&
    ['Cash', 'Online'].indexOf(channel) >= 0;
}

function formatCashVoucherDate(value) {
  var parts = String(value || '').split('-');
  if (parts.length !== 3) return String(value || '');
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return parts[2] + ' ' + months[Number(parts[1]) - 1] + ' ' + parts[0];
}

function addCashHandoverHandler(ss, payload) {
  var handover = payload.handover || {};
  if (!validateCashHandover(handover)) return createJsonResponse({ success: false, error: 'Handover date, positive amount, and a valid recipient are required.', serverTime: new Date().toISOString() });
  if (isFutureCashDate(handover.date)) return createJsonResponse({ success: false, error: 'This date has not come yet. Please check the date.', serverTime: new Date().toISOString() });
  // Online money goes to Mr. Joshi when the Accounts Dept confirms it. A second
  // entry by hand would take the same money out twice.
  if (handover.channel === 'Online' && payload.accountsDept_ !== true) return failure_('Online money is handed over by itself when the Accounts Dept confirms it. Enter only cash here.');
  var handoverSheet = ensureCashHandoverSheet(ss);
  var savedHandovers = getSheetDataAsJson(handoverSheet);
  var duplicate = savedHandovers.filter(function(row) { return String(row.id) === String(handover.id || ''); })[0];
  if (duplicate) return createJsonResponse({ success: true, data: { handover: duplicate, duplicateDetected: true }, message: 'Handover was already saved.', serverTime: new Date().toISOString() });
  handover.channel = handover.channel === 'Online' ? 'Online' : 'Cash';
  handover.againstDate = handover.againstDate || handover.date;
  if (!isValidCashDate(handover.date) || String(handover.date) < '2026-11-16' || !isValidCashDate(handover.againstDate) || String(handover.againstDate) < '2026-11-14' || String(handover.againstDate) > String(handover.date)) return createJsonResponse({ success: false, error: 'Handover date must be 16 Nov 2026 or later, and the against date must be on or before it.', serverTime: new Date().toISOString() });
  var now = new Date().toISOString();
  handover.id = handover.id || Utilities.getUuid();
  var existing = savedHandovers;
  var maxVoucher = existing.reduce(function(maximum, row) { var match = String(row.voucherNo || '').match(/^HND-(\d+)$/i); return match ? Math.max(maximum, Number(match[1])) : maximum; }, existing.length);
  handover.voucherNo = 'HND-' + String(maxVoucher + 1).padStart(3, '0');
  handover.amount = Number(handover.amount);
  handover.remarks = String(handover.remarks || ('Handover amount against ' + formatCashVoucherDate(handover.againstDate) + '; handed over on ' + formatCashVoucherDate(handover.date) + '.')).trim();
  handover.isCancelled = false;
  handover.createdAt = now;
  handover.updatedAt = now;
  upsertRows(ensureCashHandoverSheet(ss), 1, [handover]);
  return createJsonResponse({ success: true, data: { handover: handover }, message: 'Cash handover saved.', serverTime: now });
}

function cancelCashHandoverHandler(ss, payload) {
  var handoverId = String(payload.handoverId || '');
  var sheet = ensureCashHandoverSheet(ss);
  if (!handoverId) return createJsonResponse({ success: false, error: 'Cash handover was not found.', serverTime: new Date().toISOString() });
  var existing = getSheetDataAsJson(sheet).filter(function(row) { return String(row.id) === handoverId; })[0];
  if (!existing) return createJsonResponse({ success: false, error: 'Cash handover was not found.', serverTime: new Date().toISOString() });
  if (existing.isCancelled === true || String(existing.isCancelled).toLowerCase() === 'true') return createJsonResponse({ success: true, message: 'Cash handover was already cancelled.', serverTime: new Date().toISOString() });
  var now = new Date().toISOString();
  existing.isCancelled = true;
  existing.cancelledAt = now;
  existing.updatedAt = now;
  upsertRows(sheet, 1, [existing]);
  return createJsonResponse({ success: true, data: { handover: existing }, message: 'Cash handover cancelled.', serverTime: now });
}

// -------------------------------------------------------------------------
// Accounts Dept: money that came to the bank, confirmed one by one or together.
// Edunidhi's server asks, with its own key; no KTS sign-in can reach this.
// Confirming Kakatiya's money makes the Online handover to Mr. Joshi in the
// same step. Sri Gayatri has no such handover, so there only the mark is kept.
// -------------------------------------------------------------------------
var MONEY_ACTIONS = ['moneyList', 'moneyConfirm', 'moneyMissing', 'moneyPutBack'];
var MONEY_START = '2026-11-14';
// This handover was entered on 8 Dec 2026 at 12:17 for every online receipt till then.
var MONEY_FIRST_HANDOVER = { voucherNo: 'HND-015', till: '2026-12-08 12:17' };
var MONEY_HEADERS = ['id', 'state', 'amount', 'receiptNo', 'handoverId', 'batch', 'at', 'note'];

function moneyTab_(name) { return (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 'SG_' : '') + name; }
function moneyYes_(value) { return value === true || String(value).toLowerCase() === 'true'; }
function moneySheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(moneyTab_(name));
  if (!sheet) { sheet = ss.insertSheet(moneyTab_(name)); sheet.appendRow(headers); sheet.setFrozenRows(1); }
  return sheet;
}
function moneyText_(value, max) { return String(value === null || value === undefined ? '' : value).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max); }

function moneyRequest_(action, payload) {
  var key = String(payload.accessToken || '');
  if (key.length < 32 || !sameText_(sha256_(key), EDUNIDHI_EXPORT_KEY_SHA256)) return failure_('Access denied.');
  if (action === 'moneyList') return readConsistently_(function() {
    return createJsonResponse({ success: true, data: moneyList_(SpreadsheetApp.openById(TARGET_SPREADSHEET_ID)), serverTime: new Date().toISOString() });
  });
  payload.accountsDept_ = true;
  ACTIVE_OPERATOR = 'ACCOUNTS_DEPT';
  return handleWrite_(action, payload);
}

// Every rupee that came by link or online since 14 Nov, with what was said about it.
function moneyItems_(ss) {
  var kakatiya = ACTIVE_SCHOOL_ID === 'KAKATIYA', rows = function(tab) { return getSheetDataAsJson(ss.getSheetByName(tab)); };
  var handovers = kakatiya ? rows(TAB_NAMES.CASH_HANDOVERS) : [], handoverById = {}, saved = {};
  handovers.forEach(function(row) { handoverById[row.id] = row; });
  rows(moneyTab_('MoneyConfirmed')).forEach(function(row) { saved[row.id] = row; });
  var first = handovers.filter(function(row) { return row.voucherNo === MONEY_FIRST_HANDOVER.voucherNo && !moneyYes_(row.isCancelled); })[0] || null;
  var list = [];
  rows(TAB_NAMES.TRANSACTIONS).forEach(function(row) {
    var date = String(row.date || ''), mode = String(row.paymentMode || ''), link = mode === 'Link Payment', split = Number(row.cashAmount) > 0 || Number(row.onlineAmount) > 0;
    if (date.slice(0, 10) < MONEY_START || !kakatiya && !link) return;
    var amount = split ? Number(row.onlineAmount || 0) : mode === 'Cash' ? 0 : Number(row.amount || 0), off = moneyYes_(row.isCancelled);
    if (!(amount > 0) && !saved[row.id]) return;
    list.push({ id: String(row.id), kind: link ? 'LINK' : 'ONLINE', date: date, amount: off ? 0 : amount, name: row.studentName, cls: row.studentClass, receiptNo: row.receiptNo, ref: String(row.referenceNo || ''), note: String(row.remarks || ''), off: off,
      old: kakatiya && !split && !link && date < MONEY_FIRST_HANDOVER.till });
  });
  if (kakatiya) rows(TAB_NAMES.CASH_EXPENSES).forEach(function(row) {
    var date = String(row.date || ''), off = moneyYes_(row.isCancelled) || moneyYes_(row.isDeleted);
    if (row.entryType !== 'GAIN' || row.channel !== 'Online' || date < MONEY_START) return;
    list.push({ id: String(row.id), kind: 'OTHER', date: date, amount: off ? 0 : Number(row.amount || 0), name: row.paidTo, cls: row.expenseHead, receiptNo: row.voucherNo, ref: '', note: String(row.remarks || ''), off: off });
  });
  // Until the first confirmation, that handover stands for its receipts. From then
  // on each of them has its own mark, so a receipt entered late is asked for too.
  var marked = Object.keys(saved).some(function(id) { return saved[id].batch === MONEY_FIRST_HANDOVER.voucherNo; });
  var covered = marked || !first ? [] : list.filter(function(item) { return item.old && !item.off && !saved[item.id]; });
  var firstOk = marked || !first || Math.round(covered.reduce(function(sum, item) { return sum + item.amount; }, 0) * 100) === Math.round(Number(first.amount) * 100);
  list.forEach(function(item) {
    var mark = saved[item.id], handover = mark && mark.handoverId ? handoverById[mark.handoverId] : null;
    item.state = 'WAITING';
    if (!mark) { if (covered.indexOf(item) >= 0) { item.state = 'RECEIVED'; item.batch = MONEY_FIRST_HANDOVER.voucherNo; item.voucherNo = first.voucherNo; item.at = first.createdAt; item.handoverId = first.id; } return; }
    if (mark.state === 'MISSING') { item.state = 'MISSING'; item.said = mark.note; item.at = mark.at; return; }
    // The handover was cancelled in Cash accounts, or never got written: ask again.
    if (mark.state !== 'RECEIVED' || mark.handoverId && (!handover || moneyYes_(handover.isCancelled))) return;
    item.state = Math.round(Number(mark.amount) * 100) === Math.round(item.amount * 100) ? 'RECEIVED' : 'CHANGED';
    item.confirmed = Number(mark.amount); item.batch = mark.batch; item.at = mark.at; item.handoverId = mark.handoverId; item.voucherNo = handover ? handover.voucherNo : '';
  });
  return { items: list.filter(function(item) { return !item.off || item.state === 'CHANGED'; }), firstOk: firstOk, covered: covered };
}

function moneyList_(ss) {
  var all = moneyItems_(ss), newest = function(a, b) { return String(b.date).localeCompare(String(a.date)); };
  var clean = function(item) { return { id: item.id, kind: item.kind, state: item.state, date: item.date, amount: item.amount, name: item.name, cls: item.cls, receiptNo: item.receiptNo, ref: item.ref, note: item.note, said: item.said || '', off: item.off === true, confirmed: item.confirmed || 0, batch: item.batch || '', voucherNo: item.voucherNo || '', at: item.at || '' }; };
  var done = all.items.filter(function(item) { return item.state === 'RECEIVED'; }).sort(function(a, b) { return String(b.at).localeCompare(String(a.at)) || newest(a, b); });
  return {
    schoolId: ACTIVE_SCHOOL_ID, firstOk: all.firstOk,
    open: all.items.filter(function(item) { return item.state !== 'RECEIVED'; }).sort(newest).map(clean),
    done: done.slice(0, 400).map(clean), doneCount: done.length, doneAmount: done.reduce(function(sum, item) { return sum + item.amount; }, 0)
  };
}

// Rows already there are written again; all new rows go in with one write.
function moneySave_(ss, rows) {
  var sheet = moneySheet_(ss, 'MoneyConfirmed', MONEY_HEADERS), known = {}, fresh = [];
  getSheetDataAsJson(sheet).forEach(function(row) { known[row.id] = true; });
  rows.forEach(function(row) { if (known[row.id]) upsertRows(sheet, 1, [row]); else fresh.push(MONEY_HEADERS.map(function(head) { return escapeFormula(row[head]); })); });
  if (fresh.length) sheet.getRange(sheet.getLastRow() + 1, 1, fresh.length, MONEY_HEADERS.length).setNumberFormat('@').setValues(fresh);
}

function moneyWrite_(ss, action, payload) {
  var read = moneyItems_(ss), items = read.items, byId = {}, now = new Date().toISOString(), kakatiya = ACTIVE_SCHOOL_ID === 'KAKATIYA';
  if (!read.firstOk) return failure_('The receipts of 14 Nov to 8 Dec do not add up to the first online handover any more. Management must look at them first.');
  if (read.covered.length) moneySave_(ss, read.covered.map(function(item) { return { id: item.id, state: 'RECEIVED', amount: item.amount, receiptNo: item.receiptNo, handoverId: item.handoverId, batch: item.batch, at: item.at, note: '' }; }));
  items.forEach(function(item) { byId[item.id] = item; });
  var changed = function() { return failure_('The list has changed. Please look at it again.', { refresh: true }); };
  var answer = function(extra) { return createJsonResponse({ success: true, data: Object.assign({ list: moneyList_(ss) }, extra || {}), serverTime: now }); };

  if (action === 'moneyMissing') {
    var one = byId[String(payload.id)], note = moneyText_(payload.note, 200);
    if (!one || one.state !== 'WAITING' && one.state !== 'MISSING') return changed();
    moneySave_(ss, [{ id: one.id, state: payload.clear === true ? 'WAITING' : 'MISSING', amount: one.amount, receiptNo: one.receiptNo, handoverId: '', batch: '', at: now, note: note }]);
    logAudit(ss, { action: payload.clear === true ? 'MONEY_ASKED_AGAIN' : 'MONEY_NOT_RECEIVED', entityType: 'MONEY', entityId: one.id, receiptNo: one.receiptNo, afterSummary: 'Rs ' + one.amount + ' ' + note });
    return answer();
  }

  if (action === 'moneyPutBack') {
    var batch = String(payload.batch || ''), inBatch = items.filter(function(item) { return batch && item.batch === batch; });
    if (!inBatch.length || batch === MONEY_FIRST_HANDOVER.voucherNo) return changed();
    if (inBatch[0].handoverId) {
      var undone = JSON.parse(cancelCashHandoverHandler(ss, { handoverId: inBatch[0].handoverId }).getContent());
      if (undone.success !== true) return failure_(undone.error || 'This was not put back. Please try again.');
    }
    moneySave_(ss, inBatch.map(function(item) { return { id: item.id, state: 'WAITING', amount: item.amount, receiptNo: item.receiptNo, handoverId: '', batch: '', at: now, note: '' }; }));
    logAudit(ss, { action: 'MONEY_PUT_BACK', entityType: 'MONEY', entityId: batch, afterSummary: inBatch.length + ' receipts' });
    return answer();
  }

  var press = String(payload.press || ''), ids = Array.isArray(payload.ids) ? payload.ids.map(String) : [];
  if (!/^[A-Za-z0-9-]{8,64}$/.test(press) || !ids.length || ids.length > 500) return failure_('Choose the money that came first.');
  var chosen = ids.map(function(id) { return byId[id]; });
  // The same press sent twice by a weak network is one confirmation.
  if (chosen.every(function(item) { return item && item.state === 'RECEIVED' && item.batch === press; })) return answer({ voucherNo: chosen[0].voucherNo, already: true });
  var seen = {}, wrong = chosen.some(function(item, index) { var again = seen[ids[index]]; seen[ids[index]] = true; return !item || again || !(item.amount > 0) || item.state !== 'WAITING' && item.state !== 'MISSING'; });
  var total = wrong ? 0 : Math.round(chosen.reduce(function(sum, item) { return sum + item.amount; }, 0) * 100) / 100;
  if (wrong || total !== Math.round(Number(payload.total) * 100) / 100) return changed();
  var handoverId = kakatiya ? 'accounts-' + press : '', days = chosen.map(function(item) { return String(item.date).slice(0, 10); }).sort(), today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'), voucherNo = '';
  // The marks go first. Without a handover they count for nothing, so a stop in
  // between leaves the money waiting, never handed over twice.
  moneySave_(ss, chosen.map(function(item) { return { id: item.id, state: 'RECEIVED', amount: item.amount, receiptNo: item.receiptNo, handoverId: handoverId, batch: press, at: now, note: '' }; }));
  if (kakatiya) {
    var last = days[days.length - 1], made = JSON.parse(addCashHandoverHandler(ss, { accountsDept_: true, handover: {
      id: handoverId, date: today, againstDate: last > today ? today : last, recipient: 'Mr. Joshi', channel: 'Online', amount: total,
      remarks: 'Confirmed by Accounts Dept: ' + chosen.length + ' payment' + (chosen.length === 1 ? '' : 's') + ', ' + formatCashVoucherDate(days[0]) + (last === days[0] ? '' : ' to ' + formatCashVoucherDate(last)) + '.'
    } }).getContent());
    if (made.success !== true) return failure_(made.error || 'The handover was not saved. Please try again.');
    voucherNo = made.data.handover.voucherNo;
  }
  logAudit(ss, { action: 'MONEY_CONFIRMED', entityType: 'MONEY', entityId: press, receiptNo: voucherNo, afterSummary: chosen.length + ' payments, Rs ' + total });
  return answer({ voucherNo: voucherNo, amount: total, count: chosen.length });
}

// The cash counted in the box at the end of a day, beside what the software says.
function saveCashCountHandler_(ss, payload) {
  var count = payload.count || {}, counted = Number(count.counted), expected = Number(count.expected);
  if (ACTIVE_SCHOOL_ID !== 'KAKATIYA' || !isValidCashDate(count.date) || String(count.date) < MONEY_START || isFutureCashDate(count.date) || !isFinite(counted) || counted < 0 || !isFinite(expected) || String(count.counted === undefined ? '' : count.counted).trim() === '') return failure_('Type the cash you counted.');
  var row = { id: 'count-' + count.date, date: String(count.date), counted: counted, expected: expected, difference: Math.round((counted - expected) * 100) / 100, note: moneyText_(count.note, 200), by: ACTIVE_OPERATOR, at: new Date().toISOString() };
  upsertRows(moneySheet_(ss, 'CashCounts', ['id', 'date', 'counted', 'expected', 'difference', 'note', 'by', 'at']), 1, [row]);
  return createJsonResponse({ success: true, data: { count: row }, message: 'Cash count saved.', serverTime: row.at });
}

function closeDayHandler(ss, payload) {
  var record = payload.record;
  if (!record || !record.date) {
    return createJsonResponse({ success: false, error: 'Day close record with date is required.', serverTime: new Date().toISOString() });
  }
  record.id = record.date;
  upsertRows(ss.getSheetByName(TAB_NAMES.DAY_CLOSE_RECORDS), 1, [record]);
  return createJsonResponse({ success: true, message: 'Day closed for date ' + record.date, serverTime: new Date().toISOString() });
}

function reopenDayHandler(ss, payload) {
  var date = payload.date;
  var sheet = ss.getSheetByName(TAB_NAMES.DAY_CLOSE_RECORDS);
  var data = sheet.getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][0]) === date || String(data[r][1]) === date) {
      sheet.deleteRow(r + 1);
      return createJsonResponse({ success: true, message: 'Day close reopened for date ' + date, serverTime: new Date().toISOString() });
    }
  }
  return createJsonResponse({ success: true, message: 'Day was not closed.', serverTime: new Date().toISOString() });
}

function importChunkHandler(ss, payload) {
  var chunkIndex = payload.chunkIndex || 0;
  var data = payload.data || {};
  var requiredArrays = ['students', 'structures', 'installments', 'transactions'];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return createJsonResponse({ success: false, error: 'Backup data must be a JSON object.', serverTime: new Date().toISOString() });
  }
  for (var requiredIndex = 0; requiredIndex < requiredArrays.length; requiredIndex++) {
    if (!Array.isArray(data[requiredArrays[requiredIndex]])) {
      return createJsonResponse({ success: false, error: 'Backup is missing the ' + requiredArrays[requiredIndex] + ' list. No data was imported.', serverTime: new Date().toISOString() });
    }
  }
  var optionalArrays = ['classConfigs', 'feeHeads', 'cashExpenses', 'cashExpenseHeads', 'cashHandovers', 'legacyPaymentHistory', 'booksDressHistory'];
  for (var optionalIndex = 0; optionalIndex < optionalArrays.length; optionalIndex++) {
    if (data[optionalArrays[optionalIndex]] !== undefined && !Array.isArray(data[optionalArrays[optionalIndex]])) {
      return createJsonResponse({ success: false, error: 'Backup has an invalid ' + optionalArrays[optionalIndex] + ' list. No data was imported.', serverTime: new Date().toISOString() });
    }
  }
  if (data.dayCloseRecords !== undefined && !Array.isArray(data.dayCloseRecords) && (typeof data.dayCloseRecords !== 'object' || data.dayCloseRecords === null)) {
    return createJsonResponse({ success: false, error: 'Backup has invalid daily closing records. No data was imported.', serverTime: new Date().toISOString() });
  }
  if (data.schoolProfile !== undefined && (!data.schoolProfile || typeof data.schoolProfile !== 'object' || Array.isArray(data.schoolProfile))) {
    return createJsonResponse({ success: false, error: 'Backup has invalid school settings. No data was imported.', serverTime: new Date().toISOString() });
  }
  if (data.tolerance !== undefined && (!data.tolerance || typeof data.tolerance !== 'object' || Array.isArray(data.tolerance))) {
    return createJsonResponse({ success: false, error: 'Backup has invalid fee tolerance settings. No data was imported.', serverTime: new Date().toISOString() });
  }
  if (data.dailyTarget !== undefined && !isFinite(Number(data.dailyTarget))) {
    return createJsonResponse({ success: false, error: 'Backup has an invalid daily target. No data was imported.', serverTime: new Date().toISOString() });
  }
  var backupRecordCount = requiredArrays.concat(optionalArrays).reduce(function(total, key) {
    return total + (Array.isArray(data[key]) ? data[key].length : 0);
  }, 0);
  if (data.dayCloseRecords) backupRecordCount += Array.isArray(data.dayCloseRecords) ? data.dayCloseRecords.length : Object.keys(data.dayCloseRecords).length;
  if (!backupRecordCount && !data.schoolProfile && !data.tolerance) {
    return createJsonResponse({ success: false, error: 'Backup contains no records. No data was imported.', serverTime: new Date().toISOString() });
  }
  var requiredIdKeys = {
    students: ['id'], structures: ['id', 'studentId'], installments: ['id', 'studentId'],
    transactions: ['id', 'studentId'], classConfigs: ['id'], feeHeads: ['id'],
    cashExpenses: ['id'], cashHandovers: ['id'], legacyPaymentHistory: ['id', 'studentId'], booksDressHistory: ['id']
  };
  for (var tableKey in requiredIdKeys) {
    var rows = data[tableKey] || [];
    for (var rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      var row = rows[rowIndex];
      if (!row || typeof row !== 'object' || requiredIdKeys[tableKey].some(function(field) { return !row[field]; })) {
        return createJsonResponse({ success: false, error: 'Backup has an invalid record in ' + tableKey + '. No data was imported.', serverTime: new Date().toISOString() });
      }
      if (tableKey === 'transactions' && !isFinite(Number(row.amount))) {
        return createJsonResponse({ success: false, error: 'Backup has a transaction with an invalid amount. No data was imported.', serverTime: new Date().toISOString() });
      }
      if ((tableKey === 'cashExpenses' || tableKey === 'cashHandovers') && !isFinite(Number(row.amount))) {
        return createJsonResponse({ success: false, error: 'Backup has an invalid amount in ' + tableKey + '. No data was imported.', serverTime: new Date().toISOString() });
      }
    }
  }
  var dayCloseRows = data.dayCloseRecords ? (Array.isArray(data.dayCloseRecords) ? data.dayCloseRecords : Object.values(data.dayCloseRecords)) : [];
  for (var closeIndex = 0; closeIndex < dayCloseRows.length; closeIndex++) {
    if (!dayCloseRows[closeIndex] || typeof dayCloseRows[closeIndex] !== 'object' || !(dayCloseRows[closeIndex].date || dayCloseRows[closeIndex].id)) {
      return createJsonResponse({ success: false, error: 'Backup has an invalid daily closing record. No data was imported.', serverTime: new Date().toISOString() });
    }
  }
  // An old backup would put back old balances under newer receipts.
  if (payload.fullBackup === true) {
    var inBackup = {};
    data.transactions.forEach(function(txn) { inBackup[String(txn.id)] = true; });
    var newer = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.TRANSACTIONS)).filter(function(txn) { return !inBackup[String(txn.id)]; }).length;
    if (newer) return failure_('This backup is older than the saved data: ' + newer + ' receipt(s) were added after it. Nothing was imported.');
  }
  var recordsProcessed = 0;

  if (data.students && data.students.length > 0) {
    upsertRows(ss.getSheetByName(TAB_NAMES.STUDENTS), 1, data.students);
    recordsProcessed += data.students.length;
  }
  if (data.structures && data.structures.length > 0) {
    upsertRows(ss.getSheetByName(TAB_NAMES.FEE_STRUCTURES), 1, data.structures);
    recordsProcessed += data.structures.length;
  }
  if (data.installments && data.installments.length > 0) {
    upsertRows(ss.getSheetByName(TAB_NAMES.INSTALLMENTS), 1, data.installments);
    recordsProcessed += data.installments.length;
  }
  if (data.transactions && data.transactions.length > 0) {
    upsertRows(ss.getSheetByName(TAB_NAMES.TRANSACTIONS), 1, data.transactions);
    recordsProcessed += data.transactions.length;

    // Flatten Allocations
    var flatAllocations = [];
    for (var t = 0; t < data.transactions.length; t++) {
      var txn = data.transactions[t];
      var allocs = txn.allocations || [];
      for (var a = 0; a < allocs.length; a++) {
        var alc = allocs[a];
        flatAllocations.push({
          id: 'alc_' + txn.id + '_' + alc.installmentId,
          transactionId: txn.id,
          installmentId: alc.installmentId,
          studentId: txn.studentId,
          headName: alc.headName || '',
          allocatedAmount: alc.allocatedAmount,
          createdAt: txn.date || new Date().toISOString()
        });
      }
    }
    if (flatAllocations.length > 0) {
      upsertRows(ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS), 1, flatAllocations);
    }
  }
  if (data.legacyPaymentHistory && data.legacyPaymentHistory.length > 0) {
    upsertRows(ss.getSheetByName(TAB_NAMES.LEGACY_PAYMENT_HISTORY), 1, data.legacyPaymentHistory);
    recordsProcessed += data.legacyPaymentHistory.length;
  }
  if (data.booksDressHistory && data.booksDressHistory.length > 0) {
    upsertRows(ss.getSheetByName(TAB_NAMES.BOOKS_DRESS_HISTORY), 1, data.booksDressHistory);
    recordsProcessed += data.booksDressHistory.length;
  }
  if (data.classConfigs && data.classConfigs.length > 0) {
    upsertRows(ss.getSheetByName(TAB_NAMES.CLASS_CONFIGS), 1, data.classConfigs);
    recordsProcessed += data.classConfigs.length;
  }
  if (data.feeHeads && data.feeHeads.length > 0) {
    upsertRows(ss.getSheetByName(TAB_NAMES.FEE_HEADS), 1, data.feeHeads);
    recordsProcessed += data.feeHeads.length;
  }
  if (data.dayCloseRecords) {
    var dcList = Array.isArray(data.dayCloseRecords) ? data.dayCloseRecords : Object.values(data.dayCloseRecords);
    if (dcList.length > 0) {
      dcList.forEach(function(record) {
        if (record && !record.id) record.id = record.date || '';
      });
      upsertRows(ss.getSheetByName(TAB_NAMES.DAY_CLOSE_RECORDS), 1, dcList);
      recordsProcessed += dcList.length;
    }
  }
  if (data.cashExpenses && data.cashExpenses.length > 0) {
    upsertRows(ensureCashExpenseSheet(ss), 1, data.cashExpenses);
    recordsProcessed += data.cashExpenses.length;
  }
  if (data.cashHandovers && data.cashHandovers.length > 0) {
    upsertRows(ensureCashHandoverSheet(ss), 1, data.cashHandovers);
    recordsProcessed += data.cashHandovers.length;
  }
  if (data.cashExpenseHeads && data.cashExpenseHeads.length > 0) {
    var knownExpenseHeads = {};
    getCashExpenseHeadNames(ss).forEach(function(head) { knownExpenseHeads[String(head).toLocaleLowerCase()] = true; });
    var newExpenseHeads = [];
    data.cashExpenseHeads.forEach(function(item) {
      var name = String(typeof item === 'string' ? item : (item && item.head) || '').trim().replace(/\s+/g, ' ');
      var key = name.toLocaleLowerCase();
      if (!name || knownExpenseHeads[key]) return;
      knownExpenseHeads[key] = true;
      newExpenseHeads.push({ id: item && item.id ? item.id : Utilities.getUuid(), head: name, createdAt: item && item.createdAt ? item.createdAt : new Date().toISOString() });
    });
    if (newExpenseHeads.length > 0) {
      upsertRows(ensureCashExpenseHeadsSheet(ss), 1, newExpenseHeads);
      recordsProcessed += newExpenseHeads.length;
    }
  }
  if (data.schoolProfile || data.tolerance || data.dailyTarget) {
    upsertRows(ss.getSheetByName(TAB_NAMES.SETTINGS), 1, [{
      id: 'main_settings',
      schoolProfileJson: data.schoolProfile ? JSON.stringify(data.schoolProfile) : '',
      toleranceJson: data.tolerance ? JSON.stringify(data.tolerance) : '',
      dailyTarget: data.dailyTarget || 20000
    }]);
    if (data.schoolProfile && data.schoolProfile.nextReceiptSequence) {
      var receiptCounterSheet = ss.getSheetByName(TAB_NAMES.RECEIPT_COUNTER);
      var existingCounters = getSheetDataAsJson(receiptCounterSheet);
      var currentSequence = 0;
      existingCounters.forEach(function(counter) {
        currentSequence = Math.max(currentSequence, Number(counter.nextReceiptSequence || 0));
      });
      upsertRows(ss.getSheetByName(TAB_NAMES.RECEIPT_COUNTER), 1, [{
        id: 'main_counter',
        nextReceiptSequence: Math.max(currentSequence, Number(data.schoolProfile.nextReceiptSequence)),
        updatedAt: new Date().toISOString()
      }]);
    }
  }

  // Log to MigrationReport
  upsertRows(ss.getSheetByName(TAB_NAMES.MIGRATION_REPORT), 1, [{
    id: 'rep_chunk_' + chunkIndex + '_' + Date.now(),
    timestamp: new Date().toISOString(),
    chunkIndex: chunkIndex,
    recordsProcessed: recordsProcessed,
    summaryJson: JSON.stringify({ chunkIndex: chunkIndex, recordsProcessed: recordsProcessed }),
    verified: true
  }]);

  return createJsonResponse({
    success: true,
    data: { chunkIndex: chunkIndex, recordsProcessed: recordsProcessed },
    message: 'Chunk ' + chunkIndex + ' imported successfully (' + recordsProcessed + ' records).',
    serverTime: new Date().toISOString()
  });
}

function gayatriFinanceSchema() {
  return {
    SG_FeeOpening: ['id', 'studentName', 'className', 'isActive', 'committedFees', 'cashPaid', 'onlinePaid', 'totalPaid', 'remarks', 'sourceRef', 'sourceKey'],
    SG_FeeReceiptRefs: ['id', 'studentId', 'sourceKey', 'receiptNumbers', 'paymentDates', 'sourceRef', 'createdAt', 'updatedAt'],
    SG_BooksDressHistory: ['id', 'date', 'receiptReference', 'cashPaid', 'onlinePaid', 'remarks', 'sourceRef', 'sourceKey', 'needsVerification', 'effectiveAsOfDate'],
    SG_StudentChanges: ['id', 'studentId', 'effectiveDate', 'isActive', 'committedFees', 'remarks', 'sourceRef', 'sourceKey'],
    SG_FinanceEntries: ['id', 'date', 'dateIsSnapshot', 'entryType', 'category', 'amount', 'channel', 'paidTo', 'receivedFrom', 'investor', 'transferTo', 'holder', 'againstDate', 'remarks', 'sourceRef', 'sourceKey', 'projectedExpenseId', 'contributionAlreadyRecorded', 'historicalSettled', 'needsVerification', 'isCancelled', 'cancelledAt', 'createdAt', 'updatedAt'],
    SG_Forecasts: ['id', 'month', 'category', 'description', 'amount', 'status', 'paidEntryId', 'paymentAttempt', 'updatedAt'],
    SG_FinanceSettings: ['id', 'openingAsOf', 'jagadishShare', 'rajeshShare', 'jaipalShare', 'updatedAt', 'accountingCutoff'],
    SG_FinanceImportBatches: ['id', 'importedAt', 'sourceName', 'sourceHash', 'recordCountsJson', 'reviewConfirmed'],
    SG_FinanceAudit: ['id', 'entryId', 'action', 'changedAt', 'changedBy', 'beforeJson', 'afterJson', 'changeSummary']
  };
}

function gayatriGetSheetData(ss, name) {
  var sheet = ss.getSheetByName(name);
  return sheet ? getSheetDataAsJson(sheet) : [];
}

function ensureGayatriFinanceSheets(ss) {
  var schema = gayatriFinanceSchema();
  Object.keys(schema).forEach(function(name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      sheet.appendRow(schema[name]);
      sheet.getRange(1, 1, 1, schema[name].length).setFontWeight('bold').setBackground('#f1f5f9');
      sheet.setFrozenRows(1);
    } else {
      ensureCashSheetColumns(sheet, schema[name].slice(1));
    }
  });
  return schema;
}

function gayatriFindById(rows, id) {
  return rows.filter(function(row) { return String(row.id || '') === String(id || ''); })[0] || null;
}

function gayatriFindBySourceKey(rows, sourceKey) {
  if (!sourceKey) return null;
  return rows.filter(function(row) { return String(row.sourceKey || '') === String(sourceKey); })[0] || null;
}

function gayatriSyncOnlineHandover(ss, source) {
  if (ACTIVE_SCHOOL_ID !== 'SRI_GAYATRI' || !source || !source.sourceKey) return;
  // The headings change only with a new version, so they are not checked for every receipt.
  var cache = CacheService.getScriptCache();
  if (!ss.getSheetByName('SG_FinanceEntries') || !cache.get('sg_finance_tabs_v43')) { ensureGayatriFinanceSheets(ss); cache.put('sg_finance_tabs_v43', '1', 21600); }
    var sheet=ss.getSheetByName('SG_FinanceEntries'), rows=getSheetDataAsJson(sheet), key=String(source.sourceKey);
  var current=gayatriFindBySourceKey(rows,key), now=new Date().toISOString();
  if ((!Number(source.amount)||Number(source.amount)<=0) && !current) return;
  var entry=Object.assign({},current||{}, {id:current?current.id:'SG-AUTO-'+Utilities.getUuid(),date:String(source.date||'').slice(0,10),entryType:'SCHOOL_HANDOVER',category:'Automatic online collection handover',amount:Math.max(0,Number(source.amount)||0),channel:'Online',paidTo:'Mr. Rajesh',investor:'Rajesh',holder:'Rajesh',remarks:'Automatically handed to Mr. Rajesh; linked to '+String(source.sourceRef||source.sourceKey)+'.',sourceRef:String(source.sourceRef||''),sourceKey:key,isCancelled:!!source.cancelled,updatedAt:now});
  if(current){entry.createdAt=current.createdAt||now; if(source.cancelled)entry.cancelledAt=now;} else {entry.createdAt=now;}
  upsertRows(sheet,1,[entry]);
}

// withoutInvestors: investor records never leave the server for the principal.
function gayatriGetFinanceData(ss, withoutInvestors) {
  var settings = gayatriGetSheetData(ss, 'SG_FinanceSettings');
  var openingAsOf = settings.length && settings[0].openingAsOf ? String(settings[0].openingAsOf) : '2026-12-08';
  var accountingCutoff = settings.length && settings[0].accountingCutoff ? String(settings[0].accountingCutoff) : openingAsOf;
  var transactions = gayatriGetSheetData(ss, TAB_NAMES.TRANSACTIONS).map(function(row) {
    return {
      id: String(row.id || ''),
      date: String(row.date || '').slice(0, 10),
      amount: Number(row.amount || 0),
      paymentMode: String(row.paymentMode || 'Unknown'),
      cashAmount: Number(row.cashAmount || 0),
      onlineAmount: Number(row.onlineAmount || 0),
      studentId: String(row.studentId || ''),
      studentName: String(row.studentName || ''),
      studentRollNo: String(row.studentRollNo || ''),
      receiptNo: String(row.receiptNo || ''),
      referenceNo: String(row.referenceNo || ''),
      collectedBy: String(row.collectedBy || ''),
      isCancelled: row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true'
    };
  });
  return createJsonResponse({
    success: true,
    data: {
      openingAsOf: openingAsOf,
      accountingCutoff: accountingCutoff,
      studentOpening: gayatriGetSheetData(ss, 'SG_FeeOpening'),
      studentChanges: gayatriGetSheetData(ss, 'SG_StudentChanges'),
      studentReceiptReferences: gayatriGetSheetData(ss, 'SG_FeeReceiptRefs'),
      feeTransactions: transactions,
      booksCollections: gayatriGetSheetData(ss, 'SG_BooksDressHistory'),
      entries: gayatriGetSheetData(ss, 'SG_FinanceEntries').filter(function(row) { return !withoutInvestors || PRINCIPAL_ENTRY_TYPES.indexOf(String(row.entryType || '')) >= 0; }),
      forecasts: withoutInvestors ? [] : gayatriGetSheetData(ss, 'SG_Forecasts'),
      auditHistory: withoutInvestors ? [] : gayatriGetSheetData(ss, 'SG_FinanceAudit'),
      importBatches: withoutInvestors ? [] : gayatriGetSheetData(ss, 'SG_FinanceImportBatches'),
      hasOpeningData: !!ss.getSheetByName('SG_FeeOpening') && ss.getSheetByName('SG_FeeOpening').getLastRow() > 1,
      serverTime: new Date().toISOString()
    },
    serverTime: new Date().toISOString()
  });
}

function gayatriSaveEntry(ss, payload) {
  var entry = payload.entry || {};
  var validTypes = ['MISC_COLLECTION', 'BOOKS_COLLECTION', 'SCHOOL_EXPENSE', 'REFUND', 'INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'];
  var investors = ['Jagadish', 'Rajesh', 'Jaipal'];
  var hasDate = /^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || ''));
  var dateValue = hasDate ? new Date(String(entry.date) + 'T00:00:00Z') : null;
  var validDate = hasDate && dateValue && !isNaN(dateValue.getTime()) && dateValue.toISOString().slice(0, 10) === String(entry.date);
  var approvedSourceDateMissing = !String(entry.date || '') && !!String(entry.sourceRef || '').trim() && !!String(entry.sourceKey || '').trim();
  if (!entry.id || (!validDate && !approvedSourceDateMissing) || !validTypes.includes(String(entry.entryType || '')) || !(Number(entry.amount) > 0) || !isFinite(Number(entry.amount)) || !String(entry.category || '').trim() || !String(entry.remarks || '').trim() || ['Cash', 'Online', 'Other', 'Unknown'].indexOf(String(entry.channel || '')) < 0) {
    return createJsonResponse({ success: false, error: 'Enter a valid date, type, payment mode, category, positive amount, and remarks.', serverTime: new Date().toISOString() });
  }
  if (['INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'].indexOf(entry.entryType) >= 0 && investors.indexOf(String(entry.investor || '')) < 0) {
    return createJsonResponse({ success: false, error: 'Select the investor for this record.', serverTime: new Date().toISOString() });
  }
  if (['MISC_COLLECTION', 'BOOKS_COLLECTION', 'SCHOOL_EXPENSE', 'REFUND'].indexOf(entry.entryType) >= 0 && !String(entry.paidTo || '').trim()) return createJsonResponse({ success: false, error: 'Paid to / received from is required.', serverTime: new Date().toISOString() });
  if (entry.entryType === 'INVESTOR_EXPENSE' && investors.indexOf(String(entry.holder || '')) < 0) return createJsonResponse({ success: false, error: 'Select who paid this investor expense.', serverTime: new Date().toISOString() });
  if (entry.entryType === 'INVESTOR_TRANSFER' && (investors.indexOf(String(entry.holder || '')) < 0 || investors.indexOf(String(entry.transferTo || '')) < 0 || String(entry.investor) === String(entry.transferTo))) return createJsonResponse({ success: false, error: 'Select a valid holder and a different transfer recipient.', serverTime: new Date().toISOString() });
  var schema = ensureGayatriFinanceSheets(ss);
  var sheet = ss.getSheetByName('SG_FinanceEntries');
  var rows = getSheetDataAsJson(sheet);
  var existing = gayatriFindById(rows, entry.id);
  var isUpdate = payload.updateExisting === true;
  if (isUpdate && !existing) return createJsonResponse({ success: false, error: 'Finance entry was not found; no changes were saved.', serverTime: new Date().toISOString() });
  if (isUpdate && (existing.isCancelled === true || String(existing.isCancelled).toLowerCase() === 'true')) return createJsonResponse({ success: false, error: 'Cancelled entries cannot be edited. Add a corrected replacement record instead.', serverTime: new Date().toISOString() });
  if (!isUpdate && existing) return createJsonResponse({ success: false, error: 'This finance entry ID already exists.', serverTime: new Date().toISOString() });
  var duplicateSource = !existing && gayatriFindBySourceKey(rows, entry.sourceKey);
  if (duplicateSource) return createJsonResponse({ success: true, data: { entry: duplicateSource, duplicateDetected: true }, message: 'This source row is already in the finance ledger.', serverTime: new Date().toISOString() });
  var now = new Date().toISOString();
  entry.amount = Number(entry.amount);
  entry.updatedAt = now;
  if (isUpdate) {
    entry.createdAt = existing.createdAt || now;
    entry.sourceKey = existing.sourceKey || entry.sourceKey || '';
    entry.sourceRef = existing.sourceRef || entry.sourceRef || '';
    entry.historicalSettled = existing.historicalSettled === true || String(existing.historicalSettled).toLowerCase() === 'true';
    entry.dateIsSnapshot = existing.dateIsSnapshot === true || String(existing.dateIsSnapshot).toLowerCase() === 'true';
    upsertRows(sheet, 1, [entry]);
    var changedBy = '';
    try { changedBy = Session.getActiveUser().getEmail() || ''; } catch (ignore) {}
    upsertRows(ss.getSheetByName('SG_FinanceAudit'), 1, [{
      id: 'SG-AUDIT-' + Utilities.getUuid(),
      entryId: entry.id,
      action: 'UPDATE',
      changedAt: now,
      changedBy: changedBy,
      beforeJson: JSON.stringify(existing),
      afterJson: JSON.stringify(entry),
      changeSummary: 'Finance transaction edited; previous and updated values retained.'
    }]);
  } else {
    entry.createdAt = now;
    entry.isCancelled = false;
    upsertRows(sheet, 1, [entry]);
  }
  if (['BOOKS_COLLECTION','MISC_COLLECTION'].indexOf(String(entry.entryType))>=0 && ['online','upi','bank','bank transfer'].indexOf(String(entry.channel||'').toLowerCase())>=0) {
    gayatriSyncOnlineHandover(ss,{sourceKey:'AUTO-ONLINE:ENTRY:'+String(entry.id),sourceRef:String(entry.id),date:entry.date,amount:entry.amount,cancelled:!!entry.isCancelled});
  } else if (isUpdate) {
    // Changed to cash or to another type: the automatic online handover goes with it.
    gayatriSyncOnlineHandover(ss,{sourceKey:'AUTO-ONLINE:ENTRY:'+String(entry.id),sourceRef:String(entry.id),date:entry.date,amount:0,cancelled:true});
  }
  return createJsonResponse({ success: true, data: { entry: entry }, message: 'Sri Gayatri finance entry saved.', serverTime: now });
}

function gayatriCancelEntry(ss, payload) {
  var id = String(payload.entryId || '');
  var sheet = ss.getSheetByName('SG_FinanceEntries');
  var row = sheet ? gayatriFindById(getSheetDataAsJson(sheet), id) : null;
  if (!row) return createJsonResponse({ success: false, error: 'Finance entry was not found.', serverTime: new Date().toISOString() });
  if (row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true') {
    gayatriReopenForecastForCancelledEntry(ss, row, id);
    return createJsonResponse({ success: true, data: { entry: row }, message: 'Entry is already cancelled.', serverTime: new Date().toISOString() });
  }
  var beforeCancellation = Object.assign({}, row);
  row.isCancelled = true;
  row.cancelledAt = new Date().toISOString();
  row.updatedAt = row.cancelledAt;
  upsertRows(sheet, 1, [row]);
  if (['BOOKS_COLLECTION','MISC_COLLECTION'].indexOf(String(row.entryType))>=0 && ['online','upi','bank','bank transfer'].indexOf(String(row.channel||'').toLowerCase())>=0) gayatriSyncOnlineHandover(ss,{sourceKey:'AUTO-ONLINE:ENTRY:'+String(row.id),sourceRef:String(row.id),date:row.date,amount:0,cancelled:true});
  var changedBy = '';
  try { changedBy = Session.getActiveUser().getEmail() || ''; } catch (ignore) {}
  ensureGayatriFinanceSheets(ss);
  upsertRows(ss.getSheetByName('SG_FinanceAudit'), 1, [{
    id: 'SG-AUDIT-' + Utilities.getUuid(),
    entryId: row.id,
    action: 'CANCEL',
    changedAt: row.cancelledAt,
    changedBy: changedBy,
    beforeJson: JSON.stringify(beforeCancellation),
    afterJson: JSON.stringify(row),
    changeSummary: 'Finance transaction cancelled; history retained.'
  }]);
  gayatriReopenForecastForCancelledEntry(ss, row, id);
  return createJsonResponse({ success: true, data: { entry: row }, message: 'Finance entry cancelled; history retained.', serverTime: row.cancelledAt });
}

function gayatriReopenForecastForCancelledEntry(ss, entry, entryId) {
  if (!entry.projectedExpenseId) return;
  var forecastSheet = ss.getSheetByName('SG_Forecasts');
  var forecast = forecastSheet ? gayatriFindById(getSheetDataAsJson(forecastSheet), entry.projectedExpenseId) : null;
  if (forecast && String(forecast.paidEntryId || '') === entryId && String(forecast.status) === 'PAID') {
    forecast.status = 'PENDING';
    forecast.paidEntryId = '';
    forecast.updatedAt = entry.cancelledAt || new Date().toISOString();
    upsertRows(forecastSheet, 1, [forecast]);
  }
}

function gayatriSaveForecast(ss, payload) {
  var forecast = payload.forecast || {};
  if (!forecast.id || !/^\d{4}-\d{2}$/.test(String(forecast.month || '')) || !String(forecast.category || '').trim() || !String(forecast.description || '').trim() || !(Number(forecast.amount) > 0) || !['PENDING', 'CANCELLED'].includes(String(forecast.status || 'PENDING'))) {
    return createJsonResponse({ success: false, error: 'Month, category, description, and positive amount are required.', serverTime: new Date().toISOString() });
  }
  ensureGayatriFinanceSheets(ss);
  var savedForecast = gayatriFindById(getSheetDataAsJson(ss.getSheetByName('SG_Forecasts')), forecast.id);
  if (savedForecast && String(savedForecast.status) === 'PAID') return createJsonResponse({ success: false, error: 'This expense is already paid. Refresh the page to see it.', serverTime: new Date().toISOString() });
  // The number of earlier payments stays, so a new payment never reuses an old ID.
  forecast.paymentAttempt = savedForecast ? Number(savedForecast.paymentAttempt || 0) : 0;
  forecast.paidEntryId = '';
  forecast.amount = Number(forecast.amount);
  forecast.updatedAt = new Date().toISOString();
  upsertRows(ss.getSheetByName('SG_Forecasts'), 1, [forecast]);
  return createJsonResponse({ success: true, data: { forecast: forecast }, message: 'Forecast saved.', serverTime: forecast.updatedAt });
}

function gayatriPayForecast(ss, payload) {
  var forecastId = String(payload.forecastId || '');
  var forecastSheet = ss.getSheetByName('SG_Forecasts');
  var forecast = forecastSheet ? gayatriFindById(getSheetDataAsJson(forecastSheet), forecastId) : null;
  if (!forecast) return createJsonResponse({ success: false, error: 'Projected expense was not found.', serverTime: new Date().toISOString() });
  if (String(forecast.status) === 'PAID' && forecast.paidEntryId) {
    var paidEntry = gayatriFindById(getSheetDataAsJson(ss.getSheetByName('SG_FinanceEntries')), forecast.paidEntryId);
    if (paidEntry && !paidEntry.isCancelled) return createJsonResponse({ success: true, data: { forecast: forecast, entry: paidEntry, duplicateDetected: true }, message: 'This projected expense is already marked paid.', serverTime: forecast.updatedAt || new Date().toISOString() });
  }
  if (String(forecast.status) !== 'PENDING') return createJsonResponse({ success: false, error: 'Only a pending projected expense can be paid.', serverTime: new Date().toISOString() });
  var paymentAttempt = Number(forecast.paymentAttempt || 0) + 1;
  var savedEntries = getSheetDataAsJson(ss.getSheetByName('SG_FinanceEntries')), earlier;
  while ((earlier = gayatriFindById(savedEntries, 'SG-FC-PAY-' + forecast.id + '-' + paymentAttempt))) {
    if (earlier.isCancelled !== true && String(earlier.isCancelled).toLowerCase() !== 'true') break;
    paymentAttempt++;
  }
  if (earlier) {
    // The last try saved the expense but stopped before marking this one paid.
    forecast.status = 'PAID';
    forecast.paidEntryId = earlier.id;
    forecast.paymentAttempt = paymentAttempt;
    forecast.updatedAt = new Date().toISOString();
    upsertRows(forecastSheet, 1, [forecast]);
    return createJsonResponse({ success: true, data: { forecast: forecast, entry: earlier, duplicateDetected: true }, message: 'This expense was already saved and is now marked paid.', serverTime: forecast.updatedAt });
  }
  var entry = {
    id: 'SG-FC-PAY-' + forecast.id + '-' + paymentAttempt, date: String(payload.date || ''), entryType: 'SCHOOL_EXPENSE',
    category: String(forecast.category), amount: Number(forecast.amount), channel: String(payload.channel || 'Cash'),
    paidTo: String(payload.paidTo || ''), remarks: String(payload.remarks || 'Paid against forecast: ' + forecast.description),
    projectedExpenseId: forecast.id, isCancelled: false
  };
  var saved = gayatriSaveEntry(ss, { entry: entry });
  if (!saved || !entry.id || !JSON.parse(saved.getContent()).success) return saved;
  forecast.status = 'PAID';
  forecast.paidEntryId = entry.id;
  forecast.paymentAttempt = paymentAttempt;
  forecast.updatedAt = new Date().toISOString();
  upsertRows(ss.getSheetByName('SG_Forecasts'), 1, [forecast]);
  return createJsonResponse({ success: true, data: { forecast: forecast, entry: entry }, message: 'Forecast marked paid and moved to actual expenses.', serverTime: forecast.updatedAt });
}

function gayatriCommitImport(ss, payload) {
  if (payload.reviewConfirmed !== true || !String(payload.importId || '')) return createJsonResponse({ success: false, error: 'Review the import preview and confirm before importing.', serverTime: new Date().toISOString() });
  var schema = ensureGayatriFinanceSheets(ss);
  var batches = getSheetDataAsJson(ss.getSheetByName('SG_FinanceImportBatches'));
  if (gayatriFindById(batches, payload.importId)) return createJsonResponse({ success: true, data: { alreadyImported: true }, message: 'This import was already processed.', serverTime: new Date().toISOString() });
  var maps = [
    { key: 'studentOpening', sheet: 'SG_FeeOpening' },
    { key: 'booksCollections', sheet: 'SG_BooksDressHistory' },
    { key: 'entries', sheet: 'SG_FinanceEntries' },
    { key: 'forecasts', sheet: 'SG_Forecasts' }
  ];
  var counts = {};
  var openingBookRefs = {};
  (Array.isArray(payload.booksCollections) ? payload.booksCollections : []).forEach(function(row) {
    var receipt = String(row.receiptReference || '').trim().toLowerCase();
    if (receipt) openingBookRefs[receipt] = true;
  });
  var booksSheet = ss.getSheetByName('SG_BooksDressHistory');
  var existingBooks = getSheetDataAsJson(booksSheet);
  var booksNeedingDateReview = existingBooks.filter(function(row) {
    var receipt = String(row.receiptReference || '').trim().toLowerCase();
    var hasDate = /^\d{4}-\d{2}-\d{2}$/.test(String(row.date || ''));
    return receipt && !openingBookRefs[receipt] && !hasDate && !(row.needsVerification === true || String(row.needsVerification).toLowerCase() === 'true');
  }).map(function(row) { row.needsVerification = true; return row; });
  if (booksNeedingDateReview.length) upsertRows(booksSheet, 1, booksNeedingDateReview);
  maps.forEach(function(map) {
    var sheet = ss.getSheetByName(map.sheet);
    var existing = getSheetDataAsJson(sheet);
    var incoming = Array.isArray(payload[map.key]) ? payload[map.key] : [];
    var newRows = incoming.filter(function(row) {
      if (!row.id || gayatriFindById(existing, row.id) || gayatriFindBySourceKey(existing, row.sourceKey)) return false;
      if (map.key === 'booksCollections' && String(row.receiptReference || '').trim()) {
        var receipt = String(row.receiptReference).trim().toLowerCase();
        return !existing.some(function(saved) { return String(saved.receiptReference || '').trim().toLowerCase() === receipt; });
      }
      return true;
    });
    if (newRows.length) upsertRows(sheet, 1, newRows);
    counts[map.key] = { received: incoming.length, added: newRows.length, skippedDuplicate: incoming.length - newRows.length };
  });
  var now = new Date().toISOString();
  upsertRows(ss.getSheetByName('SG_FinanceSettings'), 1, [{ id: 'opening', openingAsOf: String(payload.openingAsOf || '2026-12-08'), jagadishShare: 0.25, rajeshShare: 0.25, jaipalShare: 0.5, updatedAt: now }]);
  upsertRows(ss.getSheetByName('SG_FinanceImportBatches'), 1, [{ id: String(payload.importId), importedAt: now, sourceName: String(payload.sourceName || ''), sourceHash: String(payload.sourceHash || ''), recordCountsJson: JSON.stringify(counts), reviewConfirmed: true }]);
  return createJsonResponse({ success: true, data: { counts: counts }, message: 'Historical rows imported into Sri Gayatri tabs only.', serverTime: now });
}

function gayatriStoreStudentReceiptReferences(ss, payload) {
  if (payload.reviewConfirmed !== true) return createJsonResponse({ success: false, error: 'Review confirmation is required before saving source receipt references.', serverTime: new Date().toISOString() });
  var incoming = Array.isArray(payload.references) ? payload.references : [];
  if (!incoming.length || incoming.length > 1000) return createJsonResponse({ success: false, error: 'Provide the source receipt references to save.', serverTime: new Date().toISOString() });
  var openingSheet = ss.getSheetByName('SG_FeeOpening');
  if (!openingSheet || openingSheet.getLastRow() < 2) return createJsonResponse({ success: false, error: 'The approved student opening list is missing; no references were saved.', serverTime: new Date().toISOString() });
  var openingRows = getSheetDataAsJson(openingSheet);
  var studentsById = {};
  openingRows.forEach(function(row) { studentsById[String(row.id || '')] = row; });
  var seenIds = {};
  var seenKeys = {};
  var normalized = [];
  for (var i = 0; i < incoming.length; i++) {
    var row = incoming[i] || {};
    var id = String(row.id || '').trim();
    var studentId = String(row.studentId || '').trim();
    var sourceKey = String(row.sourceKey || '').trim();
    var student = studentsById[studentId];
    if (!id || !sourceKey || !student || String(student.sourceKey || '') !== sourceKey || seenIds[id] || seenKeys[sourceKey]) {
      return createJsonResponse({ success: false, error: 'Receipt reference validation failed; no reference rows were saved.', serverTime: new Date().toISOString() });
    }
    seenIds[id] = true;
    seenKeys[sourceKey] = true;
    normalized.push({
      id: id,
      studentId: studentId,
      sourceKey: sourceKey,
      receiptNumbers: String(row.receiptNumbers || ''),
      paymentDates: String(row.paymentDates || ''),
      sourceRef: String(row.sourceRef || ''),
      createdAt: '',
      updatedAt: ''
    });
  }
  var schema = ensureGayatriFinanceSheets(ss);
  var sheet = ss.getSheetByName('SG_FeeReceiptRefs');
  var existing = getSheetDataAsJson(sheet);
  var existingByKey = {};
  existing.forEach(function(row) { existingByKey[String(row.sourceKey || '')] = row; });
  var now = new Date().toISOString();
  var toSave = [];
  var added = 0;
  var updated = 0;
  var skipped = 0;
  normalized.forEach(function(row) {
    var prior = existingByKey[row.sourceKey];
    if (prior && String(prior.studentId || '') !== row.studentId) throw new Error('Existing receipt reference points to a different student.');
    if (prior && String(prior.receiptNumbers || '') === row.receiptNumbers && String(prior.paymentDates || '') === row.paymentDates && String(prior.sourceRef || '') === row.sourceRef) {
      skipped++;
      return;
    }
    row.id = prior ? String(prior.id || row.id) : row.id;
    row.createdAt = prior ? String(prior.createdAt || now) : now;
    row.updatedAt = now;
    toSave.push(row);
    if (prior) updated++; else added++;
  });
  if (toSave.length) upsertRows(sheet, 1, toSave);
  return createJsonResponse({ success: true, data: { received: incoming.length, added: added, updated: updated, skipped: skipped, saved: toSave.length }, message: 'Student receipt references saved separately; fee amounts and payment transactions were not changed.', serverTime: now });
}

function gayatriFlagBooksForVerification(ss, payload) {
  if (payload.reviewConfirmed !== true) return createJsonResponse({ success: false, error: 'Explicit review confirmation is required.', serverTime: new Date().toISOString() });
  var approved = {};
  (Array.isArray(payload.approvedReceiptReferences) ? payload.approvedReceiptReferences : []).forEach(function(ref) { approved[String(ref || '').trim().toLowerCase()] = true; });
  if (!Object.keys(approved).length) return createJsonResponse({ success: false, error: 'Approved receipt references are required to identify unmatched records.', serverTime: new Date().toISOString() });
  var sheet = ss.getSheetByName('SG_BooksDressHistory');
  if (!sheet) return createJsonResponse({ success: false, error: 'Books history sheet is missing; no records were changed.', serverTime: new Date().toISOString() });
  ensureCashSheetColumns(sheet, ['needsVerification']);
  var rows = getSheetDataAsJson(sheet);
  var candidates = rows.filter(function(row) {
    var ref = String(row.receiptReference || '').trim().toLowerCase();
    return ref && !approved[ref] && !/^\d{4}-\d{2}-\d{2}$/.test(String(row.date || ''));
  });
  var candidateTotal = candidates.reduce(function(sum, row) { return sum + (Number(row.cashPaid) || 0) + (Number(row.onlinePaid) || 0); }, 0);
  if (candidates.length !== 2 || candidateTotal !== 580) return createJsonResponse({ success: false, error: 'Safety check stopped: expected exactly two unmatched undated book receipts totaling ₹580; found ' + candidates.length + ' totaling ₹' + candidateTotal + '.', serverTime: new Date().toISOString() });
  var auditSheet = ss.getSheetByName('SG_FinanceAudit');
  if (!auditSheet) { ensureGayatriFinanceSheets(ss); auditSheet = ss.getSheetByName('SG_FinanceAudit'); }
  var now = new Date().toISOString();
  var changed = 0;
  candidates.forEach(function(row) {
    if (row.needsVerification === true || String(row.needsVerification).toLowerCase() === 'true') return;
    var before = Object.assign({}, row);
    row.needsVerification = true;
    upsertRows(sheet, 1, [row]);
    changed++;
    upsertRows(auditSheet, 1, [{ id: 'SG-AUDIT-' + Utilities.getUuid(), entryId: row.id, action: 'UPDATE', changedAt: now, changedBy: 'Approved books verification flag', beforeJson: JSON.stringify(before), afterJson: JSON.stringify(row), changeSummary: 'Undated books receipt excluded from opening figures pending date verification; no amount or date changed.' }]);
  });
  return createJsonResponse({ success: true, data: { flagged: candidates.length, changed: changed, amountExcluded: candidateTotal, receiptReferences: candidates.map(function(row) { return String(row.receiptReference); }) }, message: 'Unmatched undated books receipts flagged without changing their dates or amounts.', serverTime: now });
}

function gayatriRepairOpeningForecasts(ss, payload) {
  if (payload.reviewConfirmed !== true) return createJsonResponse({ success: false, error: 'Explicit repair confirmation is required.', serverTime: new Date().toISOString() });
  var batches = gayatriGetSheetData(ss, 'SG_FinanceImportBatches');
  if (!batches.length) return createJsonResponse({ success: false, error: 'No approved opening import batch exists; no forecasts were changed.', serverTime: new Date().toISOString() });
  var sheet = ss.getSheetByName('SG_Forecasts');
  if (!sheet) return createJsonResponse({ success: false, error: 'Forecast sheet is missing; no forecasts were changed.', serverTime: new Date().toISOString() });
  var rows = getSheetDataAsJson(sheet);
  if (rows.length === 25 && rows.reduce(function(sum, row) { return sum + (String(row.status) === 'PENDING' ? Number(row.amount) || 0 : 0); }, 0) === 3322381) return createJsonResponse({ success: true, data: { alreadyRepaired: true, forecasts: rows.length, pendingTotal: 3322381 }, message: 'Forecasts already match the approved schedule.', serverTime: new Date().toISOString() });
  if (rows.length !== 19 || rows.some(function(row) { return String(row.status) !== 'PENDING' || row.paidEntryId; })) return createJsonResponse({ success: false, error: 'Safety check stopped: forecast sheet is not in the expected pre-repair state of 19 unpaid rows.', serverTime: new Date().toISOString() });
  var months = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'];
  var required = [];
  months.forEach(function(month, index) {
    required.push({ id: 'SG-FC-' + month + '-SALARIES', month: month, category: 'Salaries', description: 'Salaries forecast from the account statement', amount: index === 0 ? 142381 : 140000, status: 'PENDING' });
    required.push({ id: 'SG-FC-' + month + '-RENT', month: month, category: 'Rent', description: 'Rent forecast from the account statement', amount: 70000, status: 'PENDING' });
    required.push({ id: 'SG-FC-' + month + '-CURRENT-BILL', month: month, category: 'Electricity', description: 'Electricity forecast from the account statement', amount: 5000, status: 'PENDING' });
    required.push({ id: 'SG-FC-' + month + '-MISCELLANEOUS', month: month, category: 'Miscellaneous', description: 'Miscellaneous forecast from the account statement', amount: 5000, status: 'PENDING' });
  });
  required.push({ id: 'SG-FC-SCHOOL-ACQUISITION', month: '2026-12', category: 'School acquisition', description: 'Pending acquisition payment to Shaam, previous management', amount: 2000000, status: 'PENDING' });
  var expectedIds = {};
  required.forEach(function(row) { expectedIds[row.id] = true; });
  var currentIds = {};
  rows.forEach(function(row) { currentIds[String(row.id)] = true; });
  var expectedCurrent = rows.every(function(row) {
    var id = String(row.id);
    var expected = required.filter(function(item) { return item.id === id; })[0];
    var expectedPreRepairAmount = id.indexOf('-RENT') >= 0 ? 5000 : expected && expected.amount;
    return !!expected && id.indexOf('-CURRENT-BILL') < 0 && Number(row.amount) === expectedPreRepairAmount;
  }) && rows.length === 19;
  var baseTotal = rows.reduce(function(sum, row) { return sum + (Number(row.amount) || 0); }, 0);
  if (!expectedCurrent || baseTotal !== 2902381) return createJsonResponse({ success: false, error: 'Safety check stopped: current forecast IDs, amounts, or total differ from the known import result; nothing was changed.', serverTime: new Date().toISOString() });
  var requiredById = {};
  required.forEach(function(row) { requiredById[row.id] = row; });
  var corrected = rows.map(function(row) { return Object.assign({}, row, requiredById[String(row.id)]); });
  required.forEach(function(row) { if (!currentIds[row.id]) corrected.push(row); });
  var total = corrected.reduce(function(sum, row) { return sum + (Number(row.amount) || 0); }, 0);
  if (corrected.length !== 25 || total !== 3322381) return createJsonResponse({ success: false, error: 'Safety check stopped: corrected schedule does not reconcile to ₹33,22,381.', serverTime: new Date().toISOString() });
  upsertRows(sheet, 1, corrected);
  return createJsonResponse({ success: true, data: { forecasts: corrected.length, pendingTotal: total, rowsAdded: 6, rowsCorrected: 12 }, message: 'Approved Dec–May forecasts restored and reconciled.', serverTime: new Date().toISOString() });
}

function handleGayatriFinanceAction(ss, action, payload) {
  if (action === 'addGayatriFinanceEntry') return gayatriSaveEntry(ss, payload);
  if (action === 'updateGayatriFinanceEntry') return gayatriSaveEntry(ss, Object.assign({}, payload, { updateExisting: true }));
  if (action === 'cancelGayatriFinanceEntry') return gayatriCancelEntry(ss, payload);
  if (action === 'saveGayatriForecast') return gayatriSaveForecast(ss, payload);
  if (action === 'payGayatriForecast') return gayatriPayForecast(ss, payload);
  if (action === 'commitGayatriFinanceImport') return gayatriCommitImport(ss, payload);
  if (action === 'flagGayatriBooksForVerification') return gayatriFlagBooksForVerification(ss, payload);
  if (action === 'repairGayatriOpeningForecasts') return gayatriRepairOpeningForecasts(ss, payload);
  if (action === 'storeGayatriStudentReceiptReferences') return gayatriStoreStudentReceiptReferences(ss, payload);
  return createJsonResponse({ success: false, error: 'Unknown Sri Gayatri Finance action.', serverTime: new Date().toISOString() });
}

function verifyMigrationHandler(ss) {
  var students = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.STUDENTS));
  var structures = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.FEE_STRUCTURES));
  var installments = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.INSTALLMENTS));
  var transactions = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.TRANSACTIONS));
  var allocations = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS));
  var counters = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.RECEIPT_COUNTER));

  var studentIds = {};
  var duplicateIds = [];
  for (var s = 0; s < students.length; s++) {
    if (studentIds[students[s].id]) duplicateIds.push(students[s].id);
    studentIds[students[s].id] = true;
  }

  var receiptNos = {};
  var duplicateReceiptNumbers = [];
  var highestSeq = 0;
  for (var t = 0; t < transactions.length; t++) {
    var rNo = String(transactions[t].receiptNo || '');
    if (rNo) {
      if (receiptNos[rNo]) duplicateReceiptNumbers.push(rNo);
      receiptNos[rNo] = true;

      var match = rNo.match(/(\d+)$/);
      if (match) {
        var seq = parseInt(match[1], 10);
        if (seq > highestSeq) highestSeq = seq;
      }
    }
  }

  var instIds = {};
  for (var i = 0; i < installments.length; i++) {
    instIds[installments[i].id] = true;
  }

  var orphanInstallments = [];
  for (var i2 = 0; i2 < installments.length; i2++) {
    if (!studentIds[installments[i2].studentId]) {
      orphanInstallments.push(installments[i2].id);
    }
  }

  var orphanTransactions = [];
  for (var t2 = 0; t2 < transactions.length; t2++) {
    if (!studentIds[transactions[t2].studentId]) {
      orphanTransactions.push(transactions[t2].id);
    }
  }

  var missingAllocationInstIds = [];
  for (var a = 0; a < allocations.length; a++) {
    if (!instIds[allocations[a].installmentId]) {
      missingAllocationInstIds.push(allocations[a].installmentId);
    }
  }

  var nextReceiptSeq = ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 1 : 1029;
  if (counters.length > 0 && counters[0].nextReceiptSequence) {
    nextReceiptSeq = Number(counters[0].nextReceiptSequence);
  }

  var errors = [];
  var minStudents = ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 58 : 230;
  var minInstallments = ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 385 : 2352;
  var minTransactions = ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 1 : 415;
  if (students.length < minStudents) errors.push('Student count (' + students.length + ') is below minimum required ' + minStudents + '.');
  if (installments.length < minInstallments) errors.push('Installment count (' + installments.length + ') is below minimum required ' + minInstallments + '.');
  if (transactions.length < minTransactions) errors.push('Transaction count (' + transactions.length + ') is below minimum required ' + minTransactions + '.');
  if (duplicateIds.length > 0) errors.push('Found ' + duplicateIds.length + ' duplicate student IDs.');
  if (duplicateReceiptNumbers.length > 0) errors.push('Found ' + duplicateReceiptNumbers.length + ' duplicate receipt numbers.');

  var report = {
    studentCount: students.length,
    feeStructureCount: structures.length,
    installmentCount: installments.length,
    transactionCount: transactions.length,
    allocationCount: allocations.length,
    duplicateIds: duplicateIds,
    duplicateReceiptNumbers: duplicateReceiptNumbers,
    orphanInstallments: orphanInstallments,
    orphanTransactions: orphanTransactions,
    missingAllocationInstallmentIds: missingAllocationInstIds,
    highestReceiptNumber: (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 'SGS-' : 'KSB-') + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy') + '-' + String(highestSeq).padStart(5, '0'),
    nextReceiptSequence: Math.max(nextReceiptSeq, highestSeq + 1),
    isValid: errors.length === 0,
    errors: errors
  };

  return createJsonResponse({
    success: true,
    data: report,
    message: report.isValid ? 'Migration verification passed successfully.' : 'Migration verification completed with warnings/errors.',
    serverTime: new Date().toISOString()
  });
}

// -------------------------------------------------------------------------
// Link payments (Kakatiya and Sri Gayatri). Each school has its own payment tabs,
// payment codes and On/Off switch. Only the Easebuzz key is shared. A parent pays the school's Easebuzz link from the
// page kts/pay/. The payment waits here until the office presses one button,
// and only then the usual recordPayment makes the receipt. Payments are kept in
// their own workbook, never in the fee tabs.
//
// This file must not use web calls or time triggers: that would ask the
// owner for a new Google permission and stop the whole software until given.
// Edunidhi's own server may use the web, so it carries our signed question to
// Easebuzz and brings the answer back (linkPending, linkResults). The salt stays here.
// The first proof of a payment is Easebuzz's signature on its own reply. That
// signature covers the transaction number, amount and name, but not the
// Easebuzz ID, so the transaction number is what identifies a payment.
//
// Script Properties: LINKPAY_ON ('yes' when open), LINKPAY_KEY, LINKPAY_SALT, and
// LINKPAY_PROVED ('yes' after Easebuzz proved a payment with this key). From then
// the key cannot be changed from any page. The owner removes LINKPAY_PROVED in the
// Apps Script project settings before giving a new key.
// -------------------------------------------------------------------------
var LinkPay = (function() {
  var SHEET_ID = '1oiYRZEmI_tbBPoLuVxxSEH7T82eaVbonJgkb9iUcEPo';
  var PORTAL = 'https://joshisgroupofschools.github.io/edunidhi-schoolknot-website/pay/';
  function sg_() { return ACTIVE_SCHOOL_ID === 'SRI_GAYATRI'; }
  function portal_() { return PORTAL + (sg_() ? '?school=gayatri' : ''); }
  function school_() { return sg_() ? 'Sri Gayatri School' : 'Kakatiya Techno School'; }
  // Tabs, small copies and counts of Sri Gayatri never touch those of Kakatiya.
  function own_(name) { return (sg_() ? 'SG_' : '') + name; }
  function code_() { return sg_() ? 'SGS' : 'KTS'; }
  var SMARTPAY = 'https://smartpay.easebuzz.in/260800/demo';
  var SECURE = 'https://pay.easebuzz.in/pay/secure', HERE = 'https://script.google.com/macros/s/AKfycbyfTRHWZeRICKBlwHt__49kbsdz6pw8nG16eBdboMClcT5U3NwoS8Gsb6Bgt2j2KAD5fw/exec';
  var TABS = {
    LinkAttempts: ['ref', 'createdAt', 'studentId', 'studentName', 'rollNo', 'phone', 'amount', 'kind', 'status', 'claimedAt', 'claimNote', 'checkedAt', 'outcome'],
    LinkPayments: ['id', 'txnid', 'easepayid', 'source', 'firstSeenAt', 'amount', 'payerName', 'payerPhone', 'mode', 'bankRef', 'paidAt', 'verification', 'verifiedAt', 'state', 'attemptRef', 'askedAmount', 'studentId', 'studentName', 'studentClass', 'rollNo', 'matchedBy', 'reason', 'receiptNo', 'doneBy', 'doneAt', 'alert'],
    LinkLog: ['id', 'at', 'who', 'action', 'paymentId', 'detail']
  };
  // Payment states: UNMATCHED, READY, RECEIPT_STARTED, DONE, CLOSED.
  // Attempt states: OPEN, FAILED, DISPUTE, NOT_FOUND (the office found no money), LEFT (old).
  var DAY = 86400000, MINUTE = 60000, book = null;
  var CLOSED_TEXT = 'Please pay at the school office.';

  function prop_(name) { return PropertiesService.getScriptProperties().getProperty(name) || ''; }
  function on_() { return prop_(own_('LINKPAY_ON')) === 'yes'; }
  function hasKeys_() { return Boolean(prop_('LINKPAY_KEY') && prop_('LINKPAY_SALT')); }
  function now_() { return new Date().toISOString(); }
  function today_() { return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'); }
  function money_(value) { return Math.round(Number(value || 0) * 100) / 100; }
  function phone_(value) { return String(value === null || value === undefined ? '' : value).replace(/\D/g, '').slice(-10); }
  function plain_(value, max) { return String(value === null || value === undefined ? '' : value).replace(/[\u0000-\u001f<>]/g, ' ').replace(/^[\s=+\-@']+/, '').trim().slice(0, max || 120); }
  function sign_(text) {
    var secret = String(accessConfig_().secret || '');
    if (secret.length < 32) throw new Error('Sign-in is not set up yet.');
    return hmac_('linkpay|' + own_('') + text, secret);
  }
  function Stop_(message, extra) { this.message = message; this.extra = extra || {}; }
  function stop_(message, extra) { throw new Stop_(message, extra); }
  function answer_(work) {
    try { return createJsonResponse({ success: true, data: work(), serverTime: now_() }); }
    catch (error) {
      if (error instanceof Stop_) return failure_(error.message, error.extra);
      console.error(String(error && error.stack || error));
      return failure_('Something went wrong. Please try again.');
    }
  }

  // ---- own workbook
  function tab_(name) {
    var sheet = (book = book || SpreadsheetApp.openById(SHEET_ID)).getSheetByName(own_(name));
    if (!sheet) { sheet = book.insertSheet(own_(name)); put_(sheet, 1, TABS[name]); }
    else if (sheet.getLastColumn() < TABS[name].length) put_(sheet, 1, TABS[name]);
    return sheet;
  }
  // Every cell is text, so Google never turns 007 into 7 or a date into something else.
  function put_(sheet, rowNumber, values) {
    sheet.getRange(rowNumber, 1, 1, values.length).setNumberFormat('@').setValues([values.map(function(v) { return v === null || v === undefined ? '' : String(v); })]);
  }
  function rows_(name) {
    var values = tab_(name).getDataRange().getValues(), heads = values[0] || [], list = [];
    for (var r = 1; r < values.length; r++) {
      if (!String(values[r][0])) continue;
      var row = { _row: r + 1 };
      for (var c = 0; c < heads.length; c++) row[heads[c]] = String(values[r][c]);
      list.push(row);
    }
    return list;
  }
  function save_(name, row) {
    var sheet = tab_(name);
    if (!row._row) row._row = sheet.getLastRow() + 1;
    put_(sheet, row._row, TABS[name].map(function(head) { return row[head]; }));
  }
  function log_(who, action, paymentId, detail) {
    save_('LinkLog', { id: Utilities.getUuid(), at: now_(), who: who, action: action, paymentId: paymentId || '', detail: detail || '' });
  }
  // Its own lock: a parent on the pay page never keeps the fee counter waiting.
  function locked_(work) {
    var lock = LockService.getUserLock();
    if (!lock.tryLock(10000)) stop_('The system is busy. Please try again.');
    try { var result = work(); SpreadsheetApp.flush(); return result; } finally { lock.releaseLock(); }
  }
  function find_(list, key, value) { return list.filter(function(row) { return row[key] === String(value); })[0] || null; }

  // ---- fee records, read only. The small copy is used only while nothing changed.
  function records_() {
    var cache = CacheService.getScriptCache();
    try {
      var head = JSON.parse(cache.get(own_('LINKPAY_HEAD')) || 'null');
      if (head && head.revision === getRevision()) {
        var names = []; for (var i = 0; i < head.parts; i++) names.push('LINKPAY_' + head.id + '_' + i);
        var got = cache.getAll(names), text = names.map(function(n) { return got[n] || ''; }).join('');
        if (text.length === head.size) return JSON.parse(text);
      }
    } catch (ignored) {}
    var fresh = readConsistently_(function(revision) {
      var ss = SpreadsheetApp.openById(TARGET_SPREADSHEET_ID), read = function(tab) { return getSheetDataAsJson(ss.getSheetByName(tab)); };
      var made = { revision: revision, dues: {}, receipts: {}, students: read(TAB_NAMES.STUDENTS).filter(function(s) { return s.isActive !== false; }).map(function(s) {
        return { id: String(s.id), roll: String(s.rollNo), name: String(s.name), cls: String(s.className || '') + (s.section ? ' - ' + s.section : ''), phones: [phone_(s.phone), phone_(s.altPhone)].filter(function(p) { return /^[6-9]\d{9}$/.test(p); }) };
      }) };
      read(TAB_NAMES.INSTALLMENTS).forEach(function(row) {
        var left = money_(row.balanceAmount), due = row.dueDate && row.dueDate.getTime ? Utilities.formatDate(row.dueDate, 'Asia/Kolkata', 'yyyy-MM-dd') : String(row.dueDate || '').slice(0, 10);
        if (left > 0) (made.dues[row.studentId] = made.dues[row.studentId] || []).push([due, left]);
      });
      read(TAB_NAMES.TRANSACTIONS).forEach(function(row) { if (String(row.id).indexOf('easebuzz_') === 0) made.receipts[row.id] = { no: String(row.receiptNo), cancelled: row.isCancelled === true }; });
      return made;
    });
    if (!fresh || !fresh.students || !fresh.students.length) stop_('Fee details are not available right now. Please try again in a few minutes.');
    try {
      var body = JSON.stringify(fresh), id = Utilities.getUuid().slice(0, 8), all = {}, parts = 0;
      for (var at = 0; at < body.length; at += 30000) all['LINKPAY_' + id + '_' + parts++] = body.slice(at, at + 30000);
      cache.putAll(all, 21600);
      cache.put(own_('LINKPAY_HEAD'), JSON.stringify({ id: id, parts: parts, size: body.length, revision: fresh.revision }), 21600);
    } catch (ignoredCache) {}
    return fresh;
  }

  // Fees as saved, less money that has come but has no receipt yet.
  function fees_(records, studentId, payments) {
    var today = today_(), due = 0, year = 0, waiting = 0;
    (records.dues[studentId] || []).forEach(function(item) { year += item[1]; if (item[0] <= today) due += item[1]; });
    payments.forEach(function(p) {
      if (p.studentId === studentId && p.state !== 'CLOSED' && !records.receipts['easebuzz_' + p.id]) waiting += Number(p.amount);
    });
    return { due: money_(Math.max(0, due - waiting)), year: money_(Math.max(0, year - waiting)), waiting: money_(waiting) };
  }

  function student_(id) {
    var s = getSheetDataAsJson(SpreadsheetApp.openById(TARGET_SPREADSHEET_ID).getSheetByName(TAB_NAMES.STUDENTS)).filter(function(x) { return String(x.id) === String(id) && x.isActive !== false; })[0];
    return s ? { id: String(s.id), roll: String(s.rollNo), name: String(s.name), cls: String(s.className || '') + (s.section ? ' - ' + s.section : '') } : null;
  }
  // Easebuzz writes some times in UTC and some in Indian time, without saying which.
  // The right one is the one next to the moment the parent started paying.
  function indiaTime_(text, near) {
    var m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)(:\d\d)?/.exec(String(text || '')); if (!m) return '';
    var asUtc = Date.parse(m[1] + 'T' + m[2] + (m[3] || ':00') + 'Z'), asIndia = asUtc - 19800000, about = Date.parse(near) || Date.now();
    return Utilities.formatDate(new Date(Math.abs(asUtc - about) <= Math.abs(asIndia - about) ? asUtc : asIndia), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
  }

  // ---- parents (no sign-in)
  function token_(kind, phone, ms) { var body = kind + '.' + phone + '.' + (Date.now() + ms); return body + '.' + sign_(body); }
  function readToken_(kind, token) {
    var p = String(token || '').split('.');
    return p.length === 4 && p[0] === kind && Number(p[2]) > Date.now() && sameText_(p[3], sign_(p.slice(0, 3).join('.'))) ? p[1] : '';
  }
  function count_(key, limit, seconds, message) {
    var cache = CacheService.getScriptCache(), used = Number(cache.get(key) || 0);
    if (used >= limit) stop_(message);
    cache.put(key, String(used + 1), seconds);
  }

  // The school asked for the mobile number only. So a number shows just the name,
  // the class and the fees, one number can be looked up 40 times an hour, and
  // numbers that are not in the school's records soon stop for everyone.
  function findChildren_(input) {
    if (!on_()) stop_(CLOSED_TEXT, { closed: true });
    var phone = phone_(input.phone), cache = CacheService.getScriptCache(), wrong = Number(cache.get(own_('LINKPAY_WRONG_ALL')) || 0);
    if (!/^[6-9]\d{9}$/.test(phone)) stop_('Enter a 10 digit mobile number.');
    count_(own_('LINKPAY_LOOK_') + phone, 40, 3600, 'Too many tries. Please try again after one hour.');
    var records = records_(), kids = records.students.filter(function(s) { return s.phones.indexOf(phone) >= 0; });
    if (!kids.length) {
      if (wrong < 300) cache.put(own_('LINKPAY_WRONG_ALL'), String(wrong + 1), 3600);
      stop_(wrong >= 300 ? 'Please try again after some time, or call the school office.' : 'This mobile number is not in our records. Please use the number you gave to the school, or call the school office.');
    }
    var payments = rows_('LinkPayments'), attempts = rows_('LinkAttempts');
    return {
      asOf: today_(), now: now_(), session: token_('session', phone, 1800000),
      children: kids.map(function(s) {
        var mine = attempts.filter(function(a) { return a.studentId === s.id && !find_(payments, 'attemptRef', a.ref); }), dispute = checking_(s.id, attempts, payments);
        var open = mine.filter(function(a) { return a.status === 'OPEN' && Date.now() - Date.parse(a.createdAt) < 45 * MINUTE; }).pop();
        var got = payments.filter(function(p) { return p.studentId === s.id && p.state !== 'CLOSED'; }), paid = got.filter(function(p) { return p.state !== 'DONE'; })[0];
        var list = got.map(function(p) { return { ref: p.id, amount: Number(p.amount), at: p.firstSeenAt, state: p.state === 'DONE' ? 'RECEIPT' : 'RECEIVED', easebuzzId: p.easepayid }; });
        // Only the last try that failed, and only if nothing was paid after it.
        var bad = mine.filter(function(a) { return a.status === 'FAILED' || a.status === 'NOT_FOUND'; }).pop();
        if (bad && Date.now() - Date.parse(bad.createdAt) < 7 * DAY && !list.some(function(p) { return p.at > bad.createdAt; })) list.push({ ref: bad.ref, amount: Number(bad.amount), at: bad.createdAt, state: bad.status, easebuzzId: '' });
        list = list.sort(function(a, b) { return String(b.at).localeCompare(String(a.at)); }).slice(0, 5);
        return { id: s.id, name: s.name, cls: s.cls, fees: fees_(records, s.id, payments), waitingSince: paid ? paid.firstSeenAt : '', dispute: dispute ? { amount: Number(dispute.amount), since: dispute.claimedAt } : null, open: open ? { ref: open.ref, amount: Number(open.amount) } : null, payments: list };
      })
    };
  }
  // The parent says money left the account but Easebuzz does not show it. Both
  // parents see it, so the same fee is not paid from the other phone.
  function checking_(studentId, attempts, payments) {
    return attempts.filter(function(a) { return a.studentId === studentId && a.claimedAt && (a.status === 'DISPUTE' || a.status === 'OPEN') && !find_(payments, 'attemptRef', a.ref); }).pop() || null;
  }

  // The amount and name go to Easebuzz with our signature, so the parent cannot
  // change them there. The salt itself never leaves this server.
  function signedForm_(ref, amount, child, phone) {
    var f = { key: prop_('LINKPAY_KEY'), txnid: ref, amount: Number(amount).toFixed(2), productinfo: 'School fees', firstname: child.name.replace(/[^a-zA-Z .]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Student', email: 'parent@example.com', phone: phone, udf1: ref, surl: HERE + '?r=success', furl: HERE + '?r=failure' };
    f.hash = sha512_([f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, f.udf1, '', '', '', '', '', '', '', '', '', prop_('LINKPAY_SALT')].join('|'));
    return { action: SECURE, fields: f };
  }

  function startPayment_(input) {
    if (!on_()) stop_(CLOSED_TEXT, { closed: true });
    var phone = readToken_('session', input.session);
    if (!phone) stop_('Please enter your mobile number again.', { again: true });
    var records = records_(), child = records.students.filter(function(s) { return s.id === String(input.studentId) && s.phones.indexOf(phone) >= 0; })[0];
    if (!child) stop_('Please enter your mobile number again.', { again: true });
    var kind = input.kind === 'YEAR' ? 'YEAR' : 'DUE';
    return locked_(function() {
      var payments = rows_('LinkPayments'), attempts = rows_('LinkAttempts');
      if (checking_(child.id, attempts, payments)) stop_('The school office is checking your payment. Please do not pay again.', { refresh: true });
      var fees = fees_(records, child.id, payments), amount = kind === 'YEAR' ? fees.year : fees.due;
      if (amount <= 0) stop_('There is nothing to pay now.', { refresh: true });
      if (money_(input.amount) !== amount) stop_('The fee amount has changed. Please check the new amount.', { refresh: true });
      count_(own_('LINKPAY_START_') + phone, 10, 21600, 'Too many tries. Please call the school office.');
      var letters = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', ref = '';
      do {
        var random = sha256_(Utilities.getUuid());
        ref = code_(); for (var i = 0; i < 6; i++) ref += letters[parseInt(random.substr(i * 2, 2), 16) % 32];
      } while (find_(attempts, 'ref', ref));
      save_('LinkAttempts', { ref: ref, createdAt: now_(), studentId: child.id, studentName: child.name, rollNo: child.roll, phone: phone, amount: amount, kind: kind, status: 'OPEN' });
      // The code comes first, so it survives even if a long name is cut.
      var name = (ref + ' ' + child.roll + ' ' + child.name).replace(/[^a-zA-Z0-9&\-._ '()/,]/g, ' ').slice(0, 90);
      // Smart Pay fills a box from the link when the name matches the box's label.
      return { ref: ref, amount: amount, form: hasKeys_() ? signedForm_(ref, amount, child, phone) : null, url: SMARTPAY + '?student_name=' + encodeURIComponent(name) + '&fee_amount=' + encodeURIComponent(String(amount)) + '&mobile_number=' + phone };
    });
  }

  function raiseDispute_(input) {
    var phone = readToken_('session', input.session);
    if (!phone) stop_('Please enter your mobile number again.', { again: true });
    var kids = records_().students.filter(function(s) { return s.phones.indexOf(phone) >= 0; }).map(function(s) { return s.id; });
    return locked_(function() {
      var row = find_(rows_('LinkAttempts'), 'ref', input.ref);
      if (!row || kids.indexOf(row.studentId) < 0 || ['OPEN', 'FAILED', 'DISPUTE'].indexOf(row.status) < 0) stop_('This payment was not found.', { refresh: true });
      if (row.status === 'DISPUTE' || find_(rows_('LinkPayments'), 'attemptRef', row.ref)) return { ok: true };
      row.status = 'DISPUTE'; row.claimedAt = now_(); row.claimNote = plain_(input.note, 40);
      save_('LinkAttempts', row); log_('Parent', 'DISPUTE', row.ref, row.claimNote);
      return { ok: true };
    });
  }
  // The bank's own number for a UPI payment.
  function utr_(row) { return /upi/i.test(String(row.mode || '')) ? String(row.bankRef || '').trim() : ''; }
  // Only a receipt of this parent's own child, and only for an online payment.
  function viewReceipt_(input) {
    var phone = readToken_('session', input.session);
    if (!phone) stop_('Please enter your mobile number again.', { again: true });
    var kid = records_().students.filter(function(s) { return s.id === String(input.studentId) && s.phones.indexOf(phone) >= 0; })[0], row = kid ? find_(rows_('LinkPayments'), 'id', input.ref) : null;
    if (!row || row.studentId !== kid.id || row.state !== 'DONE') stop_('The receipt is not ready yet.', { refresh: true });
    var ss = SpreadsheetApp.openById(TARGET_SPREADSHEET_ID), read = function(tab) { return getSheetDataAsJson(ss.getSheetByName(tab)); };
    var txn = find_(read(TAB_NAMES.TRANSACTIONS), 'id', 'easebuzz_' + row.id);
    if (!txn || txn.isCancelled === true) stop_('This receipt was cancelled. Please call the school office.');
    var parts = {}; read(TAB_NAMES.INSTALLMENTS).forEach(function(i) { if (i.studentId === kid.id) parts[i.id] = i; });
    var date = txn.date && txn.date.getTime ? Utilities.formatDate(txn.date, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm') : String(txn.date || '');
    return { receiptNo: String(txn.receiptNo), date: date.slice(0, 16), amount: Number(txn.amount), name: kid.name, cls: kid.cls, admission: kid.roll, easebuzzId: row.easepayid, utr: utr_(row),
      lines: read(TAB_NAMES.PAYMENT_ALLOCATIONS).filter(function(a) { return String(a.transactionId) === String(txn.id); }).map(function(a) { var i = parts[a.installmentId] || {}, d = i.dueDate; return { fee: String(a.headName || i.headName || 'Fee'), due: d && d.getTime ? Utilities.formatDate(d, 'Asia/Kolkata', 'yyyy-MM-dd') : String(d || '').slice(0, 10), amount: Number(a.allocatedAmount) }; }) };
  }

  // ---- replies from Easebuzz
  function sha512_(text) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_512, text, Utilities.Charset.UTF_8)); }
  function goodSignature_(f) {
    if (!hasKeys_() || String(f.key) !== prop_('LINKPAY_KEY')) return false;
    var v = function(name) { return f[name] === undefined || f[name] === null ? '' : String(f[name]); };
    var text = [prop_('LINKPAY_SALT'), v('status'), v('udf10'), v('udf9'), v('udf8'), v('udf7'), v('udf6'), v('udf5'), v('udf4'), v('udf3'), v('udf2'), v('udf1'), v('email'), v('firstname'), v('productinfo'), v('amount'), v('txnid'), v('key')].join('|');
    return sameText_(String(f.hash || '').toLowerCase(), sha512_(text));
  }
  function codeIn_(name) { var found = String(name || '').toUpperCase().match(sg_() ? /SGS[2-9A-HJ-NP-Z]{6}(?![A-Z0-9])/ : /KTS[2-9A-HJ-NP-Z]{6}(?![A-Z0-9])/); return found ? found[0] : ''; }

  // Our code is the transaction number of the locked form, or part of the name on
  // the older open form.
  function codeOf_(f) { return codeIn_(f.txnid) || codeIn_(f.udf1) || codeIn_(f.firstname); }

  // Whose payment is it? null = not from the parent page, so nothing is kept.
  function match_(f, attempts, payments, ourLink) {
    var phone = phone_(f.phone), code = codeOf_(f), attempt = code ? find_(attempts, 'ref', code) : null;
    if (attempt) {
      if (payments.some(function(p) { return p.attemptRef === attempt.ref && p.state !== 'CLOSED'; })) return { attempt: attempt, sure: false, reason: 'This payment link was already paid once.' };
      return { attempt: attempt, sure: true, reason: '' };
    }
    var near = attempts.filter(function(a) { return a.phone === phone && a.status !== 'LEFT' && Date.now() - Date.parse(a.createdAt) < 3 * DAY; });
    if (near.length) return { attempt: near.every(function(a) { return a.studentId === near[0].studentId; }) ? near[near.length - 1] : null, sure: false, reason: 'The payment code was removed on the payment page.', guess: true };
    return ourLink ? { attempt: null, sure: false, reason: 'No payment code. It did not start from the parent page.' } : null;
  }

  // Keeps one signed payment, once.
  function keepPayment_(f, source, ourLink) {
    var txnid = plain_(f.txnid, 60).replace(/[^A-Za-z0-9_-]/g, ''), easepayid = plain_(f.easepayid, 40).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!txnid || !(money_(f.amount) > 0)) return null;
    if (prop_('LINKPAY_PROVED') !== 'yes') PropertiesService.getScriptProperties().setProperty('LINKPAY_PROVED', 'yes');
    var payments = rows_('LinkPayments'), attempts = rows_('LinkAttempts'), row = find_(payments, 'txnid', txnid), amount = money_(f.amount);
    if (row) return row;
    // The office had already checked this same payment by hand.
    row = payments.filter(function(p) { return !p.txnid && p.verification === 'OFFICE' && (p.easepayid === easepayid || p.easepayid === p.attemptRef) && money_(p.amount) === amount && p.attemptRef && p.attemptRef === codeOf_(f); })[0];
    if (row) { row.txnid = txnid; row.easepayid = easepayid || row.easepayid; row.verification = 'EASEBUZZ'; row.mode = plain_(f.mode, 20); row.bankRef = plain_(f.bank_ref_num, 40); save_('LinkPayments', row); log_('Easebuzz', 'VERIFIED', row.id, 'Rs ' + amount); return row; }
    var match = match_(f, attempts, payments, ourLink);
    if (!match) return null;
    var attempt = match.attempt;
    row = {
      id: find_(payments, 'id', txnid) ? txnid + '_2' : txnid, txnid: txnid, easepayid: easepayid, source: source, firstSeenAt: now_(), amount: amount, payerName: plain_(f.firstname, 100), payerPhone: phone_(f.phone),
      mode: plain_(f.mode, 20), bankRef: plain_(f.bank_ref_num, 40), paidAt: indiaTime_(f.addedon, attempt && !match.guess ? attempt.createdAt : ''), verification: 'EASEBUZZ', verifiedAt: now_(), state: match.sure ? 'READY' : 'UNMATCHED',
      attemptRef: attempt && !match.guess ? attempt.ref : '', askedAmount: attempt ? attempt.amount : '', reason: match.reason, matchedBy: match.sure ? 'Payment code' : ''
    };
    if (attempt) { row.studentId = attempt.studentId; row.studentName = attempt.studentName; row.rollNo = attempt.rollNo; }
    save_('LinkPayments', row);
    log_('Easebuzz', 'VERIFIED', row.id, 'Rs ' + amount + (match.reason ? ' | ' + match.reason : ''));
    return row;
  }
  // Easebuzz itself says that nothing was paid.
  function failed_(f) {
    var code = codeOf_(f), row = code ? find_(rows_('LinkAttempts'), 'ref', code) : null;
    if (row && row.status === 'OPEN') { row.status = 'FAILED'; row.outcome = plain_(f.status, 20); save_('LinkAttempts', row); }
  }

  // ---- asking Easebuzz. Only Edunidhi's server, with its own key, may call these.
  function server_(input) { var key = String(input.accessToken || ''); if (key.length < 32 || !sameText_(sha256_(key), EDUNIDHI_EXPORT_KEY_SHA256)) stop_('Access denied.'); }
  function waiting_(attempts, payments) {
    return attempts.filter(function(a) {
      var age = Date.now() - Date.parse(a.createdAt);
      return ['OPEN', 'FAILED', 'DISPUTE'].indexOf(a.status) >= 0 && (age < DAY || a.status === 'DISPUTE' && age < 14 * DAY) && !(a.status === 'FAILED' && SAID_NO.test(a.outcome)) && !find_(payments, 'attemptRef', a.ref);
    });
  }
  var SAID_NO = /^(failure|usercancelled|dropped|bounced)$/i;
  function linkPending_(input) {
    server_(input);
    if (!hasKeys_()) return { ask: [] };
    var all = rows_('LinkAttempts');
    // One code can always be asked again. It is kept once, however often it is asked.
    var list = input.ref ? all.filter(function(a) { return a.ref === String(input.ref) && Date.now() - Date.parse(a.createdAt) < 60 * DAY; }) : waiting_(all, rows_('LinkPayments'));
    list = list.sort(function(a, b) { return String(a.checkedAt).localeCompare(String(b.checkedAt)); }).slice(0, 15);
    return { ask: list.map(function(a) { return { ref: a.ref, key: prop_('LINKPAY_KEY'), txnid: a.ref, hash: sha512_([prop_('LINKPAY_KEY'), a.ref, prop_('LINKPAY_SALT')].join('|')) }; }) };
  }
  // answers: [{ ref, found, status, amount, ... }] exactly as Easebuzz gave them.
  function linkResults_(input) {
    server_(input);
    return locked_(function() {
      var states = {};
      (Array.isArray(input.answers) ? input.answers : []).slice(0, 15).forEach(function(f) {
        var ref = codeIn_(f.ref), row = ref ? find_(rows_('LinkAttempts'), 'ref', ref) : null;
        if (!row || f.found && codeIn_(f.txnid) !== ref) return;
        var status = f.found ? String(f.status || '') : 'not found', age = Date.now() - Date.parse(row.createdAt);
        if (status === 'success') { if (keepPayment_(Object.assign({}, f, { udf1: ref }), 'Asked Easebuzz', true)) states[ref] = 'RECEIVED'; return; }
        // The parent may still be paying, so a check made in between decides nothing.
        if (row.status === 'OPEN' && !/^pending$/i.test(status) && (SAID_NO.test(status) || input.back === true || age > 30 * MINUTE)) row.status = 'FAILED';
        row.checkedAt = now_(); row.outcome = plain_(status, 20); save_('LinkAttempts', row); states[ref] = row.status;
      });
      var payments = rows_('LinkPayments');
      return { states: states, young: waiting_(rows_('LinkAttempts'), payments).filter(function(a) { return a.status === 'DISPUTE' || Date.now() - Date.parse(a.createdAt) < 60 * MINUTE; }).length };
    });
  }

  // Easebuzz sends the parent's browser here with a form. A web page cannot take that.
  function reply_(parameter) {
    var f = parameter || {}, route = String(f.r || ''), good = String(f.status) === 'success';
    if (route === 'webhook') {
      try { if (good && goodSignature_(f)) locked_(function() { keepPayment_(f, 'Easebuzz message', false); }); }
      catch (error) { console.error(String(error && error.message || error)); }
      return HtmlService.createHtmlOutput('OK');
    }
    var row = null, signed = false;
    try {
      signed = goodSignature_(f);
      if (good && signed) row = locked_(function() { return keepPayment_(f, 'Parent returned', true); }) || null;
      else if (signed && SAID_NO.test(String(f.status))) locked_(function() { failed_(f); });
    } catch (error) { console.error(String(error && error.message || error)); }
    var asked = !row && good ? find_(rows_('LinkAttempts'), 'ref', codeOf_(f)) : null, sum = row ? 'Rs ' + Number(row.amount).toLocaleString('en-IN') : asked ? 'Rs ' + Number(asked.amount).toLocaleString('en-IN') : '';
    if (row && row.state === 'DONE') return page_('Payment received', 'Your payment is confirmed and the receipt is made.', 'మీ చెల్లింపు అందింది. రసీదు తయారైంది.', true, sum);
    if (row) return page_('Payment received', 'Please do not pay again. We received your payment. The school office will send the receipt on WhatsApp within 48 hours.', 'దయచేసి మళ్లీ చెల్లించవద్దు. మీ చెల్లింపు అందింది. పాఠశాల కార్యాలయం 48 గంటల్లో WhatsApp లో రసీదు పంపుతుంది.', true, sum, row.firstSeenAt);
    if (!good) return page_('Payment failed', 'If money left your account, do not pay again. Open the fees page and press Raise dispute.', 'చెల్లింపు విఫలమైంది. మీ ఖాతా నుండి డబ్బు వెళ్లి ఉంటే మళ్లీ చెల్లించవద్దు. ఫీజు పేజీ తెరిచి Raise dispute నొక్కండి.', false);
    return page_('We are checking your payment', 'Please open the fees page. It shows in a few seconds if the payment is received.', 'దయచేసి ఫీజు పేజీ తెరవండి. మీ చెల్లింపు అందిందో లేదో కొన్ని సెకన్లలో తెలుస్తుంది.', true, sum);
  }
  function isReply(e) {
    var p = e && e.parameter || {};
    return ['success', 'failure', 'webhook'].indexOf(String(p.r || '')) >= 0 || Boolean(p.txnid);
  }
  function page_(title, text, telugu, fine, detail, since) {
    var esc = function(v) { return String(v).replace(/[&<>"']/g, function(c) { return '&#' + c.charCodeAt(0) + ';'; }); }, colour = fine ? '#008a5e' : '#7a3b12';
    return HtmlService.createHtmlOutput('<!doctype html><html lang="en"><head><base target="_top"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:17px/1.5 Plus Jakarta Sans,system-ui,sans-serif;background:#eef3f8;color:#14243c}main{max-width:420px;margin:12vh auto 0;padding:28px 24px;background:#fff;border-top:6px solid ' + colour + '}h1{font-size:24px;line-height:1.25;margin:0 0 10px;color:' + colour + '}p{margin:0 0 14px}#left{font-size:24px;font-weight:800;font-variant-numeric:tabular-nums}small{color:#56635c;font-size:14px}a{display:block;margin-top:18px;padding:14px;text-align:center;background:' + colour + ';color:#fff;text-decoration:none;font-weight:700}</style></head><body><main><small>' + esc(school_()) + '</small><h1>' + esc(title) + '</h1><p>' + esc(text) + '</p>' + '<p lang="te">' + esc(telugu) + '</p>' + (detail ? '<p><strong>' + esc(detail) + '</strong></p>' : '') + (since ? '<p id="left" data-end="' + (Date.parse(since) + 2 * DAY) + '"></p><script type="text/javascript">(function(){var b=document.getElementById("left"),e=Number(b.dataset.end);function t(){var m=Math.max(0,Math.floor((e-Date.now())/1000)),p=function(n){return("0"+n).slice(-2)};b.textContent=m?"Time left: "+p(Math.floor(m/3600))+":"+p(Math.floor(m/60)%60)+":"+p(m%60):"Please call the school office."}t();setInterval(t,1000)})()</script>' : '') + '<a href="' + portal_() + '">Open fees page</a></main></body></html>').setTitle(title);
  }

  // ---- office (signed in to the school)
  function officeList_() {
    var records = records_(), payments = rows_('LinkPayments'), attempts = rows_('LinkAttempts'), byId = {};
    records.students.forEach(function(s) { byId[s.id] = s; });
    var view = payments.map(function(p) {
      var s = byId[p.studentId], balance = 0, receipt = records.receipts['easebuzz_' + p.id];
      (records.dues[p.studentId] || []).forEach(function(d) { balance += d[1]; });
      return { id: p.id, easepayid: p.easepayid, state: p.state, verification: p.verification, amount: Number(p.amount), asked: Number(p.askedAmount || 0), paidAt: p.paidAt, mode: p.mode, bankRef: p.bankRef, payerName: p.payerName, payerPhone: p.payerPhone, studentId: p.studentId, name: s ? s.name : p.studentName, cls: s ? s.cls : '', admission: s ? s.roll : p.rollNo, phone: s ? s.phones[0] || '' : '', balance: money_(balance), reason: p.reason, matchedBy: p.matchedBy, twin: twins_(p, payments).length > 0, receiptNo: p.receiptNo, ref: p.attemptRef, doneBy: p.doneBy, doneAt: p.doneAt, firstSeenAt: p.firstSeenAt, alert: receipt && receipt.cancelled ? 'This receipt was cancelled.' : p.alert };
    });
    var recent = function(p) { return Date.now() - Date.parse(p.doneAt || p.firstSeenAt) < 7 * DAY; };
    return {
      on: on_(), keys: hasKeys_(), locked: prop_('LINKPAY_PROVED') === 'yes', portal: portal_(),
      ready: view.filter(function(p) { return p.state === 'READY' || p.state === 'RECEIPT_STARTED'; }),
      unmatched: view.filter(function(p) { return p.state === 'UNMATCHED'; }),
      claims: attempts.filter(function(a) { return a.claimedAt && (a.status === 'DISPUTE' || a.status === 'OPEN') && !find_(payments, 'attemptRef', a.ref); }).map(function(a) { var s = byId[a.studentId]; return { ref: a.ref, name: a.studentName, cls: s ? s.cls : '', admission: a.rollNo, phone: a.phone, amount: Number(a.amount), claimedAt: a.claimedAt, note: a.claimNote, said: a.outcome, checkedAt: a.checkedAt }; }),
      done: view.filter(function(p) { return p.state === 'DONE' && recent(p); }).sort(function(a, b) { return String(b.doneAt).localeCompare(String(a.doneAt)); }),
      closed: view.filter(function(p) { return p.state === 'CLOSED' && recent(p); }),
      missed: attempts.filter(function(a) { return a.status === 'NOT_FOUND' && a.claimedAt && !find_(payments, 'attemptRef', a.ref) && Date.now() - Date.parse(a.claimedAt) < 7 * DAY; }).map(function(a) { var s = byId[a.studentId]; return { ref: a.ref, name: a.studentName, cls: s ? s.cls : '', phone: a.phone, amount: Number(a.amount), claimedAt: a.claimedAt }; })
    };
  }
  function twins_(p, payments) {
    return payments.filter(function(o) { return o.id !== p.id && p.studentId && o.studentId === p.studentId && Number(o.amount) === Number(p.amount) && o.state !== 'CLOSED' && Math.abs(Date.parse(o.firstSeenAt) - Date.parse(p.firstSeenAt)) < 3 * DAY; });
  }
  function officeStudent_(input) {
    var admission = String(input.admission || '').trim().toLowerCase(), s = records_().students.filter(function(x) { return x.roll.trim().toLowerCase() === admission; });
    if (!admission || s.length !== 1) stop_('No student has this admission number.');
    return { id: s[0].id, name: s[0].name, cls: s[0].cls, admission: s[0].roll };
  }

  // The office looks for the payment code on the Easebuzz dashboard and presses
  // Money received. The Easebuzz ID is what the receipt is known by. It stays named as checked by the office.
  function officeCheck_(input, who) {
    var id = String(input.easebuzzId || '').trim().toUpperCase(), amount = money_(input.amount), paidAt = String(input.paidAt || '').replace('T', ' ').slice(0, 16);
    if (!/^[A-Z0-9]{8,30}$/.test(id)) stop_('Enter the Easebuzz ID exactly as on the Easebuzz dashboard.');
    if (!(amount > 0)) stop_('Enter the amount shown on the Easebuzz dashboard.');
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(paidAt) || paidAt.slice(0, 10) > today_()) stop_('Enter the payment date and time.');
    if (input.sawSuccess !== true) stop_('Tick that Easebuzz shows this payment as Success.');
    return locked_(function() {
      var a = find_(rows_('LinkAttempts'), 'ref', input.ref), payments = rows_('LinkPayments');
      if (!a || ['OPEN', 'FAILED', 'DISPUTE'].indexOf(a.status) < 0) stop_('This request was not found.');
      if (find_(payments, 'easepayid', id)) stop_('This Easebuzz ID is already in the list.');
      if (find_(payments, 'attemptRef', a.ref)) stop_('This payment is already in the list.');
      save_('LinkPayments', { id: id, easepayid: id, source: 'Office', firstSeenAt: now_(), amount: amount, payerPhone: a.phone, paidAt: paidAt, verification: 'OFFICE', verifiedAt: now_(), state: 'READY', attemptRef: a.ref, askedAmount: a.amount, studentId: a.studentId, studentName: a.studentName, rollNo: a.rollNo, matchedBy: 'Payment code' });
      log_(who, 'CHECKED_ON_EASEBUZZ', id, 'Rs ' + amount + ' | ' + a.ref);
      return { ok: true };
    });
  }

  // One press on "Money received": keeps the payment and makes the receipt.
  function officeReceived_(input, who, payload) {
    var a = find_(rows_('LinkAttempts'), 'ref', input.ref), row = a ? find_(rows_('LinkPayments'), 'attemptRef', a.ref) : null;
    if (!a) stop_('This request was not found.', { refresh: true });
    // Easebuzz proved it in the meantime with another amount: look at it first.
    if (row && money_(row.amount) !== money_(input.amount)) stop_('This payment has changed. Please look at the list again.', { refresh: true });
    if (!row) {
      var at = Utilities.formatDate(new Date(Date.parse(a.claimedAt || a.createdAt)), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
      officeCheck_({ ref: a.ref, easebuzzId: input.easebuzzId, amount: input.amount, paidAt: at, sawSuccess: input.sawSuccess }, who);
      row = find_(rows_('LinkPayments'), 'attemptRef', a.ref);
    }
    return officeAcknowledge_({ id: row.id, amount: row.amount, studentId: row.studentId, bothReal: input.bothReal }, who, payload);
  }

  function officeAssign_(input, who) {
    var student = records_().students.filter(function(s) { return s.id === String(input.studentId); })[0];
    if (!student) stop_('Choose the student again.');
    return locked_(function() {
      var row = find_(rows_('LinkPayments'), 'id', input.id);
      if (!row || row.state !== 'UNMATCHED') stop_('This payment has changed. Please look at the list again.', { refresh: true });
      row.studentId = student.id; row.studentName = student.name; row.rollNo = student.roll; row.matchedBy = who; row.state = 'READY';
      save_('LinkPayments', row); log_(who, 'STUDENT_CHOSEN', row.id, 'Admission ' + student.roll);
      return { ok: true };
    });
  }

  function officeClose_(input, who) {
    var why = plain_(input.why, 120);
    if (why.length < 4) stop_('Write why this is being removed.');
    return locked_(function() {
      if (input.ref) {
        var a = find_(rows_('LinkAttempts'), 'ref', input.ref);
        if (!a || ['OPEN', 'FAILED', 'DISPUTE'].indexOf(a.status) < 0) stop_('This request was not found.');
        // Easebuzz may have confirmed it while the office was looking.
        if (find_(rows_('LinkPayments'), 'attemptRef', a.ref)) stop_('Easebuzz has now confirmed this payment. It is under Make receipt.', { refresh: true });
        a.status = 'NOT_FOUND'; save_('LinkAttempts', a); log_(who, 'NO_PAYMENT_FOUND', a.ref, why);
        return { ok: true };
      }
      var row = find_(rows_('LinkPayments'), 'id', input.id);
      if (!row || row.state !== 'UNMATCHED') stop_('Only a payment without a student can be removed.');
      row.state = 'CLOSED'; row.doneBy = who; row.doneAt = now_(); row.reason = why; save_('LinkPayments', row); log_(who, sg_() ? 'NOT_GAYATRI' : 'NOT_KAKATIYA', row.id, why);
      return { ok: true };
    });
  }

  // One payment, one press, one official receipt. The payment number is always
  // easebuzz_<ID>, and recordPayment never makes two receipts for one number.
  function officeAcknowledge_(input, who, payload) {
    var payments = rows_('LinkPayments'), row = find_(payments, 'id', input.id);
    if (!row) stop_('This payment was not found.');
    if (row.state === 'DONE') return { receiptNo: row.receiptNo, already: true };
    if (row.state !== 'READY' && row.state !== 'RECEIPT_STARTED') stop_('This payment is not ready for a receipt.');
    if (money_(input.amount) !== money_(row.amount) || String(input.studentId) !== row.studentId) stop_('This payment has changed. Please look at the list again.', { refresh: true });
    if (row.verification !== 'EASEBUZZ' && row.verification !== 'OFFICE') stop_('This payment is not verified.');
    var student = student_(row.studentId);
    if (!student) stop_('This student is not in the school list now.');
    if (twins_(row, payments).length && input.bothReal !== true) stop_('The same amount came twice for this student. Check that both are real, then press again.', { askTwice: true });

    row = locked_(function() {
      var fresh = find_(rows_('LinkPayments'), 'id', input.id);
      if (['READY', 'RECEIPT_STARTED', 'DONE'].indexOf(fresh.state) < 0 || fresh.studentId !== student.id) stop_('This payment has changed. Please look at the list again.', { refresh: true });
      if (fresh.state === 'READY') { fresh.state = 'RECEIPT_STARTED'; save_('LinkPayments', fresh); log_(who, 'ACKNOWLEDGED', fresh.id, 'Rs ' + fresh.amount + ' | Admission ' + student.roll); }
      return fresh;
    });
    if (row.state === 'DONE') return { receiptNo: row.receiptNo, already: true };

    var key = 'easebuzz_' + row.id;
    var paidDay = /^\d{4}-\d\d-\d\d \d\d:\d\d/.test(row.paidAt) && row.paidAt.slice(0, 10) <= today_() ? row.paidAt.slice(0, 16) : Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
    var save = function(split) {
      return JSON.parse(handleWrite_('recordPayment', { schoolId: ACTIVE_SCHOOL_ID, schoolRole_: payload.schoolRole_, idempotencyKey: key, transaction: { id: key, receiptNo: '', studentId: student.id, studentName: student.name, studentRollNo: student.roll, studentClass: student.cls, date: paidDay, amount: Number(row.amount), paymentMode: 'Link Payment', referenceNo: row.easepayid, remarks: 'Easebuzz ID ' + row.easepayid + (utr_(row) ? ', UTR ' + utr_(row) : ''), collectedBy: who, isCancelled: false, allocations: split } }).getContent());
    };
    var back = function(message, extra) { locked_(function() { var r = find_(rows_('LinkPayments'), 'id', row.id); if (r.state === 'RECEIPT_STARTED') { r.state = 'READY'; save_('LinkPayments', r); log_(who, 'RECEIPT_NOT_MADE', r.id, message); } }); stop_(message, extra); };
    // The server itself decides which fees the money goes to: oldest first.
    var answer = save(OFFICIAL_SPLIT), expected = answer.success !== true && answer.data && answer.data.expectedAllocations;
    if (expected) back('Rs ' + row.amount + ' was paid, but only Rs ' + money_(expected.reduce(function(sum, a) { return sum + Number(a.allocatedAmount); }, 0)) + ' is left to pay for this student. Management must decide first.');
    // A stopped save may still finish by itself, so it is not called undone.
    if (answer.success !== true && answer.retryable) back('Another change is being saved. Please press again.');
    if (answer.success !== true) stop_(String(answer.error || 'The receipt was not made.') + ' Press the button again. It will never make a second receipt.', { refresh: true });
    var made = answer.data.transaction;
    return locked_(function() {
      var r = find_(rows_('LinkPayments'), 'id', row.id), first = r.state !== 'DONE';
      r.state = 'DONE'; r.receiptNo = made.receiptNo; r.studentClass = student.cls; r.doneBy = r.doneBy || who; r.doneAt = r.doneAt || now_();
      save_('LinkPayments', r); if (first) log_(who, 'RECEIPT_MADE', r.id, made.receiptNo);
      return { receiptNo: made.receiptNo, already: !first, transaction: made, installments: answer.data.installments || [], nextReceiptSequence: answer.data.nextReceiptSequence, previousRevision: answer.previousRevision, revision: answer.revision };
    });
  }

  // Management opens or closes online payment and saves the Easebuzz key. The
  // key and salt are never sent back to any page.
  function officeSettings_(input, who) {
    if (who !== 'Management') stop_('Only management can change this.');
    var store = PropertiesService.getScriptProperties(), did = [];
    if (input.key !== undefined || input.salt !== undefined) {
      if (sg_()) stop_('Both schools use one key. It is saved from the Kakatiya page.');
      if (prop_('LINKPAY_PROVED') === 'yes') stop_('The key is working, so it is locked. Only the owner can change it, from the Google account of this software.');
      var key = String(input.key || '').trim(), salt = String(input.salt || '').trim();
      if (!/^[A-Za-z0-9]{6,80}$/.test(key) || !/^[A-Za-z0-9]{6,80}$/.test(salt)) stop_('Copy the key and the salt exactly from Easebuzz.');
      store.setProperty('LINKPAY_KEY', key); store.setProperty('LINKPAY_SALT', salt); did.push('KEY_SAVED');
    }
    if (typeof input.on === 'boolean') { store.setProperty(own_('LINKPAY_ON'), input.on ? 'yes' : 'no'); did.push(input.on ? 'TURNED_ON' : 'TURNED_OFF'); }
    if (!did.length) stop_('Nothing to change.');
    locked_(function() { did.forEach(function(action) { log_(who, action, '', ''); }); });
    return { on: on_(), keys: hasKeys_() };
  }

  var PUBLIC = { findChildren: findChildren_, startPayment: startPayment_, raiseDispute: raiseDispute_, viewReceipt: viewReceipt_, linkPending: linkPending_, linkResults: linkResults_ };
  var OFFICE = { linkList: officeList_, linkStudent: officeStudent_, linkCheck: officeCheck_, linkReceived: officeReceived_, linkAssign: officeAssign_, linkClose: officeClose_, linkAcknowledge: officeAcknowledge_, linkSettings: officeSettings_ };
  var has = function(list, action) { return Object.prototype.hasOwnProperty.call(list, action); };
  return {
    isReply: isReply,
    // Easebuzz does not say which school. Our own payment code does.
    reply: function(e) { var f = e.parameter || {}; var code = [f.txnid, f.udf1, f.firstname].join(' ').toUpperCase().match(/\b(KTS|SGS)[2-9A-HJ-NP-Z]{6}(?![A-Z0-9])/); configureSchool({ schoolId: code && code[1] === 'SGS' ? 'SRI_GAYATRI' : 'KAKATIYA' }); return reply_(f); },
    isPublic: function(action) { return has(PUBLIC, action); },
    parent: function(action, payload) { return answer_(function() { return PUBLIC[action](payload); }); },
    isOffice: function(action) { return has(OFFICE, action); },
    office: function(action, payload, role) {
      var who = { STAFF: 'Accountant', PRINCIPAL: 'Principal', MANAGEMENT: 'Management', MANAGEMENT_EDIT: 'Management' }[role];
      if (!who) return failure_('Please sign in again.', { authRequired: true });
      return answer_(function() { return OFFICE[action](payload, who, payload); });
    }
  };
})();

function createJsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
