import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { ClassFeeConfig, FeeHeadDefinition, SchoolProfile, Student, StudentFeeStructure, StudentFinancialSummary } from '../types';
import { formatCurrency } from '../utils/numberToWords';
import { getKolkataToday } from '../utils/dateUtils';
import { normalizeFeeHead } from '../utils/installmentFormatter';
import { Dialog, plainButton, primaryButton } from './Dialog';

const MONTHS: [number, string][] = [[5, 'June'], [6, 'July'], [7, 'August'], [8, 'September'], [9, 'October'], [10, 'November'], [11, 'December'], [12, 'January'], [13, 'February'], [14, 'March']];
const monthsOf = (remarks?: string) => {
  const found = String(remarks || '').match(/transportMonths=([0-9,]+)/);
  return found ? found[1].split(',').map(Number).filter(Number.isFinite) : MONTHS.map(([value]) => value);
};
const notesOf = (remarks?: string) => String(remarks || '').replace(/\s*\|?\s*transportMonths=[0-9,]+/g, '').trim();
const number = (value: string) => Math.max(0, Number(value) || 0);

interface FeeStructureModalProps {
  student: Student;
  summary: StudentFinancialSummary;
  classList: string[];
  classConfigs: ClassFeeConfig[];
  feeHeads: FeeHeadDefinition[];
  schoolProfile: SchoolProfile;
  hasStandardFees: boolean;
  onClose: () => void;
  /** Structures is null when no fee was changed, so the fee plan is left exactly as it is. */
  onSave: (student: Student, structures: StudentFeeStructure[] | null) => Promise<void>;
}

