// Feedback derivation from the accepted core state, plus the mode-switch reset.
// Hands are SYNTHETIC landmarks; timing is simulated.
import { describe, expect, it } from 'vitest';
import { FRESH_FRAME_MS, focusFeedback, holdProgress, releaseProgress } from '../../src/core/feedback';
import { pointInRect, type Point } from '../../src/core/geometry';
import { initialState, resetForModeSwitch, step, type InteractionEvent, type InteractionState, type World } from '../../src/core/interaction';
import { canonicalHand, pinchHand, place } from './fixtures';

const world: World = { hitTest: (p) => (pointInRect(p, { x: 100, y: 100, w: 100, h: 100 }) ? 'g' : null), inJar: () => false };
type F = { t: number; lm: Point[] | null; conf?: number };
const fist = () => place(canonicalHand('fist'), { x: 600, y: 400, scale: 100 });
const palm = () => place(canonicalHand('palm'), { x: 600, y: 400, scale: 100 });
const neutral = () => place(canonicalHand('none'), { x: 600, y: 400, scale: 100 });

function run(frames: F[], s: InteractionState = initialState()) {
  const types: InteractionEvent['type'][] = [];
  const trace: { t: number; s: InteractionState }[] = [];
  for (const f of frames) {
    const r = step(s, { nowMs: f.t, hand: f.lm ? { landmarks: f.lm, confidence: f.conf ?? 0.95 } : null }, world);
    s = r.state;
    types.push(...r.events.map((e) => e.type));
    trace.push({ t: f.t, s });
  }
  return { s, types, trace };
}
const every = (from: number, to: number, lm: () => Point[], conf?: number): F[] => {
  const out: F[] = [];
  for (let t = from; t <= to; t += 33) out.push({ t, lm: lm(), conf });
  return out;
};

describe('holdProgress (from the core poseHold, never its own timer)', () => {
  it('fist fills 0→1 over 0.6 s, then shows done; it never refills while held', () => {
    const r = run(every(0, 1500, fist));
    const ps = r.trace.map(({ t, s }) => holdProgress(s, t));
    expect(ps[0]).toEqual({ kind: 'undo', fraction: 0, done: false });
    const fr = ps.map((p) => p!.fraction);
    for (let i = 1; i < fr.length; i++) expect(fr[i]!).toBeGreaterThanOrEqual(fr[i - 1]!);
    const firedAt = ps.findIndex((p) => p!.done);
    expect(r.trace[firedAt]!.t).toBeGreaterThanOrEqual(600);
    expect(ps.slice(firedAt).every((p) => p!.done && p!.fraction === 1)).toBe(true);
    expect(r.types).toEqual(['undo']);
  });

  it('palm shows pause, then (after firing) the done state reads "pause"; a second hold shows resume', () => {
    const a = run(every(0, 1200, palm));
    expect(holdProgress(a.trace[3]!.s, a.trace[3]!.t)!.kind).toBe('pause');
    expect(holdProgress(a.s, 1188)).toEqual({ kind: 'pause', fraction: 1, done: true });
    const b = run([{ t: 1250, lm: neutral() }, ...every(1283, 1500, palm)], a.s);
    expect(holdProgress(b.s, 1481)!.kind).toBe('resume');
    expect(holdProgress(b.s, 1481)!.done).toBe(false);
  });

  it('hidden when the last confident frame is stale, during low confidence, and after tracking loss', () => {
    const r = run(every(0, 300, fist));
    expect(holdProgress(r.s, 297 + FRESH_FRAME_MS)).not.toBeNull();
    expect(holdProgress(r.s, 297 + FRESH_FRAME_MS + 1)).toBeNull();
    const low = run(every(330, 500, fist, 0.3), r.s); // unconfident: dwell reset (unfired)
    expect(holdProgress(low.s, 500)).toBeNull();
    const lost = run(every(330, 1400, () => fist(), 0.1), r.s);
    expect(lost.s.trackingLost).toBe(true);
    expect(holdProgress(lost.s, 1400)).toBeNull();
  });

  it('an interrupted fist restarts from 0 on fresh frames (unobserved time is never shown)', () => {
    const r = run([...every(0, 300, fist), ...every(333, 600, fist, 0.3), { t: 633, lm: fist() }]);
    expect(holdProgress(r.s, 633)).toEqual({ kind: 'undo', fraction: 0, done: false });
  });

  it('a fired fist stays "done" across a short blip and does not refill', () => {
    const r = run([...every(0, 700, fist), { t: 733, lm: null }, ...every(800, 1000, fist)]);
    expect(r.types).toEqual(['undo']);
    expect(holdProgress(r.s, 997)).toEqual({ kind: 'undo', fraction: 1, done: true });
  });

  it('fist while paused shows nothing (undo would not fire); a changed pose clears it', () => {
    const paused = run(every(0, 1100, palm)).s;
    expect(paused.paused).toBe(true);
    const f = run([{ t: 1150, lm: neutral() }, ...every(1183, 1500, fist)], paused);
    expect(holdProgress(f.s, 1480)).toBeNull();
    const g = run([...every(0, 300, fist), { t: 333, lm: neutral() }]);
    expect(holdProgress(g.s, 333)).toBeNull();
  });

  it('fraction is always within 0..1', () => {
    const r = run(every(0, 3000, fist));
    for (const { t, s } of r.trace) {
      const p = holdProgress(s, t)!;
      expect(p.fraction).toBeGreaterThanOrEqual(0);
      expect(p.fraction).toBeLessThanOrEqual(1);
    }
  });
});

