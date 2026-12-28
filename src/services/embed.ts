import type { AppView } from '../types';

/**
 * Edunidhi shows each school as one page: its own student list, with this app
 * in a frame for the other pages and for the forms. It is the same app on the
 * same records. Both have the same web address, and messages from any other
 * address are ignored.
 */
const framed = () => { try { return window.parent !== window && new URLSearchParams(window.location.search).get('embed') === '1'; } catch { return false; } };
export const EMBEDDED = typeof window !== 'undefined' && framed();
/** The school Edunidhi opened this frame for. */
export const EMBED_SCHOOL = EMBEDDED && new URLSearchParams(window.location.search).get('school') === 'KAKATIYA' ? 'KAKATIYA' as const : 'SRI_GAYATRI' as const;

/** Forms that open over Edunidhi's own list, with nothing of this app around them. */
export type EmbedForm = 'PAYMENT' | 'LEDGER' | 'FEE_STRUCTURE' | 'ADD_STUDENT' | 'BULK_UPLOAD' | 'SCHOOL_SETTINGS' | 'CLASS_MASTER' | 'HELP';
const FORMS: EmbedForm[] = ['PAYMENT', 'LEDGER', 'FEE_STRUCTURE', 'ADD_STUDENT', 'BULK_UPLOAD', 'SCHOOL_SETTINGS', 'CLASS_MASTER', 'HELP'];
export interface EmbedRequest { view?: AppView; form?: EmbedForm; studentId?: string; retry?: boolean }

export function tellEdunidhi(type: 'ready' | 'saved' | 'signin' | 'shown' | 'closed' | 'failed', message = '') {
  if (EMBEDDED) window.parent.postMessage({ source: 'kts', type, message }, window.location.origin);
}

export function onEdunidhiRequest(handler: (request: EmbedRequest) => void) {
  if (!EMBEDDED) return () => {};
  const listen = (event: MessageEvent) => {
    if (event.origin !== window.location.origin || event.source !== window.parent || event.data?.source !== 'edunidhi') return;
    handler({
      view: event.data.view,
      form: FORMS.includes(event.data.form) ? event.data.form : undefined,
      studentId: typeof event.data.studentId === 'string' ? event.data.studentId : undefined,
      retry: event.data.retry === true,
    });
  };
  window.addEventListener('message', listen);
  return () => window.removeEventListener('message', listen);
}
