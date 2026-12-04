// Gesture interaction state machine: idle → aiming → holding.
//
// Pure: every call takes the previous state, one frame and a `world` with pure
// hit-test callbacks, and returns the next state plus events. Banish and jar
// are only emitted on the release transition out of `holding`, so a grab
// produces at most one of them.
//
// Temporal stability (all time-based, all distances in palm sizes):
// - Aiming survives brief misclassified frames: once a strict point is seen,
//   a "point-like" hand keeps aiming, and any other frame within
//   POINT_GRACE_MS keeps the last reticle (fist, palm and pinch end it).
// - The reticle is smoothed with a One Euro filter whose cutoff rises with
//   hand speed: steady when still, responsive when moving.
// - A held ghost is only released after the pinch has read open for
//   RELEASE_CONFIRM_MS. While holding, the pinch band counts as still pinched.
// - A flick needs speed, travel and a fairly straight path over a window of
//   at least FLICK_MIN_SPAN_MS. The palm trail restarts after any gap longer
//   than SAMPLE_GAP_MS, so re-detection jumps can't fake a flick.

import { DEFAULT_THRESHOLDS, type GestureThresholds } from './config';
import { dist, type Point } from './geometry';
import {
  aimPoint,
  classify,
  handFeatures,
  indexTip,
  palmCenter,
  pinchPoint,
  pointLike,
  validLandmarks,
  type Pose,
} from './gestures';

// minConfidence and flickSpeed live in config.ts (DEFAULT_THRESHOLDS).
export const LOST_AFTER_MS = 1000;
export const FLICK_WINDOW_MS = 150;
/** The flick window must hold at least this much time of samples. */
export const MIN_FLICK_SPAN_MS = 60;
/** Net travel / path length over the window. Jitter wanders, a flick goes one way. */
export const FLICK_MIN_STRAIGHTNESS = 0.6;
/** A held pinch must read open this long before the ghost is released. */
export const RELEASE_CONFIRM_MS = 100;
/** Aiming survives non-point frames for this long. */
export const POINT_GRACE_MS = 150;
/** A gap between palm samples longer than this restarts the trail. */
export const SAMPLE_GAP_MS = 120;
/** One Euro filter for the reticle: cutoff (Hz) = MIN + BETA × speed (palm sizes/s). */
export const SMOOTH_MIN_CUTOFF_HZ = 1.5;
export const SMOOTH_BETA = 1;
export const SMOOTH_D_CUTOFF_HZ = 1;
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
  /** While holding: when the pinch first read open (release pending), else null. */
  readonly releaseSinceMs: number | null;
  /** Last time a point (strict, or point-like while aiming) was seen. */
  readonly lastPointMs: number | null;
  /** One Euro filter state for the reticle. */
  readonly smooth: Smooth | null;
  /**
   * Set by resetForModeSwitch. Grabs and fist/palm holds stay disarmed until
   * one confident frame shows a neutral hand (not pinched, not fist, not palm),
   * so a pinch or fist held across a mode switch can't act in the new mode.
   */
  readonly needNeutral: boolean;
  /** Palm centre on the last confident frame (anchor for hold feedback). */
  readonly palmAt: Point | null;
}

export interface Smooth {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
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
    releaseSinceMs: null,
    lastPointMs: null,
    smooth: null,
    needNeutral: false,
    palmAt: null,
  };
}

/**
 * Switching between live and practice: drop any hold, pending release, dwell
 * and aim with NO events (the held ghost belongs to the other world), keep
 * pause and tracking status, and disarm until the hand is neutral.
 */
export function resetForModeSwitch(state: InteractionState): InteractionState {
  return {
    ...initialState(),
    paused: state.paused,
    pinched: state.pinched,
    lastSeenMs: state.lastSeenMs,
    trackingLost: state.trackingLost,
    palmAt: state.palmAt,
    needNeutral: true,
  };
}

const NOT_HOLDING = {
  phase: 'idle',
  heldId: null,
  heldPoint: null,
  samples: [],
  overJar: false,
  releaseSinceMs: null,
} as const;

const alphaFor = (cutoffHz: number, dtS: number) => 1 / (1 + 1 / (2 * Math.PI * cutoffHz * dtS));

