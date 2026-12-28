import React, { useState } from 'react';
import type { SchoolProfile, ToleranceConfig } from '../types';
import { isManagement, type AccessRole, type SchoolId } from '../services/session';
import { Dialog, plainButton, primaryButton } from './Dialog';

interface SchoolSettingsModalProps {
  schoolProfile: SchoolProfile;
  tolerance: ToleranceConfig;
  schoolId: SchoolId;
  role: AccessRole;
  onSave: (profile: SchoolProfile, tolerance: ToleranceConfig) => Promise<void>;
  onChangePasscode: (role: AccessRole, newPin: string) => Promise<void>;
  onClose: () => void;
}

const ROLES: Record<SchoolId, [AccessRole, string][]> = {
  KAKATIYA: [['STAFF', 'Staff'], ['MANAGEMENT', 'Management']],
  SRI_GAYATRI: [['MANAGEMENT_EDIT', 'Management'], ['MANAGEMENT_VIEW', 'Management, view only'], ['PRINCIPAL', 'Principal']],
};
const MONTHS: [number, string][] = [[6, 'June'], [7, 'July'], [8, 'August'], [9, 'September'], [10, 'October'], [11, 'November'], [12, 'December'], [1, 'January'], [2, 'February'], [3, 'March'], [4, 'April']];

export const SchoolSettingsModal: React.FC<SchoolSettingsModalProps> = ({ schoolProfile, tolerance, schoolId, role, onSave, onChangePasscode, onClose }) => {
  const [profile, setProfile] = useState<SchoolProfile>({ ...schoolProfile });
  const [tol, setTol] = useState<ToleranceConfig>({ ...tolerance });
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [pinRole, setPinRole] = useState<AccessRole>(ROLES[schoolId][0][0]);
  const [pin, setPin] = useState(''), [again, setAgain] = useState('');
  const [pinNote, setPinNote] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (key: keyof SchoolProfile, value: string) => setProfile({ ...profile, [key]: value });

  const save = async () => {
    if (saving) return;
    if (!profile.schoolName.trim()) return setError('Enter the school name.');
    if (tol.mode === 'percentage' && (tol.value < 0 || tol.value > 100)) return setError('Enter a percentage from 0 to 100.');
    setSaving('settings'); setError('');
    // The receipt number may have moved on while this window was open.
    try { await onSave({ ...profile, nextReceiptSequence: schoolProfile.nextReceiptSequence }, tol); onClose(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Settings were not saved. Please try again.'); setSaving(''); }
  };
  const changePin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (!/^\d{4}$/.test(pin)) return setPinNote({ ok: false, text: 'Enter 4 digits.' });
    if (pin !== again) return setPinNote({ ok: false, text: 'The two passcodes are not the same.' });
    setSaving('pin'); setPinNote(null);
    try {
      await onChangePasscode(pinRole, pin);
      setPin(''); setAgain('');
      setPinNote({ ok: true, text: `${ROLES[schoolId].find(([key]) => key === pinRole)![1]} passcode changed. Others using it must sign in again.` });
    } catch (reason) { setPinNote({ ok: false, text: reason instanceof Error ? reason.message : 'The passcode was not changed.' }); }
    finally { setSaving(''); }
  };

  return (
    <Dialog id="modal-school-settings" title="Settings" width="max-w-2xl" busy={!!saving} error={error} onClose={onClose}
      actions={<><button type="button" onClick={onClose} disabled={!!saving} className={plainButton}>Close</button><button id="btn-save-settings" type="button" onClick={() => void save()} disabled={!!saving} className={primaryButton}>{saving === 'settings' ? 'Saving…' : 'Save settings'}</button></>}>
      <div className="space-y-6">
        <section><h3 className="mb-2.5 text-base font-bold">School details on receipts</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field-label sm:col-span-2">School name<input value={profile.schoolName} onChange={(event) => set('schoolName', event.target.value)} className="field-input" /></label>
            <label className="field-label">Phone<input value={profile.phone || ''} onChange={(event) => set('phone', event.target.value)} className="field-input" /></label>
            <label className="field-label">Academic year<input value={profile.academicYear || ''} onChange={(event) => set('academicYear', event.target.value)} className="field-input" /></label>
            <label className="field-label sm:col-span-2">Note at the bottom of receipts<textarea rows={2} value={profile.receiptDisclaimer || ''} onChange={(event) => set('receiptDisclaimer', event.target.value)} className="field-input" /></label>
          </div>
        </section>
        <section className="border-t border-slate-200 pt-5"><h3 className="text-base font-bold">Allowed dues</h3><p className="mb-2.5 mt-0.5 text-sm text-slate-500">A child with only this much due is not shown under Action needed.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field-label">Allow by<select value={tol.mode} onChange={(event) => { const mode = event.target.value as ToleranceConfig['mode']; setTol(mode === tolerance.mode ? { ...tolerance } : { mode, value: mode === 'month_until' ? 11 : mode === 'percentage' ? 25 : 500 }); }} className="field-input"><option value="month_until">Month</option><option value="percentage">Percentage of the year's fee</option><option value="fixed_amount">Amount in rupees</option></select></label>
            {tol.mode === 'month_until'
              ? <label className="field-label">Allow dues from<select value={tol.value} onChange={(event) => setTol({ ...tol, value: Number(event.target.value) })} className="field-input">{MONTHS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              : <label className="field-label">{tol.mode === 'percentage' ? 'Percentage' : 'Amount'}<input type="number" min="0" value={tol.value} onChange={(event) => setTol({ ...tol, value: Math.max(0, Number(event.target.value) || 0) })} className="field-input" /></label>}
          </div>
        </section>
        {isManagement(role) && <section className="border-t border-slate-200 pt-5"><h3 className="text-base font-bold">Change a passcode</h3>
          <form onSubmit={changePin} className="mt-2.5 grid gap-3 sm:grid-cols-4 sm:items-end">
            <label className="field-label">For<select value={pinRole} onChange={(event) => { setPinRole(event.target.value as AccessRole); setPinNote(null); }} className="field-input">{ROLES[schoolId].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            {([['New passcode', pin, setPin], ['Type it again', again, setAgain]] as [string, string, (value: string) => void][]).map(([label, value, change]) => <label key={label} className="field-label">{label}<input type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={value} onChange={(event) => { change(event.target.value.replace(/\D/g, '')); setPinNote(null); }} className="field-input" /></label>)}
            <button type="submit" disabled={!!saving} className={plainButton}>{saving === 'pin' ? 'Changing…' : 'Change'}</button>
          </form>
          {pinNote && <p role="status" className={`mt-2 text-sm font-semibold ${pinNote.ok ? 'text-emerald-800' : 'text-rose-700'}`}>{pinNote.text}</p>}
        </section>}
      </div>
    </Dialog>
  );
};
