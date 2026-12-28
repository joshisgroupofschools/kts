import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  PaymentTransaction,
  SchoolProfile,
  Student,
  StudentFinancialSummary,
} from '../types';
import { formatCurrency, formatDate } from '../utils/numberToWords';
import { compareOfficialInstallmentOrder, getInstallmentDisplayName, getShortInstallmentName } from '../utils/installmentFormatter';

const paymentModeLabel = (txn: PaymentTransaction, currencySymbol: string) => {
  if ((Number(txn.cashAmount || 0) + Number(txn.onlineAmount || 0)) > 0) {
    const parts = [];
    if (Number(txn.cashAmount || 0) > 0) parts.push(`Cash ${formatCurrency(Number(txn.cashAmount), currencySymbol)}`);
    if (Number(txn.onlineAmount || 0) > 0) parts.push(`Online ${formatCurrency(Number(txn.onlineAmount), currencySymbol)}`);
    return parts.join(' + ');
  }
  return txn.paymentMode;
};
import { Ban, Download, Printer } from 'lucide-react';
import { Dialog, plainButton, primaryButton } from './Dialog';

interface StudentLedgerModalProps {
  asOfDate?: string;
  student: Student;
  summary: StudentFinancialSummary;
  schoolProfile: SchoolProfile;
  onClose: () => void;
  onPrintReceipt: (transaction: PaymentTransaction) => void;
  /** Missing for view-only sign-ins. */
  onCancelReceipt?: (transactionId: string, reason: string) => Promise<void>;
  onCollect?: () => void;
  onEdit?: () => void;
}

