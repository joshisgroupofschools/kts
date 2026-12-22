/**
 * A saved revision may be used for a lightweight startup check only when the
 * matching local roster cache is complete and has a prior successful sync.
 */
export function getVerifiedCachedRevision(
  rawRevision: string | null,
  hasCompleteCachedData: boolean,
  lastSuccessfulSync: string | undefined,
): number | undefined {
  if (!hasCompleteCachedData || !lastSuccessfulSync || !Number.isFinite(Date.parse(lastSuccessfulSync))) return undefined;
  if (!rawRevision || !/^\d+$/.test(rawRevision)) return undefined;
  const revision = Number(rawRevision);
  return Number.isSafeInteger(revision) ? revision : undefined;
}

export function parseBackendRevision(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  const revision = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : undefined;
}