/** One Euro filter step for a point, with speed measured in palm sizes per second. */
export function smoothPoint(prev: Smooth | null, p: Point, t: number, palm: number): Smooth {
  const dtS = prev ? (t - prev.t) / 1000 : 0;
  if (!prev || !(dtS > 0) || dtS > 0.5 || !(palm > 0)) return { t, x: p.x, y: p.y, dx: 0, dy: 0 };
  const ad = alphaFor(SMOOTH_D_CUTOFF_HZ, dtS);
  const dx = prev.dx + ad * ((p.x - prev.x) / dtS - prev.dx);
  const dy = prev.dy + ad * ((p.y - prev.y) / dtS - prev.dy);
  const speed = Math.hypot(dx, dy) / palm;
  const a = alphaFor(SMOOTH_MIN_CUTOFF_HZ + SMOOTH_BETA * speed, dtS);
  return { t, x: prev.x + a * (p.x - prev.x), y: prev.y + a * (p.y - prev.y), dx, dy };
}

export interface FlickMetrics {
  /** Palm sizes per second, first to last sample. */
  readonly speed: number;
  /** Net distance, palm sizes. */
  readonly travel: number;
  /** travel / path length, 0..1. */
  readonly straightness: number;
  readonly spanMs: number;
}

/** Flick measurements over the FLICK_WINDOW_MS ending at `endMs`. */
export function flickMetrics(samples: readonly Sample[], endMs: number): FlickMetrics {
  const w = samples.filter((s) => s.t <= endMs && endMs - s.t <= FLICK_WINDOW_MS);
  const none = { speed: 0, travel: 0, straightness: 0, spanMs: 0 };
  if (w.length < 2) return none;
  const first = w[0] as Sample;
  const last = w[w.length - 1] as Sample;
  const spanMs = last.t - first.t;
  let palm = 0;
  let path = 0;
  for (let i = 0; i < w.length; i++) {
    palm += (w[i] as Sample).palm;
    if (i > 0) path += dist(w[i - 1] as Sample, w[i] as Sample);
  }
  palm /= w.length;
  if (!(palm > 0) || !(spanMs > 0)) return none;
  const net = dist(first, last);
  const m = { speed: net / palm / (spanMs / 1000), travel: net / palm, straightness: path > 0 ? net / path : 0, spanMs };
  return Object.values(m).every(Number.isFinite) ? m : none;
}

export function isFlick(m: FlickMetrics, cfg: GestureThresholds): boolean {
  return m.spanMs >= MIN_FLICK_SPAN_MS && m.speed > cfg.flickSpeed && m.travel >= cfg.flickMinTravel && m.straightness >= FLICK_MIN_STRAIGHTNESS;
}

/** Appends a palm sample, restarting the trail after a gap and keeping a little more than one window. */
function pushSample(samples: readonly Sample[], s: Sample): Sample[] {
  const last = samples[samples.length - 1];
  const base = last && s.t - last.t <= SAMPLE_GAP_MS && s.t >= last.t ? samples : [];
  return [...base, s].filter((x) => s.t - x.t <= FLICK_WINDOW_MS + RELEASE_CONFIRM_MS + SAMPLE_GAP_MS);
}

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

/**
 * Pause or resume from outside (the Pause button). A held ghost is dropped.
 * Normal pause/resume keeps its original meaning (a fresh dwell after resume
 * counts), but an existing mode-switch disarm (needNeutral) is preserved, so
 * switch → pause → resume stays disarmed until a neutral hand is seen.
 */
