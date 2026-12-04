import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Point } from '../../src/core/geometry';
import { sanitizeThresholds } from '../../src/core/config';
import { aimPoint, classify, handFeatures, pinchPoint } from '../../src/core/gestures';
import { canonicalHand, place, type FixturePose } from './fixtures';

const POSES: FixturePose[] = ['point', 'pinch', 'fist', 'palm', 'none'];

describe('classify: canonical hands', () => {
  it.each([
    ['point', false, 'point'],
    ['fist', false, 'fist'],
    ['palm', false, 'palm'],
    ['pinch', false, 'pinch'],
    ['none', false, 'none'],
  ] as const)('%s → %s', (pose, prev, expected) => {
    expect(classify(canonicalHand(pose), prev).pose).toBe(expected);
  });

  it('a fist never engages a pinch, even with the thumb on the index tip', () => {
    const fist = canonicalHand('fist');
    const tip = fist[8] as Point;
    fist[4] = { x: tip.x - 0.05, y: tip.y };
    const r = classify(fist, false);
    expect(r.pinched).toBe(false);
    expect(r.pose).toBe('fist');
  });

  it('pinch hysteresis: a gap of 0.3 palm sizes keeps whatever state it had', () => {
    expect(classify(canonicalHand('pinch', 0.3), true).pinched).toBe(true);
    expect(classify(canonicalHand('pinch', 0.3), false).pinched).toBe(false);
    expect(classify(canonicalHand('pinch', 0.5), true).pinched).toBe(false);
  });

  it('aim point leads the index tip by half a palm size along the finger', () => {
    const lm = place(canonicalHand('point'), { x: 500, y: 500, scale: 100 });
    const tip = lm[8] as Point;
    const aim = aimPoint(lm);
    expect(aim.x).toBeCloseTo(tip.x, 6);
    expect(aim.y).toBeCloseTo(tip.y - 50, 6);
  });

  it('pinch point is the thumb-index midpoint', () => {
    const lm = canonicalHand('pinch');
    const p = pinchPoint(lm);
    expect(p.x).toBeCloseTo(((lm[4] as Point).x + (lm[8] as Point).x) / 2);
  });

  it('property: canonical poses survive realistic rotation, scale, translation and mirroring', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...POSES),
        fc.double({ min: -0.6, max: 0.6, noNaN: true }),
        fc.double({ min: 20, max: 600, noNaN: true }),
        fc.double({ min: -2000, max: 2000, noNaN: true }),
        fc.double({ min: -2000, max: 2000, noNaN: true }),
        fc.boolean(),
        (pose, angle, scale, x, y, mirror) => {
          const lm = place(canonicalHand(pose), { x, y, scale, angle, mirror });
          expect(classify(lm, false).pose).toBe(pose);
        },
      ),
    );
  });
});

// Exact invariance. Coordinates on a dyadic grid (k / 1024), translations on
// the same grid and power-of-two scales keep every subtraction and
// multiplication exact in IEEE doubles, so transformed inputs must give
// bit-identical decisions.
const GRID = 1024;
const dyadic = fc.integer({ min: -4 * GRID, max: 4 * GRID }).map((k) => k / GRID);
const dyadicPoint = fc.record({ x: dyadic, y: dyadic });
const randomHand = fc.array(dyadicPoint, { minLength: 21, maxLength: 21 });
/** Canonical poses with dyadic jitter, so the property also covers real poses. */
const jitteredHand = fc
  .tuple(fc.constantFrom(...POSES), fc.array(fc.tuple(fc.integer({ min: -40, max: 40 }), fc.integer({ min: -40, max: 40 })), { minLength: 21, maxLength: 21 }))
  .map(([pose, jit]) =>
    canonicalHand(pose).map((p, i) => {
      const [jx, jy] = jit[i] as [number, number];
      return { x: Math.round(p.x * GRID * 2) / (GRID * 2) + jx / (GRID * 2), y: Math.round(p.y * GRID * 2) / (GRID * 2) + jy / (GRID * 2) };
    }),
  );
const anyHand = fc.oneof(randomHand, jitteredHand);

describe('classify: exact invariance properties', () => {
  it('property: invariant under translation', () => {
    fc.assert(
      fc.property(anyHand, dyadic, dyadic, fc.boolean(), (lm, tx, ty, prev) => {
        const moved = lm.map((p) => ({ x: p.x + tx, y: p.y + ty }));
        expect(classify(moved, prev)).toEqual(classify(lm, prev));
      }),
      { numRuns: 1000 },
    );
  });

  it('property: invariant under uniform scale', () => {
    fc.assert(
      fc.property(anyHand, fc.integer({ min: -6, max: 10 }), fc.boolean(), (lm, k, prev) => {
        const s = 2 ** k;
        const scaled = lm.map((p) => ({ x: p.x * s, y: p.y * s }));
        expect(classify(scaled, prev)).toEqual(classify(lm, prev));
      }),
      { numRuns: 1000 },
    );
  });

  it('property: invariant under horizontal mirroring', () => {
    fc.assert(
      fc.property(anyHand, fc.boolean(), (lm, prev) => {
        const mirrored = lm.map((p) => ({ x: 1 - p.x, y: p.y }));
        expect(classify(mirrored, prev)).toEqual(classify(lm, prev));
      }),
      { numRuns: 1000 },
    );
  });

  it('property: the jittered generator really produces each pose (non-vacuous)', () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(jitteredHand, (lm) => {
        seen.add(classify(lm, false).pose);
      }),
      { numRuns: 500 },
    );
    for (const p of ['point', 'pinch', 'fist', 'palm']) expect(seen.has(p)).toBe(true);
  });
});

