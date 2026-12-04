// How rotten a ghost is, from how long ago its tab was last accessed.

export type RotLevel = 'fresh' | 'stale' | 'rotting' | 'dead';

export const ROT_ORDER: readonly RotLevel[] = ['fresh', 'stale', 'rotting', 'dead'];

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** Age at which each level starts. */
export const ROT_THRESHOLDS = {
  stale: HOUR_MS,
  rotting: DAY_MS,
  dead: 3 * DAY_MS,
} as const;

export const ECTOPLASM: Readonly<Record<RotLevel, number>> = {
  fresh: 1,
  stale: 2,
  rotting: 3,
  dead: 5,
};

/** Total and monotonic. NaN or negative ages are fresh: unknown age earns no bonus. */
export function rotForAge(ageMs: number): RotLevel {
  if (Number.isNaN(ageMs) || ageMs < ROT_THRESHOLDS.stale) return 'fresh';
  if (ageMs < ROT_THRESHOLDS.rotting) return 'stale';
  if (ageMs < ROT_THRESHOLDS.dead) return 'rotting';
  return 'dead';
}

/** Age in ms, or NaN when lastAccessed is missing or the result is not a number. */
export function tabAgeMs(lastAccessedMs: number | null | undefined, nowMs: number): number {
  if (typeof lastAccessedMs !== 'number' || typeof nowMs !== 'number') return Number.NaN;
  return nowMs - lastAccessedMs;
}

export function rotLevel(lastAccessedMs: number | null | undefined, nowMs: number): RotLevel {
  return rotForAge(tabAgeMs(lastAccessedMs, nowMs));
}

export function rotRank(level: RotLevel): number {
  return ROT_ORDER.indexOf(level);
}

export function ectoplasmFor(level: RotLevel): number {
  return ECTOPLASM[level];
}

/** Short human age: "just now", "42 min", "5 h", "3 d". */
/**
 * Age phrase that reads naturally after a tab title, e.g. "Inbox (3 d old)".
 * "just now" becomes "last used just now" (age is time since last use, not
 * since opening). NaN gives "age unknown".
 */
export function describeAge(ageMs: number): string {
  if (Number.isNaN(ageMs)) return 'age unknown';
  const a = formatAge(ageMs);
  return a === 'just now' ? 'last used just now' : `${a} old`;
}

export function formatAge(ageMs: number): string {
  if (!(ageMs >= MINUTE_MS)) return 'just now';
  if (ageMs === Number.POSITIVE_INFINITY) return 'ages';
  if (ageMs < HOUR_MS) return `${Math.floor(ageMs / MINUTE_MS)} min`;
  if (ageMs < DAY_MS) return `${Math.floor(ageMs / HOUR_MS)} h`;
  return `${Math.floor(ageMs / DAY_MS)} d`;
}
