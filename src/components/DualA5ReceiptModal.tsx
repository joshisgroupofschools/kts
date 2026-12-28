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
.rcpt-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 0 auto; }
.rcpt { display: flex; flex-direction: column; min-width: 0; padding: 14px 16px 12px; border: 1px solid #b9c6d3; border-radius: 6px; background: #fff; color: #14243c; font-size: 12px; line-height: 1.35; font-variant-numeric: tabular-nums; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.rcpt-pair, .rcpt, .rcpt * { box-sizing: border-box; }
.rcpt-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 8px; border-bottom: 2px solid #14243c; }
.rcpt-top h3 { margin: 0; font-size: 17px; font-weight: 800; line-height: 1.2; }
.rcpt-top p { margin: 1px 0 0; color: #4d6480; font-size: 11px; }
.rcpt-copy { text-align: right; white-space: nowrap; color: #4d6480; font-size: 11px; }
.rcpt-copy b { display: block; color: #14243c; font-size: 14px; font-weight: 800; }
.rcpt-facts { display: grid; grid-template-columns: 1.25fr 1fr 1fr; margin: 10px 0; border: 1px solid #ccd7e2; border-radius: 5px; overflow: hidden; }
.rcpt-facts div { min-width: 0; padding: 4px 9px 5px; border-right: 1px solid #dde6ef; border-bottom: 1px solid #dde6ef; margin: 0 -1px -1px 0; }
.rcpt-facts .is-wide { grid-column: 1 / -1; }
.rcpt-facts dt { color: #4d6480; font-size: 10.5px; }
.rcpt-facts dd { margin: 0; font-size: 12.5px; font-weight: 700; overflow-wrap: anywhere; }
.rcpt table { width: 100%; border-collapse: collapse; }
.rcpt th { padding: 4px 9px; border-bottom: 1px solid #b9c6d3; background: #eff4f9; color: #33506f; font-size: 11px; font-weight: 700; text-align: left; }
.rcpt td { padding: 5px 9px; border-bottom: 1px solid #dde6ef; vertical-align: top; }
.rcpt th:last-child, .rcpt td:last-child { text-align: right; white-space: nowrap; }
.rcpt td:last-child { font-weight: 700; }
.rcpt tbody td:first-child { text-transform: capitalize; }
.rcpt tbody td:nth-child(2) { white-space: nowrap; }
.rcpt tfoot td { padding-top: 6px; border-top: 1px solid #14243c; border-bottom: 1px solid #14243c; font-size: 12px; font-weight: 800; }
.rcpt tfoot td:last-child { font-size: 17px; line-height: 1.1; }
.rcpt tfoot small { display: block; color: #4d6480; font-size: 11px; font-weight: 600; }
.rcpt-left { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 16px; padding: 7px 9px; font-size: 12px; }
.rcpt-left b { font-weight: 800; }
.rcpt-end { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-top: auto; padding-top: 24px; }
.rcpt-end p { margin: 0; color: #4d6480; font-size: 10.5px; line-height: 1.35; }
.rcpt-sign { flex: 0 0 auto; min-width: 120px; padding-top: 3px; border-top: 1px solid #14243c; text-align: center; font-size: 11px; font-weight: 700; }
.rcpt-void { margin: 8px 0 0; padding: 4px 12px; border: 2px solid #b3261e; border-radius: 6px; color: #b3261e; font-weight: 800; text-align: center; }
@media screen and (max-width: 760px) { .rcpt-pair { grid-template-columns: 1fr; } .rcpt-pair .rcpt + .rcpt { display: none; } .rcpt { padding: 14px 12px; } .rcpt-facts { grid-template-columns: 1fr 1fr; } .rcpt-facts div:first-child, .rcpt-facts div:nth-child(6) { grid-column: 1 / -1; } }
@media print {
  @page { size: A4 landscape; margin: 0; }
  .rcpt-pair { width: 297mm; height: 209mm; max-width: none; align-items: start; margin: 0; padding: 8mm; gap: 10mm; }
  .rcpt { min-height: 110mm; max-height: 193mm; padding: 6mm; font-size: 13px; overflow: hidden; break-inside: avoid; }
  .rcpt-facts { margin: 14px 0; } .rcpt-facts div { padding: 6px 9px; } .rcpt-facts dd { font-size: 13.5px; } .rcpt td { padding: 7px 9px; } .rcpt-left { padding: 10px 9px; font-size: 13px; } .rcpt-end { padding-top: 48px; }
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
  const paidBy = cash > 0 && online > 0 ? `Cash ${money(cash)} + UPI ${money(online)}` : transaction.paymentMode === 'UPI' ? `UPI${digits.length >= 5 ? ` (ending ${digits.slice(-5)})` : ''}` : transaction.paymentMode === 'Link Payment' ? 'Online' : transaction.paymentMode;
  const remarks = transaction.paymentMode === 'Link Payment' && easebuzzId && !String(transaction.remarks || '').toUpperCase().includes(easebuzzId) ? [`Easebuzz ID ${easebuzzId}`, transaction.remarks].filter(Boolean).join(', ') : transaction.remarks;
  const facts: [string, React.ReactNode][] = [['Student', transaction.studentName], ['Class', transaction.studentClass], ['Admission no', transaction.studentRollNo || '-'], ['Receipt no', transaction.receiptNo], ['Date', formatDate(transaction.date)], ['Paid by', paidBy]];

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
      <dl className="rcpt-facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        {remarks && <div className="is-wide"><dt>Remarks</dt><dd>{remarks}</dd></div>}
      </dl>
      <table>
        <thead><tr><th>Paid for</th><th>Due date</th><th>Amount</th></tr></thead>
        <tbody>
          {allocations.map((item, index) => <tr key={index}><td>{getInstallmentDisplayName(item.headName, item.installmentNumber, item.totalInstallments, item.dueDate).toLowerCase()}</td><td>{formatDate(item.dueDate)}</td><td>{money(item.allocatedAmount)}</td></tr>)}
          {notNamed > 0.01 && <tr><td style={{ textTransform: 'none' }}>Fees (month not written on the old receipt)</td><td>–</td><td>{money(notNamed)}</td></tr>}
        </tbody>
        <tfoot><tr><td colSpan={2}>Total received<small>{numberToWords(transaction.amount)}</small></td><td>{money(transaction.amount)}</td></tr></tfoot>
      </table>
      <div className="rcpt-left">
        {yearBalance <= 0 ? <b>Full year fees are paid. Nothing is left to pay.</b> : <>
          <span>{nextDate ? `${nextDate < today ? 'Was due on' : 'Next payment by'} ${formatDate(nextDate)}` : 'Next payment'}: <b>{money(nextAmount)}</b></span>
          <span>Left for the full year: <b>{money(yearBalance)}</b></span>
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-3"
    >
      <div role="dialog" aria-modal="true" aria-label={`Receipt ${transaction.receiptNo}`} className="flex max-h-[96dvh] w-full max-w-[1060px] flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:max-h-full sm:rounded-2xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-2 print:hidden">
          <div className="min-w-0 sm:flex sm:items-baseline sm:gap-3">
            <h2 className="truncate text-base font-extrabold text-slate-900">Receipt {transaction.receiptNo}</h2>
            <p className="truncate text-sm text-slate-500">{transaction.studentName}, {transaction.studentClass}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button id="btn-print-dual-receipt" type="button" onClick={handlePrint} title="Prints the parent and office copies on one page" className={`${primaryButton} inline-flex items-center gap-2`}><Printer className="h-4 w-4" />Print</button>
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><X className="h-5 w-5" /></button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-100 p-3 print:bg-white print:p-0">
          <div ref={receiptPrintRef} id="printable-receipt-area" className="rcpt-pair">{copy('Parent copy')}{copy('Office copy')}</div>
          <p className="mt-2 text-center text-sm text-slate-600 md:hidden print:hidden">Print gives the parent copy and the office copy on one page.</p>
        </div>

        <style>{`${RECEIPT_CSS}
          @media print { body * { visibility: hidden; } #printable-receipt-area, #printable-receipt-area * { visibility: visible; } #printable-receipt-area { position: fixed; inset: 0; } }
        `}</style>
      </div>
    </div>
  );
};
