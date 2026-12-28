import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { DEFAULT_SCRIPT_WEBAPP_URL } from '../config';
import { signInRepo } from '../services/googleSheetsRepository';
import { tellEdunidhi } from '../services/embed';
import { getLastSchool, isManagement, saveSession, type SchoolId, type Session } from '../services/session';

const SCHOOLS: { id: SchoolId; name: string; place: string }[] = [
  { id: 'KAKATIYA', name: 'Kakatiya School', place: 'Boduppal' },
  { id: 'SRI_GAYATRI', name: 'Sri Gayatri School', place: 'Fees and accounts' },
];
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

/** Four boxes and a keypad. The fourth digit submits by itself. */
export const PinPad: React.FC<{ onComplete: (pin: string) => Promise<void>; resetKey?: string }> = ({ onComplete, resetKey }) => {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const state = useRef({ pin: '', busy: false });
  const complete = useRef(onComplete);
  complete.current = onComplete;

  const press = useCallback((key: string) => {
    if (state.current.busy || !key) return;
    const next = key === 'clear' ? '' : key === 'back' ? state.current.pin.slice(0, -1) : (state.current.pin + key).slice(0, 4);
    state.current.pin = next;
    setPin(next);
    setError('');
    if (key === 'back' || key === 'clear' || next.length < 4) return;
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
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3.5 text-center">
        <div className="text-sm font-bold text-slate-700">Enter your 4-digit passcode</div>
        <div className="mt-2.5 flex items-center justify-center gap-1.5" role="status" aria-label={`${pin.length} of 4 digits entered`}>
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className={`flex h-10 w-10 items-center justify-center rounded-lg border-2 bg-white ${index <= pin.length && !busy ? 'border-emerald-600' : 'border-slate-300'} ${busy ? 'animate-pulse' : ''}`}>{index < pin.length && <span className="h-3 w-3 rounded-full bg-slate-900" />}</span>
          ))}
        </div>
      </div>
      <div className="flex min-h-9 items-center justify-center text-center text-sm font-semibold" aria-live="polite">
        {busy ? <span className="inline-flex items-center gap-2 text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Signing in…</span> : <span className="text-rose-700">{error}</span>}
      </div>
      <div className="mx-auto grid max-w-[246px] grid-cols-3 gap-2">
        {KEYS.map((key) => (
          <button key={key} type="button" disabled={busy} onClick={(event) => { event.currentTarget.blur(); press(key); }} aria-label={key === 'back' ? 'Delete last digit' : key === 'clear' ? 'Clear' : key}
            className={`flex h-[50px] cursor-pointer items-center justify-center rounded-[10px] border border-slate-200 bg-slate-50 transition-colors hover:border-emerald-300 hover:bg-emerald-50 active:bg-emerald-100 disabled:opacity-50 ${key.length > 1 ? 'text-sm font-semibold text-slate-600' : 'text-xl font-extrabold text-slate-900'}`}>
            {key === 'back' ? 'Delete' : key === 'clear' ? 'Clear' : key}
          </button>
        ))}
      </div>
    </div>
  );
};

export const SignInPage: React.FC<{ message?: string; onSignedIn: (session: Session) => void }> = ({ message, onSignedIn }) => {
  const [school, setSchool] = useState<SchoolId>(getLastSchool);
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#e9f6ef] to-[#f7f9f8] p-4">
      <div className="w-full max-w-[440px]">
        <div className="rounded-[20px] border border-slate-200 bg-white p-6 shadow-[0_18px_50px_rgba(20,60,50,0.10)]">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700"><Lock className="h-5 w-5" /></div>
          <h1 className="mt-4 text-center text-[22px] font-extrabold tracking-tight text-slate-900">KTS SCHOOL FEES</h1>
          <p className="mb-4 mt-2 text-center text-sm text-slate-500">Choose your school</p>
          {message && <p role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-sm font-semibold text-amber-900">{message}</p>}
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="School">
            {SCHOOLS.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={school === item.id} onClick={(event) => { event.currentTarget.blur(); setSchool(item.id); }}
                className={`cursor-pointer rounded-xl border-2 px-3 py-2.5 text-left transition-colors ${school === item.id ? 'border-emerald-700 bg-emerald-50' : 'border-slate-200 hover:border-slate-300'}`}>
                <span className="block text-sm font-bold text-slate-900">{item.name}</span>
                <span className="block text-xs text-slate-500">{item.place}</span>
              </button>
            ))}
          </div>
          <div className="mt-3">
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

/** Inside Edunidhi there is no passcode page: Edunidhi is asked for a new sign-in. */
export const EdunidhiSignIn: React.FC = () => {
  useEffect(() => { tellEdunidhi('signin'); }, []);
  return <main className="flex min-h-screen items-center justify-center p-4 text-base font-semibold text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" />Opening…</main>;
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
