// Temporal stability and flick-intent regressions for the interaction state
// machine. All hands here are SYNTHETIC landmarks (tests/core/fixtures.ts);
// motion and timing are simulated. Real-photo checks live in real-landmarks.test.ts.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS } from '../../src/core/config';
import { mulberry32, pointInRect, type Point, type Rect } from '../../src/core/geometry';
import {
  flickMetrics,
  initialState,
  isFlick,
  POINT_GRACE_MS,
  RELEASE_CONFIRM_MS,
  step,
  type InteractionEvent,
  type InteractionState,
  type World,
} from '../../src/core/interaction';
import { canonicalHand, pinchHand, place, pointingAt } from './fixtures';

const GHOST: Rect = { x: 100, y: 100, w: 100, h: 100 };
const JAR: Rect = { x: 1100, y: 600, w: 150, h: 150 };
const world: World = {
  hitTest: (p) => (pointInRect(p, GHOST) ? 'g' : null),
  inJar: (p) => pointInRect(p, JAR),
};
type F = { t: number; lm: Point[] | null; conf?: number };

function run(frames: F[], s: InteractionState = initialState()) {
  const events: InteractionEvent[] = [];
  const states: InteractionState[] = [];
  for (const f of frames) {
    const r = step(s, { nowMs: f.t, hand: f.lm ? { landmarks: f.lm, confidence: f.conf ?? 0.95 } : null }, world);
    s = r.state;
    states.push(s);
    events.push(...r.events);
  }
  return { s, states, types: events.map((e) => e.type) };
}
const DT = 33;
const PALM = 100; // px; fixtures use palm size = scale

/** A point whose middle finger sits in the ambiguous band: strict classify says "none". */
function loosePoint(x: number, y: number): Point[] {
  const lm = canonicalHand('point');
  lm[12] = { x: 0, y: -1.445 }; // wrist→tip / wrist→pip ≈ 1.07, between curled (1.0) and extended (1.15)
  return place(lm, { x: x - (lm[8] as Point).x * PALM, y: y - ((lm[8] as Point).y - 0.5) * PALM, scale: PALM });
}

/** Grab at (150,150), hold still briefly, then move along `path(t)` pinched until `openAt`, then open and stay still. */
function grabMoveRelease(path: (tMs: number) => Point, moveMs: number, opts: { jitter?: number; seed?: number } = {}): F[] {
  const rand = mulberry32(opts.seed ?? 1);
  const j = () => (opts.jitter ? (rand() * 2 - 1) * opts.jitter * PALM : 0);
  const frames: F[] = [];
  for (let t = 0; t <= 99; t += DT) frames.push({ t, lm: pinchHand(150 + j(), 150 + j()) });
  const t0 = 132;
  let p = { x: 150, y: 150 };
  for (let t = t0; t <= t0 + moveMs; t += DT) {
    p = path(t - t0);
    frames.push({ t, lm: pinchHand(p.x + j(), p.y + j()) });
  }
  const open = t0 + moveMs + DT;
  for (let d = 0; d <= RELEASE_CONFIRM_MS + DT; d += DT) frames.push({ t: open + d, lm: pinchHand(p.x + j(), p.y + j(), 0.6) });
  return frames;
}
const line = (vPalmsPerS: number, angle: number) => (t: number) => ({
  x: 150 + Math.cos(angle) * vPalmsPerS * PALM * (t / 1000),
  y: 150 + Math.sin(angle) * vPalmsPerS * PALM * (t / 1000),
});