describe('classify: thresholds come from the config', () => {
  it('pinchMinIndexReach: 0 lets a tucked index engage a pinch; the default blocks it', () => {
    const fist = canonicalHand('fist');
    const tip = fist[8] as Point;
    fist[4] = { x: tip.x - 0.05, y: tip.y };
    expect(classify(fist, false).pinched).toBe(false);
    expect(classify(fist, false, sanitizeThresholds({ pinchMinIndexReach: 0 })).pinched).toBe(true);
  });

  it('a wider pinch band engages a looser pinch', () => {
    const loose = canonicalHand('pinch', 0.3);
    expect(classify(loose, false).pinched).toBe(false);
    expect(classify(loose, false, sanitizeThresholds({ pinchBand: { engageBelow: 0.32, releaseAbove: 0.45 } })).pinched).toBe(true);
  });

  it('finger ratios are exposed and drive the state', () => {
    const f = handFeatures(canonicalHand('point'));
    expect(f?.ratios).toHaveLength(4);
    expect(f?.fingers[0]).toBe('extended');
    const strict = handFeatures(canonicalHand('point'), sanitizeThresholds({ extendedRatio: 1.6 }));
    expect(strict?.fingers[0]).not.toBe('extended');
  });

  it('property: invariance holds for any valid config', () => {
    const cfgArb = fc.record({
      extendedRatio: fc.double({ min: 0.9, max: 1.7, noNaN: true }),
      curledRatio: fc.double({ min: 0.5, max: 1.4, noNaN: true }),
      pinchMinIndexReach: fc.double({ min: 0, max: 2, noNaN: true }),
      pinchBand: fc.record({ engageBelow: fc.double({ min: 0, max: 1, noNaN: true }), releaseAbove: fc.double({ min: 0, max: 1, noNaN: true }) }),
    }).map(sanitizeThresholds);
    fc.assert(
      fc.property(anyHand, cfgArb, fc.integer({ min: -4, max: 6 }), fc.boolean(), (lm, cfg, k, prev) => {
        const base = classify(lm, prev, cfg);
        const s = 2 ** k;
        expect(classify(lm.map((p) => ({ x: 1 - p.x, y: p.y })), prev, cfg)).toEqual(base);
        expect(classify(lm.map((p) => ({ x: p.x * s + 0.5, y: p.y * s - 0.25 })), prev, cfg)).toEqual(base);
      }),
      { numRuns: 500 },
    );
  });
});

describe('classify: invalid input', () => {
  const finite = fc.double({ min: -1e6, max: 1e6, noNaN: true });
  const point = fc.record({ x: finite, y: finite });
  const badNumber = fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);

  it('property: short or long arrays give none', () => {
    fc.assert(
      fc.property(fc.oneof(fc.array(point, { maxLength: 20 }), fc.array(point, { minLength: 22, maxLength: 40 })), fc.boolean(), (lm, prev) => {
        expect(classify(lm, prev)).toEqual({ pose: 'none', pinched: false });
      }),
    );
  });

  it('property: any non-finite coordinate gives none', () => {
    fc.assert(
      fc.property(fc.constantFrom(...POSES), fc.integer({ min: 0, max: 20 }), badNumber, fc.boolean(), fc.boolean(), (pose, i, bad, onX, prev) => {
        const lm = canonicalHand(pose);
        const p = lm[i] as Point;
        lm[i] = onX ? { x: bad, y: p.y } : { x: p.x, y: bad };
        expect(classify(lm, prev)).toEqual({ pose: 'none', pinched: false });
      }),
    );
  });

  it('property: garbage values give none', () => {
    fc.assert(
      fc.property(fc.anything(), fc.boolean(), (junk, prev) => {
        expect(classify(junk, prev)).toEqual({ pose: 'none', pinched: false });
      }),
    );
  });

  it('a collapsed hand (zero palm size) gives none', () => {
    const lm = Array.from({ length: 21 }, () => ({ x: 3, y: 3 }));
    expect(handFeatures(lm)).toBeNull();
    expect(classify(lm, true)).toEqual({ pose: 'none', pinched: false });
  });

  it('null, undefined and points missing fields give none', () => {
    expect(classify(null, true).pose).toBe('none');
    expect(classify(undefined, false).pose).toBe('none');
    const lm: unknown[] = canonicalHand('point');
    lm[3] = { x: 1 };
    expect(classify(lm, false).pose).toBe('none');
  });
});
