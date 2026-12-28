import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export const primaryButton = 'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-default disabled:opacity-50';
export const plainButton = 'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-default disabled:opacity-50';

/** One window style for the whole software. Escape closes it unless something is being saved. */
export const Dialog: React.FC<{ id?: string; title: string; note?: React.ReactNode; width?: string; busy?: boolean; error?: string | null; onClose: () => void; actions?: React.ReactNode; children: React.ReactNode }> = ({ id, title, note, width = 'max-w-lg', busy, error, onClose, actions, children }) => {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ busy, onClose });
  latest.current = { busy, onClose };
  useEffect(() => {
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !latest.current.busy) latest.current.onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);
  return (
    <div id={id} className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4">
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[94vh] w-full flex-col rounded-t-2xl bg-white text-slate-900 shadow-xl outline-none sm:rounded-2xl ${width}`}>
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="min-w-0"><h2 className="text-lg font-extrabold leading-tight tracking-tight">{title}</h2>{note && <div className="mt-0.5 text-sm text-slate-500">{note}</div>}</div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="-mr-2 inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {(actions || error) && <footer className="border-t border-slate-200 px-5 py-3">
          {error && <div role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-800">{error}</div>}
          {actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
        </footer>}
      </div>
    </div>
  );
};
