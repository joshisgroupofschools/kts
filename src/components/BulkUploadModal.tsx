import React, { useMemo, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import type { ClassFeeConfig, SchoolProfile, Student } from '../types';
import { getKolkataToday } from '../utils/dateUtils';
import { formatCurrency } from '../utils/numberToWords';
import { readStudentList } from '../utils/studentList';
import type { NewStudent } from './AddStudentModal';
import { Dialog, plainButton, primaryButton } from './Dialog';

interface BulkUploadModalProps {
  classList: string[];
  classConfigs: ClassFeeConfig[];
  existingStudents: Student[];
  schoolProfile: SchoolProfile;
  hasStandardFees: boolean;
  onClose: () => void;
  onAddMany: (entries: NewStudent[]) => Promise<void>;
}

const HEADINGS = ['Admission No', 'Name', 'Class', 'Section', 'Parent Name', 'Phone', 'Agreed Fee'];

export const BulkUploadModal: React.FC<BulkUploadModalProps> = ({ classList, classConfigs, existingStudents, schoolProfile, hasStandardFees, onClose, onAddMany }) => {
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { rows, problem } = useMemo(() => readStudentList(text, existingStudents, classList), [text, existingStudents, classList]);
  const ready = rows.filter((row) => !row.problem), skipped = rows.length - ready.length;
  const feeOf = (name: string) => hasStandardFees ? Number(classConfigs.find((item) => item.className.toLowerCase() === name.toLowerCase())?.actualFee) || 0 : 0;

  const openFile = async (picked?: File) => {
    if (!picked) return;
    setError('');
    try {
      const XLSX = await import('xlsx');
      const book = XLSX.read(await picked.arrayBuffer());
      setText(XLSX.utils.sheet_to_csv(book.Sheets[book.SheetNames[0]], { FS: '\t' }));
    } catch { setError('This file could not be read. Save it as an Excel or CSV file and try again.'); }
  };
  const sample = async () => {
    const XLSX = await import('xlsx');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([HEADINGS]), 'Students');
    XLSX.writeFile(book, 'new-students.xlsx');
  };
  const save = async () => {
    if (busy || !ready.length) return;
    setBusy(true); setError('');
    const now = new Date().toISOString(), today = getKolkataToday();
    try {
      await onAddMany(ready.map((row) => ({
        student: { id: `std_${crypto.randomUUID()}`, rollNo: row.rollNo, name: row.name, classId: `cls_${row.className.toLowerCase().replace(/\s+/g, '')}`, className: row.className, section: row.section, parentName: row.parentName, phone: row.phone, admissionDate: today, isActive: true, createdAt: now, updatedAt: now },
        actualFee: feeOf(row.className), agreedFee: row.agreedFee ?? feeOf(row.className),
      })));
      onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The students were not added. Please try again.'); setBusy(false); }
  };

  return (
    <Dialog id="modal-bulk-upload-csv" title="Add many students from Excel" width="max-w-3xl" busy={busy} error={error || problem} onClose={onClose}
      actions={<><button type="button" onClick={onClose} disabled={busy} className={plainButton}>Close</button><button type="button" onClick={() => void save()} disabled={busy || !ready.length} className={primaryButton}>{busy ? 'Adding…' : `Add ${ready.length} student${ready.length === 1 ? '' : 's'}`}</button></>}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2"><button type="button" onClick={() => file.current?.click()} className={primaryButton}><Upload className="h-4 w-4" />Choose Excel file</button><button type="button" onClick={() => void sample()} className={plainButton}><Download className="h-4 w-4" />Get an empty sheet to fill</button><input ref={file} type="file" accept=".xlsx,.xls,.csv,text/csv" className="hidden" onChange={(event) => { void openFile(event.target.files?.[0]); event.target.value = ''; }} /></div>
        <label className="field-label">Or paste from Excel, with the heading row<textarea rows={4} value={text} onChange={(event) => { setText(event.target.value); setError(''); }} placeholder={HEADINGS.join('   ')} className="field-input" /></label>
        {rows.length > 0 && <>
          <p className="text-sm font-semibold">{ready.length} ready{skipped > 0 && <span className="text-rose-700"> · {skipped} will not be added</span>}</p>
          <div className="max-h-72 overflow-auto rounded-xl border border-slate-200"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-100"><tr>{['Adm. no', 'Name', 'Class', 'Phone', 'Agreed fee', ''].map((title) => <th key={title} className="px-3 py-2 font-semibold">{title}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-200">{rows.map((row, index) => <tr key={index} className={row.problem ? 'bg-rose-50' : ''}><td className="px-3 py-2">{row.rollNo}</td><td className="px-3 py-2 font-semibold">{row.name}</td><td className="whitespace-nowrap px-3 py-2">{row.className} {row.section}</td><td className="px-3 py-2">{row.phone}</td><td className="px-3 py-2 tabular-nums">{formatCurrency(row.agreedFee ?? feeOf(row.className), schoolProfile.currencySymbol)}</td><td className="px-3 py-2 font-semibold text-rose-700">{row.problem}</td></tr>)}</tbody></table></div>
        </>}
      </div>
    </Dialog>
  );
};
