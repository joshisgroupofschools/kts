import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PasscodeGate } from './PasscodeGate';
import { SriGayatriFinancePage } from './SriGayatriFinancePage';
import { DEFAULT_SCHOOL_PROFILE } from '../utils/storage';
import { DEFAULT_SCRIPT_WEBAPP_URL } from '../utils/googleSheetsScript';
import {
  cancelSriGayatriFinanceEntry,
  getSriGayatriFinanceData,
  importSriGayatriFinanceRecords,
  paySriGayatriForecast,
  saveSriGayatriFinanceEntry,
  updateSriGayatriFinanceEntry,
  saveSriGayatriForecast,
  storeSriGayatriStudentReceiptReferences,
} from '../services/sriGayatriFinanceRepository';
import { calculateGayatriFinance } from '../utils/sriGayatriFinance';
import type { GayatriFinanceData, GayatriFinanceEntry, GayatriForecast } from '../types/sriGayatriFinance';
import type { GayatriImportPayload } from '../utils/sriGayatriImport';

const EMPTY_DATA: GayatriFinanceData = {
  openingAsOf: '2026-12-08',
  accountingCutoff: '2026-12-15',
  studentOpening: [],
  studentChanges: [],
  feeTransactions: [],
  booksCollections: [],
  entries: [],
  forecasts: [],
};

function boolean(value: unknown) {
  return value === true || String(value).toLowerCase() === 'true';
}

function normalizeReceiptDates(value: unknown) {
  const monthNumbers: Record<string, number> = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
  return String(value || '').split(/([,;])/).map((part) => {
    const token = part.trim();
    if (/^\d{5}(?:\.0)?$/.test(token)) {
      const date = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(token) * 86400000));
      if (!Number.isNaN(date.getTime())) return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
    }
    const dayMonth = token.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
    if (dayMonth) {
      const day = Number(dayMonth[1]); const month = Number(dayMonth[2]);
      const suppliedYear = dayMonth[3] ? Number(dayMonth[3]) : 2026;
      const year = suppliedYear < 100 ? 2000 + suppliedYear : suppliedYear;
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
    }
    const namedMonth = token.match(/^(\d{1,2})[-/\s]([A-Za-z]{3,9})(?:[-/\s](\d{2,4}))?$/);
    if (namedMonth) {
      const day = Number(namedMonth[1]);
      const month = monthNumbers[namedMonth[2].toLowerCase()];
      const suppliedYear = namedMonth[3] ? Number(namedMonth[3]) : 2026;
      const year = suppliedYear < 100 ? 2000 + suppliedYear : suppliedYear;
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        const monthName = new Date(Date.UTC(2026, month - 1, 1)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
        return `${String(day).padStart(2, '0')}-${monthName}-${year}`;
      }
    }
    return part;
  }).join('');
}

