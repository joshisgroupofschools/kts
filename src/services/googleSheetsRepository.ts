import {
  Student,
  StudentFeeStructure,
  Installment,
  PaymentTransaction,
  ClassFeeConfig,
  FeeHeadDefinition,
  ToleranceConfig,
  SchoolProfile,
  DayCloseRecord,
  GoogleSheetsResponse,
  MigrationVerificationReport,
  CashExpense,
  CashHandover,
} from '../types';

function getActiveSchoolId(): 'KAKATIYA' | 'SRI_GAYATRI' {
  try {
    return localStorage.getItem('sfc_active_school') === 'SRI_GAYATRI' ? 'SRI_GAYATRI' : 'KAKATIYA';
  } catch {
    return 'KAKATIYA';
  }
}

// Full KTS snapshots currently take about 26 seconds to read. Keep a margin so
// a valid changed snapshot is not aborted just before Apps Script responds.
const REQUEST_TIMEOUT_MS = 45000;

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(
    () => controller.abort(new DOMException('The request timed out.', 'TimeoutError')),
    timeoutMs,
  );
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function callAppsScriptAction<T = any>(
  scriptUrl: string,
  action: string,
  payload: any = {}
): Promise<GoogleSheetsResponse<T>> {
  if (!scriptUrl) {
    return {
      success: false,
      error: 'Google Sheets Apps Script URL is not configured.'
    };
  }

  const fullPayload = {
    action,
    schoolId: getActiveSchoolId(),
    ...payload,
    timestamp: new Date().toISOString()
  };

  try {
    // Do not abort writes on a client timer. Apps Script may still commit a
    // change after a timeout, leaving the user unsure whether to retry.
    const response = await fetch(scriptUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(fullPayload),
      redirect: 'follow'
    });

    const text = await response.text();
    let json: GoogleSheetsResponse<T>;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        success: false,
        error: `Server returned non-JSON response (${response.status}): ${text.substring(0, 150)}`
      };
    }
    if (typeof json.success !== 'boolean') {
      return { success: false, error: 'The Apps Script endpoint uses an outdated response format.' };
    }
    return json;
  } catch (err: any) {
    console.error(`Google Sheets API call failed [${action}]:`, err);
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return {
        success: false,
        error: 'Google Sheets took too long to confirm this save. It may still have completed. Wait a few seconds, refresh the page, and check the student before trying again.'
      };
    }
    return {
      success: false,
      error: err.message || 'Network error connecting to Google Sheets API.'
    };
  }
}

export async function getBootstrapDataRepo(scriptUrl: string): Promise<GoogleSheetsResponse> {
  // Use GET or POST with getBootstrapData
  try {
    const separator = scriptUrl.includes('?') ? '&' : '?';
    const fetchUrl = `${scriptUrl}${separator}action=getBootstrapData&schoolId=${getActiveSchoolId()}`;
    const res = await fetchWithTimeout(fetchUrl, { method: 'GET', redirect: 'follow' });
    const text = await res.text();
    const json = JSON.parse(text);
    if (typeof json.success !== 'boolean') {
      return { success: false, error: 'The Apps Script endpoint uses an outdated response format.' };
    }
    return json;
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      return { success: false, error: 'Google Sheets took too long to respond. Cached data is shown read-only; use Refresh Now to retry.' };
    }
    return callAppsScriptAction(scriptUrl, 'getBootstrapData');
  }
}

export async function getChangesRepo(scriptUrl: string, revision?: number): Promise<GoogleSheetsResponse> {
  try {
    const separator = scriptUrl.includes('?') ? '&' : '?';
    const res = await fetchWithTimeout(`${scriptUrl}${separator}action=getChanges&since=${revision ?? ''}&schoolId=${getActiveSchoolId()}`, { method: 'GET', redirect: 'follow' });
    const json = await res.json();
    if (typeof json.success !== 'boolean') return { success: false, error: 'The Apps Script endpoint uses an outdated response format.' };
    return json;
  } catch (error: any) {
    return { success: false, error: error?.message || 'Unable to check for Google Sheets changes.' };
  }
}

export async function recordPaymentRepo(
  scriptUrl: string,
  transaction: PaymentTransaction,
  idempotencyKey?: string
): Promise<GoogleSheetsResponse<{ transaction: PaymentTransaction; nextReceiptSequence: number }>> {
  return callAppsScriptAction(scriptUrl, 'recordPayment', {
    transaction,
    idempotencyKey: idempotencyKey || transaction.id
  });
}

