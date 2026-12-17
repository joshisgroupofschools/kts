import React, { useRef } from 'react';
import { PaymentTransaction, SchoolProfile, Student } from '../types';
import { formatCurrency, formatDate, numberToWords } from '../utils/numberToWords';
import { compareOfficialInstallmentOrder, getInstallmentDisplayName } from '../utils/installmentFormatter';
import { CheckCircle2, ExternalLink, Printer, X } from 'lucide-react';

interface DualA5ReceiptModalProps {
  transaction: PaymentTransaction;
  student?: Student;
  schoolProfile: SchoolProfile;
  remainingDueBalance?: number;
  nextDueDate?: string | null;
  totalBalance?: number;
  nextInstallmentBalance?: number;
  nextInstallmentDueDate?: string | null;
  onClose: () => void;
}

export const DualA5ReceiptModal: React.FC<DualA5ReceiptModalProps> = ({
  transaction,
  student,
  schoolProfile,
  remainingDueBalance = 0,
  nextDueDate = null,
  totalBalance,
  nextInstallmentBalance,
  nextInstallmentDueDate,
  onClose,
}) => {
  const receiptPrintRef = useRef<HTMLDivElement>(null);
  const currencySymbol = schoolProfile?.currencySymbol || '₹';
  const amountInWords = numberToWords(transaction.amount);

  const displayTotalBalance = totalBalance !== undefined ? totalBalance : remainingDueBalance;
  const displayNextInstDue = nextInstallmentDueDate !== undefined ? nextInstallmentDueDate : nextDueDate;
  const displayNextInstBalance =
    nextInstallmentBalance !== undefined && nextInstallmentBalance > 0
      ? nextInstallmentBalance
      : displayTotalBalance > 0
      ? displayTotalBalance
      : 0;

  const schoolName = schoolProfile.schoolName || 'KAKATIYA SCHOOL BODUPPAL';
  const mappedAllocations = transaction.allocations || [];
  const mappedAllocationTotal = mappedAllocations.reduce(
    (sum, allocation) => sum + Number(allocation.allocatedAmount || 0),
    0
  );
  const unmappedPaymentAmount = Math.max(0, Number(transaction.amount || 0) - mappedAllocationTotal);
  const printableAllocations =
    unmappedPaymentAmount > 0.01
      ? [
          ...mappedAllocations,
          {
            installmentId: '__unmapped_historical_payment__',
            headName: 'Unmapped Historical Payment',
            installmentNumber: 1,
            totalInstallments: 1,
            dueDate: transaction.date,
            allocatedAmount: unmappedPaymentAmount,
          },
        ]
      : mappedAllocations;

  const handlePrint = () => {
    const source = receiptPrintRef.current;
    if (!source) return;
    const frame = document.createElement('iframe');
    frame.setAttribute('title', 'Fee receipt print preview');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(frame);
    const printDocument = frame.contentDocument;
    const printWindow = frame.contentWindow;
    if (!printDocument || !printWindow) {
      frame.remove();
      return;
    }
    const stylesheets = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
      .map((link) => `<link rel="stylesheet" href="${link.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`)
      .join('');
    printDocument.open();
    printDocument.write(`<!doctype html><html><head><meta charset="utf-8"><title>Fee Receipt</title>${stylesheets}<style>
      @page { size: A4 landscape; margin: 0; }
      * { box-sizing: border-box; }
      html, body { width: 297mm !important; height: 210mm !important; min-height: 210mm !important; max-height: 210mm !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; background: #fff !important; color: #000 !important; }
      #receipt-print-root { position: absolute; left: 6mm; top: 6mm; display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; width: 285mm; height: 198mm; margin: 0; padding: 3mm; overflow: hidden; background: #fff; }
      .receipt-single-box { height: 160mm !important; min-height: 0 !important; align-self: start !important; overflow: hidden !important; break-inside: avoid !important; border: 2px solid #000 !important; border-radius: 4px !important; padding: 5mm !important; box-shadow: none !important; color: #000 !important; background: #fff !important; font-size: 11.5px !important; line-height: 1.35 !important; display: flex !important; flex-direction: column !important; justify-content: flex-start !important; }
      .receipt-single-box h2 { font-size: 15px !important; line-height: 1.1 !important; }
      .receipt-single-box table { font-size: 10.5px !important; }
      .receipt-single-box th, .receipt-single-box td { padding-top: 1mm !important; padding-bottom: 1mm !important; }
    </style></head><body></body></html>`);
    printDocument.close();
    const root = source.cloneNode(true) as HTMLDivElement;
    root.removeAttribute('ref');
    root.removeAttribute('id');
    root.removeAttribute('class');
    root.id = 'receipt-print-root';
    printDocument.body.appendChild(root);
    let attempts = 0;
    const printWhenReady = () => {
      const links = Array.from(printDocument.querySelectorAll('link[rel="stylesheet"]'));
      const ready = links.every((link) => (link as HTMLLinkElement).sheet);
      if (ready || attempts++ > 80) {
        printWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
        printWindow.focus();
        printWindow.print();
        window.setTimeout(() => frame.remove(), 120_000);
      } else {
        window.setTimeout(printWhenReady, 100);
      }
    };
    printWhenReady();
  };

  const SingleReceiptCard = ({ copyType }: { copyType: 'PARENT COPY' | 'OFFICE COPY' }) => (
    <div className="receipt-single-box border-2 border-black bg-white p-5 rounded flex flex-col text-black text-[11.5px] leading-snug select-none shadow-none font-sans">
      <div>
        {/* School Header */}
        <div className="border-b-2 border-black pb-2.5 mb-2.5 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-black text-black uppercase tracking-tight leading-tight">
              {schoolName}
            </h2>
            <p className="text-[10px] text-gray-700 font-medium">
              Boduppal, Hyderabad • Phone: {schoolProfile.phone || '98480xxxxx'}
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="inline-block px-2 py-0.5 border border-black bg-gray-100 font-black text-[10px] uppercase tracking-wider text-black rounded-xs">
              {copyType}
            </span>
          </div>
        </div>

        {/* Student & Receipt Metadata */}
        <div className="border border-black mb-2.5 divide-y divide-black text-[11px]">
          <div className="grid grid-cols-2 divide-x divide-black bg-gray-50">
            <div className="p-1 px-2">
              <span className="text-gray-600 font-semibold">Receipt No: </span>
              <strong className="font-mono font-black text-black">
                {transaction.receiptNo}
              </strong>
            </div>
            <div className="p-1 px-2">
              <span className="text-gray-600 font-semibold">Payment Date: </span>
              <strong className="font-bold text-black">{formatDate(transaction.date)}</strong>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-x divide-black">
            <div className="p-1 px-2">
              <span className="text-gray-600 font-semibold">Student Name: </span>
              <strong className="font-black text-black">{transaction.studentName}</strong>
            </div>
            <div className="p-1 px-2">
              <span className="text-gray-600 font-semibold">Class: </span>
              <strong className="font-black text-black">{transaction.studentClass}</strong>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-x divide-black bg-gray-50">
            <div className="p-1 px-2">
              <span className="text-gray-600 font-semibold">Roll No: </span>
              <strong className="font-mono font-black text-black">#{transaction.studentRollNo}</strong>
            </div>
            <div className="p-1 px-2">
              <span className="text-gray-600 font-semibold">Payment Mode: </span>
              <strong className="font-mono font-black text-black">
                {(() => {
                  if ((Number(transaction.cashAmount || 0) + Number(transaction.onlineAmount || 0)) > 0) {
                    const parts = [];
                    if (Number(transaction.cashAmount || 0) > 0) parts.push(`Cash ${formatCurrency(Number(transaction.cashAmount), currencySymbol)}`);
                    if (Number(transaction.onlineAmount || 0) > 0) parts.push(`UPI ${formatCurrency(Number(transaction.onlineAmount), currencySymbol)}`);
                    return parts.join(' + ');
                  }
                  if (transaction.paymentMode === 'UPI') {
                    const rawRef = transaction.referenceNo || '';
                    const isInvalidRef = rawRef.startsWith('Commitment') || rawRef.startsWith('Rct') || rawRef.length < 5;
                    const ref = isInvalidRef ? '' : rawRef.replace(/\D/g, '');
                    const last5 = ref.length >= 5 ? ref.slice(-5) : 'XXXXX';
                    return `UPI (${last5})`;
                  }
                  return transaction.paymentMode.toUpperCase();
                })()}
              </strong>
            </div>
          </div>
        </div>

        {/* Allocations Table with Standardized Installment Names */}
        <div className="border border-black mb-2.5 overflow-hidden">
          <table className="w-full text-left text-[11px] border-collapse">
            <thead className="bg-gray-100 border-b border-black text-black font-black text-[10px] uppercase">
              <tr>
                <th className="py-1 px-2 border-r border-black w-7 text-center">#</th>
                <th className="py-1 px-2 border-r border-black">Fee Particulars</th>
                <th className="py-1 px-2 border-r border-black text-center w-24">Due Date</th>
                <th className="py-1 px-2 text-right w-24">Amount ({currencySymbol})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black font-mono text-[10.5px]">
              {[...printableAllocations].sort(compareOfficialInstallmentOrder).map((alloc, idx) => {
                const displayName =
                  alloc.installmentId === '__unmapped_historical_payment__'
                    ? 'UNMAPPED HISTORICAL PAYMENT – FEE NOT ASSIGNED'
                    : getInstallmentDisplayName(
                        alloc.headName,
                        alloc.installmentNumber,
                        alloc.totalInstallments,
                        alloc.dueDate
                      );

                return (
                  <tr key={idx} className="hover:bg-gray-50">
                    <td className="py-1 px-2 border-r border-black text-center text-gray-600 font-medium">
                      {idx + 1}
                    </td>
                    <td className="py-1 px-2 border-r border-black font-sans font-bold text-black">
                      {displayName}
                    </td>
                    <td className="py-1 px-2 border-r border-black text-center text-gray-700">
                      {formatDate(alloc.dueDate || transaction.date)}
                    </td>
                    <td className="py-1 px-2 text-right font-black text-black">
                      {formatCurrency(alloc.allocatedAmount, currencySymbol)}
                    </td>
                  </tr>
                );
              })}

              {/* Total Row */}
              <tr className="bg-gray-100 border-t-2 border-black font-black text-black text-xs">
                <td colSpan={3} className="py-1.5 px-2 font-sans text-right uppercase tracking-wider">
                  Total Amount Received:
                </td>
                <td className="py-1.5 px-2 text-right font-mono font-black text-black">
                  {formatCurrency(transaction.amount, currencySymbol)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Amount in Words */}
        <div className="border border-dashed border-black p-2 px-2.5 bg-gray-50 text-[10px] text-black mb-2.5">
          <span className="font-bold">Amount in Words: </span>
          <span className="italic font-semibold">{amountInWords}</span>
        </div>

        {/* REQUIRED 3 SUMMARY ITEMS: NEXT INSTALMENT BALANCE, NEXT INSTALMENT DUE DATE, TOTAL BALANCE */}
        <div className="border-2 border-black p-2.5 bg-gray-50 mb-2.5">
          <div className="grid grid-cols-3 gap-2 text-center divide-x divide-black">
            <div className="pr-1 text-left">
              <span className="text-[9px] font-black uppercase text-gray-600 block">
                NEXT INSTALMENT BALANCE
              </span>
              <strong className="font-mono font-black text-black text-[11.5px]">
                {displayNextInstBalance > 0
                  ? formatCurrency(displayNextInstBalance, currencySymbol)
                  : '₹0'}
              </strong>
            </div>

            <div className="px-1 text-center">
              <span className="text-[9px] font-black uppercase text-gray-600 block">
                NEXT INSTALMENT DUE DATE
              </span>
              <strong className="font-bold text-black text-[11px]">
                {displayNextInstDue ? formatDate(displayNextInstDue) : 'N/A (Cleared)'}
              </strong>
            </div>

            <div className="pl-1 text-right">
              <span className="text-[9px] font-black uppercase text-gray-600 block">
                TOTAL BALANCE
              </span>
              <strong className="font-mono font-black text-black text-[12px]">
                {formatCurrency(displayTotalBalance, currencySymbol)}
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Footer & Authorised Signatory */}
      <div className="pt-4 border-t border-black mt-5">
        <p className="text-[8.5px] text-gray-600 leading-tight mb-3">
          {schoolProfile.receiptDisclaimer ||
            'Note: Fees once paid are non-refundable & non-transferable. Official computer-generated receipt.'}
        </p>

        <div className="flex items-end justify-between text-[10px] pt-6 px-1">
          <div className="text-[8.5px] text-gray-500 font-mono">
            {transaction.remarks ? `Note: ${transaction.remarks}` : ''}
          </div>
          <div className="text-center">
            <div className="border-t-2 border-black w-36 pt-1 font-black text-black uppercase tracking-tight text-[10px]">
              Authorised Signatory
            </div>
            <span className="text-[8px] text-gray-500 font-medium">(Accounts Officer)</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      id="modal-dual-a5-receipt"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl shadow-2xl max-w-5xl w-full overflow-hidden my-4 print:border-none print:shadow-none print:m-0 print:p-0 print:max-w-none">
        {/* Modal Controls Bar (Hidden during print) */}
        <div className="bg-slate-900 text-white px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 print:hidden">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <span>Official Fee Receipt</span>
                <span className="font-mono text-emerald-400 font-bold">#{transaction.receiptNo}</span>
              </h2>
              <p className="text-[11px] text-slate-400">
                {transaction.studentName} (#{transaction.studentRollNo}) • {transaction.studentClass}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Primary Print Button */}
            <button
              id="btn-print-dual-receipt"
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer active:scale-95"
              title="Print two A5 copies on one landscape sheet"
            >
              <Printer className="w-4 h-4" />
              <span>Print Official Receipt</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Dual A5 Area - exact 2-column landscape layout preserved in preview and print */}
        <div className="p-4 sm:p-6 bg-slate-100 dark:bg-slate-950 overflow-x-auto print:p-0 print:bg-white print:overflow-visible">
          <div
            ref={receiptPrintRef}
            id="printable-receipt-area"
            className="receipt-grid-container grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl mx-auto print:grid-cols-2 print:gap-4 print:max-w-none print:w-full"
          >
            <SingleReceiptCard copyType="PARENT COPY" />
            <SingleReceiptCard copyType="OFFICE COPY" />
          </div>
        </div>

        {/* Print Stylesheet guaranteeing 1:1 identical appearance */}
        <style>{`
          @media print {
            html,
            body {
              width: 297mm !important;
              height: 210mm !important;
              min-height: 210mm !important;
              max-height: 210mm !important;
              margin: 0 !important;
              padding: 0 !important;
              overflow: hidden !important;
            }
            body {
              background: #ffffff !important;
              color: #000000 !important;
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif !important;
              position: relative !important;
            }
            body * {
              visibility: hidden;
            }
            #printable-receipt-area, #printable-receipt-area * {
              visibility: visible !important;
            }
            #printable-receipt-area {
              position: absolute !important;
              left: 6mm !important;
              top: 6mm !important;
              width: 285mm !important;
              height: 198mm !important;
              margin: 0 !important;
              padding: 3mm !important;
              background: #ffffff !important;
              display: grid !important;
              grid-template-columns: 1fr 1fr !important;
              gap: 3mm !important;
              box-sizing: border-box !important;
            }
            .receipt-single-box {
              border: 2px solid #000000 !important;
              background: #ffffff !important;
              color: #000000 !important;
              padding: 5mm !important;
              border-radius: 4px !important;
              box-shadow: none !important;
              page-break-inside: avoid !important;
              overflow: hidden !important;
              font-size: 11.5px !important;
              line-height: 1.35 !important;
              align-self: start !important;
              min-height: 0 !important;
              height: 160mm !important;
              display: flex !important;
              flex-direction: column !important;
              justify-content: flex-start !important;
            }
            .receipt-single-box h2 {
              font-size: 15px !important;
              line-height: 1.1 !important;
            }
            .receipt-single-box table {
              font-size: 10.5px !important;
            }
            .receipt-single-box th,
            .receipt-single-box td {
              padding-top: 1mm !important;
              padding-bottom: 1mm !important;
            }
            @page {
              size: A4 landscape;
              margin: 0;
            }
          }
        `}</style>
      </div>
    </div>
  );
};
