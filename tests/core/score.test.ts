import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dropLast, EMPTY_SCORE, record, summarize, undoLast, type Score, type ScoreEntry } from '../../src/core/score';

const entryArb: fc.Arbitrary<ScoreEntry> = fc.record({
  kind: fc.constantFrom('banish' as const, 'jar' as const),
  tabId: fc.nat(),
  title: fc.string({ maxLength: 30 }),
  ageMs: fc.double({ min: 0, max: 1e11, noNaN: true }),
  ectoplasm: fc.oneof(fc.constantFrom(1, 2, 3, 5), fc.double()),
});

type Op = { op: 'record'; entry: ScoreEntry } | { op: 'undo' } | { op: 'drop' };
const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 3, arbitrary: entryArb.map((entry) => ({ op: 'record' as const, entry })) },
  { weight: 2, arbitrary: fc.constant({ op: 'undo' as const }) },
  { weight: 1, arbitrary: fc.constant({ op: 'drop' as const }) },
);

function run(ops: Op[]): Score {
  return ops.reduce<Score>((s, o) => (o.op === 'record' ? record(s, o.entry) : o.op === 'undo' ? undoLast(s).score : dropLast(s).score), EMPTY_SCORE);
}

describe('score', () => {
  it('records banish and jar with their ectoplasm', () => {
    let s = record(EMPTY_SCORE, { kind: 'banish', tabId: 1, title: 'a', ageMs: 10, ectoplasm: 5 });
    s = record(s, { kind: 'jar', tabId: 2, title: 'b', ageMs: 20, ectoplasm: 2 });
    expect(s).toMatchObject({ banished: 1, jarred: 1, ectoplasm: 7 });
  });

  it('property: undo is exactly symmetric. undoLast(record(s, e)) deep-equals s', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), entryArb, (ops, e) => {
        const s = run(ops);
        const { score, entry } = undoLast(record(s, e));
        expect(score).toEqual(s);
        expect(entry?.kind).toBe(e.kind);
      }),
      { numRuns: 1000 },
    );
  });

  it('property: counters are never negative and stay safe integers', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 80 }), (ops) => {
        let s: Score = EMPTY_SCORE;
        for (const o of ops) {
          s = o.op === 'record' ? record(s, o.entry) : o.op === 'undo' ? undoLast(s).score : dropLast(s).score;
          for (const v of [s.banished, s.jarred, s.ectoplasm]) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(Number.isSafeInteger(v)).toBe(true);
          }
        }
      }),
      { numRuns: 1000 },
    );
  });

  it('property: undoing everything returns to zero when nothing was dropped', () => {
    fc.assert(
      fc.property(fc.array(entryArb, { maxLength: 30 }), (entries) => {
        let s = entries.reduce(record, EMPTY_SCORE);
        for (let i = 0; i < entries.length; i++) s = undoLast(s).score;
        expect(s).toEqual(EMPTY_SCORE);
      }),
    );
  });

  it('regression: a failed restore keeps the tab in the summary and points, and the next undo targets the earlier entry', () => {
    let s = record(EMPTY_SCORE, { kind: 'jar', tabId: 1, title: 'recent', ageMs: 1000, ectoplasm: 1 });
    s = record(s, { kind: 'banish', tabId: 2, title: 'ancient', ageMs: 9e8, ectoplasm: 5 });
    s = dropLast(s).score; // restoring "ancient" failed
    expect(summarize(s)).toEqual({ tabsCleared: 2, oldest: { title: 'ancient', ageMs: 9e8 }, ectoplasm: 6 });
    const u = undoLast(s);
    expect(u.entry?.title).toBe('recent');
    expect(u.score).toMatchObject({ banished: 1, jarred: 0, ectoplasm: 5 });
    expect(summarize(u.score)).toEqual({ tabsCleared: 1, oldest: { title: 'ancient', ageMs: 9e8 }, ectoplasm: 5 });
    // Nothing left to undo; the settled tab still counts.
    expect(undoLast(u.score).entry).toBeNull();
  });

  it('property: counters always equal the sum of undoable plus settled entries, and the summary covers both', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 80 }), (ops) => {
        const s = run(ops);
        const all = [...s.settled, ...s.history];
        expect(s.banished).toBe(all.filter((e) => e.kind === 'banish').length);
        expect(s.jarred).toBe(all.filter((e) => e.kind === 'jar').length);
        expect(s.ectoplasm).toBe(all.reduce((n, e) => n + e.ectoplasm, 0));
        const sum = summarize(s);
        expect(sum.tabsCleared).toBe(all.length);
        const maxAge = Math.max(-1, ...all.map((e) => e.ageMs));
        expect(sum.oldest?.ageMs ?? -1).toBe(maxAge);
      }),
      { numRuns: 1000 },
    );
  });

  it('property: dropLast never changes the counters and undo never touches settled entries', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 60 }), (ops) => {
        const s = run(ops);
        const d = dropLast(s).score;
        expect([d.banished, d.jarred, d.ectoplasm]).toEqual([s.banished, s.jarred, s.ectoplasm]);
        expect(undoLast(s).score.settled).toBe(s.settled);
      }),
    );
  });

  it('undo on an empty score does nothing', () => {
    expect(undoLast(EMPTY_SCORE)).toEqual({ score: EMPTY_SCORE, entry: null });
  });

  it('summary reports tabs cleared, the oldest tab and ectoplasm', () => {
    let s = record(EMPTY_SCORE, { kind: 'banish', tabId: 1, title: 'new', ageMs: 1000, ectoplasm: 1 });
    s = record(s, { kind: 'jar', tabId: 2, title: 'ancient', ageMs: 9e8, ectoplasm: 5 });
    expect(summarize(s)).toEqual({ tabsCleared: 2, oldest: { title: 'ancient', ageMs: 9e8 }, ectoplasm: 6 });
    expect(summarize(EMPTY_SCORE)).toEqual({ tabsCleared: 0, oldest: null, ectoplasm: 0 });
  });
});