describe('releaseProgress', () => {
  it('rises from 0 while the pinch reads open, only while holding', () => {
    const r = run([{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(150, 150, 0.6) }, { t: 66, lm: pinchHand(150, 150, 0.6) }]);
    expect(releaseProgress(r.trace[0]!.s)).toBeNull();
    expect(releaseProgress(r.trace[1]!.s)).toBe(0);
    expect(releaseProgress(r.s)).toBeCloseTo(0.33, 2);
    expect(releaseProgress(initialState())).toBeNull();
  });
});

describe('focusFeedback (one place decides the footer)', () => {
  const titles: Record<string, string> = { a: 'Alpha', b: 'Bravo' };
  const base = { heldId: null, releasing: false, overJar: false, dragId: null, dragOverJar: false, selectedId: null, titleOf: (id: string) => titles[id] ?? null };

  it('a held ghost beats a different mouse selection, and disables the buttons', () => {
    const f = focusFeedback({ ...base, heldId: 'a', selectedId: 'b' });
    expect(f).toMatchObject({ kind: 'holding', text: 'Holding: Alpha', actionTarget: null });
    expect(f.hint).toMatch(/Flick/);
    expect(focusFeedback({ ...base, heldId: 'a', overJar: true }).hint).toMatch(/jar it/);
    expect(focusFeedback({ ...base, heldId: 'a', releasing: true }).kind).toBe('releasing');
  });

  it('a mouse drag beats the selection; plain selection enables the buttons for that ghost only', () => {
    expect(focusFeedback({ ...base, dragId: 'b', selectedId: 'b' })).toMatchObject({ kind: 'dragging', text: 'Dragging: Bravo', actionTarget: null });
    expect(focusFeedback({ ...base, selectedId: 'b' })).toEqual({ kind: 'selected', text: 'Selected: Bravo', hint: '', actionTarget: 'b' });
  });

  it('gone ghosts fall through: a held/selected id with no actionable title is not shown', () => {
    expect(focusFeedback({ ...base, heldId: 'zz', selectedId: 'a' })).toMatchObject({ kind: 'selected', actionTarget: 'a' });
    expect(focusFeedback({ ...base, selectedId: 'zz' })).toEqual({ kind: 'none', text: 'No ghost selected', hint: '', actionTarget: null });
  });
});

describe('resetForModeSwitch: nothing leaks across a mode switch', () => {
  it('a held ghost is dropped with no events, and a pinch held across the switch cannot grab', () => {
    const held = run([{ t: 0, lm: pinchHand(150, 150) }]).s;
    expect(held.phase).toBe('holding');
    const reset = resetForModeSwitch(held);
    expect(reset).toMatchObject({ phase: 'idle', heldId: null, releaseSinceMs: null, poseHold: null, needNeutral: true });
    // Still pinching over a ghost in the new mode: no grab, ever, until neutral.
    const r = run(every(33, 1000, () => pinchHand(150, 150)), reset);
    expect(r.types).toEqual([]);
    // Open (neutral), then a fresh pinch grabs normally.
    const after = run([...every(1033, 1100, () => pinchHand(150, 150, 0.6)), { t: 1133, lm: pinchHand(150, 150) }], r.s);
    expect(after.types).toEqual(['grab']);
  });

  it('a pending release over the jar is dropped (no jar) by the switch', () => {
    const s = run([{ t: 0, lm: pinchHand(150, 150) }, { t: 33, lm: pinchHand(150, 150, 0.6) }]).s;
    expect(s.releaseSinceMs).toBe(33);
    const r = run(every(66, 400, () => pinchHand(150, 150, 0.6)), resetForModeSwitch(s));
    expect(r.types).toEqual([]);
  });

  it('a fist held across the switch never undoes; a fresh fist after a neutral hand does', () => {
    const half = run(every(0, 400, fist)).s;
    const r = run(every(433, 2000, fist), resetForModeSwitch(half));
    expect(r.types).toEqual([]);
    expect(holdProgress(r.s, 1990)).toBeNull();
    const again = run([{ t: 2033, lm: neutral() }, ...every(2066, 2800, fist)], r.s);
    expect(again.types).toEqual(['undo']);
  });

  it('normal Pause/Resume keeps its meaning: a fist held through it dwells afresh and undoes once', async () => {
    const { setPaused } = await import('../../src/core/interaction');
    const fired = run(every(0, 700, fist)).s; // undo fired once
    const resumed = setPaused(setPaused(fired, true).state, false).state;
    expect(resumed.needNeutral).toBe(false);
    expect(run(every(733, 2500, fist), resumed).types).toEqual(['undo']);
  });

  it('mode switch → Pause → Resume stays disarmed (setPaused preserves needNeutral) until neutral', async () => {
    const { setPaused } = await import('../../src/core/interaction');
    const half = run(every(0, 400, fist)).s;
    const switched = resetForModeSwitch(half);
    const resumed = setPaused(setPaused(switched, true).state, false).state;
    expect(resumed.needNeutral).toBe(true);
    expect(run(every(433, 2500, fist), resumed).types).toEqual([]);
    expect(run([{ t: 433, lm: neutral() }, ...every(466, 1200, fist)], resumed).types).toEqual(['undo']);
  });

  it('an open palm held across the switch does not toggle pause; pause state itself is kept', () => {
    const paused = run(every(0, 1100, palm)).s;
    const reset = resetForModeSwitch(paused);
    expect(reset.paused).toBe(true);
    expect(run(every(1133, 3000, palm), reset).types).toEqual([]);
  });
});
