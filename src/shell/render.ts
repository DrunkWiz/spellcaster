// Canvas 2D scene. Draws the feed, ghosts, jar, reticle and beam from a plain
// description built in main.ts. Ghost art is procedural.

import { mulberry32, type Point, type Rect } from '../core/geometry';
import type { RotLevel } from '../core/rot';
import { drawMirroredFrame, type ViewTransform } from './camera';

export interface GhostView {
  readonly id: string;
  readonly label: string;
  readonly tag: string;
  readonly rot: RotLevel;
  readonly box: Rect;
  readonly favicon: HTMLImageElement | null;
  readonly sigil: string;
  readonly seed: number;
  readonly selected: boolean;
  readonly hovered: boolean;
  /** Where a held ghost is drawn (centre of body), or null when in its slot. */
  readonly heldAt: Point | null;
}

export interface SceneView {
  readonly w: number;
  readonly h: number;
  readonly nowMs: number;
  readonly reducedMotion: boolean;
  readonly feed: { readonly video: HTMLVideoElement; readonly transform: ViewTransform } | null;
  readonly ghosts: readonly GhostView[];
  readonly jar: Rect;
  readonly jarHot: boolean;
  readonly reticle: Point | null;
  readonly beamFrom: Point | null;
  readonly holding: boolean;
  readonly paused: boolean;
}

const ROT_FILL: Record<RotLevel, string> = {
  fresh: '#e6fff0',
  stale: '#cfeec0',
  rotting: '#b3c79a',
  dead: '#9aa596',
};

export function renderScene(ctx: CanvasRenderingContext2D, s: SceneView): void {
  ctx.clearRect(0, 0, s.w, s.h);
  drawFeed(ctx, s);
  drawJar(ctx, s.jar, s.jarHot);
  const held = s.ghosts.filter((g) => g.heldAt);
  for (const g of s.ghosts) if (!g.heldAt) drawGhost(ctx, g, s);
  for (const g of held) drawGhost(ctx, g, s);
  drawAim(ctx, s);
}

function drawFeed(ctx: CanvasRenderingContext2D, s: SceneView): void {
  if (s.feed) {
    drawMirroredFrame(ctx, s.feed.video, s.feed.transform);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(0, 0, s.w, s.h);
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = 'rgba(40, 255, 140, 0.55)';
    ctx.fillRect(0, 0, s.w, s.h);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    const g = ctx.createRadialGradient(s.w / 2, s.h / 2, 0, s.w / 2, s.h / 2, Math.max(s.w, s.h) / 1.4);
    g.addColorStop(0, '#0d2a1b');
    g.addColorStop(1, '#030806');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s.w, s.h);
  }
}

/** Body outline for a ghost of width `w` centred on (0, 0): dome head, sides, hem shaped by rot. */
export function ghostPath(w: number, rot: RotLevel, seed: number): Path2D {
  const r = w / 2;
  const bodyH = w * 1.0;
  const top = -bodyH / 2;
  const hemY = top + bodyH;
  const p = new Path2D();
  p.moveTo(-r, top + r);
  p.arc(0, top + r, r, Math.PI, 0);
  p.lineTo(r, hemY - w * 0.12);
  const rand = mulberry32(seed);
  const waves = rot === 'fresh' ? 3 : rot === 'stale' ? 4 : rot === 'rotting' ? 6 : 9;
  for (let i = waves - 1; i >= 0; i--) {
    const x0 = -r + ((i + 1) / waves) * w;
    const x1 = -r + (i / waves) * w;
    const xm = (x0 + x1) / 2;
    if (rot === 'fresh' || rot === 'stale') {
      const depth = rot === 'fresh' ? 0.1 : 0.16;
      p.quadraticCurveTo(xm, hemY + w * depth, x1, hemY - w * 0.12);
    } else {
      const jag = rot === 'rotting' ? 0.18 : 0.32;
      p.lineTo(xm, hemY + w * jag * (0.5 + rand()));
      p.lineTo(x1, hemY - w * (0.08 + rand() * 0.12));
    }
  }
  p.closePath();
  return p;
}

