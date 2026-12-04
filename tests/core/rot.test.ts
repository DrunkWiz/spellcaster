import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DAY_MS, describeAge, ECTOPLASM, formatAge, HOUR_MS, ROT_ORDER, rotForAge, rotLevel, rotRank } from '../../src/core/rot';

describe('rot', () => {
  it('uses the 1 h / 1 d / 3 d thresholds', () => {
    const now = 1_800_000_000_000;
    expect(rotLevel(now, now)).toBe('fresh');
    expect(rotLevel(now - HOUR_MS + 1, now)).toBe('fresh');
    expect(rotLevel(now - HOUR_MS, now)).toBe('stale');
    expect(rotLevel(now - DAY_MS + 1, now)).toBe('stale');
    expect(rotLevel(now - DAY_MS, now)).toBe('rotting');
    expect(rotLevel(now - 3 * DAY_MS + 1, now)).toBe('rotting');
    expect(rotLevel(now - 3 * DAY_MS, now)).toBe('dead');
  });

  it('ectoplasm is 1, 2, 3, 5', () => {
    expect(ROT_ORDER.map((l) => ECTOPLASM[l])).toEqual([1, 2, 3, 5]);
  });

  it('missing or future timestamps are fresh', () => {
    expect(rotLevel(undefined, 1000)).toBe('fresh');
    expect(rotLevel(null, 1000)).toBe('fresh');
    expect(rotLevel(5000, 1000)).toBe('fresh');
    expect(rotLevel(Number.NEGATIVE_INFINITY, 1000)).toBe('dead');
  });

  it('property: total. Every input gives one of the four levels', () => {
    const anyNum = fc.oneof(fc.double(), fc.constant(undefined), fc.constant(null), fc.integer());
    fc.assert(
      fc.property(anyNum, fc.double(), (last, now) => {
        expect(ROT_ORDER).toContain(rotLevel(last as number | null | undefined, now));
      }),
      { numRuns: 2000 },
    );
  });

  it('property: monotonic in age', () => {
    const age = fc.double({ noNaN: true });
    fc.assert(
      fc.property(age, age, (a, b) => {
        const [young, old] = a <= b ? [a, b] : [b, a];
        expect(rotRank(rotForAge(young))).toBeLessThanOrEqual(rotRank(rotForAge(old)));
      }),
      { numRuns: 2000 },
    );
  });

  it('property: monotonic in lastAccessed for a fixed now (older tab, same or worse rot)', () => {
    const t = fc.integer({ min: 0, max: 2_000_000_000_000 });
    fc.assert(
      fc.property(t, t, t, (now, a, b) => {
        const [older, newer] = a <= b ? [a, b] : [b, a];
        expect(rotRank(rotLevel(older, now))).toBeGreaterThanOrEqual(rotRank(rotLevel(newer, now)));
      }),
    );
  });

  it('describeAge reads naturally after a title', () => {
    expect(describeAge(10_000)).toBe('last used just now');
    expect(describeAge(-5)).toBe('last used just now');
    expect(describeAge(42 * 60_000)).toBe('42 min old');
    expect(describeAge(5 * HOUR_MS)).toBe('5 h old');
    expect(describeAge(3 * DAY_MS)).toBe('3 d old');
    expect(describeAge(Number.POSITIVE_INFINITY)).toBe('ages old');
    expect(describeAge(Number.NaN)).toBe('age unknown');
  });

  it('property: describeAge covers every formatAge output without "just now old"', () => {
    const age = fc.oneof(fc.double(), fc.integer({ min: -1e3, max: 1e12 }), fc.constantFrom(0, 59_999, 60_000, HOUR_MS - 1, HOUR_MS, DAY_MS - 1, DAY_MS));
    fc.assert(
      fc.property(age, (a) => {
        const d = describeAge(a);
        expect(d).not.toContain('just now old');
        if (Number.isNaN(a)) expect(d).toBe('age unknown');
        else if (formatAge(a) === 'just now') expect(d).toBe('last used just now');
        else expect(d).toBe(`${formatAge(a)} old`);
      }),
      { numRuns: 2000 },
    );
  });

  it('formats ages', () => {
    expect(formatAge(10_000)).toBe('just now');
    expect(formatAge(42 * 60_000)).toBe('42 min');
    expect(formatAge(5 * HOUR_MS + 1)).toBe('5 h');
    expect(formatAge(3 * DAY_MS)).toBe('3 d');
    expect(formatAge(Number.NaN)).toBe('just now');
  });
});
