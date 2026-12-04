import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CONFIDENCE_FLOOR,
  DEFAULT_THRESHOLDS,
  flatten,
  fromFlat,
  sameThresholds,
  sanitizeThresholds,
  THRESHOLD_RANGES,
  thresholdsSnippet,
  type GestureThresholds,
  type ThresholdKey,
} from '../../src/core/config';

const KEYS = Object.keys(THRESHOLD_RANGES) as ThresholdKey[];

function isValid(t: GestureThresholds): void {
  const f = flatten(t);
  for (const k of KEYS) {
    expect(Number.isFinite(f[k])).toBe(true);
    expect(f[k]).toBeGreaterThanOrEqual(THRESHOLD_RANGES[k].min);
    expect(f[k]).toBeLessThanOrEqual(THRESHOLD_RANGES[k].max);
  }
  expect(t.curledRatio).toBeLessThanOrEqual(t.extendedRatio);
  expect(t.pinchBand.engageBelow).toBeLessThanOrEqual(t.pinchBand.releaseAbove);
  expect(t.minConfidence).toBeGreaterThanOrEqual(CONFIDENCE_FLOOR);
}

/** Arbitrary (possibly hostile) stored overrides. */
const overrides = fc.oneof(
  fc.anything(),
  fc.record(
    {
      extendedRatio: fc.oneof(fc.double(), fc.string()),
      curledRatio: fc.double(),
      pinchMinIndexReach: fc.double(),
      palmMinPinchRatio: fc.double(),
      thumbOutGap: fc.double(),
      pinchBand: fc.oneof(fc.record({ engageBelow: fc.double(), releaseAbove: fc.double() }, { requiredKeys: [] }), fc.anything()),
      flickSpeed: fc.double(),
      flickMinTravel: fc.double(),
      minConfidence: fc.double(),
    },
    { requiredKeys: [] },
  ),
);

describe('gesture thresholds config', () => {
  it('defaults are the values from the brief', () => {
    expect(DEFAULT_THRESHOLDS).toEqual({
      extendedRatio: 1.15,
      curledRatio: 1.0,
      pinchMinIndexReach: 1.1,
      palmMinPinchRatio: 0.45,
      thumbOutGap: 0.5,
      pinchBand: { engageBelow: 0.25, releaseAbove: 0.35 },
      flickSpeed: 1.2,
      flickMinTravel: 0.3,
      minConfidence: 0.7,
    });
    expect(Object.isFrozen(DEFAULT_THRESHOLDS)).toBe(true);
  });

  it('sanitizing the defaults changes nothing', () => {
    expect(sanitizeThresholds(DEFAULT_THRESHOLDS)).toEqual(DEFAULT_THRESHOLDS);
    expect(sameThresholds(fromFlat(flatten(DEFAULT_THRESHOLDS)), DEFAULT_THRESHOLDS)).toBe(true);
  });

  it('junk falls back to the defaults', () => {
    for (const junk of [null, undefined, 42, 'x', [], {}, { extendedRatio: 'big' }]) {
      expect(sanitizeThresholds(junk)).toEqual(DEFAULT_THRESHOLDS);
    }
  });

  it('confidence can be raised but never lowered below 0.7', () => {
    expect(sanitizeThresholds({ minConfidence: 0.3 }).minConfidence).toBe(0.7);
    expect(sanitizeThresholds({ minConfidence: 0.85 }).minConfidence).toBe(0.85);
  });

  it('an inverted pinch band is repaired, not trusted', () => {
    const t = sanitizeThresholds({ pinchBand: { engageBelow: 0.4, releaseAbove: 0.2 } });
    expect(t.pinchBand).toEqual({ engageBelow: 0.4, releaseAbove: 0.4 });
  });

  it('property: any stored input gives a valid config', () => {
    fc.assert(fc.property(overrides, (o) => isValid(sanitizeThresholds(o))), { numRuns: 2000 });
  });

  it('property: sanitizing is idempotent', () => {
    fc.assert(
      fc.property(overrides, (o) => {
        const once = sanitizeThresholds(o);
        expect(sanitizeThresholds(once)).toEqual(once);
        expect(sameThresholds(fromFlat(flatten(once)), once)).toBe(true);
      }),
    );
  });

  it('property: the snippet round-trips every value (to 3 decimals)', () => {
    fc.assert(
      fc.property(overrides, (o) => {
        const t = sanitizeThresholds(o);
        const s = thresholdsSnippet(t);
        const read = (re: RegExp) => Number((re.exec(s) ?? [])[1]);
        const parsed = {
          extendedRatio: read(/extendedRatio: ([\d.]+)/),
          curledRatio: read(/curledRatio: ([\d.]+)/),
          pinchMinIndexReach: read(/pinchMinIndexReach: ([\d.]+)/),
          palmMinPinchRatio: read(/palmMinPinchRatio: ([\d.]+)/),
          thumbOutGap: read(/thumbOutGap: ([\d.]+)/),
          pinchEngageBelow: read(/engageBelow: ([\d.]+)/),
          pinchReleaseAbove: read(/releaseAbove: ([\d.]+)/),
          flickSpeed: read(/flickSpeed: ([\d.]+)/),
          flickMinTravel: read(/flickMinTravel: ([\d.]+)/),
          minConfidence: read(/minConfidence: ([\d.]+)/),
        };
        const f = flatten(t);
        for (const k of KEYS) expect(parsed[k]).toBeCloseTo(f[k], 3);
      }),
    );
  });

  it('the default snippet is the literal in config.ts', () => {
    expect(thresholdsSnippet(DEFAULT_THRESHOLDS)).toContain('pinchBand: Object.freeze({ engageBelow: 0.25, releaseAbove: 0.35 }),');
    expect(thresholdsSnippet(DEFAULT_THRESHOLDS)).toContain('minConfidence: 0.7,');
  });
});
