// Two-threshold switch. Engages below `engageBelow`, releases above
// `releaseAbove`, and keeps its previous state anywhere inside the band.

export interface Band {
  readonly engageBelow: number;
  readonly releaseAbove: number;
}

/** Pinch thresholds, in palm sizes (thumb tip to index tip / wrist to middle MCP). */
export const PINCH_BAND: Band = { engageBelow: 0.25, releaseAbove: 0.35 };

export function hysteresis(prev: boolean, value: number, band: Band): boolean {
  if (!Number.isFinite(value)) return false;
  if (value < band.engageBelow) return true;
  if (value > band.releaseAbove) return false;
  return prev;
}
