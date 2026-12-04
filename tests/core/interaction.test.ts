import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS, sanitizeThresholds, type GestureThresholds } from '../../src/core/config';
import { pointInRect, type Point, type Rect } from '../../src/core/geometry';
import {
  initialState,
  setPaused,
  step,
  type FrameInput,
  type InteractionEvent,
  type InteractionState,
  type World,
} from '../../src/core/interaction';
import { canonicalHand, handAt, pinchHand, place, pointingAt } from './fixtures';

const GHOSTS: { id: string; r: Rect }[] = [
  { id: 'a', r: { x: 100, y: 100, w: 100, h: 100 } },
  { id: 'b', r: { x: 400, y: 100, w: 100, h: 100 } },
];
const JAR: Rect = { x: 1000, y: 600, w: 150, h: 150 };
const world: World = {
  hitTest: (p: Point) => GHOSTS.find((g) => pointInRect(p, g.r))?.id ?? null,
  inJar: (p: Point) => pointInRect(p, JAR),
};

type F = { t: number; lm: Point[] | null; conf?: number };

function run(frames: F[], start: InteractionState = initialState()) {
  let state = start;
  const events: InteractionEvent[] = [];
  for (const f of frames) {
    const input: FrameInput = { nowMs: f.t, hand: f.lm ? { landmarks: f.lm, confidence: f.conf ?? 0.95 } : null };
    const r = step(state, input, world);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events, types: events.map((e) => e.type) };
}

/** Frames every `dt` ms from t0 to t1 (inclusive of t0) built by `make(t)`. */
function hold(t0: number, t1: number, make: (t: number) => Point[] | null, dt = 33, conf?: number): F[] {
  const out: F[] = [];
  for (let t = t0; t < t1; t += dt) out.push({ t, lm: make(t), conf });
  return out;
}

const aimAtA = (t: number): F => ({ t, lm: pointingAt(150, 150) });
/** An opened (released) pinch held still at (x, y) long enough to pass RELEASE_CONFIRM_MS. */
const opened = (t: number, x: number, y: number): F[] => [0, 33, 66, 100].map((d) => ({ t: t + d, lm: pinchHand(x, y, 0.6) }));

