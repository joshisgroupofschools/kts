/**
 * Pre-written Google Apps Script code (Code.gs) for deployment into Google Sheets Web App.
 * Production-ready backend supporting multi-tab relational storage, script locking,
 * idempotency checks, payment verification, audit logging, and chunked migration.
 */
export const TARGET_GOOGLE_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1mdQ2KDmMlfKs1vnYeiG0R0ZmPNrnPJF4w3qaUetXyQQ/edit?gid=0#gid=0';
export const TARGET_SPREADSHEET_ID = '1mdQ2KDmMlfKs1vnYeiG0R0ZmPNrnPJF4w3qaUetXyQQ';
export const DEFAULT_SCRIPT_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbyfTRHWZeRICKBlwHt__49kbsdz6pw8nG16eBdboMClcT5U3NwoS8Gsb6Bgt2j2KAD5fw/exec';

export const GOOGLE_APPS_SCRIPT_CODE = `/**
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
  var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'getBootstrapData';
  var schoolId = configureSchool(e ? e.parameter : {});
  if (action === 'healthCheck') {
    return createJsonResponse({ success: true, message: 'Google Sheets Apps Script API is operational.', spreadsheetId: TARGET_SPREADSHEET_ID, schoolId: schoolId, revision: getRevision(), serverTime: new Date().toISOString() });
  }
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    return handleAction(action, e ? e.parameter : {});
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
  } catch (err) {
    return createJsonResponse({ success: false, error: 'Server busy. Could not acquire write lock. Please retry.', serverTime: new Date().toISOString() });
  }

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({ success: false, error: 'No POST body provided.', serverTime: new Date().toISOString() });
    }

    var payload = {};
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return createJsonResponse({ success: false, error: 'Invalid JSON payload.', serverTime: new Date().toISOString() });
    }

    var action = payload.action || 'getBootstrapData';
    configureSchool(payload);
    var response = handleAction(action, payload);
    if (action !== 'getBootstrapData' && action !== 'getChanges' && action !== 'healthCheck' && action !== 'verifyMigration') {
      bumpRevision();
    }
    return response;
  } catch (globalErr) {
    return createJsonResponse({ success: false, error: globalErr.toString(), serverTime: new Date().toISOString() });
  } finally {
    try { lock.releaseLock(); } catch(e){}
  }
}

function handleAction(action, payload) {
  configureSchool(payload);
  var ss = SpreadsheetApp.openById(TARGET_SPREADSHEET_ID);
  var financeActions = ['getGayatriFinanceData', 'addGayatriFinanceEntry', 'updateGayatriFinanceEntry', 'cancelGayatriFinanceEntry', 'saveGayatriForecast', 'payGayatriForecast', 'commitGayatriFinanceImport', 'flagGayatriBooksForVerification', 'repairGayatriOpeningForecasts', 'storeGayatriStudentReceiptReferences', 'applyGayatri15DecUpdate', 'repairGayatri15DecOnlineHandoverLinks'];
  if (financeActions.indexOf(String(action || '')) >= 0) {
    if (ACTIVE_SCHOOL_ID !== 'SRI_GAYATRI') return createJsonResponse({ success: false, error: 'Sri Gayatri finance actions require the Sri Gayatri workspace.', serverTime: new Date().toISOString() });
    return handleGayatriFinanceAction(ss, action, payload || {});
  }
  ensureTabsExist(ss);

  switch (action) {
    case 'healthCheck':
      return createJsonResponse({ success: true, message: 'OK', serverTime: new Date().toISOString() });

    case 'getBootstrapData':
      return getBootstrapData(ss);

    case 'getChanges':
      var currentRevision = getRevision();
      if (String(payload.since || '') === String(currentRevision)) {
        return createJsonResponse({ success: true, data: { unchanged: true, revision: currentRevision }, revision: currentRevision, serverTime: new Date().toISOString() });
      }
      return getBootstrapData(ss);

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

    case 'repairAllPaymentAllocations':
      return repairAllPaymentAllocationsHandler(ss, payload);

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

    case 'reopenDay':
      return reopenDayHandler(ss, payload);

    case 'importChunk':
      return importChunkHandler(ss, payload);

    case 'verifyMigration':
      return verifyMigrationHandler(ss);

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
  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var idToRowIndex = {};

  for (var r = 1; r < data.length; r++) {
    var idVal = String(parseRowValue(data[r][idColumnIndex - 1])).trim();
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
  if (/(transport|bus|van)/.test(value)) return 'Transport';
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
    var schoolOrder = { 7: 20, 8: 40, 9: 60, 10: 80, 11: 100, 12: 120, 1: 140 };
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

function clearSheetDataRows(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).clearContent();
  }
}

function deleteRowsByStudentIds(sheet, studentIds) {
  if (!sheet || !studentIds || studentIds.length === 0) return;
  var studentIdSet = {};
  studentIds.forEach(function(id) {
    if (id) studentIdSet[String(id)] = true;
  });
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return;
  var headers = data[0];
  var studentIdCol = headers.indexOf('studentId');
  if (studentIdCol < 0) return;
  for (var r = data.length - 1; r >= 1; r--) {
    var rowStudentId = String(parseRowValue(data[r][studentIdCol]) || '').trim();
    if (studentIdSet[rowStudentId]) {
      sheet.deleteRow(r + 1);
    }
  }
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
      escapeFormula(entry.operator || 'SYSTEM'),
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
function getBootstrapData(ss) {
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
      cashAccountingVersion: 5,
      nextReceiptSequence: nextReceiptSequence,
      syncedAt: new Date().toISOString(),
      revision: getRevision()
    },
    message: 'Bootstrap data loaded from Google Sheets successfully.',
    revision: getRevision(),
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
        var repairResult = repairSavedPaymentAfterRetry(ss, existingTransaction, txn);
        if (!repairResult.success) return createJsonResponse({ success: false, error: repairResult.error, serverTime: new Date().toISOString() });
        return createJsonResponse({
          success: true,
          data: { transaction: existingTransaction, duplicateDetected: true },
          message: 'Payment already recorded; its allocations and balances were checked.',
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
  if (!allocationsMatchOfficialFifo(allocations, officialAllocations)) {
    return createJsonResponse({
      success: false,
      error: 'Payment allocation order is stale/wrong. Refresh the page and collect again. Fees must be allocated in official 21-head order before Old Fees.',
      data: { expectedAllocations: officialAllocations },
      serverTime: new Date().toISOString()
    });
  }

  var seenInstIds = {};
  var sumAllocated = 0;
  var updatedInstallmentRows = [];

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

    // Apply update to installment object
    var newPaid = Number(inst.paidAmount || 0) + alcAmt;
    var newBalance = Math.max(0, Number(inst.amount || 0) - newPaid);
    var newStatus = newBalance <= 0.01 ? 'paid' : (newPaid > 0 ? 'partial' : 'unpaid');

    inst.paidAmount = newPaid;
    inst.balanceAmount = newBalance;
    inst.status = newStatus;

    updatedInstallmentRows.push(inst);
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
    var receiptMatch = existingReceipt.match(/(\\d+)$/);
    if (receiptMatch) nextSeq = Math.max(nextSeq, Number(receiptMatch[1]) + 1);
  }

  var paymentDateText = String(txn.date || '');
  var paymentYearMatch = paymentDateText.match(/^(\\d{4})-/);
  var receiptYear = paymentYearMatch ? paymentYearMatch[1] : Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy');
  var prefix = (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI' ? 'SGS-' : 'KSB-') + receiptYear + '-';
  var receiptNo = prefix + String(nextSeq).padStart(5, '0');

  txn.receiptNo = receiptNo;
  txn.status = 'COMMITTED';
  txn.idempotencyKey = idempotencyKey || txn.id;
  txn.isCancelled = false;

  // Update counter tab
  upsertRows(counterSheet, 1, [{
    id: 'main_counter',
    nextReceiptSequence: nextSeq + 1,
    lastReceiptNo: receiptNo,
    updatedAt: new Date().toISOString()
  }]);

  // Update Settings tab receipt sequence if profile exists
  var settingsSheet = ss.getSheetByName(TAB_NAMES.SETTINGS);
  var settingsRows = getSheetDataAsJson(settingsSheet);
  if (settingsRows.length > 0 && settingsRows[0].schoolProfileJson) {
    try {
      var prof = JSON.parse(settingsRows[0].schoolProfileJson);
      prof.nextReceiptSequence = nextSeq + 1;
      settingsRows[0].schoolProfileJson = JSON.stringify(prof);
      upsertRows(settingsSheet, 1, [settingsRows[0]]);
    } catch(e){}
  }

  // 4. Save Transaction & Allocations
  upsertRows(txnsSheet, 1, [txn]);
  if (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI') {
    var onlineAmount = Number(txn.onlineAmount || 0);
    if (!onlineAmount && ['online','upi','bank','bank transfer'].indexOf(String(txn.paymentMode || '').toLowerCase()) >= 0) onlineAmount = Number(txn.amount || 0);
    if (onlineAmount > 0) gayatriSyncOnlineHandover(ss, { sourceKey: 'AUTO-ONLINE:FEE:' + String(txn.id), sourceRef: String(txn.receiptNo || txn.id), date: String(txn.date || '').slice(0,10), amount: onlineAmount, category: 'School fee online receipt', cancelled: false });
  }

  var allocSheet = ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS);
  var allocRowsToSave = [];
  for (var j = 0; j < allocations.length; j++) {
    var aObj = allocations[j];
    allocRowsToSave.push({
      id: 'alc_' + txn.id + '_' + aObj.installmentId,
      transactionId: txn.id,
      installmentId: aObj.installmentId,
      studentId: txn.studentId,
      headName: aObj.headName || '',
      allocatedAmount: aObj.allocatedAmount,
      createdAt: txn.date || new Date().toISOString()
    });
  }
  upsertRows(allocSheet, 1, allocRowsToSave);

  // 5. Save Updated Installments
  upsertRows(instSheet, 1, updatedInstallmentRows);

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
    data: { transaction: txn, nextReceiptSequence: nextSeq + 1 },
    message: 'Payment recorded successfully with Receipt No. ' + receiptNo,
    serverTime: new Date().toISOString()
  });
}

function repairSavedPaymentAfterRetry(ss, savedTransaction, retryTransaction) {
  if (String(savedTransaction.studentId) !== String(retryTransaction.studentId) || Math.abs(Number(savedTransaction.amount || 0) - Number(retryTransaction.amount || 0)) > 0.01) {
    return { success: false, error: 'This payment number is already attached to a different payment. Refresh the page and contact an administrator.' };
  }
  var transactionId = String(savedTransaction.id || '');
  var instSheet = ss.getSheetByName(TAB_NAMES.INSTALLMENTS);
  var allocSheet = ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS);
  var installments = getSheetDataAsJson(instSheet);
  var installmentMap = {};
  installments.forEach(function(inst) { installmentMap[String(inst.id)] = inst; });
  var savedAllocationRows = getSheetDataAsJson(allocSheet).filter(function(row) { return String(row.transactionId) === transactionId; });
  var allocations = Array.isArray(retryTransaction.allocations) && retryTransaction.allocations.length
    ? retryTransaction.allocations
    : savedAllocationRows.map(function(row) { return { installmentId: row.installmentId, headName: row.headName, allocatedAmount: row.allocatedAmount }; });
  var seen = {};
  var total = 0;
  for (var i = 0; i < allocations.length; i++) {
    var allocation = allocations[i];
    var instId = String(allocation.installmentId || '');
    var inst = installmentMap[instId];
    var amount = Number(allocation.allocatedAmount || 0);
    if (!inst || String(inst.studentId) !== String(savedTransaction.studentId) || !amount || !isFinite(amount) || amount < 0 || seen[instId]) {
      return { success: false, error: 'The saved payment needs an administrator to review its fee allocations before it can be retried.' };
    }
    seen[instId] = true;
    total += amount;
  }
  if (!allocations.length || Math.abs(total - Number(savedTransaction.amount || 0)) > 0.01) {
    return { success: false, error: 'The saved payment is incomplete and its allocation details are unavailable. Please contact an administrator before retrying.' };
  }

  var rowsToSave = allocations.map(function(allocation) {
    var inst = installmentMap[String(allocation.installmentId)];
    return {
      id: 'alc_' + transactionId + '_' + allocation.installmentId,
      transactionId: transactionId,
      installmentId: allocation.installmentId,
      studentId: savedTransaction.studentId,
      headName: allocation.headName || inst.headName || '',
      allocatedAmount: Number(allocation.allocatedAmount),
      createdAt: savedTransaction.date || new Date().toISOString()
    };
  });
  upsertRows(allocSheet, 1, rowsToSave);

  var activeTransactions = {};
  getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.TRANSACTIONS)).forEach(function(transaction) {
    if (transaction.isCancelled !== true && String(transaction.isCancelled).toLowerCase() !== 'true') activeTransactions[String(transaction.id)] = true;
  });
  var targetInstallmentIds = {};
  allocations.forEach(function(allocation) { targetInstallmentIds[String(allocation.installmentId)] = true; });
  var paidByInstallment = {};
  getSheetDataAsJson(allocSheet).forEach(function(row) {
    var instId = String(row.installmentId || '');
    if (targetInstallmentIds[instId] && activeTransactions[String(row.transactionId)]) {
      paidByInstallment[instId] = (paidByInstallment[instId] || 0) + Number(row.allocatedAmount || 0);
    }
  });
  var updated = [];
  Object.keys(targetInstallmentIds).forEach(function(instId) {
    var inst = installmentMap[instId];
    var paid = Math.min(Number(inst.amount || 0), Number(paidByInstallment[instId] || 0));
    inst.paidAmount = paid;
    inst.balanceAmount = Math.max(0, Number(inst.amount || 0) - paid);
    inst.status = inst.balanceAmount <= 0.01 ? 'paid' : (paid > 0 ? 'partial' : 'unpaid');
    updated.push(inst);
  });
  upsertRows(instSheet, 1, updated);
  return { success: true };
}

function repairAllPaymentAllocationsHandler(ss, payload) {
  var confirm = payload && payload.confirm === 'REBUILD_ALLOCATIONS_OFFICIAL_FIFO';
  if (!confirm) {
    return createJsonResponse({
      success: false,
      error: 'Repair confirmation missing. This action rebuilds PaymentAllocations and installment balances from saved receipts.',
      serverTime: new Date().toISOString()
    });
  }

  var instSheet = ss.getSheetByName(TAB_NAMES.INSTALLMENTS);
  var allocSheet = ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS);
  var txnsSheet = ss.getSheetByName(TAB_NAMES.TRANSACTIONS);

  var installments = getSheetDataAsJson(instSheet);
  var transactions = getSheetDataAsJson(txnsSheet);

  for (var i = 0; i < installments.length; i++) {
    var inst = installments[i];
    var amount = Number(inst.amount || 0);
    inst.paidAmount = 0;
    inst.balanceAmount = amount;
    inst.status = amount <= 0 ? 'paid' : 'unpaid';
  }

  transactions.sort(function(a, b) {
    var dateDiff = String(a.date || '').localeCompare(String(b.date || ''));
    if (dateDiff) return dateDiff;
    var aReceipt = String(a.receiptNo || '').match(/(\\d+)$/);
    var bReceipt = String(b.receiptNo || '').match(/(\\d+)$/);
    return Number(aReceipt ? aReceipt[1] : 0) - Number(bReceipt ? bReceipt[1] : 0);
  });

  var installmentMap = {};
  for (var m = 0; m < installments.length; m++) {
    installmentMap[installments[m].id] = installments[m];
  }

  var newAllocationRows = [];
  var totalReceiptAmount = 0;
  var totalAllocatedAmount = 0;
  var unmappedReceipts = [];

  for (var t = 0; t < transactions.length; t++) {
    var txn = transactions[t];
    if (txn.isCancelled === true || String(txn.isCancelled).toLowerCase() === 'true') continue;
    var txnAmount = Number(txn.amount || 0);
    if (txnAmount <= 0) continue;
    totalReceiptAmount += txnAmount;

    var officialAllocations = calculateOfficialFifoAllocationsForStudent(installments, txn.studentId, txnAmount);
    var allocatedForTxn = 0;

    for (var a = 0; a < officialAllocations.length; a++) {
      var alloc = officialAllocations[a];
      var targetInst = installmentMap[alloc.installmentId];
      if (!targetInst) continue;

      var allocAmount = Number(alloc.allocatedAmount || 0);
      if (allocAmount <= 0) continue;
      targetInst.paidAmount = Number(targetInst.paidAmount || 0) + allocAmount;
      targetInst.balanceAmount = Math.max(0, Number(targetInst.amount || 0) - Number(targetInst.paidAmount || 0));
      targetInst.status = targetInst.balanceAmount <= 0.01 ? 'paid' : (targetInst.paidAmount > 0 ? 'partial' : 'unpaid');

      allocatedForTxn += allocAmount;
      totalAllocatedAmount += allocAmount;
      newAllocationRows.push({
        id: 'alc_' + txn.id + '_' + alloc.installmentId,
        transactionId: txn.id,
        installmentId: alloc.installmentId,
        studentId: txn.studentId,
        headName: targetInst.headName || alloc.headName || '',
        allocatedAmount: allocAmount,
        createdAt: txn.date || new Date().toISOString()
      });
    }

    var unmapped = Math.max(0, txnAmount - allocatedForTxn);
    if (unmapped > 0.01) {
      unmappedReceipts.push({
        receiptNo: txn.receiptNo,
        studentId: txn.studentId,
        amount: txnAmount,
        unmappedAmount: unmapped
      });
    }
  }

  upsertRows(instSheet, 1, installments);

  clearSheetDataRows(allocSheet);
  if (newAllocationRows.length > 0) {
    var headers = allocSheet.getRange(1, 1, 1, allocSheet.getLastColumn()).getValues()[0];
    var values = [];
    for (var r = 0; r < newAllocationRows.length; r++) {
      var row = [];
      for (var h = 0; h < headers.length; h++) {
        row.push(escapeFormula(newAllocationRows[r][headers[h]]));
      }
      values.push(row);
    }
    allocSheet.getRange(2, 1, values.length, headers.length).setValues(values);
  }

  logAudit(ss, {
    eventId: 'evt_repair_fifo_' + Date.now(),
    action: 'REPAIR_ALLOCATIONS_OFFICIAL_FIFO',
    entityType: 'PAYMENT_ALLOCATIONS',
    entityId: 'ALL',
    afterSummary: 'Rebuilt ' + newAllocationRows.length + ' allocation rows from ' + transactions.length + ' receipts. Unmapped receipts: ' + unmappedReceipts.length,
    success: true
  });

  return createJsonResponse({
    success: true,
    data: {
      allocationRows: newAllocationRows.length,
      installmentRows: installments.length,
      receiptAmount: totalReceiptAmount,
      allocatedAmount: totalAllocatedAmount,
      unmappedReceipts: unmappedReceipts
    },
    message: 'All payment allocations rebuilt using official 21-head FIFO order.',
    serverTime: new Date().toISOString()
  });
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

  // Restore installment balances
  var allocSheet = ss.getSheetByName(TAB_NAMES.PAYMENT_ALLOCATIONS);
  var allAllocations = getSheetDataAsJson(allocSheet);
  var txnAllocations = [];
  for (var a = 0; a < allAllocations.length; a++) {
    if (allAllocations[a].transactionId === transactionId) {
      txnAllocations.push(allAllocations[a]);
    }
  }

  var instSheet = ss.getSheetByName(TAB_NAMES.INSTALLMENTS);
  var allInstallments = getSheetDataAsJson(instSheet);
  var instMap = {};
  for (var k = 0; k < allInstallments.length; k++) {
    instMap[allInstallments[k].id] = allInstallments[k];
  }

  // Recalculate affected installments from all surviving allocations. This is
  // safe to repeat if the receipt was marked cancelled but a previous balance
  // write failed midway.
  var activeTxnIds = {};
  txns.forEach(function(txn) {
    var isCancelled = txn.id === transactionId || txn.isCancelled === true || String(txn.isCancelled).toLowerCase() === 'true';
    if (!isCancelled) activeTxnIds[String(txn.id)] = true;
  });
  var affectedInstallmentIds = {};
  txnAllocations.forEach(function(allocation) { affectedInstallmentIds[String(allocation.installmentId)] = true; });
  var activePaidByInstallment = {};
  allAllocations.forEach(function(allocation) {
    if (activeTxnIds[String(allocation.transactionId)]) {
      var installmentId = String(allocation.installmentId);
      activePaidByInstallment[installmentId] = (activePaidByInstallment[installmentId] || 0) + Number(allocation.allocatedAmount || 0);
    }
  });
  var updatedInsts = [];
  Object.keys(affectedInstallmentIds).forEach(function(installmentId) {
    var inst = instMap[installmentId];
    if (!inst) return;
    var newPaid = Math.min(Math.max(0, Number(inst.amount || 0)), Math.max(0, activePaidByInstallment[installmentId] || 0));
    var newBal = Math.max(0, Number(inst.amount || 0) - newPaid);
    inst.paidAmount = newPaid;
    inst.balanceAmount = newBal;
    inst.status = newBal <= 0.01 ? 'paid' : (newPaid > 0 ? 'partial' : 'unpaid');
    updatedInsts.push(inst);
  });

  if (!alreadyCancelled) {
    targetTxn.isCancelled = true;
    targetTxn.cancellationReason = reason;
    targetTxn.cancelledAt = new Date().toISOString();
    targetTxn.status = 'CANCELLED';
    upsertRows(txnsSheet, 1, [targetTxn]);
    if (ACTIVE_SCHOOL_ID === 'SRI_GAYATRI') gayatriSyncOnlineHandover(ss, { sourceKey: 'AUTO-ONLINE:FEE:' + String(targetTxn.id), sourceRef: String(targetTxn.receiptNo || targetTxn.id), date: String(targetTxn.date || '').slice(0,10), amount: 0, category: 'School fee online receipt', cancelled: true });
  }
  if (updatedInsts.length > 0) upsertRows(instSheet, 1, updatedInsts);

  if (!alreadyCancelled) {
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
  }

  return createJsonResponse({
    success: true,
    data: { transaction: targetTxn },
    message: alreadyCancelled ? 'Receipt was already cancelled; installment balances were checked and repaired.' : 'Receipt ' + targetTxn.receiptNo + ' cancelled and installment balances restored.',
    serverTime: new Date().toISOString()
  });
}

function updateStudentHandler(ss, payload) {
  var student = payload.student;
  if (!student || !student.id) {
    return createJsonResponse({ success: false, error: 'Student data and student.id required.', serverTime: new Date().toISOString() });
  }
  student.updatedAt = new Date().toISOString();
  upsertRows(ss.getSheetByName(TAB_NAMES.STUDENTS), 1, [student]);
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

function updateTransactionSlipHandler(ss, payload) {
  var transactionId = payload.transactionId;
  var slipGiven = payload.slipGiven;
  var hasPermissionDate = Object.prototype.hasOwnProperty.call(payload, 'permissionDate');
  var permissionDate = String(payload.permissionDate || '').trim();
  if (hasPermissionDate && permissionDate) {
    var parsedPermissionDate = new Date(permissionDate + 'T00:00:00Z');
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(permissionDate) || isNaN(parsedPermissionDate.getTime()) || parsedPermissionDate.toISOString().slice(0, 10) !== permissionDate) {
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
    var headers = ['id', 'voucherNo', 'date', 'amount', 'paidTo', 'expenseHead', 'remarks', 'createdAt', 'updatedAt', 'isDeleted', 'deletedAt', 'isCancelled', 'cancelledAt', 'entryType'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.setFrozenRows(1);
  } else if (!sheet.getLastColumn()) {
    var emptyHeaders = ['id', 'voucherNo', 'date', 'amount', 'paidTo', 'expenseHead', 'remarks', 'createdAt', 'updatedAt', 'isDeleted', 'deletedAt', 'isCancelled', 'cancelledAt', 'entryType'];
    sheet.appendRow(emptyHeaders);
    sheet.getRange(1, 1, 1, emptyHeaders.length).setFontWeight('bold').setBackground('#f1f5f9');
    sheet.setFrozenRows(1);
  } else {
    ensureCashSheetColumns(sheet, ['isDeleted', 'deletedAt', 'isCancelled', 'cancelledAt', 'entryType']);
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
  return /^\\d{4}-\\d{2}-\\d{2}$/.test(String(value || ''));
}

function validateCashExpense(ss, expense) {
  var heads = getCashExpenseHeadNames(ss);
  var entryType = String(expense && expense.entryType || 'EXPENSE').toUpperCase();
  return expense && isValidCashDate(expense.date) && String(expense.date) >= '2026-11-14' && Number(expense.amount) > 0 &&
    isFinite(Number(expense.amount)) && String(expense.paidTo || '').trim() &&
    ['EXPENSE', 'GAIN'].indexOf(entryType) >= 0 && heads.indexOf(String(expense.expenseHead || '')) >= 0 && String(expense.remarks || '').trim();
}

function addCashExpenseHandler(ss, payload) {
  var expense = payload.expense || {};
  if (!validateCashExpense(ss, expense)) {
    return createJsonResponse({ success: false, error: 'Date, positive amount, Paid To, Expense Head, and Remarks are required.', serverTime: new Date().toISOString() });
  }
  var sheet = ensureCashExpenseSheet(ss);
  var existing = getSheetDataAsJson(sheet);
  var duplicate = existing.filter(function(row) { return String(row.id) === String(expense.id || ''); })[0];
  if (duplicate) return createJsonResponse({ success: true, data: { expense: duplicate, duplicateDetected: true }, message: 'Expense was already saved.', serverTime: new Date().toISOString() });
  var entryType = String(expense.entryType || 'EXPENSE').toUpperCase();
  var entryPrefix = entryType === 'GAIN' ? 'GAIN-' : 'EXP-';
  var maxVoucherNumber = existing.reduce(function(maximum, row) {
    var match = String(row.voucherNo || '').match(new RegExp('^' + entryPrefix + '(\\\\d+)$', 'i'));
    return match ? Math.max(maximum, Number(match[1])) : maximum;
  }, 0);
  var now = new Date().toISOString();
  expense.id = expense.id || Utilities.getUuid();
  expense.voucherNo = entryPrefix + String(maxVoucherNumber + 1).padStart(3, '0');
  expense.amount = Number(expense.amount);
  expense.entryType = entryType;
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
  var head = String(payload.head || '').trim().replace(/\\s+/g, ' ');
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

function getCashHandoverAvailability(ss, proposed) {
  var channel = proposed.channel || 'Cash';
  var start = '2026-11-14';
  var end = proposed.date;
  var transactions = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.TRANSACTIONS));
  var expenses = channel === 'Cash' ? getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.CASH_EXPENSES)) : [];
  var handovers = getSheetDataAsJson(ensureCashHandoverSheet(ss));
  transactions.forEach(function(row) { var date = String(row.date || '').slice(0, 10); if (date > end) end = date; });
  expenses.forEach(function(row) { if (String(row.date || '') > end) end = String(row.date); });
  handovers.forEach(function(row) { if (String(row.date || '') > end) end = String(row.date); });
  var opening = channel === 'Cash' ? 3155 : 0;
  var availableAtHandoverDate = 0;
  var allowed = true;
  var cursor = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1, Number(start.slice(8, 10))));
  var last = new Date(Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1, Number(end.slice(8, 10))));
  while (cursor <= last) {
    var date = cursor.toISOString().slice(0, 10);
    var received = transactions.reduce(function(sum, row) {
      var rowDate = String(row.date || '').slice(0, 10);
      var rowChannel = String(row.paymentMode || '') === 'Cash' ? 'Cash' : 'Online';
      var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true';
      return sum + (!cancelled && rowChannel === channel && rowDate === date ? Number(row.amount || 0) : 0);
    }, 0);
    var miscGains = channel === 'Cash' ? expenses.reduce(function(sum, row) {
      var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true' || row.isDeleted === true || String(row.isDeleted).toLowerCase() === 'true';
      return sum + (!cancelled && String(row.entryType || 'EXPENSE').toUpperCase() === 'GAIN' && String(row.date || '') === date ? Number(row.amount || 0) : 0);
    }, 0) : 0;
    var spent = expenses.reduce(function(sum, row) {
      var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true' || row.isDeleted === true || String(row.isDeleted).toLowerCase() === 'true';
      return sum + (!cancelled && String(row.entryType || 'EXPENSE').toUpperCase() !== 'GAIN' && String(row.date || '') === date ? Number(row.amount || 0) : 0);
    }, 0);
    var available = opening + received + miscGains - spent;
    if (date === proposed.date) {
      var alreadyHandedThatDay = handovers.reduce(function(sum, row) {
        var rowChannel = row.channel === 'Online' ? 'Online' : 'Cash';
        var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true';
        return sum + (!cancelled && rowChannel === channel && String(row.date || '') === date ? Number(row.amount || 0) : 0);
      }, 0);
      availableAtHandoverDate = available - alreadyHandedThatDay;
    }
    var handed = handovers.reduce(function(sum, row) {
      var rowChannel = row.channel === 'Online' ? 'Online' : 'Cash';
      var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true';
      return sum + (!cancelled && rowChannel === channel && String(row.date || '') === date ? Number(row.amount || 0) : 0);
    }, 0);
    if (date === proposed.date) handed += Number(proposed.amount || 0);
    var closing = available - handed;
    if (date >= proposed.date && closing < -0.005) allowed = false;
    opening = closing;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return { allowed: allowed, available: Math.max(0, availableAtHandoverDate) };
}

function getCashHandoverAgainstAvailability(ss, proposed) {
  var channel = proposed.channel || 'Cash';
  var date = String(proposed.againstDate || proposed.date || '');
  var start = '2026-11-14';
  var transactions = getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.TRANSACTIONS));
  var expenses = channel === 'Cash' ? getSheetDataAsJson(ss.getSheetByName(TAB_NAMES.CASH_EXPENSES)) : [];
  var handovers = getSheetDataAsJson(ensureCashHandoverSheet(ss));
  var received = transactions.reduce(function(sum, row) {
    var rowDate = String(row.date || '').slice(0, 10);
    var rowChannel = String(row.paymentMode || '') === 'Cash' ? 'Cash' : 'Online';
    var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true';
    return sum + (!cancelled && rowChannel === channel && rowDate >= start && rowDate <= date ? Number(row.amount || 0) : 0);
  }, 0);
  var miscGains = channel === 'Cash' ? expenses.reduce(function(sum, row) {
    var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true' || row.isDeleted === true || String(row.isDeleted).toLowerCase() === 'true';
    var rowDate = String(row.date || '');
    return sum + (!cancelled && String(row.entryType || 'EXPENSE').toUpperCase() === 'GAIN' && rowDate >= start && rowDate <= date ? Number(row.amount || 0) : 0);
  }, 0) : 0;
  var spent = expenses.reduce(function(sum, row) {
    var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true' || row.isDeleted === true || String(row.isDeleted).toLowerCase() === 'true';
    var rowDate = String(row.date || '');
    return sum + (!cancelled && String(row.entryType || 'EXPENSE').toUpperCase() !== 'GAIN' && rowDate >= start && rowDate <= date ? Number(row.amount || 0) : 0);
  }, 0);
  var physicallyHandedByDate = handovers.reduce(function(sum, row) {
    var rowChannel = row.channel === 'Online' ? 'Online' : 'Cash';
    var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true';
    var rowDate = String(row.date || '');
    return sum + (!cancelled && rowChannel === channel && rowDate >= start && rowDate <= date ? Number(row.amount || 0) : 0);
  }, 0);
  var reservedByLaterHandovers = handovers.reduce(function(sum, row) {
    var rowChannel = row.channel === 'Online' ? 'Online' : 'Cash';
    var cancelled = row.isCancelled === true || String(row.isCancelled).toLowerCase() === 'true';
    var rowDate = String(row.date || '');
    var againstDate = String(row.againstDate || row.date || '');
    return sum + (!cancelled && rowChannel === channel && againstDate === date && rowDate > date ? Number(row.amount || 0) : 0);
  }, 0);
  var openingBalance = channel === 'Cash' ? 3155 : 0;
  return Math.max(0, openingBalance + received + miscGains - spent - physicallyHandedByDate - reservedByLaterHandovers);
}

function addCashHandoverHandler(ss, payload) {
  var handover = payload.handover || {};
  if (!validateCashHandover(handover)) return createJsonResponse({ success: false, error: 'Handover date, positive amount, and a valid recipient are required.', serverTime: new Date().toISOString() });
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
  var maxVoucher = existing.reduce(function(maximum, row) { var match = String(row.voucherNo || '').match(/^HND-(\\d+)$/i); return match ? Math.max(maximum, Number(match[1])) : maximum; }, existing.length);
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
      var name = String(typeof item === 'string' ? item : (item && item.head) || '').trim().replace(/\\s+/g, ' ');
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
  ensureGayatriFinanceSheets(ss);
    var sheet=ss.getSheetByName('SG_FinanceEntries'), rows=getSheetDataAsJson(sheet), key=String(source.sourceKey);
  var current=gayatriFindBySourceKey(rows,key), now=new Date().toISOString();
  if ((!Number(source.amount)||Number(source.amount)<=0) && !current) return;
  var entry=Object.assign({},current||{}, {id:current?current.id:'SG-AUTO-'+Utilities.getUuid(),date:String(source.date||'').slice(0,10),entryType:'SCHOOL_HANDOVER',category:'Automatic online collection handover',amount:Math.max(0,Number(source.amount)||0),channel:'Online',paidTo:'Mr. Rajesh',investor:'Rajesh',holder:'Rajesh',remarks:'Automatically handed to Mr. Rajesh; linked to '+String(source.sourceRef||source.sourceKey)+'.',sourceRef:String(source.sourceRef||''),sourceKey:key,isCancelled:!!source.cancelled,updatedAt:now});
  if(current){entry.createdAt=current.createdAt||now; if(source.cancelled)entry.cancelledAt=now;} else {entry.createdAt=now;}
  upsertRows(sheet,1,[entry]);
}

function gayatriGetFinanceData(ss) {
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
      entries: gayatriGetSheetData(ss, 'SG_FinanceEntries'),
      forecasts: gayatriGetSheetData(ss, 'SG_Forecasts'),
      auditHistory: gayatriGetSheetData(ss, 'SG_FinanceAudit'),
      importBatches: gayatriGetSheetData(ss, 'SG_FinanceImportBatches'),
      hasOpeningData: !!ss.getSheetByName('SG_FeeOpening') && ss.getSheetByName('SG_FeeOpening').getLastRow() > 1,
      serverTime: new Date().toISOString()
    },
    serverTime: new Date().toISOString()
  });
}

function gayatriApply15DecUpdate(ss, payload) {
  var importId = 'SG-UPDATE-2026-12-15-v1';
  if (String(payload.importId || '') !== importId || payload.reviewConfirmed !== true) return createJsonResponse({ success: false, error: 'Approved import confirmation is required.', serverTime: new Date().toISOString() });
  var batchesSheet = ss.getSheetByName('SG_FinanceImportBatches');
  var batches = getSheetDataAsJson(batchesSheet);
  var priorBatch = gayatriFindById(batches, importId);
  if (priorBatch) return createJsonResponse({ success: true, data: { alreadyApplied: true, importId: importId }, message: 'The 15-Dec update was already applied; no records were added.', serverTime: new Date().toISOString() });
  var schema = ensureGayatriFinanceSheets(ss);
  var settingsSheet = ss.getSheetByName('SG_FinanceSettings');
  var settings = getSheetDataAsJson(settingsSheet);
  var opening = gayatriGetSheetData(ss, 'SG_FeeOpening');
  var existingEntries = gayatriGetSheetData(ss, 'SG_FinanceEntries');
  var books = gayatriGetSheetData(ss, 'SG_BooksDressHistory');
  var forecasts = gayatriGetSheetData(ss, 'SG_Forecasts');
  var transactions = gayatriGetSheetData(ss, TAB_NAMES.TRANSACTIONS);
  if (!settings.length || String(settings[0].openingAsOf).slice(0,10) !== '2026-12-08' || opening.length !== 58) return createJsonResponse({ success: false, error: 'Safety check stopped: the approved 08-Dec opening snapshot differs from the expected 58 students.', serverTime: new Date().toISOString() });
  var openingTotal = opening.reduce(function(sum,row){return sum + Number(row.totalPaid || 0);},0);
  var activeCommitment = opening.filter(function(row){return row.isActive === true || String(row.isActive).toLowerCase() === 'true';}).reduce(function(sum,row){return sum + Number(row.committedFees || 0);},0);
  var schoolExpenseTotal = existingEntries.filter(function(row){return !row.isCancelled && ['SCHOOL_EXPENSE','REFUND'].indexOf(String(row.entryType)) >= 0;}).reduce(function(sum,row){return sum + Number(row.amount || 0);},0);
  var investorBaselineIds = {'SG-OPEN-INVESTMENT-JAGADISH':true,'SG-OPEN-INVESTMENT-RAJESH':true,'SG-OPEN-INVESTMENT-JAIPAL':true};
  var investorBaseline = existingEntries.filter(function(row){return !!investorBaselineIds[String(row.id||'').toUpperCase()];}).reduce(function(sum,row){return sum + Number(row.amount || 0);},0);
  var pendingForecastTotal = forecasts.filter(function(row){return String(row.status) === 'PENDING';}).reduce(function(sum,row){return sum + Number(row.amount || 0);},0);
  if (openingTotal !== 861395 || activeCommitment !== 1340740 || schoolExpenseTotal !== 197610 || investorBaseline !== 5071510 || pendingForecastTotal !== 3322381 || transactions.length < 58) return createJsonResponse({ success: false, error: 'Safety check stopped: one or more approved 08-Dec totals changed. No import was applied.', serverTime: new Date().toISOString() });
  if (!books.some(function(row){return String(row.receiptReference) === '94' && Number(row.onlinePaid) === 580 && (row.needsVerification === true || String(row.needsVerification).toLowerCase() === 'true');})) return createJsonResponse({ success: false, error: 'Safety check stopped: expected undated ₹580 books record is missing or changed.', serverTime: new Date().toISOString() });
  var sources = ['SG-15DEC-FEE-168','SG-15DEC-FEE-169','SG-15DEC-FEE-170','SG-15DEC-FEE-171','SG-15DEC-FEE-172','SG-15DEC-FEE-173','SG-15DEC-FEE-174','SG-15DEC-FEE-175','SG-15DEC-FEE-176','SG-15DEC-FEE-177'];
  if (sources.some(function(id){return gayatriFindById(transactions,id);})) return createJsonResponse({ success: false, error: 'Safety check stopped: one or more 15-Dec fee transaction IDs already exist without a matching import batch.', serverTime: new Date().toISOString() });
  var byId = {}; opening.forEach(function(row){byId[String(row.id)] = row;});
  var feeData = [
    ['168','2026-12-08','22',5000,'Cash','BANOTH MARUTHI NANDAN'],['169','2026-12-09','39',6000,'Online','M.JESHWIN'],
    ['170','2026-12-09','19',4000,'Cash','SRIMANI'],['171','2026-12-09','6',4000,'Cash','SRIHARSHA'],
    ['172','2026-12-09','15',5000,'Online','G.RISHITHA'],['173','2026-12-09','16',5000,'Online','G.KOUSHIK'],
    ['174','2026-12-10','47',4000,'Online','MOHAMMAD ADBUL AARYAN'],['175','2026-12-10','46',4000,'Online','MOHAMMAD ADBUL AARHAN'],
    ['176','2026-12-10','5',4000,'Cash','VIRINCHIT MANIKANTA NAVULURI'],['177','2026-12-10','7',5000,'Online','AYANK D.CHOWDANAR']
  ];
  var knownRefs = {};
  gayatriGetSheetData(ss,'SG_FeeReceiptRefs').forEach(function(ref){String(ref.receiptNumbers||'').split(/[^0-9]+/).forEach(function(n){if(n)knownRefs[n]=true;});});
  if (feeData.some(function(row){return knownRefs[row[0]];})) return createJsonResponse({success:false,error:'Safety check stopped: at least one approved receipt reference already exists in the historical receipt list. Compare the source receipt before importing.',serverTime:new Date().toISOString()});
  for (var f=0; f<feeData.length; f++) if (!byId['SG-OPEN-STUDENT-'+feeData[f][2]] || !transactions.some(function(tx){return String(tx.studentRollNo||'').replace(/^0+/,'')===String(feeData[f][2]);})) return createJsonResponse({ success:false,error:'Safety check stopped: student mapping missing for receipt '+feeData[f][0]+'.',serverTime:new Date().toISOString() });
  var now = new Date().toISOString();
  var feeRows = feeData.map(function(row){var student=byId['SG-OPEN-STUDENT-'+row[2]],existingStudentTxn=transactions.filter(function(tx){return String(tx.studentRollNo||'').replace(/^0+/,'')===String(row[2]);})[0];return {id:'SG-15DEC-FEE-'+row[0],date:row[1],amount:row[3],paymentMode:row[4],cashAmount:row[4]==='Cash'?row[3]:0,onlineAmount:row[4]==='Online'?row[3]:0,studentId:String(existingStudentTxn.studentId),studentName:student.studentName,studentRollNo:String(row[2]),receiptNo:'',referenceNo:row[0],collectedBy:'15-Dec approved workbook',idempotencyKey:importId+'-'+row[0],isCancelled:false};});
  var changesSheet = ss.getSheetByName('SG_StudentChanges');
  var changes = [
    {id:'SG-15DEC-STUDENT-28',studentId:'SG-OPEN-STUDENT-28',effectiveDate:'2026-12-15',isActive:true,committedFees:35000,remarks:'Reactivated per approved 15-Dec accounts; historic ₹3,500 retained, not re-imported.',sourceRef:'Approved 15-Dec workbook',sourceKey:importId+'-STUDENT-28'},
    {id:'SG-15DEC-STUDENT-29',studentId:'SG-OPEN-STUDENT-29',effectiveDate:'2026-12-15',isActive:true,committedFees:37000,remarks:'Reactivated per approved 15-Dec accounts; historic ₹3,700 retained, not re-imported.',sourceRef:'Approved 15-Dec workbook',sourceKey:importId+'-STUDENT-29'}
  ];
  var refsSheet=ss.getSheetByName('SG_FeeReceiptRefs'), refs=getSheetDataAsJson(refsSheet);
  var refRows=feeRows.map(function(tx){var old=refs.filter(function(r){return String(r.studentId)===String(tx.studentId);})[0]||{id:'SG-REF-'+tx.studentId,studentId:tx.studentId,sourceKey:importId};return Object.assign({},old,{receiptNumbers:(String(old.receiptNumbers||'').trim()?String(old.receiptNumbers).trim()+', ':'')+tx.referenceNo,paymentDates:(String(old.paymentDates||'').trim()?String(old.paymentDates).trim()+', ':'')+String(tx.date).slice(8,10)+' Dec 2026',sourceRef:'Approved 15-Dec workbook',updatedAt:now});});
  var booksRow=books.filter(function(row){return String(row.receiptReference)==='94' && Number(row.onlinePaid)===580;})[0];
  booksRow.needsVerification=false; booksRow.effectiveAsOfDate='2026-12-15'; booksRow.remarks='Undated online books/dress receipt ₹580. Included in 15-Dec accounts by approval; source date was not provided.';
  var addEntries=[];
  function schoolExpense(id,date,category,amount,remarks){addEntries.push({id:id,date:date,entryType:'SCHOOL_EXPENSE',category:category,amount:amount,channel:'Cash',paidTo:category,remarks:remarks,sourceRef:'Approved 15-Dec workbook',sourceKey:importId+'-'+id,isCancelled:false,createdAt:now,updatedAt:now});}
  schoolExpense('SG-15DEC-SCHOOL-RAPIDO','2026-12-09','Rapido',91,'Cash expense from 15-Dec source workbook.');
  schoolExpense('SG-15DEC-SCHOOL-GARBAGE','2026-12-09','Garbage',300,'Cash expense from 15-Dec source workbook.');
  schoolExpense('SG-15DEC-SCHOOL-MADHAVI','2026-12-11','Salary - Madhavi',8500,'Cash salary expense from 15-Dec source workbook.');
  schoolExpense('SG-15DEC-SCHOOL-KRISHNAVENI','2026-12-11','Salary - Krishnaveni',8000,'Cash salary expense from 15-Dec source workbook.');
  schoolExpense('SG-15DEC-SCHOOL-KALPANA','2026-12-11','Salary - Kalpana',12000,'Cash salary expense from 15-Dec source workbook.');
  schoolExpense('SG-15DEC-SCHOOL-SANITIZATION','2026-12-11','Sanitization',100,'Cash expense from 15-Dec source workbook.');
  addEntries.push({id:'SG-15DEC-INV-RAJESH-SALARY',date:'2026-12-09',entryType:'INVESTOR_EXPENSE',category:'November salaries',amount:114330,channel:'Unknown',investor:'Rajesh',holder:'Rajesh',remarks:'November salaries paid by Mr. Rajesh; revised 15-Dec PDF amount. Supersedes earlier unapproved figure.',sourceRef:'Revised Expenses PDF dated 15-Dec-2026',sourceKey:importId+'-INV-RAJESH-SALARY',contributionAlreadyRecorded:false,isCancelled:false,createdAt:now,updatedAt:now});
  addEntries.push({id:'SG-15DEC-INV-JAIPAL-RENT',date:'2026-12-12',entryType:'INVESTOR_EXPENSE',category:'Rent',amount:70000,channel:'Unknown',investor:'Jaipal',holder:'Jaipal',remarks:'Rent paid by Mr. Jaipal; revised 15-Dec PDF.',sourceRef:'Revised Expenses PDF dated 15-Dec-2026',sourceKey:importId+'-INV-JAIPAL-RENT',contributionAlreadyRecorded:false,isCancelled:false,createdAt:now,updatedAt:now});
  addEntries.push({id:'SG-15DEC-AUTO-HANDOVER-ONLINE',date:'2026-12-15',entryType:'SCHOOL_HANDOVER',category:'Automatic online collection handover',amount:29580,channel:'Online',paidTo:'Mr. Rajesh',investor:'Rajesh',holder:'Rajesh',remarks:'Automatic handover of 15-Dec update online receipts: fees ₹29,000 (receipts 169, 172-175, 177) and undated books receipt 94 ₹580; effective 15-Dec, books receipt date not provided.',sourceRef:'Linked to approved 15-Dec collection rows',sourceKey:importId+'-AUTO-ONLINE-HANDOVER',isCancelled:false,createdAt:now,updatedAt:now});
  var forecastRows=forecasts.map(function(row){if(String(row.month)==='2026-12' && ['Salaries','Rent','Electricity','Miscellaneous'].indexOf(String(row.category))>=0 && String(row.status)!=='CANCELLED'){row.status='CANCELLED';row.updatedAt=now;}return row;});
  var collectionTotal=feeRows.reduce(function(s,r){return s+Number(r.amount);},0);
  if(collectionTotal!==46000 || addEntries.filter(function(r){return r.entryType==='SCHOOL_EXPENSE';}).reduce(function(s,r){return s+r.amount;},0)!==28991 || addEntries.filter(function(r){return r.entryType==='INVESTOR_EXPENSE';}).reduce(function(s,r){return s+r.amount;},0)!==184330) return createJsonResponse({success:false,error:'Safety check stopped: staged import totals do not reconcile.',serverTime:now});
  // All source checks and totals pass before the first write. Existing opening rows remain unchanged.
  upsertRows(ss.getSheetByName(TAB_NAMES.TRANSACTIONS),1,feeRows);
  upsertRows(changesSheet,1,changes);
  upsertRows(refsSheet,1,refRows);
  upsertRows(ss.getSheetByName('SG_BooksDressHistory'),1,[booksRow]);
  upsertRows(ss.getSheetByName('SG_FinanceEntries'),1,addEntries);
  upsertRows(ss.getSheetByName('SG_Forecasts'),1,forecastRows);
  settings[0].accountingCutoff='2026-12-15'; settings[0].updatedAt=now; upsertRows(settingsSheet,1,[settings[0]]);
  upsertRows(batchesSheet,1,[{id:importId,importedAt:now,sourceName:'Approved 15-Dec-2026 Sri Gayatri update',sourceHash:'approved-15-dec-v1',recordCountsJson:JSON.stringify({feeTransactions:10,studentChanges:2,schoolExpenses:6,investorExpenses:2,onlineHandover:29580,booksReceipt:94}),reviewConfirmed:true}]);
  return createJsonResponse({success:true,data:{importId,feesAdded:10,studentsReactivated:2,schoolExpensesAdded:6,investorExpensesAdded:2,automaticOnlineHandover:29580},message:'Approved 15-Dec records imported; 08-Dec opening snapshot preserved.',serverTime:now});
}

function gayatriRepair15DecOnlineHandoverLinks(ss, payload) {
  if (payload.reviewConfirmed !== true || String(payload.importId||'') !== 'SG-UPDATE-2026-12-15-v1') return createJsonResponse({success:false,error:'Approved 15-Dec import reference is required.',serverTime:new Date().toISOString()});
  var batch= gayatriFindById(gayatriGetSheetData(ss,'SG_FinanceImportBatches'),'SG-UPDATE-2026-12-15-v1');
  if(!batch) return createJsonResponse({success:false,error:'The 15-Dec update is not present; no handover records were changed.',serverTime:new Date().toISOString()});
  var sheet=ss.getSheetByName('SG_FinanceEntries'), rows=getSheetDataAsJson(sheet);
  var handovers=[
    ['169','2026-12-09',6000],['172','2026-12-09',5000],['173','2026-12-09',5000],
    ['174','2026-12-10',4000],['175','2026-12-10',4000],['177','2026-12-10',5000]
  ];
  var total=handovers.reduce(function(s,r){return s+r[2];},0)+580;
  var linked=handovers.map(function(r){return 'AUTO-ONLINE:FEE:SG-15DEC-FEE-'+r[0];}).concat(['AUTO-ONLINE:BOOK:sgbook_092']);
  var found=linked.map(function(key){return gayatriFindBySourceKey(rows,key);});
  if(found.every(function(row){return !!row && Number(row.amount)>0 && String(row.isCancelled).toLowerCase()!=='true';})) return createJsonResponse({success:true,data:{alreadyLinked:true,records:found.length,total:total},message:'Online collections are already linked to their source records.',serverTime:new Date().toISOString()});
  var old=gayatriFindById(rows,'SG-15DEC-AUTO-HANDOVER-ONLINE');
  if(!old || Number(old.amount)!==29580 || String(old.channel)!=='Online') return createJsonResponse({success:false,error:'Safety check stopped: the approved aggregate handover is missing or has a different amount.',serverTime:new Date().toISOString()});
  if(found.some(function(row){return !!row;})) return createJsonResponse({success:false,error:'Safety check stopped: a partial or conflicting source-linked handover already exists.',serverTime:new Date().toISOString()});
  var now=new Date().toISOString(), newRows=handovers.map(function(r){return {id:'SG-15DEC-HND-FEE-'+r[0],date:r[1],entryType:'SCHOOL_HANDOVER',category:'Automatic online fee handover',amount:r[2],channel:'Online',paidTo:'Mr. Rajesh',investor:'Rajesh',holder:'Rajesh',remarks:'Automatically handed to Mr. Rajesh; linked to fee receipt '+r[0]+'.',sourceRef:'SG-15DEC-FEE-'+r[0],sourceKey:'AUTO-ONLINE:FEE:SG-15DEC-FEE-'+r[0],isCancelled:false,createdAt:now,updatedAt:now};});
  newRows.push({id:'SG-15DEC-HND-BOOK-94',date:'2026-12-15',entryType:'SCHOOL_HANDOVER',category:'Automatic online books handover',amount:580,channel:'Online',paidTo:'Mr. Rajesh',investor:'Rajesh',holder:'Rajesh',remarks:'Automatically handed to Mr. Rajesh for undated books receipt 94; accounting effective date 15-Dec-2026, original collection date not provided.',sourceRef:'sgbook_092',sourceKey:'AUTO-ONLINE:BOOK:sgbook_092',isCancelled:false,createdAt:now,updatedAt:now});
  if(newRows.reduce(function(s,r){return s+Number(r.amount);},0)!==total || total!==29580) return createJsonResponse({success:false,error:'Safety check stopped: source-linked handover amount does not match ₹29,580.',serverTime:now});
  old.isCancelled=true; old.cancelledAt=now; old.updatedAt=now; old.remarks='Superseded by seven source-linked online handovers; aggregate total remains ₹29,580.';
  upsertRows(sheet,1,[old]); upsertRows(sheet,1,newRows);
  upsertRows(ss.getSheetByName('SG_FinanceAudit'),1,[{id:'SG-AUDIT-'+Utilities.getUuid(),entryId:old.id,action:'UPDATE',changedAt:now,changedBy:'Approved source linkage correction',beforeJson:JSON.stringify(rows.filter(function(r){return r.id===old.id;})[0]),afterJson:JSON.stringify(old),changeSummary:'Replaced one aggregate online handover with individual source-linked entries; total unchanged.'}]);
  return createJsonResponse({success:true,data:{records:newRows.length,total:total},message:'The online handovers are now linked to their source receipts; totals are unchanged.',serverTime:now});
}

function gayatriSaveEntry(ss, payload) {
  var entry = payload.entry || {};
  var validTypes = ['MISC_COLLECTION', 'BOOKS_COLLECTION', 'SCHOOL_EXPENSE', 'REFUND', 'INVESTOR_CONTRIBUTION', 'INVESTOR_EXPENSE', 'SCHOOL_HANDOVER', 'INVESTOR_TRANSFER'];
  var investors = ['Jagadish', 'Rajesh', 'Jaipal'];
  var hasDate = /^\\d{4}-\\d{2}-\\d{2}$/.test(String(entry.date || ''));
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
  if (!forecast.id || !/^\\d{4}-\\d{2}$/.test(String(forecast.month || '')) || !String(forecast.category || '').trim() || !String(forecast.description || '').trim() || !(Number(forecast.amount) > 0) || !['PENDING', 'CANCELLED'].includes(String(forecast.status || 'PENDING'))) {
    return createJsonResponse({ success: false, error: 'Month, category, description, and positive amount are required.', serverTime: new Date().toISOString() });
  }
  ensureGayatriFinanceSheets(ss);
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
    var hasDate = /^\\d{4}-\\d{2}-\\d{2}$/.test(String(row.date || ''));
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
    return ref && !approved[ref] && !/^\\d{4}-\\d{2}-\\d{2}$/.test(String(row.date || ''));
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
  if (action === 'getGayatriFinanceData') return gayatriGetFinanceData(ss);
  if (action === 'addGayatriFinanceEntry') return gayatriSaveEntry(ss, payload);
  if (action === 'updateGayatriFinanceEntry') return gayatriSaveEntry(ss, Object.assign({}, payload, { updateExisting: true }));
  if (action === 'cancelGayatriFinanceEntry') return gayatriCancelEntry(ss, payload);
  if (action === 'saveGayatriForecast') return gayatriSaveForecast(ss, payload);
  if (action === 'payGayatriForecast') return gayatriPayForecast(ss, payload);
  if (action === 'commitGayatriFinanceImport') return gayatriCommitImport(ss, payload);
  if (action === 'flagGayatriBooksForVerification') return gayatriFlagBooksForVerification(ss, payload);
  if (action === 'repairGayatriOpeningForecasts') return gayatriRepairOpeningForecasts(ss, payload);
  if (action === 'storeGayatriStudentReceiptReferences') return gayatriStoreStudentReceiptReferences(ss, payload);
  if (action === 'applyGayatri15DecUpdate') return gayatriApply15DecUpdate(ss, payload);
  if (action === 'repairGayatri15DecOnlineHandoverLinks') return gayatriRepair15DecOnlineHandoverLinks(ss,payload);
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

      var match = rNo.match(/(\\d+)$/);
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

function createJsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