export const StudentLedgerModal: React.FC<StudentLedgerModalProps> = ({
  asOfDate,
  student,
  summary,
  schoolProfile,
  onClose,
  onPrintReceipt,
  onCancelReceipt,
  onCollect,
  onEdit,
}) => {
  const hasStandardFeeBaseline = !schoolProfile.schoolName.toLowerCase().includes('sri gayatri');
  const [cancellingTxnId, setCancellingTxnId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const exportLedgerExcel = async () => {
    const XLSX = await import('xlsx');
    const rows = (summary.installments || []).map((item) => ({
      'Fee Head': item.headName, 'Installment': String(item.installmentNumber) + '/' + String(item.totalInstallments),
      'Due Date': item.dueDate, 'Amount': item.amount, 'Paid': item.paidAmount, 'Balance': item.balanceAmount, 'Status': item.status
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Student Ledger');
    XLSX.writeFile(book, `${student.name.replace(/[^a-z0-9]/gi, '_')}_ledger.xlsx`);
  };
  const visibleInstallments = summary.installments.filter(
    (inst) =>
      Number(inst.amount || 0) > 0 ||
      Number(inst.paidAmount || 0) > 0 ||
      Number(inst.balanceAmount || 0) > 0
  );
  const installmentPaymentDetails = new Map<
    string,
    Array<{ receiptNo: string; date: string; mode: string; amount: number }>
  >();
  summary.transactions
    .filter((txn) => !txn.isCancelled)
    .forEach((txn) => {
      (txn.allocations || []).forEach((allocation) => {
        if (!allocation.installmentId || Number(allocation.allocatedAmount || 0) <= 0) return;
        const existing = installmentPaymentDetails.get(allocation.installmentId) || [];
        existing.push({
          receiptNo: txn.receiptNo,
          date: txn.date,
          mode: paymentModeLabel(txn, schoolProfile.currencySymbol),
          amount: Number(allocation.allocatedAmount || 0),
        });
        installmentPaymentDetails.set(allocation.installmentId, existing);
      });
    });

  const money = (value: number) => formatCurrency(value, schoolProfile.currencySymbol);
  const cancelReceipt = async (event: React.FormEvent, transactionId: string) => {
    event.preventDefault();
    if (busy || !onCancelReceipt || !cancelReason.trim()) return;
    setBusy(true); setError('');
    try { await onCancelReceipt(transactionId, cancelReason.trim()); setCancellingTxnId(null); setCancelReason(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'The receipt was not cancelled. Please try again.'); }
    finally { setBusy(false); }
  };
  const feeLines = (txn: PaymentTransaction) => (txn.allocations || []).map((item) => `${getShortInstallmentName(item.headName, item.installmentNumber, item.totalInstallments, item.dueDate)} ${money(item.allocatedAmount)}`).join(' · ');
  const dueNow = summary.installments.reduce((sum, item) => sum + (item.balanceAmount > 0 && (!asOfDate || item.dueDate <= asOfDate) ? item.balanceAmount : 0), 0);

  return (
    <>
      {createPortal(<div id="ledger-print">
          <div className="ledger-print-header">
            <div>
              <div className="ledger-school-name">{schoolProfile.schoolName || 'KAKATIYA SCHOOL BODUPPAL'}</div>
              <div>Fee ledger · up to {asOfDate ? formatDate(asOfDate) : 'current date'}</div>
            </div>
            <div className="ledger-print-title">FEE LEDGER</div>
          </div>

          <div className="ledger-student-row">
            <div><strong>Student:</strong> {student.name}</div>
            <div><strong>Roll:</strong> {student.rollNo}</div>
            <div><strong>Class:</strong> {student.className} ({student.section || 'A'})</div>
            <div><strong>Phone:</strong> {student.phone || '-'}</div>
          </div>

          <div className="ledger-summary-grid">
            <div><span>{hasStandardFeeBaseline ? 'Actual Fees' : 'Committed School Fees'}</span><strong>{formatCurrency(hasStandardFeeBaseline ? summary.actualFees : summary.committedFees, schoolProfile.currencySymbol)}</strong></div>
            <div><span>Concession</span><strong>{hasStandardFeeBaseline ? formatCurrency(summary.concession, schoolProfile.currencySymbol) : 'Not supplied'}</strong></div>
            <div><span>Other Fees</span><strong>{formatCurrency(summary.otherFees, schoolProfile.currencySymbol)}</strong></div>
            <div><span>Total Payable</span><strong>{formatCurrency(summary.totalPayable, schoolProfile.currencySymbol)}</strong></div>
            <div><span>Total Paid</span><strong>{formatCurrency(summary.totalPaid, schoolProfile.currencySymbol)}</strong></div>
            <div><span>Net Balance</span><strong>{formatCurrency(summary.totalDue, schoolProfile.currencySymbol)}</strong></div>
          </div>

          <div className="ledger-print-section">
            <div className="ledger-section-title">Fees by month ({visibleInstallments.length})</div>
            <table className="ledger-print-table">
              <thead>
                <tr>
                  <th>Fee Head</th>
                  <th>Due Date</th>
                  <th className="text-right">Amount</th>
                  <th className="text-right">Paid</th>
                  <th className="text-right">Balance</th>
                  <th>Status</th>
                  <th>When / Receipt Cleared</th>
                </tr>
              </thead>
              <tbody>
                {[...visibleInstallments].sort(compareOfficialInstallmentOrder).map((inst) => {
                  const payments = installmentPaymentDetails.get(inst.id) || [];
                  const clearedPayment = payments.length > 0 ? payments[payments.length - 1] : null;
                  const statusLabel =
                    inst.balanceAmount <= 0 && inst.paidAmount > 0 && clearedPayment
                      ? `Cleared on ${formatDate(clearedPayment.date.split(' ')[0])}`
                      : inst.status;
                  return (
                    <tr key={`print-inst-${inst.id}`}>
                      <td>{getInstallmentDisplayName(inst.headName, inst.installmentNumber, inst.totalInstallments, inst.dueDate)}</td>
                      <td>{formatDate(inst.dueDate)}</td>
                      <td className="text-right">{formatCurrency(inst.amount, schoolProfile.currencySymbol)}</td>
                      <td className="text-right">{formatCurrency(inst.paidAmount, schoolProfile.currencySymbol)}</td>
                      <td className="text-right">{formatCurrency(inst.balanceAmount, schoolProfile.currencySymbol)}</td>
                      <td>{statusLabel}</td>
                      <td>
                        {payments.length > 0
                          ? payments.map((payment) =>
                              `Rcpt ${payment.receiptNo} • ${formatDate(payment.date.split(' ')[0])} • ${formatCurrency(payment.amount, schoolProfile.currencySymbol)}`
                            ).join('; ')
                          : 'No payment yet'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="ledger-print-section">
            <div className="ledger-section-title">Payment Receipt Ledger ({summary.transactions.length})</div>
            <table className="ledger-print-table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date</th>
                  <th>Mode</th>
                  <th className="text-right">Amount</th>
                  <th>Status</th>
                  <th>Fees Paid For</th>
                </tr>
              </thead>
              <tbody>
                {summary.transactions.map((txn) => (
                  <tr key={`print-txn-${txn.id}`}>
                    <td>{txn.receiptNo}</td>
                    <td>{txn.date}</td>
                    <td>{paymentModeLabel(txn, schoolProfile.currencySymbol)}</td>
                    <td className="text-right">{formatCurrency(txn.amount, schoolProfile.currencySymbol)}</td>
                    <td>{txn.isCancelled ? 'Cancelled' : 'Active'}</td>
                    <td>
                      {(txn.allocations || []).map((allocation) =>
                        `${getInstallmentDisplayName(allocation.headName, allocation.installmentNumber, allocation.totalInstallments, allocation.dueDate)}: ${formatCurrency(allocation.allocatedAmount, schoolProfile.currencySymbol)}`
                      ).join('; ') || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>, document.body)}
          <Dialog title={student.name} width="max-w-4xl" busy={busy} error={error} onClose={onClose}
            note={[student.className + (student.section ? ` ${student.section}` : ''), student.rollNo, student.phone, student.isActive === false ? 'Left school' : ''].filter(Boolean).join(' · ')}
            actions={<><button type="button" onClick={() => void exportLedgerExcel()} className={plainButton}><Download className="h-4 w-4" />Excel</button><button type="button" onClick={() => window.print()} className={plainButton}><Printer className="h-4 w-4" />Print</button>{onEdit && <button type="button" onClick={onEdit} className={plainButton}>Edit details and fees</button>}{onCollect && summary.totalDue > 0 && <button type="button" onClick={onCollect} className={primaryButton}>Collect fees</button>}</>}>
            <div className="space-y-6">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                {([['Due now', dueNow, dueNow > 0 ? 'text-rose-700' : 'text-emerald-800'], ['Left for the year', summary.totalDue, ''], ['Paid', summary.totalPaid, 'text-emerald-800'], ['Total fees', summary.totalPayable, '']] as [string, number, string][]).map(([label, value, tone]) => <div key={label}><dt className="text-sm font-semibold text-slate-500">{label}</dt><dd className={`text-xl font-extrabold tabular-nums ${tone}`}>{money(value)}</dd></div>)}
              </dl>
              {hasStandardFeeBaseline && summary.concession > 0 && <p className="text-sm text-slate-600">Class fee {money(summary.actualFees)}, reduced by {money(summary.concession)}.</p>}
              <section><h3 className="mb-2 text-base font-bold">Fees by month</h3>
                <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr><th className="px-3 py-2 font-semibold">Fee</th><th className="hidden px-3 py-2 font-semibold sm:table-cell">Due date</th><th className="px-3 py-2 text-right font-semibold">Fee</th><th className="px-3 py-2 text-right font-semibold">Paid</th><th className="px-3 py-2 text-right font-semibold">Left</th></tr></thead>
                  <tbody className="divide-y divide-slate-200">{[...visibleInstallments].sort(compareOfficialInstallmentOrder).map((item) => { const late = item.balanceAmount > 0 && !!asOfDate && item.dueDate <= asOfDate; return <tr key={item.id}><td className="px-3 py-2 font-semibold">{getShortInstallmentName(item.headName, item.installmentNumber, item.totalInstallments, item.dueDate)}</td><td className="hidden whitespace-nowrap px-3 py-2 text-slate-600 sm:table-cell">{formatDate(item.dueDate)}</td><td className="px-3 py-2 text-right tabular-nums">{money(item.amount)}</td><td className="px-3 py-2 text-right tabular-nums text-emerald-800">{item.paidAmount > 0 ? money(item.paidAmount) : '–'}</td><td className={`px-3 py-2 text-right font-bold tabular-nums ${late ? 'text-rose-700' : ''}`}>{item.balanceAmount > 0 ? money(item.balanceAmount) : <span className="font-semibold text-emerald-800">Paid</span>}</td></tr>; })}</tbody></table></div>
              </section>
              <section><h3 className="mb-2 text-base font-bold">Receipts</h3>
                {!summary.transactions.length ? <p className="text-sm text-slate-500">No payment yet.</p> : <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">{summary.transactions.map((txn) => { const split = (txn.allocations || []).reduce((sum, item) => sum + Number(item.allocatedAmount || 0), 0), loose = Math.max(0, Number(txn.amount || 0) - split); return (
                  <li key={txn.id} className="px-3.5 py-3"><div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1"><div className={`font-bold ${txn.isCancelled ? 'text-slate-500 line-through' : ''}`}><span className="tabular-nums">{money(txn.amount)}</span> <span className="text-sm font-semibold text-slate-600">{paymentModeLabel(txn, schoolProfile.currencySymbol)} · {formatDate(String(txn.date).split(' ')[0])} · {txn.receiptNo}</span></div>
                      {txn.isCancelled ? <div className="text-sm font-semibold text-rose-700">Cancelled{txn.cancellationReason ? `: ${txn.cancellationReason}` : ''}</div> : <div className="text-sm text-slate-500">{[feeLines(txn), loose > 0.01 ? `Not split by month: ${money(loose)}` : '', txn.referenceNo ? `Ref ${txn.referenceNo}` : '', txn.remarks].filter(Boolean).join(' · ')}</div>}</div>
                    {!txn.isCancelled && <div className="flex gap-2"><button type="button" onClick={() => onPrintReceipt(txn)} className={plainButton}><Printer className="h-4 w-4" />Receipt</button>{onCancelReceipt && <button type="button" onClick={() => { setCancellingTxnId(txn.id); setCancelReason(''); setError(''); }} aria-label={`Cancel receipt ${txn.receiptNo}`} title="Cancel receipt" className={`${plainButton} text-rose-700`}><Ban className="h-4 w-4" /></button>}</div>}
                  </div>
                    {cancellingTxnId === txn.id && !txn.isCancelled && <form onSubmit={(event) => void cancelReceipt(event, txn.id)} className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-rose-50 p-3"><label className="field-label min-w-[200px] flex-1">Why is this receipt cancelled? {money(txn.amount)} goes back to dues.<input autoFocus value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} className="field-input" /></label><button type="button" onClick={() => setCancellingTxnId(null)} disabled={busy} className={plainButton}>Keep it</button><button type="submit" disabled={busy || !cancelReason.trim()} className="min-h-10 cursor-pointer rounded-lg bg-rose-700 px-4 text-sm font-bold text-white disabled:opacity-40">{busy ? 'Cancelling…' : 'Cancel receipt'}</button></form>}
                  </li>); })}</ul>}
              </section>
            </div>
          </Dialog>
    </>
  );
};
