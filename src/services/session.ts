import { EMBEDDED, EMBED_SCHOOL } from './embed';

export type SchoolId = 'KAKATIYA' | 'SRI_GAYATRI';
export type AccessRole = 'STAFF' | 'MANAGEMENT' | 'MANAGEMENT_EDIT' | 'MANAGEMENT_VIEW' | 'PRINCIPAL';
export interface Session { schoolId: SchoolId; role: AccessRole; token: string }

// Edunidhi puts the sign-in of the school here before it opens this page, so
// nobody types a second passcode. Each school has its own.
const SESSION_KEY = !EMBEDDED ? 'kts_session' : EMBED_SCHOOL === 'KAKATIYA' ? 'kts_session_edunidhi_kakatiya' : 'kts_session_edunidhi';
const SCHOOL_KEY = 'sfc_active_school';
export const SIGN_IN_AGAIN_EVENT = 'kts-sign-in-again';

// Kept in memory too, so the page still works when browser storage is blocked.
let current: Session | null | undefined;

export function getSession(): Session | null {
  if (current !== undefined) return current;
  try {
    const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    current = saved && saved.token && saved.role && saved.schoolId && (!EMBEDDED || saved.schoolId === EMBED_SCHOOL) ? saved as Session : null;
  } catch { current = null; }
  return current;
}

export function saveSession(session: Session) {
  current = session;
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* Memory copy is enough for this page. */ }
  if (EMBEDDED) return;
  try { localStorage.setItem(SCHOOL_KEY, session.schoolId); } catch { /* Only remembers the last school. */ }
}

export function clearSession() {
  current = null;
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* Nothing saved. */ }
}

export function getLastSchool(): SchoolId {
  if (EMBEDDED) return EMBED_SCHOOL;
  try { return localStorage.getItem(SCHOOL_KEY) === 'SRI_GAYATRI' ? 'SRI_GAYATRI' : 'KAKATIYA'; } catch { return 'KAKATIYA'; }
}

export function getActiveSchool(): SchoolId {
  return getSession()?.schoolId || getLastSchool();
}

const deviceKey = (school: SchoolId) => `kts_device_${school}`;
export function getDeviceToken(school: SchoolId): string {
  try { return localStorage.getItem(deviceKey(school)) || ''; } catch { return ''; }
}
export function saveDeviceToken(school: SchoolId, token: string) {
  if (!token) return;
  try { localStorage.setItem(deviceKey(school), token); } catch { /* The next sign-in still works. */ }
}

/** Kakatiya reports open for management only. Sri Gayatri has its own three roles. */
export function canSeeReports(role: AccessRole) { return role !== 'STAFF'; }
export function canChangeRecords(role: AccessRole) { return role !== 'MANAGEMENT_VIEW'; }
export function isManagement(role: AccessRole) { return role === 'MANAGEMENT' || role === 'MANAGEMENT_EDIT'; }