function drawGhost(ctx: CanvasRenderingContext2D, g: GhostView, s: SceneView): void {
  const w = g.box.w;
  const cx = g.heldAt ? g.heldAt.x : g.box.x + w / 2;
  const cy = g.heldAt ? g.heldAt.y : g.box.y + w / 2;
  ctx.save();
  ctx.translate(cx, cy);
  const body = ghostPath(w * 0.86, g.rot, g.seed);
  ctx.globalAlpha = g.rot === 'dead' && !s.reducedMotion ? 0.85 : 0.92;
  ctx.fillStyle = ROT_FILL[g.rot];
  ctx.fill(body);
  ctx.globalAlpha = 1;
  if (g.selected || g.hovered || g.heldAt) {
    ctx.lineWidth = Math.max(2, w * 0.03);
    ctx.strokeStyle = g.heldAt ? '#ffe066' : g.selected ? '#ffe066' : '#7dffb2';
    ctx.stroke(body);
  }
  // Eyes.
  ctx.fillStyle = '#0b1a12';
  const eyeY = -w * 0.12;
  for (const ex of [-w * 0.14, w * 0.14]) {
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, w * 0.05, w * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawBadge(ctx, g, w);
  ctx.restore();
  drawLabel(ctx, g, cx, cy + w * 0.52, w);
}

/** Favicon (or sigil) on the ghost's belly. */
function drawBadge(ctx: CanvasRenderingContext2D, g: GhostView, w: number): void {
  const size = Math.max(12, Math.min(28, w * 0.2));
  const y = w * 0.14;
  if (g.favicon && g.favicon.complete && g.favicon.naturalWidth > 0) {
    ctx.drawImage(g.favicon, -size / 2, y - size / 2, size, size);
    return;
  }
  ctx.fillStyle = '#183526';
  ctx.beginPath();
  ctx.arc(0, y, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e6fff0';
  ctx.font = `700 ${Math.round(size * 0.62)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(g.sigil, 0, y + 1);
}

function drawLabel(ctx: CanvasRenderingContext2D, g: GhostView, cx: number, top: number, w: number): void {
  const fs = Math.max(10, Math.min(15, w * 0.11));
  const maxW = Math.max(w * 1.25, 60);
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  const tw = Math.min(maxW, ctx.measureText(g.label).width);
  ctx.font = `500 ${fs * 0.85}px system-ui, sans-serif`;
  const gw = Math.min(maxW, ctx.measureText(g.tag).width);
  const plateW = Math.max(tw, gw) + 12;
  const plateH = fs * 2.3 + 6;
  ctx.fillStyle = 'rgba(4, 10, 7, 0.86)';
  roundRect(ctx, cx - plateW / 2, top, plateW, plateH, 6);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f0fff5';
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  ctx.fillText(g.label, cx, top + 3, maxW);
  ctx.fillStyle = '#b9e8c9';
  ctx.font = `500 ${fs * 0.85}px system-ui, sans-serif`;
  ctx.fillText(g.tag, cx, top + 5 + fs * 1.15, maxW);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawJar(ctx: CanvasRenderingContext2D, jar: Rect, hot: boolean): void {
  ctx.save();
  ctx.lineWidth = 3;
  ctx.strokeStyle = hot ? '#ffe066' : '#7dffb2';
  ctx.fillStyle = hot ? 'rgba(255, 224, 102, 0.18)' : 'rgba(125, 255, 178, 0.12)';
  roundRect(ctx, jar.x, jar.y + jar.h * 0.12, jar.w, jar.h * 0.88, 18);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#5b3a1e';
  roundRect(ctx, jar.x + jar.w * 0.12, jar.y, jar.w * 0.76, jar.h * 0.12, 4);
  ctx.fill();
  ctx.fillStyle = '#f0fff5';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Spirit jar', jar.x + jar.w / 2, jar.y + jar.h * 0.58);
  ctx.restore();
}

function drawAim(ctx: CanvasRenderingContext2D, s: SceneView): void {
  if (!s.reticle || s.paused) return;
  ctx.save();
  if (s.beamFrom) {
    ctx.strokeStyle = 'rgba(125, 255, 178, 0.9)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.beamFrom.x, s.beamFrom.y);
    ctx.lineTo(s.reticle.x, s.reticle.y);
    ctx.stroke();
  }
  ctx.strokeStyle = s.holding ? '#ffe066' : '#7dffb2';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(s.reticle.x, s.reticle.y, 16, 0, Math.PI * 2);
  ctx.moveTo(s.reticle.x - 24, s.reticle.y);
  ctx.lineTo(s.reticle.x - 8, s.reticle.y);
  ctx.moveTo(s.reticle.x + 8, s.reticle.y);
  ctx.lineTo(s.reticle.x + 24, s.reticle.y);
  ctx.moveTo(s.reticle.x, s.reticle.y - 24);
  ctx.lineTo(s.reticle.x, s.reticle.y - 8);
  ctx.moveTo(s.reticle.x, s.reticle.y + 8);
  ctx.lineTo(s.reticle.x, s.reticle.y + 24);
  ctx.stroke();
  ctx.restore();
}
