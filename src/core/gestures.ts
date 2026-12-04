// Hand pose classification from 21 MediaPipe hand landmarks.
//
// Every decision uses ratios of 2D Euclidean distances, so the result is
// invariant under translation, uniform scaling and horizontal mirroring.
// Landmarks are expected in a space with equal x and y units (screen pixels).

import { DEFAULT_THRESHOLDS, type GestureThresholds } from './config';
import { dist, midpoint, type Point } from './geometry';
import { hysteresis } from './hysteresis';

export type Pose = 'none' | 'point' | 'pinch' | 'fist' | 'palm';
export type FingerState = 'extended' | 'curled' | 'ambiguous';

export const LANDMARK_COUNT = 21;
// Classification thresholds live in config.ts (DEFAULT_THRESHOLDS).
/** The reticle sits this many palm sizes beyond the index tip, along the finger. */
export const AIM_LEAD = 0.5;
export const MIN_PALM_SIZE = 1e-6;

export const WRIST = 0;
export const THUMB_TIP = 4;
export const INDEX_MCP = 5;
export const INDEX_PIP = 6;
export const INDEX_TIP = 8;
export const MIDDLE_MCP = 9;
/** Index MCP: landmarks 5–20 are the four fingers' joints. */
const FIRST_FINGER_JOINT = 5;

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
  /** d(wrist, tip) / d(wrist, pip) for index, middle, ring, pinky (NaN if the pip sits on the wrist). */
  readonly ratios: readonly [number, number, number, number];
  /** Thumb tip to the nearest finger joint (landmarks 5–20), in palm sizes. */
  readonly thumbGap: number;
  /** True when thumbGap is above cfg.thumbOutGap (thumb stands clear of the fingers). */
  readonly thumbOut: boolean;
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

function fingerRatio(lm: readonly Point[], pip: number, tip: number): number {
  const wrist = at(lm, WRIST);
  const toPip = dist(wrist, at(lm, pip));
  return toPip === 0 ? Number.NaN : dist(wrist, at(lm, tip)) / toPip;
}

export function fingerState(ratio: number, cfg: GestureThresholds = DEFAULT_THRESHOLDS): FingerState {
  if (Number.isNaN(ratio)) return 'ambiguous';
  if (ratio > cfg.extendedRatio) return 'extended';
  if (ratio < cfg.curledRatio) return 'curled';
  return 'ambiguous';
}

export function handFeatures(input: unknown, cfg: GestureThresholds = DEFAULT_THRESHOLDS): HandFeatures | null {
  const lm = validLandmarks(input);
  if (!lm) return null;
  const palm = dist(at(lm, WRIST), at(lm, MIDDLE_MCP));
  if (!(palm > MIN_PALM_SIZE)) return null;
  const ratios = FINGERS.map(([pip, tip]) => fingerRatio(lm, pip, tip)) as unknown as HandFeatures['ratios'];
  const fingers = ratios.map((r) => fingerState(r, cfg)) as unknown as HandFeatures['fingers'];
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = FIRST_FINGER_JOINT; i < LANDMARK_COUNT; i++) nearest = Math.min(nearest, dist(at(lm, THUMB_TIP), at(lm, i)));
  const thumbGap = nearest / palm;
  return {
    palm,
    pinchRatio: dist(at(lm, THUMB_TIP), at(lm, INDEX_TIP)) / palm,
    indexReach: dist(at(lm, WRIST), at(lm, INDEX_TIP)) / palm,
    fingers,
    ratios,
    thumbGap,
    thumbOut: thumbGap > cfg.thumbOutGap,
  };
}

/**
 * Loose "still pointing" test, used only to *stay* aiming once a strict point
 * was seen: the index isn't curled and no other finger is extended. Real
 * fingers often sit in the ambiguous band between curled and extended.
 */
export function pointLike(f: HandFeatures): boolean {
  const [index, middle, ring, pinky] = f.fingers;
  return index !== 'curled' && middle !== 'extended' && ring !== 'extended' && pinky !== 'extended';
}

export function poseFromFeatures(f: HandFeatures, pinched: boolean, cfg: GestureThresholds = DEFAULT_THRESHOLDS): Pose {
  if (pinched) return 'pinch';
  const [index, middle, ring, pinky] = f.fingers;
  const others = [middle, ring, pinky];
  // A raised thumb (thumbs-up) is not a fist: a fist held 0.6 s undoes.
  if (index === 'curled' && others.every((s) => s === 'curled')) return f.thumbOut ? 'none' : 'fist';
  if (index === 'extended' && others.every((s) => s === 'extended') && f.pinchRatio > cfg.palmMinPinchRatio) return 'palm';
  if (index === 'extended' && others.every((s) => s === 'curled')) return 'point';
  return 'none';
}

/** Applies the pinch band, and refuses to *engage* a pinch while the index tip is tucked near the wrist. */
export function pinchState(f: HandFeatures, pinchedPrev: boolean, cfg: GestureThresholds = DEFAULT_THRESHOLDS): boolean {
  const pinched = hysteresis(pinchedPrev, f.pinchRatio, cfg.pinchBand);
  return pinched && !pinchedPrev && f.indexReach < cfg.pinchMinIndexReach ? false : pinched;
}

/**
 * Classifies one frame. `pinchedPrev` is the pinch state from the previous
 * frame (hysteresis). Invalid input always gives `none` and no pinch.
 */
export function classify(landmarks: unknown, pinchedPrev: boolean, cfg: GestureThresholds = DEFAULT_THRESHOLDS): Classification {
  const f = handFeatures(landmarks, cfg);
  if (!f) return { pose: 'none', pinched: false };
  const pinched = pinchState(f, pinchedPrev, cfg);
  return { pose: poseFromFeatures(f, pinched, cfg), pinched };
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
