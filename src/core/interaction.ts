// Gesture interaction state machine: idle → aiming → holding.
//
// Pure: every call takes the previous state, one frame and a `world` with pure
// hit-test callbacks, and returns the next state plus events. Banish and jar
// are only emitted on the release transition out of `holding`, so a grab
// produces at most one of them.

import { DEFAULT_THRESHOLDS, type GestureThresholds } from './config';
import { dist, type Point } from './geometry';
import {
  aimPoint,
  classify,
  handFeatures,
  indexTip,
  palmCenter,
  pinchPoint,
  validLandmarks,
  type Pose,
} from './gestures';

// minConfidence and flickSpeed live in config.ts (DEFAULT_THRESHOLDS).
export const LOST_AFTER_MS = 1000;
export const FLICK_WINDOW_MS = 150;
export const MIN_FLICK_SPAN_MS = 40;
export const UNDO_HOLD_MS = 600;
export const PAUSE_HOLD_MS = 1000;
/** A pinch can grab the ghost that was aimed at this recently. */
export const AIM_MEMORY_MS = 400;

export type Phase = 'idle' | 'aiming' | 'holding';

export interface HandFrame {
  /** 21 landmarks in mirrored screen pixels. */
  readonly landmarks: readonly Point[];
  readonly confidence: number;
}

export interface FrameInput {
  readonly nowMs: number;
  readonly hand: HandFrame | null;
}

export interface World {
  /** Id of the ghost under the point, or null. */
  hitTest(p: Point): string | null;
  inJar(p: Point): boolean;
}

export interface Sample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly palm: number;
}

export interface PoseHold {
  readonly pose: 'fist' | 'palm';
  readonly sinceMs: number;
  readonly fired: boolean;
}

export interface InteractionState {
  readonly phase: Phase;
  readonly paused: boolean;
  readonly pinched: boolean;
  readonly pose: Pose;
  readonly heldId: string | null;
  readonly heldPoint: Point | null;
  readonly reticle: Point | null;
  readonly beamFrom: Point | null;
  readonly hoverId: string | null;
  readonly lastAim: { readonly id: string; readonly atMs: number } | null;
  readonly samples: readonly Sample[];
  readonly poseHold: PoseHold | null;
  readonly lastSeenMs: number | null;
  readonly trackingLost: boolean;
  readonly overJar: boolean;
}

export type InteractionEvent =
  | { readonly type: 'grab'; readonly id: string }
  | { readonly type: 'release'; readonly id: string }
  | { readonly type: 'banish'; readonly id: string; readonly speed: number }
  | { readonly type: 'jar'; readonly id: string }
  | { readonly type: 'undo' }
  | { readonly type: 'togglePause'; readonly paused: boolean }
  | { readonly type: 'trackingLost' }
  | { readonly type: 'trackingFound' };

export interface StepResult {
  readonly state: InteractionState;
  readonly events: readonly InteractionEvent[];
}

export function initialState(): InteractionState {
  return {
    phase: 'idle',
    paused: false,
    pinched: false,
    pose: 'none',
    heldId: null,
    heldPoint: null,
    reticle: null,
    beamFrom: null,
    hoverId: null,
    lastAim: null,
    samples: [],
    poseHold: null,
    lastSeenMs: null,
    trackingLost: false,
    overJar: false,
  };
}

const NOT_HOLDING = {
  phase: 'idle',
  heldId: null,
  heldPoint: null,
  samples: [],
  overJar: false,
} as const;

/** Speed of the palm centre over the sample window, in palm sizes per second. */
export function flickSpeed(samples: readonly Sample[]): number {
  if (samples.length < 2) return 0;
  const first = samples[0] as Sample;
  const last = samples[samples.length - 1] as Sample;
  const dt = last.t - first.t;
  if (!(dt >= MIN_FLICK_SPAN_MS)) return 0;
  let palm = 0;
  for (const s of samples) palm += s.palm;
  palm /= samples.length;
  if (!(palm > 0)) return 0;
  const speed = dist(first, last) / (dt / 1000) / palm;
  return Number.isFinite(speed) ? speed : 0;
}

/** Drops a held ghost with no action (for example, the ghost's tab vanished). */
export function cancelHold(state: InteractionState): StepResult {
  if (state.phase !== 'holding' || state.heldId === null) return { state, events: [] };
  return { state: { ...state, ...NOT_HOLDING }, events: [{ type: 'release', id: state.heldId }] };
}

/** Pause or resume from outside (the Pause button). A held ghost is dropped. */
export function setPaused(state: InteractionState, paused: boolean): StepResult {
  const dropped = paused ? cancelHold(state) : { state, events: [] };
  return {
    state: { ...dropped.state, paused, poseHold: null, reticle: null, beamFrom: null, hoverId: null },
    events: dropped.events,
  };
}

function confidentLandmarks(hand: HandFrame | null, cfg: GestureThresholds): readonly Point[] | null {
  if (!hand) return null;
  if (typeof hand.confidence !== 'number' || !(hand.confidence >= cfg.minConfidence)) return null;
  const lm = validLandmarks(hand.landmarks);
  return lm && handFeatures(lm) ? lm : null;
}

