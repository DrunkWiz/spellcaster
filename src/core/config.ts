// Every gesture threshold, in one place. Pure data plus pure helpers.
//
// The defaults are the values from the brief. The tuning panel (shell/debug.ts)
// can override them live; overrides are untrusted input (localStorage), so they
// always pass through sanitizeThresholds before use.

import type { Band } from './hysteresis';

export interface GestureThresholds {
  /** d(wrist, tip) / d(wrist, pip) above this: finger extended. */
  readonly extendedRatio: number;
  /** d(wrist, tip) / d(wrist, pip) below this: finger curled. */
  readonly curledRatio: number;
  /** A new pinch can't engage while the index tip is closer than this to the wrist (palm sizes). Stops fists reading as pinches. */
  readonly pinchMinIndexReach: number;
  /** An open palm needs the thumb tip at least this far from the index tip (palm sizes). */
  readonly palmMinPinchRatio: number;
  /**
   * Thumb counts as raised (not part of a fist) when its tip is farther than
   * this from every finger joint (landmarks 5–20), in palm sizes. A tucked or
   * wrapped thumb rests on the fingers; a thumbs-up stands clear of them.
   */
  readonly thumbOutGap: number;
  /** Pinch engages below `engageBelow` and releases above `releaseAbove` (palm sizes). */
  readonly pinchBand: Band;
  /** Release faster than this (palm sizes per second over the flick window) banishes. */
  readonly flickSpeed: number;
  /**
   * A flick must also move the palm at least this far (palm sizes) within the
   * flick window, so still-hand jitter can't banish.
   */
  readonly flickMinTravel: number;
  /**
   * Frames whose confidence value is lower are ignored. In the app that value
   * is MediaPipe's handedness score (a quality proxy). The shell also passes
   * this value to MediaPipe's detection, presence and tracking thresholds.
   * Never below CONFIDENCE_FLOOR.
   */
  readonly minConfidence: number;
}

/** The brief's hard rule: never act below confidence 0.7. Tuning can raise it, never lower it. */
export const CONFIDENCE_FLOOR = 0.7;

export const DEFAULT_THRESHOLDS: GestureThresholds = Object.freeze({
  extendedRatio: 1.15,
  curledRatio: 1.0,
  pinchMinIndexReach: 1.1,
  palmMinPinchRatio: 0.45,
  thumbOutGap: 0.5,
  pinchBand: Object.freeze({ engageBelow: 0.25, releaseAbove: 0.35 }),
  flickSpeed: 1.2,
  flickMinTravel: 0.3,
  minConfidence: CONFIDENCE_FLOOR,
});

export type ThresholdKey =
  | 'extendedRatio'
  | 'curledRatio'
  | 'pinchMinIndexReach'
  | 'palmMinPinchRatio'
  | 'thumbOutGap'
  | 'pinchEngageBelow'
  | 'pinchReleaseAbove'
  | 'flickSpeed'
  | 'flickMinTravel'
  | 'minConfidence';

/** Allowed range for each value. Sliders use the same ranges. */
export const THRESHOLD_RANGES: Readonly<Record<ThresholdKey, { readonly min: number; readonly max: number; readonly step: number }>> = {
  extendedRatio: { min: 1.0, max: 1.6, step: 0.01 },
  curledRatio: { min: 0.6, max: 1.3, step: 0.01 },
  pinchMinIndexReach: { min: 0, max: 2, step: 0.01 },
  palmMinPinchRatio: { min: 0, max: 1.5, step: 0.01 },
  thumbOutGap: { min: 0.1, max: 1.5, step: 0.01 },
  pinchEngageBelow: { min: 0.05, max: 0.6, step: 0.01 },
  pinchReleaseAbove: { min: 0.05, max: 0.8, step: 0.01 },
  flickSpeed: { min: 0.2, max: 6, step: 0.05 },
  flickMinTravel: { min: 0.05, max: 1.5, step: 0.01 },
  minConfidence: { min: CONFIDENCE_FLOOR, max: 0.99, step: 0.01 },
};

/** Flat view used by sliders and the snippet. */
export function flatten(t: GestureThresholds): Record<ThresholdKey, number> {
  return {
    extendedRatio: t.extendedRatio,
    curledRatio: t.curledRatio,
    pinchMinIndexReach: t.pinchMinIndexReach,
    palmMinPinchRatio: t.palmMinPinchRatio,
    thumbOutGap: t.thumbOutGap,
    pinchEngageBelow: t.pinchBand.engageBelow,
    pinchReleaseAbove: t.pinchBand.releaseAbove,
    flickSpeed: t.flickSpeed,
    flickMinTravel: t.flickMinTravel,
    minConfidence: t.minConfidence,
  };
}

