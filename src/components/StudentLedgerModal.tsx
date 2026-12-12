import React, { useState } from 'react';
import {
  PaymentTransaction,
  SchoolProfile,
  Student,
  StudentFinancialSummary,
} from '../types';
import { formatCurrency, formatDate } from '../utils/numberToWords';
import { compareOfficialInstallmentOrder, getInstallmentDisplayName } from '../utils/installmentFormatter';

const paymentModeLabel = (txn: PaymentTransaction, currencySymbol: string) => {
  if ((Number(txn.cashAmount || 0) + Number(txn.onlineAmount || 0)) > 0) {
    const parts = [];
    if (Number(txn.cashAmount || 0) > 0) parts.push(`Cash ${formatCurrency(Number(txn.cashAmount), currencySymbol)}`);
    if (Number(txn.onlineAmount || 0) > 0) parts.push(`Online ${formatCurrency(Number(txn.onlineAmount), currencySymbol)}`);
    return parts.join(' + ');
  }
  return txn.paymentMode;
};
import {
  AlertOctagon,
  ArrowRight,
  Ban,
  Calendar,
  CheckCircle,
  FileSpreadsheet,
  FileText,
  History,
  Layers,
  Printer,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react';

interface StudentLedgerModalProps {
  asOfDate?: string;
  student: Student;
  summary: StudentFinancialSummary;
  schoolProfile: SchoolProfile;
  onClose: () => void;
  onPrintReceipt: (transaction: PaymentTransaction) => void;
  onCancelReceipt: (transactionId: string, reason: string) => Promise<void>;
}

export const StudentLedgerModal: React.FC<StudentLedgerModalProps> = ({
  asOfDate,
  student,
  summary,
  schoolProfile,
  onClose,
  onPrintReceipt,
  onCancelReceipt,
}) => {
  const hasStandardFeeBaseline = !schoolProfile.schoolName.toLowerCase().includes('sri gayatri');
  const [cancellingTxnId, setCancellingTxnId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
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

  const handleConfirmCancel = async (txnId: string) => {
    if (!cancelReason.trim()) {
      alert('Please provide a mandatory reason for cancelling/voiding this receipt.');
      return;
    }
    await onCancelReceipt(txnId, cancelReason.trim());
    setCancellingTxnId(null);
    setCancelReason('');
  };

  return (
    <div id="modal-student-ledger" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-4xl w-full overflow-hidden my-6 animate-in fade-in zoom-in-95 duration-150">
        <div className="ledger-print-sheet print-only hidden">
          <div className="ledger-print-header">
            <div>
              <div className="ledger-school-name">{schoolProfile.schoolName || 'KAKATIYA SCHOOL BODUPPAL'}</div>
              <div>Student Ledger Statement â€¢ Generated till {asOfDate ? formatDate(asOfDate) : 'current date'}</div>
            </div>
            <div className="ledger-print-title">A4 LEDGER</div>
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
            <div className="ledger-section-title">Assigned Installment Schedule ({visibleInstallments.length})</div>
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
                              `Rcpt ${payment.receiptNo} â€¢ ${formatDate(payment.date.split(' ')[0])} â€¢ ${formatCurrency(payment.amount, schoolProfile.currencySymbol)}`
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
        </div>

        <div className="ledger-screen">
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-500/20 text-blue-400 border border-blue-500/30">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100 flex items-center gap-2">
                Student Financial Ledger & Audit Trail
              </h2>
              <p className="text-xs text-slate-400">
                {student.name} â€¢ Roll #{student.rollNo} â€¢ {student.className} ({student.section || 'A'})
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
              title="Print full student ledger"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Ledger</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-5 text-xs text-slate-700 dark:text-slate-300 max-h-[80vh] overflow-y-auto">
          <div className="print-only hidden">
            <div className="text-center border-b-2 border-black pb-2 mb-2">
              <div className="text-sm font-black uppercase">{schoolProfile.schoolName || 'KTS Boduppal Fees ERP Software'}</div>
              <div className="text-[9px] font-bold">Student Ledger Statement</div>
              <div className="text-[8px]">Generated till {asOfDate ? formatDate(asOfDate) : 'current date'}</div>
            </div>
            <div className="grid grid-cols-4 gap-1 text-[8px] mb-2">
              <div><strong>Student:</strong> {student.name}</div>
              <div><strong>Roll:</strong> {student.rollNo}</div>
              <div><strong>Class:</strong> {student.className} ({student.section || 'A'})</div>
              <div><strong>Phone:</strong> {student.phone || '-'}</div>
            </div>
          </div>

          {/* Top Key Financial Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
            <div>
              <span className="text-[10px] text-slate-500 block uppercase font-medium">{hasStandardFeeBaseline ? 'Actual Fees' : 'Committed School Fees'}</span>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-200 font-mono">
                {formatCurrency(hasStandardFeeBaseline ? summary.actualFees : summary.committedFees, schoolProfile.currencySymbol)}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-emerald-600 block uppercase font-medium">Concession</span>
              <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                {hasStandardFeeBaseline ? formatCurrency(summary.concession, schoolProfile.currencySymbol) : 'Not supplied'}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-500 block uppercase font-medium">Other / Misc Fees</span>
              <span className="text-sm font-bold text-slate-800 dark:text-slate-200 font-mono">
                {formatCurrency(summary.otherFees, schoolProfile.currencySymbol)}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-700 dark:text-slate-300 block uppercase font-bold">Total Payable</span>
              <span className="text-sm font-extrabold text-slate-900 dark:text-white font-mono">
                {formatCurrency(summary.totalPayable, schoolProfile.currencySymbol)}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-emerald-600 block uppercase font-bold">Total Paid</span>
              <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 font-mono">
                {formatCurrency(summary.totalPaid, schoolProfile.currencySymbol)}
              </span>
            </div>
            <div className="bg-rose-50 dark:bg-rose-950/40 p-1.5 rounded-lg border border-rose-200 dark:border-rose-800">
              <span className="text-[10px] text-rose-700 dark:text-rose-300 block uppercase font-bold">Net Balance Due</span>
              <span className="text-sm font-extrabold text-rose-600 dark:text-rose-400 font-mono">
                {formatCurrency(summary.totalDue, schoolProfile.currencySymbol)}
              </span>
            </div>
          </div>



          <div className="mb-3 flex justify-end"><button type="button" onClick={exportLedgerExcel} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"><FileSpreadsheet className="w-4 h-4"/> Download Excel</button></div>
          {/* Section 1: Assigned Installment Schedule Tracker */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs no-print">
            <div className="bg-slate-100 dark:bg-slate-800 px-4 py-2.5 flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-600" />
                Assigned Installments Schedule ({visibleInstallments.length} Total)
              </span>
              {summary.nextDueDate && (
                <span className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  Next Due: {formatDate(summary.nextDueDate)}
                </span>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/40 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="py-2 px-3">Fee Head & Inst #</th>
                    <th className="py-2 px-3">Due Date</th>
                    <th className="py-2 px-3 text-right">Scheduled Amount</th>
                    <th className="py-2 px-3 text-right">Amount Paid</th>
                    <th className="py-2 px-3 text-right">Balance Due</th>
                    <th className="py-2 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {[...visibleInstallments].sort(compareOfficialInstallmentOrder).map((inst) => {
                    const isOverdue =
                      inst.balanceAmount > 0 &&
                      !!asOfDate && inst.dueDate < asOfDate;

                    return (
                      <tr
                        key={inst.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/30 ${
                          inst.status === 'paid'
                            ? 'bg-emerald-50/20'
                            : isOverdue
                            ? 'bg-rose-50/30 font-medium'
                            : ''
                        }`}
                      >
                        <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-200">
                          {getInstallmentDisplayName(
                            inst.headName,
                            inst.installmentNumber,
                            inst.totalInstallments,
                            inst.dueDate
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-400">
                          <span className={isOverdue ? 'text-rose-600 font-bold' : ''}>
                            {formatDate(inst.dueDate)} {isOverdue && '(Overdue)'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-700 dark:text-slate-300">
                          {formatCurrency(inst.amount, schoolProfile.currencySymbol)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-emerald-600 font-semibold">
                          {formatCurrency(inst.paidAmount, schoolProfile.currencySymbol)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 dark:text-white">
                          {formatCurrency(inst.balanceAmount, schoolProfile.currencySymbol)}
                        </td>
                        <td className="py-2 px-3 text-center">
                          {inst.status === 'paid' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300">
                              Cleared
                            </span>
                          ) : inst.status === 'partial' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300">
                              Partial
                            </span>
                          ) : (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                isOverdue
                                  ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300'
                                  : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {isOverdue ? 'Overdue' : 'Unpaid'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2: Payment Transactions & Receipt Audit History */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
            <div className="bg-slate-100 dark:bg-slate-800 px-4 py-2.5 flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <History className="w-4 h-4 text-indigo-600" />
                Payment Transactions & Receipt History ({summary.transactions.length} Records)
              </span>
            </div>

            {summary.transactions.length === 0 ? (
              <div className="p-6 text-center text-slate-400 italic">
                No payments recorded yet for this student.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {summary.transactions.map((txn) => (
                  <div
                    key={txn.id}
                    className={`p-3.5 ${
                      txn.isCancelled
                        ? 'bg-rose-50/40 dark:bg-rose-950/20 opacity-70 line-through'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div
                          className={`p-2 rounded-lg font-mono font-bold text-xs ${
                            txn.isCancelled
                              ? 'bg-rose-200 text-rose-800 dark:bg-rose-900 dark:text-rose-200'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          }`}
                        >
                          {txn.receiptNo}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 dark:text-white text-sm font-mono">
                              {formatCurrency(txn.amount, schoolProfile.currencySymbol)}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                              {paymentModeLabel(txn, schoolProfile.currencySymbol)}
                            </span>
                            {txn.isCancelled && (
                              <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                VOID / CANCELLED
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                            <span>ðŸ“… {txn.date}</span>
                            {txn.referenceNo && <span>â€¢ Ref: {txn.referenceNo}</span>}
                            {txn.remarks && <span>â€¢ Note: {txn.remarks}</span>}
                          </div>
                          {(() => {
                            const allocationTotal = (txn.allocations || []).reduce(
                              (sum, allocation) => sum + Number(allocation.allocatedAmount || 0),
                              0
                            );
                            const unmappedAmount = Math.max(0, Number(txn.amount || 0) - allocationTotal);
                            return unmappedAmount > 0.01 ? (
                              <div className="mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                Unmapped historical payment â€“ fee not assigned: {formatCurrency(unmappedAmount, schoolProfile.currencySymbol)}
                              </div>
                            ) : null;
                          })()}
                        </div>
                      </div>

                      {/* Action Controls for this Receipt */}
                      <div className="flex items-center gap-2 no-print">
                        {!txn.isCancelled && (
                          <>
                            <button
                              type="button"
                              onClick={() => onPrintReceipt(txn)}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-300 dark:border-slate-700"
                              title="Print Dual A5 Copy"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Reprint</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setCancellingTxnId(txn.id)}
                              className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors border border-rose-200 dark:border-rose-800"
                              title="Cancel / Void Receipt and Reverse Installment Balances"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Void Receipt</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Cancellation confirmation drawer */}
                    {cancellingTxnId === txn.id && (
                      <div className="mt-3 p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 rounded-xl space-y-2 text-rose-900 dark:text-rose-200 no-print">
                        <div className="flex items-center gap-2 font-bold text-xs">
                          <AlertOctagon className="w-4 h-4 text-rose-600" />
                          <span>Confirm Receipt Voiding ({txn.receiptNo})</span>
                        </div>
                        <p className="text-[11px] text-rose-700 dark:text-rose-300">
                          Voiding this receipt will deduct {formatCurrency(txn.amount)} from collected revenue and roll the installments back to unpaid/due balance.
                        </p>
                        <div>
                          <label className="block text-[11px] font-bold mb-1">
                            Mandatory Cancellation Reason (e.g., Cheque bounced / Data entry typo):
                          </label>
                          <input
                            type="text"
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            placeholder="Type reason here..."
                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-lg text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingTxnId(null);
                              setCancelReason('');
                            }}
                            className="px-3 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-semibold"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmCancel(txn.id)}
                            className="px-3 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-bold shadow-xs"
                          >
                            Confirm Void & Reverse
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="print-only hidden border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
            <div className="bg-slate-100 dark:bg-slate-800 px-4 py-2.5 font-bold">
              Payment Receipt Ledger ({summary.transactions.length} Records)
            </div>
            <table className="w-full text-left text-xs">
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
                  <tr key={txn.id}>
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
        </div>

        {/* Footer */}
        <div className="bg-slate-50 dark:bg-slate-800/80 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end no-print">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-700 dark:hover:bg-slate-600 rounded-xl font-bold text-xs transition-colors"
          >
            Close Ledger
          </button>
        </div>
        </div>
      </div>
    </div>
  );
};