export function setPaused(state: InteractionState, paused: boolean): StepResult {
  const dropped = paused ? cancelHold(state) : { state, events: [] };
  return {
    state: { ...dropped.state, paused, poseHold: null, reticle: null, beamFrom: null, hoverId: null, needNeutral: state.needNeutral },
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
    if (!(now - state.lastSeenMs >= LOST_AFTER_MS)) {
      // Unobserved time must not count toward any dwell. Keep the held ghost,
      // lastSeenMs and an already-fired hold (so a blip can't re-fire it), but
      // drop a pending release and an unfired fist/palm hold: both restart
      // from fresh confident frames.
      const keepHold = state.poseHold?.fired ? state.poseHold : null;
      if (state.releaseSinceMs === null && keepHold === state.poseHold) return { state, events };
      return { state: { ...state, releaseSinceMs: null, poseHold: keepHold }, events };
    }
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
        lastPointMs: null,
        smooth: null,
      },
      events,
    };
  }

  // 2. Classify. While holding, the hysteresis band counts as still pinched.
  const holding = state.phase === 'holding' && state.heldId !== null;
  const { pose, pinched } = classify(lm, state.pinched || holding, cfg);
  const features = handFeatures(lm, cfg);
  const palm = features?.palm ?? 0;
  if (state.trackingLost) events.push({ type: 'trackingFound' });
  // After a mode switch: stay disarmed until a neutral hand is seen.
  const disarmed = state.needNeutral && (pinched || pose === 'fist' || pose === 'palm');

  // 3. Pose holds (fist = undo, palm = pause toggle), once per hold.
  let paused = state.paused;
  let poseHold: PoseHold | null = null;
  if (!disarmed && (pose === 'fist' || pose === 'palm')) {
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
    needNeutral: disarmed,
    palmAt: palmCenter(lm),
  };

  // 4. Paused: nothing but the palm toggle has any effect.
  if (paused) {
    if (state.phase === 'holding' && state.heldId !== null) events.push({ type: 'release', id: state.heldId });
    return {
      state: { ...next, ...NOT_HOLDING, reticle: null, beamFrom: null, hoverId: null, lastAim: null, lastPointMs: null, smooth: null },
      events,
    };
  }

  const center = palmCenter(lm);
  const sample: Sample = { t: now, x: center.x, y: center.y, palm };

  // 5. Holding.
  if (holding && state.heldId !== null) {
    const samples = pushSample(state.samples, sample);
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
          releaseSinceMs: null,
          smooth: null,
        },
        events,
      };
    }
    // Pinch reads open. Wait RELEASE_CONFIRM_MS before acting, so one noisy
    // frame (or a hand re-detected after a gap) doesn't drop the ghost.
    const since = state.releaseSinceMs ?? now;
    if (now - since < RELEASE_CONFIRM_MS) {
      return {
        state: { ...next, phase: 'holding', samples, releaseSinceMs: since, beamFrom: null, hoverId: null, smooth: null },
        events,
      };
    }
    // Released. Use the last pinched point: opening the fingers shifts the pinch point.
    const id = state.heldId;
    const releasePoint = state.heldPoint ?? pinchPoint(lm);
    if (world.inJar(releasePoint)) {
      events.push({ type: 'jar', id });
    } else {
      // Judge the motion that led into the release, or the motion during it.
      // "Into the release" = the window ending at the last frame still pinched.
      const pinchedTs = samples.filter((x) => x.t < since).map((x) => x.t);
      const atOpen = flickMetrics(samples, pinchedTs.length ? Math.max(...pinchedTs) : since);
      const atRelease = flickMetrics(samples, now);
      const m = isFlick(atOpen, cfg) ? atOpen : atRelease;
      if (isFlick(m, cfg)) events.push({ type: 'banish', id, speed: m.speed });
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
  let lastPointMs = state.lastPointMs;
  let smooth: Smooth | null = null;
  let shownPose: Pose = pose;

  const wasAiming = state.phase === 'aiming';
  const intentional = pose === 'fist' || pose === 'palm' || pinched;
  const strict = pose === 'point';
  const loose = wasAiming && !intentional && features !== null && pointLike(features);
  const grace = wasAiming && !intentional && lastPointMs !== null && now - lastPointMs <= POINT_GRACE_MS;

  if (strict || loose) {
    phase = 'aiming';
    shownPose = 'point';
    lastPointMs = now;
    beamFrom = indexTip(lm);
    smooth = smoothPoint(state.smooth, aimPoint(lm), now, palm);
    reticle = { x: smooth.x, y: smooth.y };
    hoverId = world.hitTest(reticle);
    if (hoverId !== null) lastAim = { id: hoverId, atMs: now };
  } else if (grace) {
    // Brief misread: keep the last aim steady instead of flickering off.
    phase = 'aiming';
    shownPose = 'point';
    smooth = state.smooth;
    beamFrom = state.beamFrom;
    reticle = state.reticle;
    hoverId = state.hoverId;
  } else {
    lastPointMs = null;
  }
  next = { ...next, pose: shownPose, lastPointMs, smooth };

  const risingEdge = !disarmed && pinched && !state.pinched && state.phase !== 'holding';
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
          releaseSinceMs: null,
          lastPointMs: null,
          smooth: null,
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