export async function cancelPaymentRepo(
  scriptUrl: string,
  transactionId: string,
  reason?: string
): Promise<GoogleSheetsResponse<{ transaction: PaymentTransaction }>> {
  return callAppsScriptAction(scriptUrl, 'cancelPayment', {
    transactionId,
    reason
  });
}

export async function addStudentRepo(
  scriptUrl: string,
  student: Student,
  structures: StudentFeeStructure[] = [],
  installments: Installment[] = []
): Promise<GoogleSheetsResponse<{ student: Student }>> {
  return callAppsScriptAction(scriptUrl, 'addStudent', {
    student,
    structures,
    installments
  });
}

export async function updateStudentRepo(
  scriptUrl: string,
  student: Student
): Promise<GoogleSheetsResponse<{ student: Student }>> {
  return callAppsScriptAction(scriptUrl, 'updateStudent', { student });
}

export async function setStudentActiveRepo(
  scriptUrl: string,
  studentId: string,
  isActive: boolean
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'setStudentActive', { studentId, isActive });
}

export async function savePermissionRepo(
  scriptUrl: string,
  studentId: string,
  permissionExpiresAt: string,
  permissionReason?: string
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'savePermission', {
    studentId,
    permissionExpiresAt,
    permissionReason
  });
}

export async function bulkAddStudentsRepo(
  scriptUrl: string,
  students: Student[],
  structures: StudentFeeStructure[],
  installments: Installment[]
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'bulkAddStudents', {
    students,
    structures,
    installments
  });
}

export async function saveFeeStructureRepo(
  scriptUrl: string,
  structures: StudentFeeStructure[],
  installments: Installment[]
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'saveFeeStructure', { structures, installments });
}

export async function updateTransactionSlipRepo(
  scriptUrl: string,
  transactionId: string,
  slipGiven: boolean,
  permissionDate?: string
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'updateTransactionSlip', { transactionId, slipGiven, permissionDate });
}

export async function saveClassConfigRepo(
  scriptUrl: string,
  classConfigs: ClassFeeConfig[]
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'saveClassConfig', { classConfigs });
}

export async function saveFeeHeadRepo(
  scriptUrl: string,
  feeHeads: FeeHeadDefinition[]
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'saveFeeHead', { feeHeads });
}

export async function saveSettingsRepo(
  scriptUrl: string,
  schoolProfile: SchoolProfile,
  tolerance: ToleranceConfig,
  dailyTarget: number
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'saveSettings', {
    schoolProfile,
    tolerance,
    dailyTarget
  });
}

export async function closeDayRepo(
  scriptUrl: string,
  record: DayCloseRecord
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'closeDay', { record });
}

export async function reopenDayRepo(
  scriptUrl: string,
  date: string
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'reopenDay', { date });
}

export async function addCashExpenseRepo(
  scriptUrl: string,
  expense: Omit<CashExpense, 'voucherNo' | 'createdAt' | 'updatedAt'>
): Promise<GoogleSheetsResponse<{ expense: CashExpense }>> {
  return callAppsScriptAction(scriptUrl, 'addCashExpense', { expense });
}

export async function updateCashExpenseRepo(
  scriptUrl: string,
  expense: CashExpense
): Promise<GoogleSheetsResponse<{ expense: CashExpense }>> {
  return callAppsScriptAction(scriptUrl, 'updateCashExpense', { expense });
}

export async function cancelCashExpenseRepo(scriptUrl: string, expenseId: string): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'cancelCashExpense', { expenseId });
}

export async function addCashExpenseHeadRepo(scriptUrl: string, head: string): Promise<GoogleSheetsResponse<{ heads: string[] }>> {
  return callAppsScriptAction(scriptUrl, 'addCashExpenseHead', { head });
}

export async function addCashHandoverRepo(
  scriptUrl: string,
  handover: Omit<CashHandover, 'createdAt' | 'updatedAt'>
): Promise<GoogleSheetsResponse<{ handover: CashHandover }>> {
  return callAppsScriptAction(scriptUrl, 'addCashHandover', { handover });
}

export async function cancelCashHandoverRepo(scriptUrl: string, handoverId: string): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'cancelCashHandover', { handoverId });
}

export async function importChunkRepo(
  scriptUrl: string,
  chunkIndex: number,
  data: any
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'importChunk', { chunkIndex, data });
}

export async function verifyMigrationRepo(
  scriptUrl: string
): Promise<GoogleSheetsResponse<MigrationVerificationReport>> {
  return callAppsScriptAction(scriptUrl, 'verifyMigration');
}