describe('aiming stability', () => {
  it('a strict point starts aiming; a point-like hand then keeps it indefinitely', () => {
    const frames: F[] = [{ t: 0, lm: pointingAt(150, 150) }];
    for (let t = DT; t <= 2000; t += DT) frames.push({ t, lm: loosePoint(150, 150) });
    const r = run(frames);
    expect(r.states.every((s) => s.phase === 'aiming' && s.pose === 'point')).toBe(true);
    expect(r.s.hoverId).toBe('g');
  });

  it('a point-like hand alone never starts aiming (needs one clear point first)', () => {
    const frames: F[] = [];
    for (let t = 0; t <= 500; t += DT) frames.push({ t, lm: loosePoint(150, 150) });
    expect(run(frames).s.phase).toBe('idle');
  });

  it(`brief misread frames (< ${POINT_GRACE_MS} ms) keep the aim steady; longer ones end it`, () => {
    const v = place(canonicalHand('none'), { x: 400, y: 400, scale: PALM }); // a "V": not point-like
    const short = run([{ t: 0, lm: pointingAt(150, 150) }, { t: 33, lm: v }, { t: 66, lm: v }, { t: 99, lm: v }, { t: 132, lm: pointingAt(150, 150) }]);
    expect(short.states.map((s) => s.phase)).toEqual(['aiming', 'aiming', 'aiming', 'aiming', 'aiming']);
    expect(short.states[2]!.reticle).toEqual(short.states[0]!.reticle); // frozen, not jumping to the V hand
    const long = run([{ t: 0, lm: pointingAt(150, 150) }, ...[33, 66, 99, 132, 165, 198].map((t) => ({ t, lm: v }))]);
    expect(long.s.phase).toBe('idle');
  });

  it('a fist or open palm ends aiming at once (no grace for intentional poses)', () => {
    for (const pose of ['fist', 'palm'] as const) {
      const r = run([{ t: 0, lm: pointingAt(150, 150) }, { t: 33, lm: place(canonicalHand(pose), { x: 400, y: 400, scale: PALM }) }]);
      expect(r.s.phase).toBe('idle');
    }
  });

  it('reticle smoothing: still-hand jitter is damped, a steady move is followed', () => {
    const rand = mulberry32(7);
    const raw: Point[] = [];
    const frames: F[] = [];
    for (let t = 0; t <= 1500; t += DT) {
      const p = { x: 150 + (rand() * 2 - 1) * 4, y: 150 + (rand() * 2 - 1) * 4 };
      raw.push(p);
      frames.push({ t, lm: pointingAt(p.x, p.y) });
    }
    const r = run(frames);
    const spread = (ps: Point[]) => Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
    const shown = r.states.slice(10).map((s) => s.reticle!);
    expect(spread(shown)).toBeLessThan(spread(raw.slice(10)) * 0.6);

    // Moving at 6 palm sizes/s: after 0.5 s the reticle is within 0.3 palm sizes of the hand.
    const move: F[] = [];
    for (let t = 0; t <= 500; t += DT) move.push({ t, lm: pointingAt(150 + 6 * PALM * (t / 1000), 150) });
    const end = run(move).s.reticle!;
    expect(Math.abs(end.x - (150 + 6 * PALM * 0.495))).toBeLessThan(0.3 * PALM);
  });

  it('property: smoothing is invariant to scale (palm-normalised speed)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3 }), fc.integer({ min: 1, max: 1000 }), (k, seed) => {
        const s = 2 ** k;
        const rand = mulberry32(seed);
        const a: F[] = [];
        const b: F[] = [];
        for (let t = 0; t <= 400; t += DT) {
          const lm = pointingAt(150 + rand() * 40, 150 + rand() * 40);
          a.push({ t, lm });
          b.push({ t, lm: lm.map((p) => ({ x: p.x * s, y: p.y * s })) });
        }
        const ra = run(a).s.reticle!;
        const rb = run(b).s.reticle!;
        expect(rb.x).toBeCloseTo(ra.x * s, 6);
        expect(rb.y).toBeCloseTo(ra.y * s, 6);
      }),
    );
  });
});

describe('pinch release stability', () => {
  it('one noisy "open" frame mid-drag does not drop the ghost', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(200, 150) }, { t: 66, lm: pinchHand(250, 150, 0.6) }, { t: 99, lm: pinchHand(300, 150) }, { t: 132, lm: pinchHand(350, 150) }];
    const r = run(frames);
    expect(r.types).toEqual(['grab']);
    expect(r.s.phase).toBe('holding');
  });

  it('a pinch ratio wobbling inside the band (0.25–0.35) keeps holding', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }];
    for (let t = DT, i = 0; t <= 1000; t += DT, i++) frames.push({ t, lm: pinchHand(150, 150, i % 2 ? 0.27 : 0.34) });
    expect(run(frames).types).toEqual(['grab']);
  });

  it(`release happens only after the pinch reads open for ${RELEASE_CONFIRM_MS} ms`, () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(150, 150, 0.6) }, { t: 66, lm: pinchHand(150, 150, 0.6) }];
    expect(run(frames).s.phase).toBe('holding');
    frames.push({ t: 133, lm: pinchHand(150, 150, 0.6) });
    expect(run(frames).types).toEqual(['grab', 'release']);
  });

  it('short low-confidence gaps while holding do not release or act', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }];
    for (let t = 33; t < 700; t += DT) frames.push({ t, lm: pinchHand(150, 150), conf: t % 99 === 0 ? 0.95 : 0.4 });
    frames.push({ t: 700, lm: pinchHand(150, 150) });
    const r = run(frames);
    expect(r.types).toEqual(['grab']);
    expect(r.s.phase).toBe('holding');
  });

  it('a hand re-detected far away after a gap cannot fake a flick', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(150, 150) }, { t: 66, lm: pinchHand(150, 150) }, { t: 99, lm: pinchHand(150, 150) }];
    // 130 ms with no confident hand, then it reappears 6 palm sizes away and opens.
    frames.push({ t: 165, lm: null }, { t: 229, lm: pinchHand(750, 150) });
    for (let d = 33; d <= 200; d += DT) frames.push({ t: 229 + d, lm: pinchHand(750, 150, 0.6) });
    expect(run(frames).types).toEqual(['grab', 'release']);
  });

  it('losing the hand during a pending release drops the ghost with no action', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(450, 150) }, { t: 66, lm: pinchHand(750, 150, 0.6) }];
    for (let t = 99; t <= 1200; t += DT) frames.push({ t, lm: null });
    expect(run(frames).types).toEqual(['grab', 'release', 'trackingLost']);
  });
});

