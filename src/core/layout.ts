// Where ghosts float. A grid sized from the ghost count; each ghost box stays
// inside its own cell while it drifts, so boxes never overlap.

import { clamp, hashString, mulberry32, type Rect } from './geometry';

export interface Viewport {
  readonly w: number;
  readonly h: number;
}

export interface GhostSlot {
  readonly id: string;
  /** Whole ghost box: body plus label. */
  readonly box: Rect;
  /** Body width (the label sits under the body). */
  readonly size: number;
}

export interface LayoutOptions {
  readonly reducedMotion: boolean;
}

export const TITLE_MAX = 28;
export const HUD_TOP_PX = 96;
export const EDGE_PX = 16;
/** Box height / width: body (1.0) plus label (0.42). */
export const BOX_ASPECT = 1.42;
export const BOX_FILL = 0.7;
export const MAX_BOX_W = 200;
/** Fraction of the free space in a cell that drift may use. */
export const DRIFT_FILL = 0.8;

export function jarRect(vp: Viewport): Rect {
  const s = clamp(Math.min(vp.w, vp.h) * 0.2, 84, 170);
  const h = s * 1.2;
  return { x: vp.w - s - 24, y: vp.h - h - 20, w: s, h };
}

/** Space reserved by an overlay (for example the tuning panel), in px from each edge. */
export interface Insets {
  readonly left?: number;
  readonly right?: number;
}

const insetPx = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Area above the jar row and below the HUD, minus any reserved insets, so
 * ghosts never sit under an overlay. Always at least 1 px each way and always
 * inside the viewport.
 */
export function playArea(vp: Viewport, insets: Insets = {}): Rect {
  const jar = jarRect(vp);
  const top = Math.min(HUD_TOP_PX, vp.h * 0.25);
  const left = Math.max(EDGE_PX, insetPx(insets.left));
  const right = Math.max(EDGE_PX, insetPx(insets.right));
  const w = Math.max(1, vp.w - left - right);
  const x = Math.min(left, Math.max(0, vp.w - w));
  const h = Math.max(1, jar.y - 12 - top);
  return { x, y: top, w, h };
}

function gridFor(n: number, area: Rect): { cols: number; rows: number } {
  let best = { cols: 1, rows: n, s: -1 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const s = Math.min(area.w / cols, area.h / rows / BOX_ASPECT);
    if (s > best.s) best = { cols, rows, s };
  }
  return { cols: best.cols, rows: best.rows };
}

export function layoutGhosts(
  ids: readonly string[],
  area: Rect,
  nowMs: number,
  opts: LayoutOptions,
): GhostSlot[] {
  const n = ids.length;
  if (n === 0) return [];
  const { cols, rows } = gridFor(n, area);
  const cellW = area.w / cols;
  const cellH = area.h / rows;
  const boxW = Math.min(cellW * BOX_FILL, (cellH * BOX_FILL) / BOX_ASPECT, MAX_BOX_W);
  const boxH = boxW * BOX_ASPECT;
  const ampX = ((cellW - boxW) / 2) * DRIFT_FILL;
  const ampY = ((cellH - boxH) / 2) * DRIFT_FILL;
  const t = Number.isFinite(nowMs) ? nowMs : 0;

  return ids.map((id, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    // Centre a short last row.
    const inRow = row === rows - 1 ? n - row * cols : cols;
    const rowOffset = ((cols - inRow) * cellW) / 2;
    const cx = area.x + rowOffset + (col + 0.5) * cellW;
    const cy = area.y + (row + 0.5) * cellH;
    let dx = 0;
    let dy = 0;
    if (!opts.reducedMotion) {
      const rand = mulberry32(hashString(id));
      const p1 = rand() * Math.PI * 2;
      const p2 = rand() * Math.PI * 2;
      const f1 = 0.6 + rand() * 0.5;
      const f2 = 0.5 + rand() * 0.5;
      dx = ampX * Math.sin((t / 1000) * f1 + p1);
      dy = ampY * Math.sin((t / 1000) * f2 * 1.3 + p2);
    }
    return {
      id,
      box: { x: cx - boxW / 2 + dx, y: cy - boxH / 2 + dy, w: boxW, h: boxH },
      size: boxW,
    };
  });
}

/** Collapses whitespace and cuts to at most `max` code points, ending in an ellipsis when cut. */
export function truncateTitle(title: string, max: number = TITLE_MAX): string {
  const clean = title.replace(/\s+/g, ' ').trim();
  const cps = Array.from(clean);
  if (cps.length <= max) return clean;
  if (max <= 0) return '';
  return `${cps.slice(0, max - 1).join('').trimEnd()}…`;
}
