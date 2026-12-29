import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import type { PaymentAllocation, PaymentMode, PaymentTransaction, SchoolProfile, Student, StudentFinancialSummary } from '../types';
import { getKolkataToday } from '../utils/dateUtils';
import { calculateFifoAllocations } from '../utils/feeCalculator';
import { formatCurrency, formatDate } from '../utils/numberToWords';
import { compareOfficialInstallmentOrder, getShortInstallmentName } from '../utils/installmentFormatter';
import { Dialog, plainButton, primaryButton } from './Dialog';

interface PaymentModalProps {
  student: Student;
  summary: StudentFinancialSummary;
  schoolProfile: SchoolProfile;
  currentDate?: string;
  onClose: () => void;
  onSavePayment: (transaction: PaymentTransaction, allocations: PaymentAllocation[]) => Promise<void>;
  /** Why Save is not open yet: the latest fees are still being checked. */
  waiting?: string;
}

const round = (value: number) => Math.round(value * 100) / 100;

export const PaymentModal: React.FC<PaymentModalProps> = ({ student, summary, schoolProfile, currentDate, onClose, onSavePayment, waiting }) => {
  const today = getKolkataToday();
  const money = (value: number) => formatCurrency(value, schoolProfile.currencySymbol);
  const unpaid = useMemo(() => summary.installments.filter((item) => item.balanceAmount > 0).sort(compareOfficialInstallmentOrder), [summary.installments]);
  const fullBalance = round(unpaid.reduce((sum, item) => sum + item.balanceAmount, 0));
  const dueNow = round(unpaid.reduce((sum, item) => sum + (item.dueDate <= (currentDate || today) ? item.balanceAmount : 0), 0));

  const [amountText, setAmountText] = useState(dueNow > 0 ? String(dueNow) : '');
  // The amount filled in by itself follows the latest fees until someone types.
  const amountTouched = useRef(false);
  const setAmount = (value: string) => { amountTouched.current = true; setAmountText(value); setError(null); };
  useEffect(() => { if (!amountTouched.current) setAmountText(dueNow > 0 ? String(dueNow) : ''); }, [dueNow]);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [paymentDate, setPaymentDate] = useState(currentDate && currentDate < today ? currentDate : today);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // The same try keeps the same number, so pressing Save again never makes a second
  // receipt, even when the first one was saved and the dues on this form changed.
  const saveAttempt = useRef<{ fingerprint: string; id: string } | null>(null);

  const amount = round(Math.max(0, Number(amountText) || 0));
  const allocations = useMemo(() => calculateFifoAllocations(summary.installments, Math.min(amount, fullBalance)), [summary.installments, amount, fullBalance]);
  const paidNow = new Map(allocations.map((item) => [item.installmentId, item.allocatedAmount]));

  const save = async () => {
    if (isSaving || waiting) return;
    if (amount <= 0) return setError('Enter the amount received.');
    if (amount > fullBalance) return setError(`The full balance is ${money(fullBalance)}. Enter that amount or less.`);
    if (!paymentDate || paymentDate > today) return setError('Choose today or an earlier payment date.');
    if (paymentMode === 'UPI' && referenceNo.length !== 5) return setError('Enter the last 5 digits of the UPI number.');
    const reference = paymentMode === 'UPI' ? referenceNo : '';
    const fingerprint = JSON.stringify([student.id, paymentDate, amount, paymentMode, reference, remarks.trim()]);
    if (saveAttempt.current?.fingerprint !== fingerprint) saveAttempt.current = { fingerprint, id: `pay_${crypto.randomUUID()}` };
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    setError(null);
    setIsSaving(true);
    try {
      await onSavePayment({
        id: saveAttempt.current.id, receiptNo: '', studentId: student.id, studentName: student.name, studentRollNo: student.rollNo,
        studentClass: `${student.className}${student.section ? ' - ' + student.section : ''}`, date: `${paymentDate} ${time}`, amount, paymentMode,
        referenceNo: reference || undefined, remarks: remarks.trim() || undefined, allocations, isCancelled: false,
      }, allocations);
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The payment was not saved. Please try again.');
    } finally { setIsSaving(false); }
  };

  const quick = (label: string, value: number) => value > 0 && (
    <button type="button" aria-pressed={amount === value} onClick={() => setAmount(String(value))} className={`min-h-10 flex-1 cursor-pointer rounded-lg border px-3 text-sm font-semibold ${amount === value ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{label} <span className="tabular-nums">{money(value)}</span></button>
  );

  return (
    <Dialog id="modal-collect-fees" title="Collect fees" width="max-w-3xl" busy={isSaving} error={error} onClose={onClose}
      note={`${student.name} · ${student.className}${student.rollNo ? ` · ${student.rollNo}` : ''}${student.phone ? ` · ${student.phone}` : ''}`}
      actions={<><button type="button" onClick={onClose} disabled={isSaving} className={plainButton}>Close</button><button id="btn-confirm-payment" type="button" onClick={() => void save()} disabled={isSaving || Boolean(waiting) || amount <= 0} className={primaryButton}>{isSaving ? 'Saving…' : waiting || `Save ${amount > 0 ? money(amount) : ''} and open receipt`}</button></>}>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-4">
          <label className="field-label">Amount received
            <div className="relative"><span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xl font-bold text-slate-400">{schoolProfile.currencySymbol}</span>
              <input id="input-payment-amount" type="number" inputMode="decimal" min="1" autoFocus value={amountText} placeholder="0" onWheel={(event) => event.currentTarget.blur()} onChange={(event) => setAmount(event.target.value)} className="field-input tabular-nums" style={{ paddingLeft: '2.25rem', fontSize: '1.5rem', fontWeight: 800, minHeight: '3.25rem' }} />
            </div>
          </label>
          <div className="flex flex-wrap gap-2">{quick('Due now', dueNow)}{fullBalance !== dueNow && quick('Full year', fullBalance)}</div>
          <div><div className="field-label mb-1.5">Paid by</div>
            <div className="grid grid-cols-2 gap-2">{(['Cash', 'UPI'] as PaymentMode[]).map((value) => <button key={value} type="button" aria-pressed={paymentMode === value} onClick={() => { setPaymentMode(value); setError(null); }} className={`min-h-11 cursor-pointer rounded-lg border text-sm font-bold ${paymentMode === value ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{value}</button>)}</div>
          </div>
          {paymentMode === 'UPI' && <label className="field-label">Last 5 digits of the UPI number<input id="input-payment-ref" inputMode="numeric" maxLength={5} autoFocus value={referenceNo} onChange={(event) => { setReferenceNo(event.target.value.replace(/\D/g, '').slice(0, 5)); setError(null); }} className="field-input tabular-nums" style={{ letterSpacing: '0.2em', fontWeight: 700 }} /></label>}
          <label className="field-label">Payment date<input type="date" max={today} value={paymentDate} onChange={(event) => { setPaymentDate(event.target.value); setError(null); }} className="field-input" /></label>
          {paymentDate !== today && paymentDate && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">This receipt will be dated {formatDate(paymentDate)}, not today.</p>}
          <label className="field-label">Note on receipt (if needed)<input id="input-payment-remarks" value={remarks} onChange={(event) => setRemarks(event.target.value)} className="field-input" /></label>
        </div>
        <div>
          <div className="mb-2 flex items-baseline justify-between"><h3 className="text-sm font-bold">This payment goes to</h3><span className="text-sm text-slate-500">oldest first</span></div>
          {!unpaid.length ? <p className="rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">Nothing is left to pay for this year.</p> : (
            <ul className="max-h-[380px] divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200">
              {unpaid.map((item) => { const now = paidNow.get(item.id) || 0; return (
                <li key={item.id} className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${now > 0 ? 'bg-emerald-50' : ''}`}>
                  <div className="min-w-0"><div className="text-sm font-semibold">{getShortInstallmentName(item.headName, item.installmentNumber, item.totalInstallments, item.dueDate)}</div><div className="text-sm text-slate-500">Due {formatDate(item.dueDate)} · {money(item.balanceAmount)}</div></div>
                  <div className="shrink-0 text-right text-sm font-bold tabular-nums text-emerald-800">{now > 0 ? now < item.balanceAmount - 0.01 ? <>{money(now)}<div className="font-semibold text-amber-800">{money(item.balanceAmount - now)} left</div></> : money(now) : ''}</div>
                </li>); })}
            </ul>)}
        </div>
      </div>
    </Dialog>
  );
};