export function step(
  state: InteractionState,
  input: FrameInput,
  world: World,
  cfg: GestureThresholds = DEFAULT_THRESHOLDS,
): StepResult {
  const now = input.nowMs;
  const events: InteractionEvent[] = [];
  const lm = confidentLandmarks(input.hand, cfg);

  // 1. No confident hand in this frame.
  if (!lm) {
    if (state.lastSeenMs === null || state.trackingLost) return { state, events };
    if (!(now - state.lastSeenMs >= LOST_AFTER_MS)) return { state, events };
    if (state.phase === 'holding' && state.heldId !== null) events.push({ type: 'release', id: state.heldId });
    events.push({ type: 'trackingLost' });
    return {
      state: {
        ...state,
        ...NOT_HOLDING,
        trackingLost: true,
        pinched: false,
        pose: 'none',
        poseHold: null,
        reticle: null,
        beamFrom: null,
        hoverId: null,
        lastAim: null,
      },
      events,
    };
  }

  // 2. Classify.
  const { pose, pinched } = classify(lm, state.pinched, cfg);
  const palm = handFeatures(lm, cfg)?.palm ?? 0;
  if (state.trackingLost) events.push({ type: 'trackingFound' });

  // 3. Pose holds (fist = undo, palm = pause toggle), once per hold.
  let paused = state.paused;
  let poseHold: PoseHold | null = null;
  if (pose === 'fist' || pose === 'palm') {
    const prev = state.poseHold;
    poseHold = prev && prev.pose === pose ? prev : { pose, sinceMs: now, fired: false };
    const need = pose === 'fist' ? UNDO_HOLD_MS : PAUSE_HOLD_MS;
    if (!poseHold.fired && now - poseHold.sinceMs >= need) {
      if (pose === 'palm') {
        paused = !paused;
        events.push({ type: 'togglePause', paused });
        poseHold = { ...poseHold, fired: true };
      } else if (!paused) {
        events.push({ type: 'undo' });
        poseHold = { ...poseHold, fired: true };
      }
    }
  }

  let next: InteractionState = {
    ...state,
    lastSeenMs: now,
    trackingLost: false,
    pose,
    pinched,
    paused,
    poseHold,
  };

  // 4. Paused: nothing but the palm toggle has any effect.
  if (paused) {
    if (state.phase === 'holding' && state.heldId !== null) events.push({ type: 'release', id: state.heldId });
    return {
      state: { ...next, ...NOT_HOLDING, reticle: null, beamFrom: null, hoverId: null, lastAim: null },
      events,
    };
  }

  const center = palmCenter(lm);
  const sample: Sample = { t: now, x: center.x, y: center.y, palm };

  // 5. Holding.
  if (state.phase === 'holding' && state.heldId !== null) {
    const samples = [...state.samples, sample].filter((s) => s.t <= now && now - s.t <= FLICK_WINDOW_MS);
    if (pinched) {
      const heldPoint = pinchPoint(lm);
      return {
        state: {
          ...next,
          phase: 'holding',
          samples,
          heldPoint,
          reticle: heldPoint,
          beamFrom: null,
          hoverId: null,
          overJar: world.inJar(heldPoint),
        },
        events,
      };
    }
    // Released. Use the last pinched point: opening the fingers shifts the pinch point.
    const id = state.heldId;
    const releasePoint = state.heldPoint ?? pinchPoint(lm);
    if (world.inJar(releasePoint)) {
      events.push({ type: 'jar', id });
    } else {
      const speed = flickSpeed(samples);
      if (speed > cfg.flickSpeed) events.push({ type: 'banish', id, speed });
    }
    events.push({ type: 'release', id });
    next = { ...next, ...NOT_HOLDING, lastAim: null };
  }

  // 6. Not holding: aim, and grab on a pinch rising edge.
  let phase: Phase = 'idle';
  let reticle: Point | null = null;
  let beamFrom: Point | null = null;
  let hoverId: string | null = null;
  let lastAim = next.lastAim;

  if (pose === 'point') {
    phase = 'aiming';
    beamFrom = indexTip(lm);
    reticle = aimPoint(lm);
    hoverId = world.hitTest(reticle);
    if (hoverId !== null) lastAim = { id: hoverId, atMs: now };
  }

  const risingEdge = pinched && !state.pinched && state.phase !== 'holding';
  if (risingEdge) {
    const p = pinchPoint(lm);
    const remembered = lastAim && now - lastAim.atMs <= AIM_MEMORY_MS && now >= lastAim.atMs ? lastAim.id : null;
    const target = world.hitTest(p) ?? remembered;
    if (target !== null) {
      events.push({ type: 'grab', id: target });
      return {
        state: {
          ...next,
          phase: 'holding',
          heldId: target,
          heldPoint: p,
          reticle: p,
          beamFrom: null,
          hoverId: null,
          lastAim: null,
          samples: [sample],
          overJar: world.inJar(p),
        },
        events,
      };
    }
  }
  if (pinched) reticle = pinchPoint(lm);

  return {
    state: { ...next, phase, reticle, beamFrom, hoverId, lastAim, samples: [], overJar: false },
    events,
  };
}
