// Classifier and state machine on GENUINE landmarks: MediaPipe's own expected
// HandLandmarker output for real photos (tests/fixtures/mediapipe/SOURCES.md).
// Normalised coordinates are scaled by each photo's pixel size so x and y
// share units, as the app does. Any extra transform below (mirroring,
// scaling, simulated hold time) is labelled where it's applied.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS, sanitizeThresholds } from '../../src/core/config';
import type { Point } from '../../src/core/geometry';
import { classify, handFeatures } from '../../src/core/gestures';
import { initialState, step, type InteractionEvent } from '../../src/core/interaction';
import { canonicalHand, place } from './fixtures';

const DIR = new URL('../fixtures/mediapipe/', import.meta.url);
const SAMPLES = {
  pointing_up: { px: [358, 376], sha: '6bfcd360c0caa82559396d387ac30e1d59efab3b3d96b5512f4f018d0abae7c4' },
  fist: { px: [358, 354], sha: '4b0ad2b00d5f2d140450f9f168af0f7422ecf6b630b7d64a213bcf6f04fb078b' },
  thumb_up: { px: [382, 406], sha: 'feddaa81e188b9bceae12a96766f71e8ff3b2b316b4a31d64054d8a329e6015e' },
  victory: { px: [342, 362], sha: '73fb59741872bc66b79982d4c9765a4128d6308cc5d919100615080c0f4c0c55' },
} as const;
type Name = keyof typeof SAMPLES;

/** Reads the 21 image-space landmarks (not world_landmarks) from a MediaPipe pbtxt, in pixels. */
function load(name: Name): Point[] {
  const raw = readFileSync(new URL(`${name}_landmarks.pbtxt`, DIR));
  expect(createHash('sha256').update(raw).digest('hex'), `${name} checksum`).toBe(SAMPLES[name].sha);
  const text = raw.toString('utf8');
  const start = text.indexOf('\nlandmarks {');
  const end = text.indexOf('world_landmarks');
  const [w, h] = SAMPLES[name].px;
  const pts = [...text.slice(start, end).matchAll(/x: (-?[\d.e+-]+)\s+y: (-?[\d.e+-]+)/g)].map((m) => ({ x: Number(m[1]) * w, y: Number(m[2]) * h }));
  expect(pts).toHaveLength(21);
  return pts;
}

describe('real MediaPipe landmarks (official test photos)', () => {
  it.each([
    ['pointing_up', 'point'],
    ['fist', 'fist'],
    ['thumb_up', 'none'], // regression: was read as "fist", so a thumbs-up held 0.6 s undid a tab
    ['victory', 'none'], // not a Spellcaster gesture
  ] as const)('%s → %s', (name, pose) => {
    expect(classify(load(name), false).pose).toBe(pose);
  });

  it('thumb geometry: measured gaps (palm sizes) sit well either side of the default 0.5', () => {
    const gap = (n: Name) => handFeatures(load(n))!.thumbGap;
    expect(gap('fist')).toBeLessThan(0.25); // measured ≈ 0.13: thumb rests on the fingers
    expect(gap('thumb_up')).toBeGreaterThan(0.75); // measured ≈ 0.87: thumb clear of the fingers
    expect(gap('pointing_up')).toBeLessThan(0.25); // ≈ 0.11
    expect(DEFAULT_THRESHOLDS.thumbOutGap).toBe(0.5);
  });

  it('transformed real landmarks (mirrored, ×0.5 and ×4 scale, translated) classify the same', () => {
    for (const name of Object.keys(SAMPLES) as Name[]) {
      const lm = load(name);
      const base = classify(lm, false);
      for (const t of [
        (p: Point) => ({ x: 1000 - p.x, y: p.y }), // TRANSFORM: horizontal mirror
        (p: Point) => ({ x: p.x * 0.5 + 40, y: p.y * 0.5 - 7 }), // TRANSFORM: scale + translate
        (p: Point) => ({ x: p.x * 4, y: p.y * 4 }), // TRANSFORM: scale
      ]) {
        expect(classify(lm.map(t), false)).toEqual(base);
      }
    }
  });

  // Replay: a REAL single-frame landmark set repeated at 30 fps (SIMULATED hold
  // time, no motion). Tests the timed behaviour on real geometry.
  const hold = (lm: Point[], ms: number, conf = 0.99) => {
    let s = initialState();
    const events: InteractionEvent['type'][] = [];
    for (let t = 0; t <= ms; t += 33) {
      const r = step(s, { nowMs: t, hand: { landmarks: lm, confidence: conf } }, { hitTest: () => null, inJar: () => false });
      s = r.state;
      events.push(...r.events.map((e) => e.type));
    }
    return { events, state: s };
  };

  it('replay: real fist held 3 s (simulated) undoes exactly once, not before 0.6 s', () => {
    expect(hold(load('fist'), 560).events).toEqual([]);
    expect(hold(load('fist'), 3000).events).toEqual(['undo']);
  });

  it('replay: real thumbs-up held 3 s (simulated) never undoes', () => {
    expect(hold(load('thumb_up'), 3000).events).toEqual([]);
  });

  it('replay: real pointing hand held aims (reticle + beam), with no actions', () => {
    const r = hold(load('pointing_up'), 1000);
    expect(r.events).toEqual([]);
    expect(r.state.phase).toBe('aiming');
    expect(r.state.reticle).not.toBeNull();
  });

  it('replay: below the 0.7 gate a real fist does nothing', () => {
    expect(hold(load('fist'), 3000, 0.69).events).toEqual([]);
  });
});

