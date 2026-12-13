import { callAppsScriptAction } from './googleSheetsRepository';
import type {
  GayatriFinanceData,
  GayatriFinanceEntry,
  GayatriForecast,
  GayatriStudentOpening,
  GayatriBooksCollection,
  GayatriStudentReceiptReference,
} from '../types/sriGayatriFinance';

export async function getSriGayatriFinanceData(scriptUrl: string) {
  return callAppsScriptAction<GayatriFinanceData & { hasOpeningData: boolean }>(scriptUrl, 'getGayatriFinanceData', { schoolId: 'SRI_GAYATRI' });
}

export async function saveSriGayatriFinanceEntry(scriptUrl: string, entry: GayatriFinanceEntry) {
  return callAppsScriptAction<{ entry: GayatriFinanceEntry }>(scriptUrl, 'addGayatriFinanceEntry', { schoolId: 'SRI_GAYATRI', entry });
}

export async function updateSriGayatriFinanceEntry(scriptUrl: string, entry: GayatriFinanceEntry) {
  return callAppsScriptAction<{ entry: GayatriFinanceEntry }>(scriptUrl, 'updateGayatriFinanceEntry', { schoolId: 'SRI_GAYATRI', entry });
}

export async function cancelSriGayatriFinanceEntry(scriptUrl: string, entryId: string) {
  return callAppsScriptAction<{ entry: GayatriFinanceEntry }>(scriptUrl, 'cancelGayatriFinanceEntry', { schoolId: 'SRI_GAYATRI', entryId });
}

export async function saveSriGayatriForecast(scriptUrl: string, forecast: GayatriForecast) {
  return callAppsScriptAction<{ forecast: GayatriForecast }>(scriptUrl, 'saveGayatriForecast', { schoolId: 'SRI_GAYATRI', forecast });
}

export async function paySriGayatriForecast(
  scriptUrl: string,
  forecastId: string,
  date: string,
  channel: 'Cash' | 'Online',
  paidTo: string,
  remarks: string,
) {
  return callAppsScriptAction(scriptUrl, 'payGayatriForecast', { schoolId: 'SRI_GAYATRI', forecastId, date, channel, paidTo, remarks });
}

export async function importSriGayatriFinanceRecords(scriptUrl: string, payload: {
  importId: string;
  sourceName: string;
  sourceHash: string;
  openingAsOf: string;
  reviewConfirmed: boolean;
  studentOpening: GayatriStudentOpening[];
  booksCollections: GayatriBooksCollection[];
  entries: GayatriFinanceEntry[];
  forecasts: GayatriForecast[];
}) {
  return callAppsScriptAction(scriptUrl, 'commitGayatriFinanceImport', { schoolId: 'SRI_GAYATRI', ...payload });
}

export async function storeSriGayatriStudentReceiptReferences(scriptUrl: string, references: GayatriStudentReceiptReference[]) {
  return callAppsScriptAction<{ received: number; added: number; updated: number; skipped: number; saved: number }>(
    scriptUrl,
    'storeGayatriStudentReceiptReferences',
    { schoolId: 'SRI_GAYATRI', reviewConfirmed: true, references },
  );
}

export async function flagSriGayatriBooksForVerification(scriptUrl: string, approvedReceiptReferences: string[]) {
  return callAppsScriptAction<{ flagged: number; changed: number; amountExcluded: number; receiptReferences: string[] }>(scriptUrl, 'flagGayatriBooksForVerification', { schoolId: 'SRI_GAYATRI', reviewConfirmed: true, approvedReceiptReferences });
}

export async function repairSriGayatriOpeningForecasts(scriptUrl: string) {
  return callAppsScriptAction<{ forecasts: number; pendingTotal: number; rowsAdded?: number; rowsCorrected?: number; alreadyRepaired?: boolean }>(scriptUrl, 'repairGayatriOpeningForecasts', { schoolId: 'SRI_GAYATRI', reviewConfirmed: true });
}