describe('unobserved time never counts toward a dwell', () => {
  const fist = (x = 600, y = 400) => place(canonicalHand('fist'), { x, y, scale: PALM });
  const palm = (x = 600, y = 400) => place(canonicalHand('palm'), { x, y, scale: PALM });

  it('pending release over the jar: a gap resets confirmation; a lone open frame afterwards does not jar', () => {
    // Grab on the ghost, carry it slowly over the jar, start opening, then lose confidence.
    const frames: F[] = [{ t: -300, lm: pinchHand(150, 150) }, { t: -150, lm: pinchHand(700, 500) }, { t: 0, lm: pinchHand(1175, 675) }, { t: 33, lm: pinchHand(1175, 675, 0.6) }];
    for (let t = 66; t < 500; t += DT) frames.push({ t, lm: pinchHand(1175, 675), conf: 0.3 }); // unconfident
    frames.push({ t: 500, lm: pinchHand(1175, 675, 0.6) });
    const r = run(frames);
    expect(r.types).toEqual(['grab']);
    expect(r.s.phase).toBe('holding');
    expect(r.s.releaseSinceMs).toBe(500); // confirmation restarted from the fresh open frame
    // …and a fresh continuous 100 ms of open frames then jars, once.
    const more = run([{ t: 533, lm: pinchHand(1175, 675, 0.6) }, { t: 566, lm: pinchHand(1175, 675, 0.6) }, { t: 600, lm: pinchHand(1175, 675, 0.6) }], r.s);
    expect(more.types).toEqual(['jar', 'release']);
  });

  it('null frames (no hand) also reset a pending release', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(150, 150, 0.6) }, { t: 66, lm: null }, { t: 400, lm: pinchHand(150, 150, 0.6) }];
    const r = run(frames);
    expect(r.types).toEqual(['grab']);
    expect(r.s.releaseSinceMs).toBe(400);
  });

  it('interrupted fist dwell: 300 ms fist + gap + fist does not undo on reappearance; a fresh 600 ms does', () => {
    const frames: F[] = [];
    for (let t = 0; t <= 300; t += DT) frames.push({ t, lm: fist() });
    for (let t = 333; t < 800; t += DT) frames.push({ t, lm: fist(), conf: 0.4 });
    frames.push({ t: 800, lm: fist() });
    expect(run(frames).types).toEqual([]);
    for (let t = 833; t <= 1400; t += DT) frames.push({ t, lm: fist() });
    expect(run(frames).types).toEqual([]); // 800 → 1394 is 594 ms, still short
    frames.push({ t: 1433, lm: fist() });
    expect(run(frames).types).toEqual(['undo']);
  });

  it('interrupted palm dwell does not pause on reappearance', () => {
    const frames: F[] = [];
    for (let t = 0; t <= 700; t += DT) frames.push({ t, lm: palm() });
    frames.push({ t: 733, lm: null }, { t: 1100, lm: palm() });
    const r = run(frames);
    expect(r.types).toEqual([]);
    expect(r.s.paused).toBe(false);
  });

  it('an already-fired fist is not re-armed by short gaps: one undo across blips', () => {
    const frames: F[] = [];
    for (let t = 0; t <= 700; t += DT) frames.push({ t, lm: fist() }); // fires at 0.6 s
    for (let k = 0; k < 4; k++) {
      const t0 = 733 + k * 400;
      frames.push({ t: t0, lm: null }, { t: t0 + 100, lm: fist(), conf: 0.3 });
      for (let t = t0 + 133; t < t0 + 400; t += DT) frames.push({ t, lm: fist() });
    }
    expect(run(frames).types).toEqual(['undo']);
  });

  it('an already-fired palm is not re-armed by short gaps: pauses once, stays paused', () => {
    const frames: F[] = [];
    for (let t = 0; t <= 1100; t += DT) frames.push({ t, lm: palm() });
    frames.push({ t: 1133, lm: null });
    for (let t = 1300; t <= 2600; t += DT) frames.push({ t, lm: palm() });
    const r = run(frames);
    expect(r.types).toEqual(['togglePause']);
    expect(r.s.paused).toBe(true);
  });

  it('gaps keep the held ghost and the 1 s lost-after rule', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(150, 150, 0.6) }];
    for (let t = 66; t <= 1100; t += DT) frames.push({ t, lm: null });
    const r = run(frames);
    expect(r.types).toEqual(['grab', 'release', 'trackingLost']); // released at 1 s, no action
  });
});

