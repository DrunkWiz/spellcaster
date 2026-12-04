import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { rectOverlapArea } from '../../src/core/geometry';
import { jarRect, layoutGhosts, playArea, truncateTitle } from '../../src/core/layout';

const EPS = 1e-6;

describe('layout', () => {
  it('property: 1 to 60 ghosts stay inside the play area with < 20% pairwise overlap', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60 }),
        fc.integer({ min: 320, max: 3840 }),
        fc.integer({ min: 240, max: 2160 }),
        fc.double({ min: 0, max: 1e12, noNaN: true }),
        fc.boolean(),
        (n, w, h, now, reducedMotion) => {
          const area = playArea({ w, h });
          const ids = Array.from({ length: n }, (_, i) => `tab-${i * 7919}`);
          const slots = layoutGhosts(ids, area, now, { reducedMotion });
          expect(slots).toHaveLength(n);
          for (const s of slots) {
            expect(s.box.w).toBeGreaterThan(0);
            expect(s.box.x).toBeGreaterThanOrEqual(area.x - EPS);
            expect(s.box.y).toBeGreaterThanOrEqual(area.y - EPS);
            expect(s.box.x + s.box.w).toBeLessThanOrEqual(area.x + area.w + EPS);
            expect(s.box.y + s.box.h).toBeLessThanOrEqual(area.y + area.h + EPS);
            // Inside the viewport too.
            expect(s.box.x + s.box.w).toBeLessThanOrEqual(w);
            expect(s.box.y + s.box.h).toBeLessThanOrEqual(h);
          }
          for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
              const a = slots[i]!.box;
              const b = slots[j]!.box;
              const smaller = Math.min(a.w * a.h, b.w * b.h);
              expect(rectOverlapArea(a, b)).toBeLessThan(0.2 * smaller);
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('property: ghosts never cover the jar', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 60 }), fc.integer({ min: 320, max: 3840 }), fc.integer({ min: 240, max: 2160 }), (n, w, h) => {
        const jar = jarRect({ w, h });
        const slots = layoutGhosts(Array.from({ length: n }, (_, i) => String(i)), playArea({ w, h }), 12345, { reducedMotion: false });
        for (const s of slots) expect(rectOverlapArea(s.box, jar)).toBe(0);
      }),
    );
  });

  it('property: with a left inset (tuning panel), ghosts stay clear of it, of the jar, and inside the viewport', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60 }),
        fc.integer({ min: 640, max: 3840 }),
        fc.integer({ min: 480, max: 2160 }),
        fc.double({ min: 0, max: 1e12, noNaN: true }),
        fc.boolean(),
        fc.integer({ min: 0, max: 400 }),
        (n, w, h, now, reducedMotion, panelRight) => {
          const vp = { w, h };
          const area = playArea(vp, { left: panelRight + 8 });
          const slots = layoutGhosts(Array.from({ length: n }, (_, i) => `t${i}`), area, now, { reducedMotion });
          const panel = { x: 0, y: 0, w: panelRight, h };
          const jar = jarRect(vp);
          for (const s of slots) {
            expect(rectOverlapArea(s.box, panel)).toBe(0);
            expect(rectOverlapArea(s.box, jar)).toBe(0);
            expect(s.box.x).toBeGreaterThanOrEqual(-EPS);
            expect(s.box.x + s.box.w).toBeLessThanOrEqual(w + EPS);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it('insets are ignored when missing, negative or non-finite', () => {
    const vp = { w: 1280, h: 720 };
    for (const left of [undefined, -50, Number.NaN, Number.POSITIVE_INFINITY]) {
      const a = playArea(vp, { left });
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + a.w).toBeLessThanOrEqual(vp.w);
    }
    expect(playArea(vp, {})).toEqual(playArea(vp));
  });

  it('reduced motion means no drift', () => {
    const area = playArea({ w: 1280, h: 720 });
    const a = layoutGhosts(['a', 'b'], area, 0, { reducedMotion: true });
    const b = layoutGhosts(['a', 'b'], area, 98765, { reducedMotion: true });
    expect(a).toEqual(b);
  });

  it('drift is deterministic for a given time', () => {
    const area = playArea({ w: 1280, h: 720 });
    expect(layoutGhosts(['x'], area, 500, { reducedMotion: false })).toEqual(layoutGhosts(['x'], area, 500, { reducedMotion: false }));
  });
});

describe('truncateTitle', () => {
  it('keeps short titles and cuts long ones to 28 chars with an ellipsis', () => {
    expect(truncateTitle('Inbox')).toBe('Inbox');
    const long = 'The quick brown fox jumps over the lazy dog';
    const t = truncateTitle(long);
    expect(Array.from(t)).toHaveLength(28);
    expect(t.endsWith('…')).toBe(true);
  });

  it('property: never longer than 28 code points, and a prefix of the cleaned title', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 80 }), (s) => {
        const t = truncateTitle(s);
        expect(Array.from(t).length).toBeLessThanOrEqual(28);
        const clean = s.replace(/\s+/g, ' ').trim();
        expect(clean.startsWith(t.endsWith('…') && t !== clean ? t.slice(0, -1) : t)).toBe(true);
      }),
    );
  });

  it('does not split emoji surrogate pairs', () => {
    const t = truncateTitle('👻'.repeat(40));
    expect(Array.from(t)).toHaveLength(28);
    expect(t).toBe(`${'👻'.repeat(27)}…`);
  });
});