function normalizeSourceDate(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${String(Number(iso[2])).padStart(2, '0')}-${String(Number(iso[3])).padStart(2, '0')}`;
  const normalized = normalizeReceiptDates(raw);
  const numeric = normalized.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const named = normalized.match(/^(\d{1,2})-[A-Za-z]{3}-(\d{4})$/);
  if (numeric) return `${numeric[3]}-${String(Number(numeric[2])).padStart(2, '0')}-${String(Number(numeric[1])).padStart(2, '0')}`;
  if (named) {
    const monthText = normalized.split('-')[1].toLowerCase();
    const month = ({ jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 } as Record<string, number>)[monthText];
    if (month) return `${named[2]}-${String(month).padStart(2, '0')}-${String(Number(named[1])).padStart(2, '0')}`;
  }
  return raw;
}

function normalizeEntrySourceDate(row: any) {
  const explicitDate = normalizeSourceDate(row?.date);
  const remarks = String(row?.remarks || '');
  const sourceDate = remarks.match(/source date shown as\s+(\d{1,2}[-/][A-Za-z]{3,})(?:\s+without a year)?/i)?.[1];
  const date = explicitDate || (sourceDate ? normalizeSourceDate(sourceDate) : '');
  const updatedRemarks = sourceDate
    ? remarks.replace(/source date shown as\s+\d{1,2}[-/][A-Za-z]{3,}(?:\s+without a year)?/i, `source date set to ${sourceDate}-2026`)
    : remarks;
  return { date, remarks: updatedRemarks };
}

function normalizeFinanceData(input: any): GayatriFinanceData {
  return {
    openingAsOf: String(input?.openingAsOf || '2026-12-08').slice(0, 10),
    accountingCutoff: String(input?.accountingCutoff || input?.openingAsOf || '2026-12-08').slice(0, 10),
    studentOpening: (input?.studentOpening || []).map((row: any) => ({
      ...row,
      isActive: boolean(row.isActive),
      committedFees: Number(row.committedFees || 0),
      cashPaid: Number(row.cashPaid || 0),
      onlinePaid: Number(row.onlinePaid || 0),
      totalPaid: Number(row.totalPaid || 0),
    })),
    studentChanges: (input?.studentChanges || []).map((row: any) => ({
      ...row,
      effectiveDate: normalizeSourceDate(row.effectiveDate),
      isActive: row.isActive === undefined ? undefined : boolean(row.isActive),
      committedFees: row.committedFees === undefined ? undefined : Number(row.committedFees || 0),
    })),
    studentReceiptReferences: (input?.studentReceiptReferences || []).map((row: any) => ({
      ...row,
      studentId: String(row.studentId || ''),
      receiptNumbers: String(row.receiptNumbers || ''),
      paymentDates: normalizeReceiptDates(row.paymentDates),
    })),
    feeTransactions: (input?.feeTransactions || []).map((row: any) => ({
      ...row,
      date: normalizeSourceDate(row.date),
      amount: Number(row.amount || 0),
      cashAmount: Number(row.cashAmount || 0),
      onlineAmount: Number(row.onlineAmount || 0),
      studentRollNo: String(row.studentRollNo || ''),
      referenceNo: String(row.referenceNo || ''),
      collectedBy: String(row.collectedBy || ''),
      isCancelled: boolean(row.isCancelled),
    })),
    booksCollections: (input?.booksCollections || []).map((row: any) => ({
      ...row,
      date: normalizeSourceDate(row.date),
      cashPaid: Number(row.cashPaid || 0),
      onlinePaid: Number(row.onlinePaid || 0),
      effectiveAsOfDate: normalizeSourceDate(row.effectiveAsOfDate),
      needsVerification: boolean(row.needsVerification),
    })),
    entries: (input?.entries || []).map((row: any) => {
      const sourceDate = normalizeEntrySourceDate(row);
      return {
        ...row,
        date: sourceDate.date,
        remarks: sourceDate.remarks,
        amount: Number(row.amount || 0),
        isCancelled: boolean(row.isCancelled),
        dateIsSnapshot: boolean(row.dateIsSnapshot),
        contributionAlreadyRecorded: boolean(row.contributionAlreadyRecorded),
        historicalSettled: boolean(row.historicalSettled),
        needsVerification: boolean(row.needsVerification),
      };
    }),
    forecasts: (input?.forecasts || []).map((row: any) => ({ ...row, amount: Number(row.amount || 0) })),
    auditHistory: input?.auditHistory || [],
  };
}

export function SriGayatriFinanceApp({ accessRole = 'MANAGEMENT_EDIT', loginPin = '3025', initialSection = 'accounts' }: { accessRole?: 'MANAGEMENT_EDIT' | 'MANAGEMENT_VIEW' | 'PRINCIPAL'; loginPin?: string; initialSection?: 'accounts' | 'expenses' }) {
  const [data, setData] = useState<GayatriFinanceData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statementDate, setStatementDate] = useState('');
  const scriptUrl = useMemo(() => DEFAULT_SCRIPT_WEBAPP_URL, []);
  const accountingCutoff = statementDate || data.accountingCutoff || data.openingAsOf;
  const summary = useMemo(() => calculateGayatriFinance(data, 5, accountingCutoff), [data, accountingCutoff]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    const response = await getSriGayatriFinanceData(scriptUrl);
    setConnected(!!response.success);
    if (response.success && response.data) {
      const normalized = normalizeFinanceData(response.data);
      setData(normalized);
      setStatementDate((current) => current || normalized.accountingCutoff || normalized.openingAsOf);
    } else {
      setError(response.error || 'Could not load Sri Gayatri finance records. Check the Sheets connection and try Refresh.');
    }
    setLoading(false);
  }, [scriptUrl]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    document.title = 'Sri Gayatri School · Finance & Accounts';
    document.documentElement.classList.remove('dark');
  }, []);

  const addEntry = async (entry: GayatriFinanceEntry) => {
    const result = await saveSriGayatriFinanceEntry(scriptUrl, entry);
    if (!result.success) throw new Error(result.error || 'Could not save the finance entry.');
    await refresh();
  };

  const updateEntry = async (entry: GayatriFinanceEntry) => {
    const result = await updateSriGayatriFinanceEntry(scriptUrl, entry);
    if (!result.success) throw new Error(result.error || 'Could not update the finance entry.');
    await refresh();
  };

  const cancelEntry = async (entryId: string) => {
    const result = await cancelSriGayatriFinanceEntry(scriptUrl, entryId);
    if (!result.success) throw new Error(result.error || 'Could not cancel the finance entry.');
    await refresh();
  };

  const saveForecast = async (forecast: GayatriForecast) => {
    const result = await saveSriGayatriForecast(scriptUrl, forecast);
    if (!result.success) throw new Error(result.error || 'Could not save the projected expense.');
    await refresh();
  };

  const payForecast = async (forecastId: string, date: string, channel: 'Cash' | 'Online', paidTo: string, remarks: string) => {
    const result = await paySriGayatriForecast(scriptUrl, forecastId, date, channel, paidTo, remarks);
    if (!result.success) throw new Error(result.error || 'Could not mark the projected expense as paid.');
    await refresh();
  };

  const importOpening = async (workbook: GayatriImportPayload, entries: GayatriFinanceEntry[], forecasts: GayatriForecast[]) => {
    const sourceHash = workbook.sourceHash;
    const importId = `SG-IMPORT-${sourceHash.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120)}`;
    const result = await importSriGayatriFinanceRecords(scriptUrl, {
      importId,
      sourceName: workbook.sourceName,
      sourceHash,
      openingAsOf: workbook.openingAsOf,
      reviewConfirmed: true,
      studentOpening: workbook.studentOpening,
      booksCollections: workbook.booksCollections,
      entries,
      forecasts,
    });
    if (!result.success) throw new Error(result.error || 'The opening records were not imported.');
    if (workbook.studentReceiptReferences.length) {
      const refs = await storeSriGayatriStudentReceiptReferences(scriptUrl, workbook.studentReceiptReferences);
      if (!refs.success) throw new Error(refs.error || 'Opening rows are saved, but receipt reference details could not be saved. Retry the reference step.');
    }
    await refresh();
  };

  const schoolProfile = { ...DEFAULT_SCHOOL_PROFILE, schoolName: 'Sri Gayatri School', currencySymbol: '₹', academicYear: '2026-27' };
  return <PasscodeGate schoolProfile={schoolProfile} requiredPasscode={loginPin} title="Sri Gayatri School Finance" subtitle="Protected finance area · Enter the Sri Gayatri PIN">
    <SriGayatriFinancePage
      data={data}
      summary={summary}
      statementDate={accountingCutoff}
      onStatementDateChange={setStatementDate}
      loading={loading}
      connected={connected}
      error={error}
      onRefresh={() => void refresh()}
      onAddEntry={addEntry}
      onUpdateEntry={updateEntry}
      onCancelEntry={cancelEntry}
      onSaveForecast={saveForecast}
      onPayForecast={payForecast}
      onImport={importOpening}
      accessRole={accessRole}
      initialSection={initialSection}
    />
  </PasscodeGate>;
}
