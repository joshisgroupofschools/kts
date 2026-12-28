import React, { useEffect, useRef } from 'react';
import { PaymentTransaction, SchoolProfile, Student } from '../types';
import { formatCurrency, formatDate, numberToWords } from '../utils/numberToWords';
import { compareOfficialInstallmentOrder, getInstallmentDisplayName } from '../utils/installmentFormatter';
import { Printer, X } from 'lucide-react';
import { primaryButton } from './Dialog';
import { getKolkataToday } from '../utils/dateUtils';

// The same rules draw the receipt on the screen and on paper. Sizes follow the
// width of one copy, so it stays readable on a phone.
const RECEIPT_CSS = `
.rcpt-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; max-width: 1000px; margin: 0 auto; }
.rcpt { display: flex; flex-direction: column; min-width: 0; padding: 20px; border: 1px solid #b9c6d3; border-radius: 10px; background: #fff; color: #14243c; font-size: 12.5px; line-height: 1.4; font-variant-numeric: tabular-nums; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.rcpt * { box-sizing: border-box; }
.rcpt-top { display: flex; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 3px solid #087b59; }
.rcpt-top h3 { margin: 0; font-size: 18px; font-weight: 800; line-height: 1.2; }
.rcpt-top p { margin: 2px 0 0; color: #4d6480; font-size: 11.5px; }
.rcpt-copy { text-align: right; white-space: nowrap; color: #4d6480; font-size: 11.5px; }
.rcpt-copy b { display: block; color: #14243c; font-size: 14px; font-weight: 800; }
.rcpt-paid { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; margin: 12px 0; padding: 10px 14px; border-radius: 8px; background: #e9f6f0; }
.rcpt-paid b { font-size: 24px; font-weight: 800; line-height: 1.15; }
.rcpt-paid span { flex: 1 1 150px; min-width: 0; font-size: 11.5px; }
.rcpt-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; margin: 0 0 12px; }
.rcpt-facts div { min-width: 0; }
.rcpt-facts dt { color: #4d6480; font-size: 11px; }
.rcpt-facts dd { margin: 0; font-size: 13px; font-weight: 700; overflow-wrap: anywhere; }
.rcpt table { width: 100%; border-collapse: collapse; }
.rcpt th { padding: 5px 6px; border-bottom: 1px solid #14243c; color: #4d6480; font-size: 11px; font-weight: 700; text-align: left; }
.rcpt td { padding: 6px; border-bottom: 1px solid #dde6ef; vertical-align: top; }
.rcpt th:last-child, .rcpt td:last-child { text-align: right; white-space: nowrap; }
.rcpt td:last-child { font-weight: 700; }
.rcpt tbody td:first-child { text-transform: capitalize; }
.rcpt tbody td:nth-child(2) { color: #4d6480; white-space: nowrap; }
.rcpt tfoot td { border-top: 1px solid #14243c; border-bottom: 0; font-weight: 800; }
.rcpt-left { display: grid; grid-template-columns: 1fr 1fr; margin-top: 12px; border: 1px solid #b9c6d3; border-radius: 8px; }
.rcpt-left div { padding: 8px 12px; }
.rcpt-left div + div { border-left: 1px solid #b9c6d3; }
.rcpt-left span { display: block; color: #4d6480; font-size: 11px; }
.rcpt-left b { font-size: 15px; font-weight: 800; }
.rcpt-left .is-clear { grid-column: 1 / -1; color: #087b59; font-weight: 800; }
.rcpt-end { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-top: auto; padding-top: 34px; }
.rcpt-end p { margin: 0; color: #4d6480; font-size: 10.5px; line-height: 1.35; }
.rcpt-sign { flex: 0 0 auto; min-width: 130px; padding-top: 4px; border-top: 1px solid #14243c; text-align: center; font-size: 11px; font-weight: 700; }
.rcpt-void { margin: 12px 0 0; padding: 6px 12px; border: 2px solid #b3261e; border-radius: 8px; color: #b3261e; font-weight: 800; text-align: center; }
@media screen and (max-width: 760px) { .rcpt-pair { grid-template-columns: 1fr; } .rcpt-pair .rcpt + .rcpt { display: none; } .rcpt { padding: 16px 14px; font-size: 13px; } }
@media print {
  @page { size: A4 landscape; margin: 0; }
  .rcpt-pair { width: 297mm; height: 209mm; max-width: none; margin: 0; padding: 8mm; gap: 10mm; }
  .rcpt { height: 193mm; padding: 6mm; overflow: hidden; break-inside: avoid; }
}`;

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
  const money = (value: number) => formatCurrency(value, schoolProfile?.currencySymbol || '₹');
  const yearBalance = Math.max(0, totalBalance ?? remainingDueBalance);
  const nextDate = nextInstallmentDueDate !== undefined ? nextInstallmentDueDate : nextDueDate;
  const nextAmount = Math.min(yearBalance, nextInstallmentBalance && nextInstallmentBalance > 0 ? nextInstallmentBalance : yearBalance);
  const today = getKolkataToday();
  const allocations = [...(transaction.allocations || [])].sort(compareOfficialInstallmentOrder);
  // Some old receipts do not say which month the money was for.
  const notNamed = Math.max(0, Number(transaction.amount || 0) - allocations.reduce((sum, item) => sum + Number(item.allocatedAmount || 0), 0));
  const cash = Number(transaction.cashAmount || 0), online = Number(transaction.onlineAmount || 0);
  const reference = String(transaction.referenceNo || ''), digits = /^(Commitment|Rct)/.test(reference) ? '' : reference.replace(/\D/g, '');
  // Older receipts have the ID only in the note.
  const easebuzzId = (`${reference} ${transaction.remarks || ''}`.toUpperCase().match(/\bE\d[A-Z0-9]{7,}\b/) || [''])[0];
  const paidBy = cash > 0 && online > 0 ? `Cash ${money(cash)} + UPI ${money(online)}` : transaction.paymentMode === 'UPI' ? `UPI${digits.length >= 5 ? ` (ending ${digits.slice(-5)})` : ''}` : transaction.paymentMode === 'Link Payment' ? `Online${easebuzzId ? `, Easebuzz ID ${easebuzzId}` : ''}` : transaction.paymentMode;

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [onClose]);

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
    printDocument.write(`<!doctype html><html><head><meta charset="utf-8"><title>Fee Receipt</title>${stylesheets}<style>${RECEIPT_CSS} html, body { width: 297mm; height: 209mm; margin: 0; padding: 0; overflow: hidden; background: #fff; }</style></head><body></body></html>`);
    printDocument.close();
    const root = source.cloneNode(true) as HTMLDivElement;
    root.removeAttribute('id');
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

  const copy = (name: string) => (
    <article key={name} className="rcpt">
      <header className="rcpt-top">
        <div><h3>{schoolProfile.schoolName || 'Kakatiya School'}</h3><p>{['Boduppal, Hyderabad', schoolProfile.phone && `Phone ${schoolProfile.phone}`].filter(Boolean).join(' · ')}</p></div>
        <div className="rcpt-copy"><b>Fee receipt</b>{name}</div>
      </header>
      {transaction.isCancelled && <div className="rcpt-void">CANCELLED</div>}
      <div className="rcpt-paid"><b>{money(transaction.amount)}</b><span>{numberToWords(transaction.amount)}</span></div>
      <dl className="rcpt-facts">
        {[['Student', transaction.studentName], ['Class', [transaction.studentClass, transaction.studentRollNo && `Roll no ${transaction.studentRollNo}`].filter(Boolean).join(' · ')], ['Receipt no', transaction.receiptNo], ['Paid on', formatDate(transaction.date)], ['Paid by', paidBy], ...(transaction.remarks && !(transaction.paymentMode === 'Link Payment' && easebuzzId) ? [['Note', transaction.remarks]] : [])].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <table>
        <thead><tr><th>Paid for</th><th>Due date</th><th>Amount</th></tr></thead>
        <tbody>
          {allocations.map((item, index) => <tr key={index}><td>{getInstallmentDisplayName(item.headName, item.installmentNumber, item.totalInstallments, item.dueDate).toLowerCase()}</td><td>{formatDate(item.dueDate)}</td><td>{money(item.allocatedAmount)}</td></tr>)}
          {notNamed > 0.01 && <tr><td style={{ textTransform: 'none' }}>Fees (month not written on the old receipt)</td><td>–</td><td>{money(notNamed)}</td></tr>}
        </tbody>
        <tfoot><tr><td colSpan={2}>Total received</td><td>{money(transaction.amount)}</td></tr></tfoot>
      </table>
      <div className="rcpt-left">
        {yearBalance <= 0 ? <div className="is-clear">Full year fees are paid. Nothing is left to pay.</div> : <>
          <div><span>{nextDate ? `${nextDate < today ? 'Was due on' : 'Next payment by'} ${formatDate(nextDate)}` : 'Next payment'}</span><b>{money(nextAmount)}</b></div>
          <div><span>Left for the full year</span><b>{money(yearBalance)}</b></div>
        </>}
      </div>
      <footer className="rcpt-end">
        <p>{schoolProfile.receiptDisclaimer || 'Fees once paid are not refunded or transferred.'}<br />Balance as on {formatDate(today)}.</p>
        <div className="rcpt-sign">Accounts office</div>
      </footer>
    </article>
  );

  return (
    <div
      id="modal-dual-a5-receipt"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 overflow-y-auto"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-2xl shadow-2xl max-w-5xl w-full overflow-hidden my-4 print:border-none print:shadow-none print:m-0 print:p-0 print:max-w-none">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6 print:hidden">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-slate-900">Receipt {transaction.receiptNo}</h2>
            <p className="truncate text-sm text-slate-500">{transaction.studentName} · {transaction.studentClass} · {transaction.studentRollNo}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button id="btn-print-dual-receipt" type="button" onClick={handlePrint} title="Prints the parent and office copies on one page" className={`${primaryButton} inline-flex items-center gap-2`}><Printer className="h-4 w-4" />Print</button>
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><X className="h-5 w-5" /></button>
          </div>
        </div>

        <div className="bg-slate-100 p-3 sm:p-5 print:bg-white print:p-0">
          <div ref={receiptPrintRef} id="printable-receipt-area" className="rcpt-pair">{copy('Parent copy')}{copy('Office copy')}</div>
          <p className="mt-3 text-center text-sm text-slate-600 md:hidden print:hidden">Print gives the parent copy and the office copy on one page.</p>
        </div>

        <style>{`${RECEIPT_CSS}
          @media print { body * { visibility: hidden; } #printable-receipt-area, #printable-receipt-area * { visibility: visible; } #printable-receipt-area { position: fixed; inset: 0; } }
        `}</style>
      </div>
    </div>
  );
};
