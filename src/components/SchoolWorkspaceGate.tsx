import React, { useState } from 'react';
import { ArrowRight, KeyRound, School, ShieldCheck } from 'lucide-react';

type SchoolId = 'KAKATIYA' | 'SRI_GAYATRI';

export const SchoolWorkspaceGate: React.FC<{ onUnlock: (school: SchoolId, pin: string) => void }> = ({ onUnlock }) => {
  const [school, setSchool] = useState<SchoolId>('KAKATIYA');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const submit = () => {
    const valid = school === 'KAKATIYA' ? pin === '2025' : ['3025', '1111', '3027'].includes(pin);
    if (!valid) {
      setError('That passcode does not match the selected school.');
      setPin('');
      return;
    }
    onUnlock(school, pin);
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4 font-sans text-slate-900">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl sm:p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg">
          <School className="h-7 w-7" />
        </div>
        <h1 className="text-center text-xl font-black">School Fees Software</h1>
        <p className="mt-1 text-center text-sm text-slate-500">Choose a school and enter your login PIN.</p>
        <div className="mt-6 grid grid-cols-2 gap-2">
          {(['KAKATIYA', 'SRI_GAYATRI'] as SchoolId[]).map((id) => (
            <button key={id} type="button" onClick={() => { setSchool(id); setPin(''); setError(''); }}
              className={`rounded-xl border px-3 py-3 text-sm font-bold transition ${school === id ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
              {id === 'KAKATIYA' ? 'Kakatiya School' : 'Sri Gayatri School'}
            </button>
          ))}
        </div>
        <label className="mt-5 flex items-center gap-2 text-xs font-bold text-slate-600"><KeyRound className="h-4 w-4 text-emerald-600" />4-digit passcode</label>
        <input value={pin} onChange={(event) => { setPin(event.target.value.replace(/\D/g, '').slice(0, 4)); setError(''); }}
          onKeyDown={(event) => { if (event.key === 'Enter') submit(); }} type="password" inputMode="numeric" maxLength={4} autoComplete="off"
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-center text-2xl font-black tracking-[0.5em] outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100" />
        {error && <p className="mt-2 text-center text-sm font-semibold text-rose-600">{error}</p>}
        <button type="button" disabled={pin.length !== 4} onClick={submit}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 font-bold text-white shadow-md transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
          <ShieldCheck className="h-5 w-5" /> Open {school === 'KAKATIYA' ? 'Kakatiya' : 'Sri Gayatri'} <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