describe('interaction: scripted gestures', () => {
  it('point → aiming with a hover target', () => {
    const { state } = run([aimAtA(0)]);
    expect(state.phase).toBe('aiming');
    expect(state.hoverId).toBe('a');
    expect(state.beamFrom).not.toBeNull();
  });

  it('pinch over a ghost grabs it, a fast release banishes it', () => {
    const frames: F[] = [aimAtA(0), { t: 33, lm: pinchHand(150, 150) }];
    // Move 100 px (1 palm) per 33 ms ≈ 30 palms/s.
    for (let i = 1; i <= 3; i++) frames.push({ t: 33 + i * 33, lm: pinchHand(150 + i * 100, 150) });
    frames.push(...opened(33 + 4 * 33, 150 + 4 * 100, 150));
    const { types, events, state } = run(frames);
    expect(types).toEqual(['grab', 'banish', 'release']);
    expect(events[1]).toMatchObject({ type: 'banish', id: 'a' });
    expect(state.phase).toBe('idle');
  });

  it('flickSpeed and minConfidence come from the config passed to step', () => {
    // ~3 palms/s: 100 px palm moving 10 px per 33 ms frame.
    const frames: F[] = [aimAtA(0), { t: 33, lm: pinchHand(150, 150) }];
    for (let i = 1; i <= 6; i++) frames.push({ t: 33 + i * 33, lm: pinchHand(150 + i * 10, 150) });
    frames.push(...opened(33 + 7 * 33, 220, 150));
    const runWith = (cfg: GestureThresholds, conf = 0.95) => {
      let s = initialState();
      const out: string[] = [];
      for (const f of frames) {
        const r = step(s, { nowMs: f.t, hand: f.lm ? { landmarks: f.lm, confidence: conf } : null }, world, cfg);
        s = r.state;
        out.push(...r.events.map((e) => e.type));
      }
      return out;
    };
    expect(runWith(DEFAULT_THRESHOLDS)).toEqual(['grab', 'banish', 'release']);
    expect(runWith(sanitizeThresholds({ flickSpeed: 5 }))).toEqual(['grab', 'release']);
    expect(runWith(sanitizeThresholds({ minConfidence: 0.97 }), 0.95)).toEqual([]);
  });

  it('a slow release elsewhere does nothing', () => {
    const frames: F[] = [aimAtA(0), { t: 33, lm: pinchHand(150, 150) }];
    for (let i = 1; i <= 10; i++) frames.push({ t: 33 + i * 33, lm: pinchHand(150 + i * 2, 150) });
    frames.push(...opened(33 + 11 * 33, 172, 150));
    const { types } = run(frames);
    expect(types).toEqual(['grab', 'release']);
  });

  it('speed exactly at the threshold region: 1.0 palms/s is not a flick', () => {
    // 100 px palm, 1 palm/s = 0.1 px/ms → 3.3 px per 33 ms frame.
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }];
    for (let i = 1; i <= 8; i++) frames.push({ t: i * 33, lm: pinchHand(150 + i * 3.3, 150) });
    frames.push(...opened(9 * 33, 150 + 9 * 3.3, 150));
    expect(run(frames).types).toEqual(['grab', 'release']);
  });

  it('releasing over the jar jars the ghost (even when moving fast)', () => {
    const slow: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(1075, 675) }];
    slow.push(...hold(66, 400, () => pinchHand(1075, 675)));
    slow.push(...opened(400, 1075, 675));
    expect(run(slow).types).toEqual(['grab', 'jar', 'release']);

    // Ghost 'a' grabbed, then thrown fast into the jar: jar wins over flick.
    const fastRun: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(900, 675) }, { t: 66, lm: pinchHand(1075, 675) }, ...opened(99, 1075, 675)];
    expect(run(fastRun).types).toEqual(['grab', 'jar', 'release']);
  });

  it('pinching empty space grabs nothing, and dragging onto a ghost while pinched does not grab', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(700, 400) }, { t: 33, lm: pinchHand(150, 150) }, { t: 66, lm: pinchHand(150, 150) }];
    expect(run(frames).types).toEqual([]);
  });

  it('a pinch within 400 ms of aiming grabs the aimed ghost even if the pinch point misses', () => {
    const frames: F[] = [aimAtA(0), { t: 200, lm: pinchHand(700, 400) }];
    expect(run(frames).events).toEqual([{ type: 'grab', id: 'a' }]);
    const late: F[] = [aimAtA(0), { t: 33, lm: handAt('none', 700, 700) }, { t: 500, lm: pinchHand(700, 400) }];
    expect(run(late).events).toEqual([]);
  });

  it('a fist held 0.6 s undoes exactly once, however long it is held', () => {
    const fist = () => handAt('fist', 600, 500);
    expect(run(hold(0, 590, fist, 10)).types).toEqual([]);
    expect(run(hold(0, 3000, fist)).types).toEqual(['undo']);
    // Release and fist again: a second undo.
    const twice = [...hold(0, 700, fist), { t: 700, lm: handAt('none', 600, 500) }, ...hold(733, 1400, fist)];
    expect(run(twice).types).toEqual(['undo', 'undo']);
  });

  it('an open palm held 1 s pauses; while paused nothing but the palm works; palm again resumes', () => {
    const palm = () => handAt('palm', 600, 500);
    const r1 = run(hold(0, 1100, palm));
    expect(r1.events).toEqual([{ type: 'togglePause', paused: true }]);
    expect(r1.state.paused).toBe(true);

    const whilePaused = run([aimAtA(2000), { t: 2033, lm: pinchHand(150, 150) }, ...hold(2066, 3000, () => handAt('fist', 600, 500))], r1.state);
    expect(whilePaused.types).toEqual([]);
    expect(whilePaused.state.phase).toBe('idle');

    const resumed = run(hold(4000, 5100, palm), whilePaused.state);
    expect(resumed.events).toEqual([{ type: 'togglePause', paused: false }]);
  });

  it('never acts on low-confidence frames', () => {
    const frames = [{ t: 0, lm: pointingAt(150, 150), conf: 0.69 }, { t: 33, lm: pinchHand(150, 150), conf: 0.5 }];
    expect(run(frames).types).toEqual([]);
    expect(run(hold(0, 3000, () => handAt('fist', 600, 500), 33, 0.6)).types).toEqual([]);
  });

  it('losing the hand for 1 s releases the held ghost with no action', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(450, 150) }, { t: 66, lm: pinchHand(750, 150) }];
    frames.push(...hold(100, 1200, () => null));
    const { types, state } = run(frames);
    expect(types).toEqual(['grab', 'release', 'trackingLost']);
    expect(state.trackingLost).toBe(true);
    expect(state.heldId).toBeNull();
  });

  it('low-confidence frames count as no hand for tracking loss', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, ...hold(33, 1100, () => pinchHand(150, 150), 33, 0.3)];
    expect(run(frames).types).toEqual(['grab', 'release', 'trackingLost']);
  });

  it('a short gap keeps holding', () => {
    const frames: F[] = [{ t: 0, lm: pinchHand(150, 150) }, { t: 500, lm: null }, { t: 900, lm: pinchHand(152, 150) }];
    const { types, state } = run(frames);
    expect(types).toEqual(['grab']);
    expect(state.phase).toBe('holding');
  });

  it('the Pause button drops a held ghost without an action', () => {
    const { state } = run([{ t: 0, lm: pinchHand(150, 150) }]);
    const r = setPaused(state, true);
    expect(r.events).toEqual([{ type: 'release', id: 'a' }]);
    expect(r.state.paused).toBe(true);
    expect(r.state.phase).toBe('idle');
  });
});