function pick(obj: unknown, key: string): unknown {
  return typeof obj === 'object' && obj !== null ? (obj as Record<string, unknown>)[key] : undefined;
}

function num(v: unknown, key: ThresholdKey, fallback: number): number {
  const r = THRESHOLD_RANGES[key];
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return n < r.min ? r.min : n > r.max ? r.max : n;
}

/**
 * Any input → a valid config. Missing or non-numeric fields fall back to the
 * defaults, values are clamped to THRESHOLD_RANGES, and the orderings the
 * classifier relies on are enforced: curledRatio ≤ extendedRatio and
 * engageBelow ≤ releaseAbove (the band must not be inverted).
 */
export function sanitizeThresholds(input: unknown): GestureThresholds {
  const d = flatten(DEFAULT_THRESHOLDS);
  const band = pick(input, 'pinchBand');
  const extendedRatio = num(pick(input, 'extendedRatio'), 'extendedRatio', d.extendedRatio);
  const curledRatio = Math.min(num(pick(input, 'curledRatio'), 'curledRatio', d.curledRatio), extendedRatio);
  const engageBelow = num(pick(band, 'engageBelow'), 'pinchEngageBelow', d.pinchEngageBelow);
  const releaseAbove = Math.max(num(pick(band, 'releaseAbove'), 'pinchReleaseAbove', d.pinchReleaseAbove), engageBelow);
  return {
    extendedRatio,
    curledRatio,
    pinchMinIndexReach: num(pick(input, 'pinchMinIndexReach'), 'pinchMinIndexReach', d.pinchMinIndexReach),
    palmMinPinchRatio: num(pick(input, 'palmMinPinchRatio'), 'palmMinPinchRatio', d.palmMinPinchRatio),
    thumbOutGap: num(pick(input, 'thumbOutGap'), 'thumbOutGap', d.thumbOutGap),
    pinchBand: { engageBelow, releaseAbove },
    flickSpeed: num(pick(input, 'flickSpeed'), 'flickSpeed', d.flickSpeed),
    flickMinTravel: num(pick(input, 'flickMinTravel'), 'flickMinTravel', d.flickMinTravel),
    minConfidence: num(pick(input, 'minConfidence'), 'minConfidence', d.minConfidence),
  };
}

/** Builds a config from the flat slider values. */
export function fromFlat(f: Readonly<Partial<Record<ThresholdKey, number>>>): GestureThresholds {
  return sanitizeThresholds({
    extendedRatio: f.extendedRatio,
    curledRatio: f.curledRatio,
    pinchMinIndexReach: f.pinchMinIndexReach,
    palmMinPinchRatio: f.palmMinPinchRatio,
    thumbOutGap: f.thumbOutGap,
    pinchBand: { engageBelow: f.pinchEngageBelow, releaseAbove: f.pinchReleaseAbove },
    flickSpeed: f.flickSpeed,
    flickMinTravel: f.flickMinTravel,
    minConfidence: f.minConfidence,
  });
}

export function sameThresholds(a: GestureThresholds, b: GestureThresholds): boolean {
  const fa = flatten(a);
  const fb = flatten(b);
  return (Object.keys(fa) as ThresholdKey[]).every((k) => fa[k] === fb[k]);
}

const fmt = (n: number): string => String(Number(n.toFixed(3)));

/** TypeScript snippet to paste over DEFAULT_THRESHOLDS in src/core/config.ts. */
export function thresholdsSnippet(t: GestureThresholds): string {
  return [
    '// Tuned gesture thresholds: paste over DEFAULT_THRESHOLDS in src/core/config.ts',
    'export const DEFAULT_THRESHOLDS: GestureThresholds = Object.freeze({',
    `  extendedRatio: ${fmt(t.extendedRatio)},`,
    `  curledRatio: ${fmt(t.curledRatio)},`,
    `  pinchMinIndexReach: ${fmt(t.pinchMinIndexReach)},`,
    `  palmMinPinchRatio: ${fmt(t.palmMinPinchRatio)},`,
    `  thumbOutGap: ${fmt(t.thumbOutGap)},`,
    `  pinchBand: Object.freeze({ engageBelow: ${fmt(t.pinchBand.engageBelow)}, releaseAbove: ${fmt(t.pinchBand.releaseAbove)} }),`,
    `  flickSpeed: ${fmt(t.flickSpeed)},`,
    `  flickMinTravel: ${fmt(t.flickMinTravel)},`,
    `  minConfidence: ${fmt(t.minConfidence)},`,
    '});',
    '',
  ].join('\n');
}
