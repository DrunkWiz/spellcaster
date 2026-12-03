// Hand pose classification from 21 MediaPipe hand landmarks.
//
// Every decision uses ratios of 2D Euclidean distances, so the result is
// invariant under translation, uniform scaling and horizontal mirroring.
// Landmarks are expected in a space with equal x and y units (screen pixels).

import { dist, midpoint, type Point } from './geometry';
import { hysteresis, PINCH_BAND } from './hysteresis';

export type Pose = 'none' | 'point' | 'pinch' | 'fist' | 'palm';
export type FingerState = 'extended' | 'curled' | 'ambiguous';

export const LANDMARK_COUNT = 21;
/** d(wrist, tip) / d(wrist, pip) above this: finger extended. */
export const EXTENDED_RATIO = 1.15;
/** d(wrist, tip) / d(wrist, pip) below this: finger curled. */
export const CURLED_RATIO = 1.0;
/** A new pinch can't engage while the index tip is closer than this to the wrist (in palm sizes). Stops fists reading as pinches. */
export const PINCH_MIN_INDEX_REACH = 1.1;
/** Open palm needs the thumb away from the index tip by at least this many palm sizes. */
export const PALM_MIN_PINCH_RATIO = 0.45;
/** The reticle sits this many palm sizes beyond the index tip, along the finger. */
export const AIM_LEAD = 0.5;
export const MIN_PALM_SIZE = 1e-6;

export const WRIST = 0;
export const THUMB_TIP = 4;
export const INDEX_MCP = 5;
export const INDEX_PIP = 6;
export const INDEX_TIP = 8;
export const MIDDLE_MCP = 9;

/** [pip, tip] for index, middle, ring, pinky. */
const FINGERS: ReadonlyArray<readonly [number, number]> = [
  [6, 8],
  [10, 12],
  [14, 16],
  [18, 20],
];
const PALM_POINTS = [0, 5, 9, 13, 17] as const;

export interface HandFeatures {
  /** Wrist to middle MCP, in input units. */
  readonly palm: number;
  /** Thumb tip to index tip, in palm sizes. */
  readonly pinchRatio: number;
  /** Wrist to index tip, in palm sizes. */
  readonly indexReach: number;
  /** Index, middle, ring, pinky. */
  readonly fingers: readonly [FingerState, FingerState, FingerState, FingerState];
}

export interface Classification {
  readonly pose: Pose;
  readonly pinched: boolean;
}

function isFinitePoint(p: unknown): p is Point {
  if (typeof p !== 'object' || p === null) return false;
  const { x, y } = p as { x?: unknown; y?: unknown };
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y);
}

/** Returns the landmarks typed as 21 points, or null if the input is invalid. */
export function validLandmarks(lm: unknown): readonly Point[] | null {
  if (!Array.isArray(lm) || lm.length !== LANDMARK_COUNT) return null;
  for (const p of lm) if (!isFinitePoint(p)) return null;
  return lm as readonly Point[];
}

function at(lm: readonly Point[], i: number): Point {
  return lm[i] as Point;
}

function fingerState(lm: readonly Point[], pip: number, tip: number): FingerState {
  const wrist = at(lm, WRIST);
  const toPip = dist(wrist, at(lm, pip));
  if (toPip === 0) return 'ambiguous';
  const ratio = dist(wrist, at(lm, tip)) / toPip;
  if (ratio > EXTENDED_RATIO) return 'extended';
  if (ratio < CURLED_RATIO) return 'curled';
  return 'ambiguous';
}

export function handFeatures(input: unknown): HandFeatures | null {
  const lm = validLandmarks(input);
  if (!lm) return null;
  const palm = dist(at(lm, WRIST), at(lm, MIDDLE_MCP));
  if (!(palm > MIN_PALM_SIZE)) return null;
  const fingers = FINGERS.map(([pip, tip]) => fingerState(lm, pip, tip)) as unknown as HandFeatures['fingers'];
  return {
    palm,
    pinchRatio: dist(at(lm, THUMB_TIP), at(lm, INDEX_TIP)) / palm,
    indexReach: dist(at(lm, WRIST), at(lm, INDEX_TIP)) / palm,
    fingers,
  };
}

export function poseFromFeatures(f: HandFeatures, pinched: boolean): Pose {
  if (pinched) return 'pinch';
  const [index, middle, ring, pinky] = f.fingers;
  const others = [middle, ring, pinky];
  if (index === 'curled' && others.every((s) => s === 'curled')) return 'fist';
  if (index === 'extended' && others.every((s) => s === 'extended') && f.pinchRatio > PALM_MIN_PINCH_RATIO) return 'palm';
  if (index === 'extended' && others.every((s) => s === 'curled')) return 'point';
  return 'none';
}

/**
 * Classifies one frame. `pinchedPrev` is the pinch state from the previous
 * frame (hysteresis). Invalid input always gives `none` and no pinch.
 */
export function classify(landmarks: unknown, pinchedPrev: boolean): Classification {
  const f = handFeatures(landmarks);
  if (!f) return { pose: 'none', pinched: false };
  let pinched = hysteresis(pinchedPrev, f.pinchRatio, PINCH_BAND);
  if (pinched && !pinchedPrev && f.indexReach < PINCH_MIN_INDEX_REACH) pinched = false;
  return { pose: poseFromFeatures(f, pinched), pinched };
}

/** Where the beam lands: beyond the index tip along the PIP→tip direction. Input must be valid. */
export function aimPoint(lm: readonly Point[]): Point {
  const tip = at(lm, INDEX_TIP);
  const pip = at(lm, INDEX_PIP);
  const palm = dist(at(lm, WRIST), at(lm, MIDDLE_MCP));
  const len = dist(pip, tip);
  if (len === 0) return tip;
  const k = (AIM_LEAD * palm) / len;
  return { x: tip.x + (tip.x - pip.x) * k, y: tip.y + (tip.y - pip.y) * k };
}

export function indexTip(lm: readonly Point[]): Point {
  return at(lm, INDEX_TIP);
}

export function pinchPoint(lm: readonly Point[]): Point {
  return midpoint(at(lm, THUMB_TIP), at(lm, INDEX_TIP));
}

/** Mean of wrist and the four MCPs. Barely moves when fingers open or close. */
export function palmCenter(lm: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const i of PALM_POINTS) {
    x += at(lm, i).x;
    y += at(lm, i).y;
  }
  return { x: x / PALM_POINTS.length, y: y / PALM_POINTS.length };
}
