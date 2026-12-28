import React, { useState } from 'react';
import type { ClassFeeConfig, SchoolProfile, Student } from '../types';
import { getKolkataToday } from '../utils/dateUtils';
import { Dialog, plainButton, primaryButton } from './Dialog';

export interface NewStudent { student: Student; actualFee: number; agreedFee: number }

interface AddStudentModalProps {
  classList: string[];
  classConfigs: ClassFeeConfig[];
  existingStudents: Student[];
  schoolProfile: SchoolProfile;
  hasStandardFees: boolean;
  onClose: () => void;
  onAdd: (entry: NewStudent) => Promise<void>;
}

const blank = { name: '', rollNo: '', section: 'A', parentName: '', phone: '', altPhone: '', address: '' };

export const AddStudentModal: React.FC<AddStudentModalProps> = ({ classList, classConfigs, existingStudents, hasStandardFees, onClose, onAdd }) => {
  const feeOf = (name: string) => hasStandardFees ? Number(classConfigs.find((item) => item.className.toLowerCase() === name.toLowerCase())?.actualFee) || 0 : 0;
  const [details, setDetails] = useState(blank);
  const [className, setClassName] = useState('');
  const [admissionDate, setAdmissionDate] = useState(getKolkataToday());
  const [agreed, setAgreed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [id] = useState(() => `std_${crypto.randomUUID()}`);
  const set = (key: keyof typeof blank, value: string) => { setDetails({ ...details, [key]: value }); setError(''); };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const rollNo = details.rollNo.trim(), phone = details.phone.replace(/\D/g, '');
    if (!details.name.trim()) return setError('Enter the student name.');
    if (!rollNo) return setError('Enter the admission number.');
    if (existingStudents.some((item) => String(item.rollNo || '').trim().toLowerCase() === rollNo.toLowerCase())) return setError(`Admission number ${rollNo} already belongs to another student.`);
    if (!className) return setError('Choose the class.');
    if (phone && phone.length < 10) return setError('The mobile number needs 10 digits.');
    setBusy(true); setError('');
    const now = new Date().toISOString();
    try {
      await onAdd({
        student: { id, rollNo, name: details.name.trim(), classId: `cls_${className.toLowerCase().replace(/\s+/g, '')}`, className, section: details.section.trim() || 'A', parentName: details.parentName.trim(), phone: details.phone.trim(), altPhone: details.altPhone.trim() || undefined, address: details.address.trim() || undefined, admissionDate, isActive: true, createdAt: now, updatedAt: now },
        actualFee: feeOf(className), agreedFee: Math.max(0, Number(agreed) || 0),
      });
      onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The student was not added. Please try again.'); setBusy(false); }
  };
  const input = (key: keyof typeof blank, label: string, type = 'text') => <label className="field-label">{label}<input type={type} value={details[key]} onChange={(event) => set(key, event.target.value)} className="field-input" /></label>;

  return (
    <Dialog id="modal-add-student" title="Add student" width="max-w-xl" busy={busy} error={error} onClose={onClose}
      actions={<><button type="button" onClick={onClose} disabled={busy} className={plainButton}>Close</button><button type="submit" form="add-student-form" disabled={busy} className={primaryButton}>{busy ? 'Saving…' : 'Add student'}</button></>}>
      <form id="add-student-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        {input('name', 'Student name')}{input('rollNo', 'Admission no')}
        <label className="field-label">Class<select value={className} onChange={(event) => { setClassName(event.target.value); setAgreed(feeOf(event.target.value) ? String(feeOf(event.target.value)) : ''); setError(''); }} className="field-input"><option value="">Choose</option>{classList.map((name) => <option key={name}>{name}</option>)}</select></label>
        {input('section', 'Section')}{input('parentName', 'Parent name')}{input('phone', 'Mobile number', 'tel')}{input('altPhone', 'Second number', 'tel')}{input('address', 'Address')}
        <label className="field-label">Joining date<input type="date" value={admissionDate} onChange={(event) => setAdmissionDate(event.target.value || getKolkataToday())} className="field-input" /></label>
        <label className="field-label">Agreed school fee for the year<input type="number" min="0" value={agreed} placeholder="0" onChange={(event) => setAgreed(event.target.value)} className="field-input tabular-nums" /></label>
        <p className="text-sm text-slate-500 sm:col-span-2">Leave the fee empty if it is not decided yet. Bus and other fees can be added after saving.</p>
      </form>
    </Dialog>
  );
};