// Property: for any frame sequence, at most one banish-or-jar per grab.
const frameArb: fc.Arbitrary<{ dt: number; kind: string; x: number; y: number; scale: number; conf: number; angle: number }> = fc.record({
  dt: fc.integer({ min: 0, max: 400 }),
  kind: fc.constantFrom('null', 'garbage', 'point', 'pinch', 'pinchOpen', 'fist', 'palm', 'none'),
  x: fc.integer({ min: -100, max: 1300 }),
  y: fc.integer({ min: -100, max: 900 }),
  scale: fc.integer({ min: 30, max: 200 }),
  conf: fc.double({ min: 0, max: 1, noNaN: true }),
  angle: fc.double({ min: -0.5, max: 0.5, noNaN: true }),
});

function landmarksFor(f: { kind: string; x: number; y: number; scale: number; angle: number }): Point[] | null {
  switch (f.kind) {
    case 'null':
      return null;
    case 'garbage':
      return Array.from({ length: 21 }, (_, i) => ({ x: (i * 37) % 11, y: Number.NaN }));
    case 'pinch':
      return pinchHand(f.x, f.y, 0.1, f.scale);
    case 'pinchOpen':
      return pinchHand(f.x, f.y, 0.6, f.scale);
    default:
      return place(canonicalHand(f.kind as 'point'), { x: f.x, y: f.y, scale: f.scale, angle: f.angle });
  }
}

describe('interaction: properties', () => {
  it('property: at most one banish-or-jar per grab, each for the grabbed ghost', () => {
    fc.assert(
      fc.property(fc.array(frameArb, { maxLength: 120 }), fc.array(fc.integer({ min: 0, max: 119 }), { maxLength: 5 }), (frames, pauseAt) => {
        let state = initialState();
        let t = 0;
        let held: string | null = null;
        let actedThisGrab = false;
        let grabs = 0;
        let actions = 0;
        frames.forEach((f, i) => {
          t += f.dt;
          let events: readonly InteractionEvent[];
          if (pauseAt.includes(i)) {
            const r = setPaused(state, !state.paused);
            state = r.state;
            events = r.events;
          } else {
            const r = step(state, { nowMs: t, hand: (() => { const lm = landmarksFor(f); return lm ? { landmarks: lm, confidence: f.conf } : null; })() }, world);
            state = r.state;
            events = r.events;
          }
          for (const e of events) {
            if (e.type === 'grab') {
              expect(held).toBeNull();
              held = e.id;
              actedThisGrab = false;
              grabs++;
            } else if (e.type === 'banish' || e.type === 'jar') {
              expect(held).toBe(e.id);
              expect(actedThisGrab).toBe(false);
              actedThisGrab = true;
              actions++;
            } else if (e.type === 'release') {
              expect(held).toBe(e.id);
              held = null;
            }
          }
          expect(state.phase === 'holding').toBe(held !== null);
        });
        expect(actions).toBeLessThanOrEqual(grabs);
      }),
      { numRuns: 1000 },
    );
  });

  it('property: for any sanitized config, frames below 0.7 never produce events', () => {
    fc.assert(
      fc.property(fc.array(frameArb, { maxLength: 60 }), fc.anything(), fc.double({ min: 0, max: 1, noNaN: true }), (frames, raw, minConf) => {
        const cfg = sanitizeThresholds(typeof raw === 'object' && raw !== null ? { ...raw, minConfidence: minConf } : { minConfidence: minConf });
        let state = initialState();
        let t = 0;
        for (const f of frames) {
          t += f.dt;
          const lm = landmarksFor(f);
          const r = step(state, { nowMs: t, hand: lm ? { landmarks: lm, confidence: Math.min(f.conf, 0.6999) } : null }, world, cfg);
          state = r.state;
          expect(r.events).toEqual([]);
        }
      }),
    );
  });

  it('property: frames below confidence 0.7 never produce events from a fresh state', () => {
    fc.assert(
      fc.property(fc.array(frameArb, { maxLength: 60 }), (frames) => {
        let state = initialState();
        let t = 0;
        for (const f of frames) {
          t += f.dt;
          const lm = landmarksFor(f);
          const r = step(state, { nowMs: t, hand: lm ? { landmarks: lm, confidence: Math.min(f.conf, 0.6999) } : null }, world);
          state = r.state;
          expect(r.events).toEqual([]);
        }
      }),
    );
  });
});
