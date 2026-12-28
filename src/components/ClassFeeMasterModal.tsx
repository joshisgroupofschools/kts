import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { ClassFeeConfig, SchoolProfile } from '../types';
import { Dialog, plainButton, primaryButton } from './Dialog';

interface ClassFeeMasterModalProps {
  classConfigs: ClassFeeConfig[];
  schoolProfile: SchoolProfile;
  onClose: () => void;
  onSaveClassConfigs: (configs: ClassFeeConfig[]) => Promise<void>;
}

export const ClassFeeMasterModal: React.FC<ClassFeeMasterModalProps> = ({ classConfigs, schoolProfile, onClose, onSaveClassConfigs }) => {
  const [rows, setRows] = useState<ClassFeeConfig[]>(classConfigs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saved = new Set(classConfigs.map((item) => item.id));
  const change = (id: string, part: Partial<ClassFeeConfig>) => { setRows(rows.map((row) => row.id === id ? { ...row, ...part } : row)); setError(''); };
  const save = async () => {
    const names = rows.map((row) => row.className.trim().toLowerCase());
    if (names.some((name) => !name)) return setError('Enter the class name.');
    if (new Set(names).size !== names.length) return setError('A class is written twice.');
    setBusy(true); setError('');
    try { await onSaveClassConfigs(rows.map((row) => ({ ...row, className: row.className.trim() }))); onClose(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Class fees were not saved. Please try again.'); setBusy(false); }
  };
  return (
    <Dialog id="modal-class-fee-master" title="Class fees" note="Used when a new student is added. Students already in the list do not change." busy={busy} error={error} onClose={onClose}
      actions={<><button type="button" onClick={() => setRows([...rows, { id: `cls_${crypto.randomUUID()}`, className: '', actualFee: 0, defaultInstallments: 7, defaultDueDayOfMonth: 10, startMonth: 7 }])} disabled={busy} className={`${plainButton} mr-auto`}><Plus className="h-4 w-4" />Add class</button><button type="button" onClick={onClose} disabled={busy} className={plainButton}>Close</button><button type="button" onClick={() => void save()} disabled={busy} className={primaryButton}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <div className="space-y-2">{rows.map((row) => <div key={row.id} className="grid grid-cols-[1fr_9rem] items-center gap-3">
        {saved.has(row.id) ? <span className="text-sm font-semibold">{row.className}</span> : <input aria-label="Class name" value={row.className} placeholder="Class name" onChange={(event) => change(row.id, { className: event.target.value })} className="field-input" />}
        <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">{schoolProfile.currencySymbol}</span><input aria-label={`${row.className || 'Class'} fee for the year`} type="number" min="0" value={row.actualFee || ''} placeholder="0" onChange={(event) => change(row.id, { actualFee: Math.max(0, Number(event.target.value) || 0) })} className="field-input text-right tabular-nums" /></div>
      </div>)}</div>
    </Dialog>
  );
};