export const FeeStructureModal: React.FC<FeeStructureModalProps> = ({ student, summary, classList, classConfigs, feeHeads, schoolProfile, hasStandardFees, onClose, onSave }) => {
  const money = (value: number) => formatCurrency(value, schoolProfile.currencySymbol);
  const school = summary.structures.find((item) => normalizeFeeHead(item.headName) === 'School Fees');
  const transport = summary.structures.find((item) => normalizeFeeHead(item.headName) === 'Transport');
  const others = summary.structures.filter((item) => item !== school && item !== transport);

  const [details, setDetails] = useState({
    name: student.name || '', rollNo: student.rollNo || '', className: student.className || '', section: student.section || '', parentName: student.parentName || '',
    phone: student.phone || '', altPhone: student.altPhone || '', address: student.address || '', notes: student.notes || '', isActive: student.isActive !== false,
  });
  const classFee = classConfigs.find((item) => item.className.toLowerCase() === details.className.toLowerCase())?.actualFee || 0;
  const [fees] = useState(() => ({
    actual: Number(school ? school.actualFee : hasStandardFees ? classFee : 0) || 0,
    agreed: Number(school ? school.committedFee : hasStandardFees ? classFee : 0) || 0,
    receipt: school?.commitmentReceiptNo || '',
    bus: !!transport, busAmount: Number(transport?.committedFee) || 0, busMonths: monthsOf(transport?.remarks), busNotes: notesOf(transport?.remarks),
    others: others.map((item) => ({ id: item.id, headName: item.headName, amount: Number(item.committedFee) || 0, isNew: false })),
  }));
  const [plan, setPlan] = useState(fees);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = (part: Partial<typeof plan>) => { setPlan({ ...plan, ...part }); setError(''); };
  const changed = JSON.stringify(plan) !== JSON.stringify(fees);
  const standard = hasStandardFees || plan.actual > 0;
  const total = plan.agreed + (plan.bus ? plan.busAmount : 0) + plan.others.reduce((sum, item) => sum + item.amount, 0);
  const heads = [...new Set(['Books & Stationery', 'Uniform & Accessories', 'Annual Day Fees', 'Old Due Carryover', ...feeHeads.map((item) => item.headName)])].filter((head) => !['School Fees', 'Transport'].includes(normalizeFeeHead(head)));

  const buildStructures = (): StudentFeeStructure[] => {
    const today = getKolkataToday(), rows: StudentFeeStructure[] = [];
    if (plan.agreed > 0 || school) rows.push({
      ...school, id: school?.id || `fs_school_${crypto.randomUUID()}`, studentId: student.id, headName: school?.headName || (hasStandardFees ? 'School Tuition Fee' : 'School Fees'),
      actualFee: plan.actual, committedFee: plan.agreed, concession: Math.max(0, plan.actual - plan.agreed), commitmentReceiptNo: plan.receipt.trim() || undefined,
      commitmentDate: school?.commitmentDate || today, installmentsCount: school?.installmentsCount || (hasStandardFees ? 7 : 9), isSpotFee: false,
    });
    if (plan.bus) rows.push({
      ...transport, id: transport?.id || `fs_transport_${crypto.randomUUID()}`, studentId: student.id, headName: transport?.headName || 'Transport / Bus Fee',
      actualFee: plan.busAmount, committedFee: plan.busAmount, concession: 0, commitmentDate: transport?.commitmentDate || today, installmentsCount: plan.busMonths.length, isSpotFee: false,
      remarks: [plan.busNotes.trim(), `transportMonths=${plan.busMonths.join(',')}`].filter(Boolean).join(' | '),
    });
    plan.others.forEach((item) => {
      const saved = others.find((other) => other.id === item.id), sameAmount = saved && Number(saved.committedFee) === item.amount;
      rows.push({
        ...saved, id: item.id, studentId: student.id, headName: item.headName.trim(), actualFee: sameAmount ? saved.actualFee : item.amount, committedFee: item.amount, concession: sameAmount ? saved.concession : 0,
        commitmentDate: saved?.commitmentDate || today, installmentsCount: saved?.installmentsCount || (normalizeFeeHead(item.headName) === 'Old Fees' ? 3 : 1), isSpotFee: !!saved?.isSpotFee,
      });
    });
    return rows;
  };

  const save = async () => {
    if (busy) return;
    if (!details.name.trim()) return setError('Enter the student name.');
    if (!details.rollNo.trim()) return setError('Enter the admission number.');
    if (changed) {
      if (plan.bus && !plan.busMonths.length) return setError('Tick at least one bus month.');
      if (plan.bus && plan.busAmount <= 0) return setError('Enter the bus fee for the year, or untick the bus.');
      if (plan.others.some((item) => !item.headName.trim() || item.amount <= 0)) return setError('Every other fee needs a name and an amount. Remove the ones not needed.');
      const names = plan.others.map((item) => item.headName.trim().toLowerCase());
      if (plan.others.some((item) => item.isNew && ['School Fees', 'Transport'].includes(normalizeFeeHead(item.headName)))) return setError('Enter the school fee and bus fee in their own boxes above.');
      if (plan.others.some((item) => item.isNew && names.filter((name) => name === item.headName.trim().toLowerCase()).length > 1)) return setError('The same fee is added twice. Change the amount in one row.');
      if (total + 0.01 < summary.totalPaid) return setError(`${money(summary.totalPaid)} is already paid. The total fee cannot be less than that.`);
    }
    setBusy(true); setError('');
    try {
      const text = (value: string) => value.trim();
      await onSave({ ...student, ...details, name: text(details.name), rollNo: text(details.rollNo), section: text(details.section), parentName: text(details.parentName), phone: text(details.phone), altPhone: text(details.altPhone), address: text(details.address), notes: text(details.notes) }, changed ? buildStructures() : null);
      onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'This was not saved. Please try again.'); setBusy(false); }
  };
  const input = (key: 'name' | 'rollNo' | 'section' | 'parentName' | 'phone' | 'altPhone' | 'address' | 'notes', label: string, wide = false, type = 'text') => (
    <label className={`field-label ${wide ? 'sm:col-span-2' : ''}`}>{label}<input type={type} value={details[key]} onChange={(event) => { setDetails({ ...details, [key]: event.target.value }); setError(''); }} className="field-input" /></label>
  );

  return (
    <Dialog id="modal-student-settings" title="Student details and fees" note={`${student.name} · ${student.className}${student.rollNo ? ` · ${student.rollNo}` : ''}`} width="max-w-2xl" busy={busy} error={error} onClose={onClose}
      actions={<><span className="mr-auto text-sm text-slate-600">Total for the year <strong className="text-base tabular-nums text-slate-900">{money(total)}</strong></span><button type="button" onClick={onClose} disabled={busy} className={plainButton}>Close</button><button type="button" onClick={() => void save()} disabled={busy} className={primaryButton}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <div className="space-y-6">
        <section className="grid gap-3 sm:grid-cols-2">
          {input('name', 'Student name', true)}
          {input('rollNo', 'Admission no')}
          <div className="grid grid-cols-2 gap-3"><label className="field-label">Class<select value={details.className} onChange={(event) => setDetails({ ...details, className: event.target.value })} className="field-input">{[...new Set([details.className, ...classList])].map((name) => <option key={name}>{name}</option>)}</select></label>{input('section', 'Section')}</div>
          {input('phone', 'Mobile number', false, 'tel')}{input('altPhone', 'Second number', false, 'tel')}
          {input('parentName', 'Parent name')}{input('address', 'Address')}{input('notes', 'Note', true)}
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm font-semibold sm:col-span-2"><input type="checkbox" checked={!details.isActive} onChange={(event) => setDetails({ ...details, isActive: !event.target.checked })} className="h-5 w-5 accent-rose-700" />This child has left the school</label>
        </section>

        <section className="border-t border-slate-200 pt-5"><h3 className="mb-2.5 text-base font-bold">School fee</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field-label">Class fee{!hasStandardFees && ' (if known)'}<input type="number" min="0" value={plan.actual || ''} placeholder="0" onChange={(event) => change({ actual: number(event.target.value) })} className="field-input tabular-nums" /></label>
            <label className="field-label">Agreed fee<input type="number" min="0" value={plan.agreed || ''} placeholder="0" onChange={(event) => change({ agreed: number(event.target.value) })} className="field-input tabular-nums" /></label>
          </div>
          <p className="mt-2 text-sm text-slate-600">{standard && plan.actual > plan.agreed && <><strong>{money(plan.actual - plan.agreed)}</strong> less than the class fee. </>}Paid in {hasStandardFees ? '7 parts, July to January' : '9 parts, June to February'}.{hasStandardFees && classFee > 0 && classFee !== plan.actual && <> {details.className} fee is {money(classFee)}. <button type="button" onClick={() => change({ actual: classFee })} className="cursor-pointer font-bold text-emerald-800 underline">Use it</button></>}</p>
        </section>

        <section className="border-t border-slate-200 pt-5">
          <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-base font-bold"><input type="checkbox" checked={plan.bus} onChange={(event) => change({ bus: event.target.checked })} className="h-5 w-5 accent-emerald-700" />Comes by school bus</label>
          {plan.bus && <div className="mt-2 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2"><label className="field-label">Bus fee for the year<input type="number" min="0" value={plan.busAmount || ''} placeholder="0" onChange={(event) => change({ busAmount: number(event.target.value) })} className="field-input tabular-nums" /></label><label className="field-label">Route or stop<input value={plan.busNotes} onChange={(event) => change({ busNotes: event.target.value })} className="field-input" /></label></div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Bus months">{MONTHS.map(([value, label]) => { const on = plan.busMonths.includes(value); return <button key={value} type="button" aria-pressed={on} onClick={() => change({ busMonths: on ? plan.busMonths.filter((month) => month !== value) : [...plan.busMonths, value].sort((a, b) => a - b) })} className={`min-h-9 cursor-pointer rounded-lg border px-3 text-sm font-semibold ${on ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white text-slate-500'}`}>{label}</button>; })}</div>
          </div>}
        </section>

        <section className="border-t border-slate-200 pt-5"><div className="mb-2.5 flex items-center justify-between"><h3 className="text-base font-bold">Other fees</h3><button type="button" onClick={() => change({ others: [...plan.others, { id: `misc_${crypto.randomUUID()}`, headName: '', amount: 0, isNew: true }] })} className={plainButton}><Plus className="h-4 w-4" />Add a fee</button></div>
          <datalist id="other-fee-names">{heads.map((head) => <option key={head} value={head} />)}</datalist>
          {!plan.others.length ? <p className="text-sm text-slate-500">No other fees.</p> : <div className="space-y-2">{plan.others.map((item) => { const update = (part: Partial<typeof item>) => change({ others: plan.others.map((row) => row.id === item.id ? { ...row, ...part } : row) }); return (
            <div key={item.id} className="flex items-center gap-2"><input aria-label="Fee name" list="other-fee-names" readOnly={!item.isNew} value={item.headName} placeholder="Fee name" onChange={(event) => update({ headName: event.target.value })} className="field-input flex-1 read-only:bg-slate-50" /><input aria-label={`${item.headName || 'Fee'} amount`} type="number" min="0" value={item.amount || ''} placeholder="Amount" onChange={(event) => update({ amount: number(event.target.value) })} className="field-input tabular-nums" style={{ width: '7.5rem' }} /><button type="button" aria-label={`Remove ${item.headName || 'this fee'}`} onClick={() => change({ others: plan.others.filter((row) => row.id !== item.id) })} className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button></div>); })}</div>}
        </section>
        {changed && summary.totalPaid > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">You changed the fees. The {money(summary.totalPaid)} already paid stays with this student and is counted against the new fees.</p>}
      </div>
    </Dialog>
  );
};
