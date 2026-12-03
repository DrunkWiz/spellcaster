// Synthetic hands for tests. Canonical frame: wrist at the origin, fingers
// pointing up (negative y), palm size (wrist to middle MCP) exactly 1.
import type { Point } from '../../src/core/geometry';

export type FixturePose = 'point' | 'pinch' | 'fist' | 'palm' | 'none';

const MCP: Record<'index' | 'middle' | 'ring' | 'pinky', Point> = {
  index: { x: -0.35, y: -0.95 },
  middle: { x: 0, y: -1 },
  ring: { x: 0.3, y: -0.95 },
  pinky: { x: 0.55, y: -0.85 },
};

function extended(mcp: Point): Point[] {
  return [mcp, { x: mcp.x, y: mcp.y - 0.45 }, { x: mcp.x, y: mcp.y - 0.75 }, { x: mcp.x, y: mcp.y - 1.0 }];
}
function curled(mcp: Point): Point[] {
  return [mcp, { x: mcp.x, y: mcp.y - 0.35 }, { x: mcp.x, y: mcp.y - 0.2 }, { x: mcp.x, y: mcp.y + 0.1 }];
}
/** "Half-curled" so the pinch can meet the thumb but the tip still reaches far from the wrist. */
function hook(mcp: Point): Point[] {
  return [mcp, { x: mcp.x - 0.05, y: mcp.y - 0.4 }, { x: mcp.x - 0.15, y: mcp.y - 0.55 }, { x: mcp.x - 0.2, y: mcp.y - 0.5 }];
}

const THUMB_OPEN: Point[] = [
  { x: -0.3, y: -0.25 },
  { x: -0.55, y: -0.45 },
  { x: -0.7, y: -0.65 },
  { x: -0.8, y: -0.85 },
];
const THUMB_TUCKED: Point[] = [
  { x: -0.25, y: -0.25 },
  { x: -0.35, y: -0.45 },
  { x: -0.2, y: -0.6 },
  { x: -0.05, y: -0.6 },
];

/** Builds 21 canonical landmarks. `pinchGap` is the thumb-index tip distance for the pinch pose. */
export function canonicalHand(pose: FixturePose, pinchGap = 0.1): Point[] {
  const wrist = { x: 0, y: 0 };
  let thumb = THUMB_OPEN;
  let index = extended(MCP.index);
  let middle = curled(MCP.middle);
  let ring = curled(MCP.ring);
  let pinky = curled(MCP.pinky);
  switch (pose) {
    case 'point':
      break;
    case 'palm':
      middle = extended(MCP.middle);
      ring = extended(MCP.ring);
      pinky = extended(MCP.pinky);
      break;
    case 'fist':
      index = curled(MCP.index);
      thumb = THUMB_TUCKED;
      break;
    case 'pinch': {
      index = hook(MCP.index);
      const tip = index[3] as Point;
      thumb = [...THUMB_OPEN.slice(0, 3), { x: tip.x - pinchGap, y: tip.y }];
      break;
    }
    case 'none':
      // Index and middle out, ring and pinky curled: a "V", not a known pose.
      middle = extended(MCP.middle);
      break;
  }
  return [wrist, ...thumb, ...index, ...middle, ...ring, ...pinky];
}

export interface Placement {
  x: number;
  y: number;
  scale: number;
  angle?: number;
  mirror?: boolean;
}

export function place(lm: readonly Point[], p: Placement): Point[] {
  const c = Math.cos(p.angle ?? 0);
  const s = Math.sin(p.angle ?? 0);
  return lm.map((q) => {
    const qx = p.mirror ? -q.x : q.x;
    return { x: p.x + (qx * c - q.y * s) * p.scale, y: p.y + (qx * s + q.y * c) * p.scale };
  });
}

/**
 * A pinching hand (or, with a larger gap, a just-opened pinch) placed so the
 * *closed* pinch midpoint is at (x, y). The palm landmarks don't depend on the
 * gap, so the palm centre is identical for every gap: good for flick tests.
 */
export function pinchHand(x: number, y: number, gap = 0.1, scale = 100): Point[] {
  const closed = canonicalHand('pinch', 0.1);
  const t = closed[4] as Point;
  const i = closed[8] as Point;
  const mx = (t.x + i.x) / 2;
  const my = (t.y + i.y) / 2;
  return place(canonicalHand('pinch', gap), { x: x - mx * scale, y: y - my * scale, scale });
}

/** A pointing hand whose aim point (0.5 palm sizes past the index tip) lands at (x, y). */
export function pointingAt(x: number, y: number, scale = 100): Point[] {
  const lm = canonicalHand('point');
  const tip = lm[8] as Point;
  // Finger points straight up, so the aim point is 0.5 palm sizes above the tip.
  return place(lm, { x: x - tip.x * scale, y: y - (tip.y - 0.5) * scale, scale });
}

/**
 * Landmarks placed so that a given point (for the pinch pose, the pinch
 * midpoint; otherwise the wrist) lands at (x, y). Palm size = scale.
 */
export function handAt(pose: FixturePose, x: number, y: number, scale = 100): Point[] {
  const lm = canonicalHand(pose);
  if (pose === 'pinch') {
    const t = lm[4] as Point;
    const i = lm[8] as Point;
    const mx = (t.x + i.x) / 2;
    const my = (t.y + i.y) / 2;
    return place(lm, { x: x - mx * scale, y: y - my * scale, scale });
  }
  return place(lm, { x, y, scale });
}
