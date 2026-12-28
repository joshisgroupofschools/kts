import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, Loader2 } from 'lucide-react';
import { DEFAULT_SCRIPT_WEBAPP_URL } from '../config';
import { signInRepo } from '../services/googleSheetsRepository';
import { getLastSchool, isManagement, saveSession, type SchoolId, type Session } from '../services/session';

const SCHOOLS: { id: SchoolId; name: string; place: string }[] = [
  { id: 'KAKATIYA', name: 'Kakatiya School', place: 'Boduppal' },
  { id: 'SRI_GAYATRI', name: 'Sri Gayatri School', place: 'Fees and accounts' },
];
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];

/** Four dots and a keypad. The fourth digit submits by itself. */
export const PinPad: React.FC<{ onComplete: (pin: string) => Promise<void>; resetKey?: string }> = ({ onComplete, resetKey }) => {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const state = useRef({ pin: '', busy: false });
  const complete = useRef(onComplete);
  complete.current = onComplete;

  const press = useCallback((key: string) => {
    if (state.current.busy || !key) return;
    const next = key === 'back' ? state.current.pin.slice(0, -1) : (state.current.pin + key).slice(0, 4);
    state.current.pin = next;
    setPin(next);
    setError('');
    if (key === 'back' || next.length < 4) return;
    state.current.busy = true;
    setBusy(true);
    complete.current(next).catch((reason) => setError(reason instanceof Error ? reason.message : 'Please try again.')).finally(() => {
      state.current = { pin: '', busy: false };
      setPin('');
      setBusy(false);
    });
  }, []);

  useEffect(() => { state.current.pin = ''; setPin(''); setError(''); }, [resetKey]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^\d$/.test(event.key)) { event.preventDefault(); press(event.key); }
      else if (event.key === 'Backspace') { event.preventDefault(); press('back'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press]);

  return (
    <div>
      <div className="flex h-10 items-center justify-center gap-4" role="status" aria-label={`${pin.length} of 4 digits entered`}>
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className={`h-3.5 w-3.5 rounded-full border-2 transition-colors ${index < pin.length ? 'border-emerald-700 bg-emerald-700' : 'border-slate-300 bg-white'} ${busy ? 'animate-pulse' : ''}`} />
        ))}
      </div>
      <div className="flex min-h-8 items-center justify-center text-center text-sm font-semibold" aria-live="polite">
        {busy ? <span className="inline-flex items-center gap-2 text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Signing in…</span> : <span className="text-rose-700">{error}</span>}
      </div>
      <div className="mx-auto mt-1 grid max-w-[264px] grid-cols-3 gap-2.5">
        {KEYS.map((key, index) => key === '' ? <span key={index} /> : (
          <button key={index} type="button" disabled={busy} onClick={(event) => { event.currentTarget.blur(); press(key); }} aria-label={key === 'back' ? 'Delete last digit' : key}
            className="flex h-14 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-xl font-bold text-slate-800 transition-colors hover:border-emerald-300 hover:bg-emerald-50 active:bg-emerald-100 disabled:opacity-50">
            {key === 'back' ? <Delete className="h-5 w-5 text-slate-500" /> : key}
          </button>
        ))}
      </div>
    </div>
  );
};

export const SignInPage: React.FC<{ message?: string; onSignedIn: (session: Session) => void }> = ({ message, onSignedIn }) => {
  const [school, setSchool] = useState<SchoolId>(getLastSchool);
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-sm">
        <h1 className="text-center text-2xl font-extrabold tracking-tight text-slate-900">School fees</h1>
        <p className="mt-1 text-center text-sm text-slate-500">Choose your school and enter your 4-digit passcode.</p>
        {message && <p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-sm font-semibold text-amber-900">{message}</p>}
        <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="School">
            {SCHOOLS.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={school === item.id} onClick={(event) => { event.currentTarget.blur(); setSchool(item.id); }}
                className={`cursor-pointer rounded-xl border-2 px-3 py-2.5 text-left transition-colors ${school === item.id ? 'border-emerald-700 bg-emerald-50' : 'border-slate-200 hover:border-slate-300'}`}>
                <span className="block text-sm font-bold text-slate-900">{item.name}</span>
                <span className="block text-xs text-slate-500">{item.place}</span>
              </button>
            ))}
          </div>
          <div className="mt-4">
            <PinPad resetKey={school} onComplete={async (pin) => {
              const session = await signInRepo(DEFAULT_SCRIPT_WEBAPP_URL, school, pin);
              saveSession(session);
              onSignedIn(session);
            }} />
          </div>
        </div>
      </div>
    </main>
  );
};

/** Kakatiya reports need the management passcode when staff are signed in. */
export const ManagementGate: React.FC<{ schoolId: SchoolId; onSignedIn: (session: Session) => void }> = ({ schoolId, onSignedIn }) => (
  <section className="mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
    <h1 className="text-center text-lg font-extrabold text-slate-900">Reports</h1>
    <p className="mb-3 mt-1 text-center text-sm text-slate-500">Enter the management passcode.</p>
    <PinPad onComplete={async (pin) => {
      const session = await signInRepo(DEFAULT_SCRIPT_WEBAPP_URL, schoolId, pin);
      if (!isManagement(session.role)) throw new Error('This is not the management passcode.');
      saveSession(session);
      onSignedIn(session);
    }} />
  </section>
);
