import {
  Student,
  StudentFeeStructure,
  Installment,
  PaymentTransaction,
  ClassFeeConfig,
  FeeHeadDefinition,
  ToleranceConfig,
  SchoolProfile,
  CashCount,
  DayCloseRecord,
  GoogleSheetsResponse,
  CashExpense,
  CashHandover,
} from '../types';
import { getActiveSchool, getDeviceToken, getSession, saveDeviceToken, SIGN_IN_AGAIN_EVENT, type AccessRole, type SchoolId, type Session } from './session';

// A full school copy can take 25 seconds or more to read.
const READ_TIMEOUT_MS = 60000;

async function postAction<T>(scriptUrl: string, action: string, payload: any, timeoutMs?: number): Promise<GoogleSheetsResponse<T>> {
  const session = getSession();
  const controller = timeoutMs ? new AbortController() : undefined;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : 0;
  try {
    const response = await fetch(scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ schoolId: getActiveSchool(), ...payload, action, sessionToken: session?.token || '', timestamp: new Date().toISOString() }),
      redirect: 'follow',
      signal: controller?.signal,
    });
    const text = await response.text();
    let json: GoogleSheetsResponse<T>;
    try { json = JSON.parse(text); } catch {
      return { success: false, unconfirmed: true, error: 'The school records did not answer properly. Please check before trying again.' };
    }
    if (typeof json.success !== 'boolean') return { success: false, error: 'The school records did not answer properly.' };
    if (json.authRequired && session) window.dispatchEvent(new Event(SIGN_IN_AGAIN_EVENT));
    return json;
  } catch (error: any) {
    return { success: false, unconfirmed: true, error: error?.name === 'AbortError' ? 'The school records are taking too long to answer.' : 'No connection to the school records.' };
  } finally { window.clearTimeout(timer); }
}

/** Saves have no time limit: the server may still finish one after the page gives up. */
export async function callAppsScriptAction<T = any>(scriptUrl: string, action: string, payload: any = {}): Promise<GoogleSheetsResponse<T>> {
  const result = await postAction<T>(scriptUrl, action, payload);
  return !result.success && result.unconfirmed
    ? { ...result, error: 'The internet dropped before this was confirmed. It may already be saved. Press Update and check before trying again.' }
    : result;
}

export async function signInRepo(scriptUrl: string, schoolId: SchoolId, pin: string): Promise<Session> {
  const result = await postAction<{ role: AccessRole; sessionToken: string; deviceToken: string }>(scriptUrl, 'login', { schoolId, pin, deviceToken: getDeviceToken(schoolId) }, 30000);
  if (!result.success || !result.data?.sessionToken) throw new Error(result.error || 'Could not sign in. Please try again.');
  saveDeviceToken(schoolId, result.data.deviceToken);
  return { schoolId, role: result.data.role, token: result.data.sessionToken };
}

export async function changePasscodeRepo(scriptUrl: string, role: AccessRole, newPin: string): Promise<GoogleSheetsResponse<{ role: AccessRole; sessionToken: string }>> {
  return callAppsScriptAction(scriptUrl, 'changePasscode', { role, newPin });
}

export async function getBootstrapDataRepo(scriptUrl: string): Promise<GoogleSheetsResponse> {
  return postAction(scriptUrl, 'getBootstrapData', {}, READ_TIMEOUT_MS);
}

export async function getChangesRepo(scriptUrl: string, revision?: number): Promise<GoogleSheetsResponse> {
  return postAction(scriptUrl, 'getChanges', { since: revision ?? '' }, READ_TIMEOUT_MS);
}

export async function recordPaymentRepo(
  scriptUrl: string,
  transaction: PaymentTransaction,
  idempotencyKey?: string
): Promise<GoogleSheetsResponse<{ transaction: PaymentTransaction; installments?: Installment[]; nextReceiptSequence: number }>> {
  return callAppsScriptAction(scriptUrl, 'recordPayment', {
    transaction,
    idempotencyKey: idempotencyKey || transaction.id
  });
}

export async function cancelPaymentRepo(
  scriptUrl: string,
  transactionId: string,
  reason?: string
): Promise<GoogleSheetsResponse<{ transaction: PaymentTransaction; installments?: Installment[] }>> {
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

/** Sends only the changed details, so another person's newer change is not undone. */
export async function patchStudentRepo(scriptUrl: string, id: string, changes: Partial<Student>): Promise<GoogleSheetsResponse<{ student: Student }>> {
  const student: Record<string, unknown> = { id };
  Object.entries(changes).forEach(([key, value]) => { student[key] = value ?? ''; });
  return callAppsScriptAction(scriptUrl, 'updateStudent', { patch: true, student });
}

export async function setStudentActiveRepo(
  scriptUrl: string,
  studentId: string,
  isActive: boolean
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'setStudentActive', { studentId, isActive });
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
  studentId: string,
  structures: StudentFeeStructure[],
  installments: Installment[]
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'saveFeeStructure', { studentId, structures, installments });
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

export async function saveCashCountRepo(scriptUrl: string, count: Pick<CashCount, 'date' | 'counted' | 'expected'>): Promise<GoogleSheetsResponse<{ count: CashCount }>> {
  return callAppsScriptAction(scriptUrl, 'saveCashCount', { count });
}

export async function cancelCashHandoverRepo(scriptUrl: string, handoverId: string): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'cancelCashHandover', { handoverId });
}

export async function importChunkRepo(
  scriptUrl: string,
  chunkIndex: number,
  data: any
): Promise<GoogleSheetsResponse> {
  return callAppsScriptAction(scriptUrl, 'importChunk', { chunkIndex, data, fullBackup: true });
}

