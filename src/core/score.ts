// Score keeping. Undo subtracts exactly what the undone action added.

export type ActionKind = 'banish' | 'jar';

export interface ScoreEntry {
  readonly kind: ActionKind;
  readonly tabId: number;
  readonly title: string;
  readonly ageMs: number;
  readonly ectoplasm: number;
  readonly sessionId?: string;
  readonly bookmarkId?: string;
}

export interface Score {
  readonly banished: number;
  readonly jarred: number;
  readonly ectoplasm: number;
  /** Undoable actions, newest last. Undo pops from here. */
  readonly history: readonly ScoreEntry[];
  /**
   * Completed actions that can no longer be undone (their restore failed).
   * They still count in the score and in the summary, but undo skips them.
   */
  readonly settled: readonly ScoreEntry[];
}

export interface Summary {
  readonly tabsCleared: number;
  readonly oldest: { readonly title: string; readonly ageMs: number } | null;
  readonly ectoplasm: number;
}

export const EMPTY_SCORE: Score = { banished: 0, jarred: 0, ectoplasm: 0, history: [], settled: [] };

/** Ectoplasm is stored as a non-negative safe integer so add and subtract are exact. */
function cleanEctoplasm(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(Math.round(v), 1_000_000);
}

export function record(score: Score, entry: ScoreEntry): Score {
  const stored: ScoreEntry = { ...entry, ectoplasm: cleanEctoplasm(entry.ectoplasm) };
  return {
    banished: score.banished + (stored.kind === 'banish' ? 1 : 0),
    jarred: score.jarred + (stored.kind === 'jar' ? 1 : 0),
    ectoplasm: score.ectoplasm + stored.ectoplasm,
    history: [...score.history, stored],
    settled: score.settled,
  };
}

export function lastEntry(score: Score): ScoreEntry | null {
  return score.history[score.history.length - 1] ?? null;
}

/** Removes the last entry and subtracts exactly what it added. */
export function undoLast(score: Score): { score: Score; entry: ScoreEntry | null } {
  const entry = lastEntry(score);
  if (!entry) return { score, entry: null };
  return {
    entry,
    score: {
      banished: score.banished - (entry.kind === 'banish' ? 1 : 0),
      jarred: score.jarred - (entry.kind === 'jar' ? 1 : 0),
      ectoplasm: score.ectoplasm - entry.ectoplasm,
      history: score.history.slice(0, -1),
      settled: score.settled,
    },
  };
}

/**
 * Marks the last undoable entry as settled without changing the counters.
 * Used when a restore fails: the tab is still closed, so the points still
 * stand and the summary still includes it. The next undo targets the entry
 * before it.
 */
export function dropLast(score: Score): { score: Score; entry: ScoreEntry | null } {
  const entry = lastEntry(score);
  if (!entry) return { score, entry: null };
  return {
    entry,
    score: { ...score, history: score.history.slice(0, -1), settled: [...score.settled, entry] },
  };
}

/** Every completed action that still counts: undoable ones plus settled ones. */
export function clearedEntries(score: Score): readonly ScoreEntry[] {
  return [...score.settled, ...score.history];
}

export function summarize(score: Score): Summary {
  let oldest: Summary['oldest'] = null;
  for (const e of clearedEntries(score)) {
    const age = Number.isFinite(e.ageMs) ? e.ageMs : -1;
    if (age >= 0 && (oldest === null || age > oldest.ageMs)) oldest = { title: e.title, ageMs: age };
  }
  return { tabsCleared: score.banished + score.jarred, oldest, ectoplasm: score.ectoplasm };
}
