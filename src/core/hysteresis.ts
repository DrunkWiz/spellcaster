// Two-threshold switch. Engages below `engageBelow`, releases above
// `releaseAbove`, and keeps its previous state anywhere inside the band.
// The pinch band itself lives in config.ts (DEFAULT_THRESHOLDS.pinchBand).

export interface Band {
  readonly engageBelow: number;
  readonly releaseAbove: number;
}

export function hysteresis(prev: boolean, value: number, band: Band): boolean {
  if (!Number.isFinite(value)) return false;
  if (value < band.engageBelow) return true;
  if (value > band.releaseAbove) return false;
  return prev;
}
