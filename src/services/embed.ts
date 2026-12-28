import type { AppView } from '../types';

/**
 * Edunidhi shows Sri Gayatri's fees and accounts inside its own page by opening
 * this app in a frame. It is the same app on the same records; only the outer
 * header is left out. The two pages have the same web address, and messages
 * from any other address are ignored.
 */
const framed = () => { try { return window.parent !== window && new URLSearchParams(window.location.search).get('embed') === '1'; } catch { return false; } };
export const EMBEDDED = typeof window !== 'undefined' && framed();

export interface EmbedRequest { view?: AppView; studentId?: string }

export function tellEdunidhi(type: 'ready' | 'saved' | 'signin') {
  if (EMBEDDED) window.parent.postMessage({ source: 'kts', type }, window.location.origin);
}

export function onEdunidhiRequest(handler: (request: EmbedRequest) => void) {
  if (!EMBEDDED) return () => {};
  const listen = (event: MessageEvent) => {
    if (event.origin !== window.location.origin || event.source !== window.parent || event.data?.source !== 'edunidhi') return;
    handler({ view: event.data.view, studentId: typeof event.data.studentId === 'string' ? event.data.studentId : undefined });
  };
  window.addEventListener('message', listen);
  return () => window.removeEventListener('message', listen);
}