describe('flick intent', () => {
  it('property: slow releases (≤ 1 palm size/s, any direction; the ASL clip measured 0.07–0.32) never banish', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }), fc.integer({ min: 100, max: 1500 }), (v, a, ms) => {
        const r = run(grabMoveRelease(line(v, a), ms));
        expect(r.types).toEqual(['grab', 'release']);
      }),
      { numRuns: 300 },
    );
  });

  it('property: still-hand jitter (up to ±0.1 palm sizes per frame) never banishes', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 0.1, noNaN: true }), fc.integer({ min: 1, max: 1e6 }), fc.integer({ min: 66, max: 1500 }), (jitter, seed, ms) => {
        const r = run(grabMoveRelease(() => ({ x: 150, y: 150 }), ms, { jitter, seed }));
        expect(r.types).toEqual(['grab', 'release']);
      }),
      { numRuns: 300 },
    );
  });

  it('fast back-and-forth shaking (high speed, no direction) does not banish', () => {
    const shake = (t: number) => ({ x: 150 + (Math.floor(t / DT) % 2 ? 0.3 : -0.3) * PALM, y: 150 });
    expect(run(grabMoveRelease(shake, 400)).types).toEqual(['grab', 'release']);
  });

  it('property: a deliberate straight flick (3–15 palm sizes/s for ≥ 150 ms, any direction) banishes exactly once', () => {
    fc.assert(
      fc.property(fc.double({ min: 3, max: 15, noNaN: true }), fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }), fc.integer({ min: 150, max: 400 }), (v, a, ms) => {
        const r = run(grabMoveRelease(line(v, a), ms));
        // Throws toward the jar corner may legitimately land in the jar instead.
        const landed = r.types.filter((t) => t === 'banish' || t === 'jar');
        expect(landed).toHaveLength(1);
        expect(r.types.filter((t) => t === 'grab')).toHaveLength(1);
      }),
      { numRuns: 300 },
    );
  });

  it('a flick that keeps moving while the fingers open is still a flick', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }];
    for (let i = 1; i <= 4; i++) frames.push({ t: i * DT, lm: pinchHand(150 + i * 25, 150) });
    for (let i = 5; i <= 9; i++) frames.push({ t: i * DT, lm: pinchHand(150 + i * 25, 150, 0.6) });
    expect(run(frames).types).toEqual(['grab', 'banish', 'release']);
  });

  it('flickMetrics: speed, travel and straightness are palm-normalised', () => {
    const samples = [0, 33, 66, 99, 132].map((t) => ({ t, x: t * 2, y: 0, palm: 50 }));
    const m = flickMetrics(samples, 132);
    expect(m.travel).toBeCloseTo((132 * 2) / 50);
    expect(m.speed).toBeCloseTo((132 * 2) / 50 / 0.132);
    expect(m.straightness).toBeCloseTo(1);
    expect(isFlick(m, DEFAULT_THRESHOLDS)).toBe(true);
    expect(isFlick({ ...m, straightness: 0.3 }, DEFAULT_THRESHOLDS)).toBe(false);
    expect(isFlick({ ...m, travel: 0.29 }, DEFAULT_THRESHOLDS)).toBe(false);
    expect(isFlick({ ...m, spanMs: 40 }, DEFAULT_THRESHOLDS)).toBe(false);
  });
});
