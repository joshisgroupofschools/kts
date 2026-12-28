import React, { useState } from 'react';
import type { Student } from '../types';
import { formatDate, getNextMultipleOfFiveDate } from '../utils/numberToWords';
import { dateOnlyToUtcDate, getKolkataToday } from '../utils/dateUtils';
import { Dialog, plainButton, primaryButton } from './Dialog';

type Tier = 'auto' | 'id_card' | 'permission' | 'action';
interface PermissionModalProps {
  student: Student;
  currentDate?: string;
  onClose: () => void;
  onSavePermission: (studentId: string, permissionExpiresAt: string | undefined, permissionReason: string | undefined, manualCategoryOverride: Tier) => Promise<void>;
}

export const PermissionModal: React.FC<PermissionModalProps> = ({ student, currentDate = getKolkataToday(), onClose, onSavePermission }) => {
  const nextFive = getNextMultipleOfFiveDate(currentDate);
  const active = student.permissionExpiresAt && student.permissionExpiresAt >= currentDate ? student.permissionExpiresAt : '';
  const [date, setDate] = useState(active || nextFive);
  const [reason, setReason] = useState(student.permissionReason || '');
  const [tier, setTier] = useState<Tier>(student.manualCategoryOverride || 'auto');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const ahead = (days: number) => { const day = dateOnlyToUtcDate(currentDate)!; day.setUTCDate(day.getUTCDate() + days); return day.toISOString().slice(0, 10); };
  const now = dateOnlyToUtcDate(currentDate)!;
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const run = async (kind: 'save' | 'stop') => {
    if (busy) return;
    if (kind === 'save' && (!date || date < currentDate)) return setError('Choose a date from today onwards.');
    setBusy(kind); setError('');
    try {
      if (kind === 'save') await onSavePermission(student.id, date, reason.trim(), tier);
      else await onSavePermission(student.id, '', '', 'auto');
      onClose();
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'This was not saved. Please try again.'); setBusy(''); }
  };
  const quick = [...new Map([['Next slip date', nextFive], ['5 days', ahead(5)], ['10 days', ahead(10)], ['Month end', monthEnd]].map(([label, value]) => [value, label]))];
  return (
    <Dialog id="modal-permission-slip" title="Give permission" note={`${student.name} · ${student.className}${student.rollNo ? ` · ${student.rollNo}` : ''}`} busy={!!busy} error={error} onClose={onClose}
      actions={<>{student.permissionExpiresAt && <button type="button" onClick={() => void run('stop')} disabled={!!busy} className={`${plainButton} mr-auto text-rose-700`}>{busy === 'stop' ? 'Stopping…' : 'Stop permission'}</button>}<button type="button" onClick={onClose} disabled={!!busy} className={plainButton}>Close</button><button id="btn-save-permission" type="button" onClick={() => void run('save')} disabled={!!busy} className={primaryButton}>{busy === 'save' ? 'Saving…' : 'Save permission'}</button></>}>
      <div className="space-y-4">
        {student.permissionExpiresAt && <p className={`rounded-lg px-3 py-2 text-sm font-semibold ${active ? 'bg-sky-50 text-sky-900' : 'bg-amber-50 text-amber-900'}`}>{active ? 'Has permission till' : 'Permission ended on'} {formatDate(student.permissionExpiresAt)}.</p>}
        <div><label className="field-label">Permission till<input id="input-permission-date" type="date" min={currentDate} value={date} onChange={(event) => { setDate(event.target.value); setError(''); }} className="field-input" /></label>
          <div className="mt-2 flex flex-wrap gap-2">{quick.map(([value, label]) => <button key={value} type="button" aria-pressed={date === value} onClick={() => setDate(value)} className={`min-h-9 cursor-pointer rounded-lg border px-3 text-sm font-semibold ${date === value ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white text-slate-700'}`}>{label}</button>)}</div></div>
        <label className="field-label">Reason (if any)<textarea id="input-permission-reason" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} className="field-input" /></label>
        <label className="field-label">Show this child under<select value={tier} onChange={(event) => setTier(event.target.value as Tier)} className="field-input"><option value="auto">Decide from dues</option><option value="id_card">ID card</option><option value="permission">On permission</option><option value="action">Action needed</option></select></label>
      </div>
    </Dialog>
  );
};