describe('thumb rule on synthetic hands (SYNTHETIC landmarks, not real footage)', () => {
  /** Canonical fist with the thumb tip moved so its nearest finger joint is `gap` palm sizes away. */
  const fistWithThumb = (raised: boolean): Point[] => {
    const lm = canonicalHand('fist');
    if (raised) {
      // Thumbs-up: thumb straight up beside the curled index, clear of the fingers.
      lm[2] = { x: -0.55, y: -0.6 };
      lm[3] = { x: -0.75, y: -0.95 };
      lm[4] = { x: -0.9, y: -1.35 };
    }
    return lm;
  };

  it('raised thumb → none, tucked thumb → fist', () => {
    expect(classify(fistWithThumb(true), false).pose).toBe('none');
    expect(classify(fistWithThumb(false), false).pose).toBe('fist');
  });

  it('property: the thumb decision is invariant under rotation, scale, translation and mirroring', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.double({ min: -0.6, max: 0.6, noNaN: true }),
        fc.double({ min: 20, max: 600, noNaN: true }),
        fc.double({ min: -2000, max: 2000, noNaN: true }),
        fc.boolean(),
        (raised, angle, scale, x, mirror) => {
          const lm = place(fistWithThumb(raised), { x, y: -x / 2, scale, angle, mirror });
          expect(classify(lm, false).pose).toBe(raised ? 'none' : 'fist');
        },
      ),
    );
  });

  it('ambiguous: just past the gap the thumb counts as raised; just inside, tucked', () => {
    const lm = fistWithThumb(false);
    const f = handFeatures(lm)!;
    // Set the threshold either side of this hand's measured gap.
    expect(classify(lm, false, sanitizeThresholds({ thumbOutGap: f.thumbGap + 0.01 })).pose).toBe('fist');
    expect(classify(lm, false, sanitizeThresholds({ thumbOutGap: f.thumbGap - 0.01 })).pose).toBe('none');
  });

  it('point, pinch and palm are unaffected by the thumb rule', () => {
    for (const p of ['point', 'pinch', 'palm'] as const) {
      expect(classify(canonicalHand(p), false, sanitizeThresholds({ thumbOutGap: 0.1 })).pose).toBe(p);
      expect(classify(canonicalHand(p), false, sanitizeThresholds({ thumbOutGap: 1.5 })).pose).toBe(p);
    }
  });
});
