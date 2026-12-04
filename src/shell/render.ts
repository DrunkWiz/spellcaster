// Canvas 2D scene: the haunted mirror. Everything here is procedural.
//
// The spooky styling carries information:
// - Rot is shown by shape as well as colour. Fresh ghosts are smooth and glowing.
//   Stale ones sag, with droopy eyes and drips. Rotting ones have jagged hems,
//   holes and a crooked mouth. Dead ones are tattered, flicker, have X eyes and
//   crawlies. Every ghost also carries a text tag ("stale · 5 h").
// - Ghost eyes follow the reticle, so you can see what is being aimed at.
// - The jar fills with ectoplasm as souls are jarred.
// prefers-reduced-motion turns off flicker, crawling, beam jitter, grain and
// trails. The main loop also turns off drift and the departure animations.

import { mulberry32, type Point, type Rect } from '../core/geometry';
import type { RotLevel } from '../core/rot';
import { drawMirroredFrame, type ViewTransform } from './camera';

export interface GhostView {
  readonly id: string;
  readonly label: string;
  readonly tag: string;
  readonly rot: RotLevel;
  /** Body centre and width as displayed (eased toward the layout slot). */
  readonly cx: number;
  readonly cy: number;
  readonly w: number;
  readonly favicon: HTMLImageElement | null;
  readonly sigil: string;
  readonly seed: number;
  readonly selected: boolean;
  readonly hovered: boolean;
  readonly held: boolean;
  /** 0 → just appeared, 1 → fully present. */
  readonly appear: number;
}

export interface Departure {
  readonly ghost: GhostView;
  readonly kind: 'banish' | 'jar';
  /** 0..1 progress. */
  readonly t: number;
  readonly from: Point;
  readonly to: Point;
}

export interface SceneView {
  readonly w: number;
  readonly h: number;
  readonly nowMs: number;
  readonly dtMs: number;
  readonly reducedMotion: boolean;
  readonly feed: { readonly video: HTMLVideoElement; readonly transform: ViewTransform } | null;
  readonly ghosts: readonly GhostView[];
  readonly departures: readonly Departure[];
  readonly jar: Rect;
  readonly jarHot: boolean;
  readonly jarCount: number;
  readonly reticle: Point | null;
  readonly beamFrom: Point | null;
  readonly locked: boolean;
  readonly holding: boolean;
  readonly paused: boolean;
  /** Fist/palm dwell from core/feedback.ts holdProgress, anchored near the hand. */
  readonly hold: { readonly at: Point; readonly fraction: number; readonly done: boolean; readonly label: string } | null;
  /** Pending pinch-release confirmation (0..1) around the held point, or null. */
  readonly releaseFraction: number | null;
}

interface Palette {
  readonly top: string;
  readonly bottom: string;
  readonly glow: string;
  readonly glowBlur: number;
}

const PALETTE: Record<RotLevel, Palette> = {
  fresh: { top: '#f4fff8', bottom: 'rgba(200, 255, 225, 0.55)', glow: 'rgba(140, 255, 200, 0.9)', glowBlur: 26 },
  stale: { top: '#eef7d2', bottom: 'rgba(205, 225, 160, 0.5)', glow: 'rgba(210, 240, 140, 0.6)', glowBlur: 14 },
  rotting: { top: '#c9d3b0', bottom: 'rgba(150, 165, 120, 0.5)', glow: 'rgba(170, 190, 110, 0.35)', glowBlur: 8 },
  dead: { top: '#aeb3a8', bottom: 'rgba(110, 115, 105, 0.45)', glow: 'rgba(120, 120, 110, 0.2)', glowBlur: 3 },
};

const INK = '#0a1510';

// ---------- Particles (shell-only randomness is fine) ----------

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
}
const particles: Particle[] = [];

/** Puff of ectoplasm at a point: banish (green sparks), jar (gold), undo (pale rise). */
export function burst(x: number, y: number, kind: 'banish' | 'jar' | 'undo', reducedMotion: boolean): void {
  if (reducedMotion) return;
  const n = kind === 'banish' ? 36 : 24;
  const color = kind === 'banish' ? '125, 255, 178' : kind === 'jar' ? '255, 224, 102' : '230, 255, 240';
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 0.05 + Math.random() * (kind === 'banish' ? 0.35 : 0.2);
    particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - (kind === 'undo' ? 0.15 : 0),
      life: 0,
      max: 500 + Math.random() * 600,
      size: 1.5 + Math.random() * 3,
      color,
    });
  }
}

function stepParticles(ctx: CanvasRenderingContext2D, dt: number): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i] as Particle;
    p.life += dt;
    if (p.life >= p.max) {
      particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 0.0002 * dt;
    const a = 1 - p.life / p.max;
    ctx.fillStyle = `rgba(${p.color}, ${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.5 + a / 2), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---------- Scene ----------

export function renderScene(ctx: CanvasRenderingContext2D, s: SceneView): void {
  drawFeed(ctx, s);
  drawJar(ctx, s);
  for (const d of s.departures) drawDeparture(ctx, d, s);
  for (const g of s.ghosts) if (!g.held) drawGhost(ctx, g, s);
  if (s.holding && s.reticle) drawTether(ctx, s);
  for (const g of s.ghosts) if (g.held) drawGhost(ctx, g, s);
  stepParticles(ctx, Math.min(s.dtMs, 50));
  drawAim(ctx, s);
  drawReleaseRing(ctx, s);
  if (s.paused) drawPausedVeil(ctx, s);
  drawHoldRing(ctx, s);
}

/** Small amber arc around the held point while a release is being confirmed. */
function drawReleaseRing(ctx: CanvasRenderingContext2D, s: SceneView): void {
  if (s.releaseFraction === null || !s.reticle) return;
  ctx.save();
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 200, 87, 0.9)';
  ctx.beginPath();
  ctx.arc(s.reticle.x, s.reticle.y, 22, -Math.PI / 2, -Math.PI / 2 + s.releaseFraction * Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Readable dwell ring for Fist→Undo and Palm→Pause/Resume, above the hand and
 * clamped inside the viewport. A filled ring with a check means it fired. No
 * animation of its own: it only draws the fraction it's given.
 */
function drawHoldRing(ctx: CanvasRenderingContext2D, s: SceneView): void {
  const h = s.hold;
  if (!h) return;
  const r = 30;
  const margin = r + 12;
  const x = Math.min(Math.max(h.at.x, margin), s.w - margin);
  const y = Math.min(Math.max(h.at.y - 90, margin + 80), s.h - margin - 110);
  ctx.save();
  ctx.fillStyle = 'rgba(14, 17, 16, 0.92)';
  ctx.beginPath();
  ctx.arc(x, y, r + 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = h.done ? '#7dffb2' : '#ffc857';
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.max(0.001, h.fraction) * Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#eef2ef';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (h.done) {
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#7dffb2';
    ctx.beginPath();
    ctx.moveTo(x - 11, y + 1);
    ctx.lineTo(x - 3, y + 9);
    ctx.lineTo(x + 12, y - 8);
    ctx.stroke();
  } else {
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(`${Math.round(h.fraction * 100)}%`, x, y + 1);
  }
  ctx.font = '600 13px system-ui, sans-serif';
  const tw = ctx.measureText(h.label).width + 16;
  ctx.fillStyle = 'rgba(14, 17, 16, 0.92)';
  ctx.beginPath();
  ctx.roundRect(x - tw / 2, y + r + 12, tw, 22, 6);
  ctx.fill();
  ctx.fillStyle = '#eef2ef';
  ctx.fillText(h.label, x, y + r + 23);
  ctx.restore();
}

// ---------- Feed ----------

let grain: HTMLCanvasElement | null = null;
let scanlines: HTMLCanvasElement | null = null;

function noiseTile(): HTMLCanvasElement {
  if (grain) return grain;
  grain = document.createElement('canvas');
  grain.width = grain.height = 160;
  const g = grain.getContext('2d') as CanvasRenderingContext2D;
  const img = g.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = v * 0.6;
    img.data[i + 1] = v;
    img.data[i + 2] = v * 0.7;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return grain;
}

function scanTile(): HTMLCanvasElement {
  if (scanlines) return scanlines;
  scanlines = document.createElement('canvas');
  scanlines.width = 4;
  scanlines.height = 4;
  const g = scanlines.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = 'rgba(0, 0, 0, 0.35)';
  g.fillRect(0, 0, 4, 1);
  return scanlines;
}

function drawFeed(ctx: CanvasRenderingContext2D, s: SceneView): void {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (s.feed) {
    drawMirroredFrame(ctx, s.feed.video, s.feed.transform);
    // Darken, then push every hue to ectoplasm green while keeping luminance.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.fillRect(0, 0, s.w, s.h);
    ctx.globalCompositeOperation = 'color';
    ctx.fillStyle = 'rgb(40, 255, 140)';
    ctx.globalAlpha = 0.6;
    ctx.fillRect(0, 0, s.w, s.h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  } else {
    const g = ctx.createRadialGradient(s.w / 2, s.h * 0.45, 0, s.w / 2, s.h / 2, Math.max(s.w, s.h) / 1.3);
    g.addColorStop(0, '#0f3020');
    g.addColorStop(1, '#020805');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s.w, s.h);
  }

  // Low ectoplasm mist along the floor.
  const t = s.reducedMotion ? 0 : s.nowMs / 1000;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 5; i++) {
    const x = ((i + 0.5) / 5) * s.w + Math.sin(t * 0.3 + i * 1.7) * s.w * 0.06;
    const y = s.h * (0.92 + 0.03 * Math.sin(t * 0.5 + i));
    const r = s.w * 0.22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(60, 255, 150, 0.10)');
    g.addColorStop(1, 'rgba(60, 255, 150, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();

  // Scanlines and grain.
  ctx.save();
  const scan = ctx.createPattern(scanTile(), 'repeat');
  if (scan) {
    ctx.fillStyle = scan;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(0, 0, s.w, s.h);
  }
  const noise = ctx.createPattern(noiseTile(), 'repeat');
  if (noise) {
    const ox = s.reducedMotion ? 0 : Math.floor(Math.random() * 160);
    const oy = s.reducedMotion ? 0 : Math.floor(Math.random() * 160);
    ctx.translate(-ox, -oy);
    ctx.fillStyle = noise;
    ctx.globalAlpha = 0.05;
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillRect(0, 0, s.w + 160, s.h + 160);
  }
  ctx.restore();

  // Vignette.
  const v = ctx.createRadialGradient(s.w / 2, s.h / 2, Math.min(s.w, s.h) * 0.35, s.w / 2, s.h / 2, Math.max(s.w, s.h) * 0.75);
  v.addColorStop(0, 'rgba(0, 0, 0, 0)');
  v.addColorStop(1, 'rgba(0, 0, 0, 0.75)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, s.w, s.h);
}

// ---------- Ghost geometry ----------

interface Body {
  readonly path: Path2D;
  readonly hem: readonly Point[];
  readonly outline: readonly Point[];
}

const bodyCache = new Map<string, Body>();

/** Ghost body for width w centred on (0, 0). Rot changes the hem, and holes punch through via even-odd fill. */
export function ghostBody(w: number, rot: RotLevel, seed: number): Body {
  const key = `${Math.round(w)}|${rot}|${seed}`;
  const cached = bodyCache.get(key);
  if (cached) return cached;
  const rand = mulberry32(seed);
  const r = w / 2;
  const top = -w / 2;
  const sag = rot === 'stale' ? 0.04 : rot === 'rotting' ? 0.07 : rot === 'dead' ? 0.1 : 0;
  const hemY = top + w * (1 + sag);
  const outline: Point[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI + (i / 16) * Math.PI;
    outline.push({ x: Math.cos(a) * r, y: top + r + Math.sin(a) * r });
  }
  // Sides narrow slightly as rot sets in.
  const pinch = rot === 'fresh' ? 0 : rot === 'stale' ? 0.02 : rot === 'rotting' ? 0.05 : 0.08;
  outline.push({ x: r * (1 - pinch), y: hemY - w * 0.12 });

  const hem: Point[] = [];
  const waves = rot === 'fresh' ? 3 : rot === 'stale' ? 4 : rot === 'rotting' ? 6 : 8;
  for (let i = waves; i >= 0; i--) {
    const x = -r * (1 - pinch) + (i / waves) * w * (1 - pinch);
    if (i < waves) {
      const xm = x + (w * (1 - pinch)) / waves / 2;
      if (rot === 'fresh') hem.push({ x: xm, y: hemY + w * 0.06 });
      else if (rot === 'stale') hem.push({ x: xm, y: hemY + w * (0.08 + rand() * 0.05) });
      else if (rot === 'rotting') hem.push({ x: xm + (rand() - 0.5) * w * 0.04, y: hemY + w * (0.1 + rand() * 0.12) });
      else hem.push({ x: xm + (rand() - 0.5) * w * 0.08, y: hemY + w * (0.14 + rand() * 0.3) });
    }
    hem.push({ x, y: hemY - w * (rot === 'fresh' ? 0.08 : 0.06 + rand() * 0.08) });
  }

  const path = new Path2D();
  const first = outline[0] as Point;
  path.moveTo(first.x, first.y);
  for (const p of outline.slice(1)) path.lineTo(p.x, p.y);
  if (rot === 'fresh' || rot === 'stale') {
    // Smooth scallops: quadratic curves through the hem troughs.
    for (let i = 1; i < hem.length; i += 2) {
      const c = hem[i] as Point;
      const e = hem[i + 1] ?? (hem[i] as Point);
      path.quadraticCurveTo(c.x, c.y + w * 0.06, e.x, e.y);
    }
  } else {
    for (const p of hem) path.lineTo(p.x, p.y);
  }
  path.closePath();

  // Holes.
  const holes = rot === 'rotting' ? 2 : rot === 'dead' ? 4 : 0;
  const spots = [
    { x: -0.27, y: 0.26 },
    { x: 0.3, y: 0.34 },
    { x: 0.08, y: 0.42 },
    { x: -0.12, y: -0.36 },
  ];
  for (let i = 0; i < holes; i++) {
    const sp = spots[i] as Point;
    const hr = w * (0.035 + rand() * 0.035);
    path.moveTo(sp.x * w + hr, sp.y * w);
    path.ellipse(sp.x * w, sp.y * w, hr, hr * (0.7 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
  }

  const body = { path, hem, outline: [...outline, ...hem] };
  if (bodyCache.size > 400) bodyCache.clear();
  bodyCache.set(key, body);
  return body;
}

/** Deterministic flicker for dead ghosts: mostly steady, with brief dropouts. */
function flicker(nowMs: number, seed: number): number {
  const t = nowMs / 1000 + (seed % 1000) / 97;
  const n = Math.sin(t * 13.1) * Math.sin(t * 7.3 + 1.1) * Math.sin(t * 3.7 + 2.3);
  return n > 0.55 ? 0.25 : n > 0.4 ? 0.6 : 1;
}

// ---------- Ghost drawing ----------

function drawGhost(ctx: CanvasRenderingContext2D, g: GhostView, s: SceneView, override?: { alpha: number; scale: number; spin: number }): void {
  const w = g.w * 0.86;
  const body = ghostBody(w, g.rot, g.seed);
  const pal = PALETTE[g.rot];
  const appear = Math.max(0, Math.min(1, g.appear));
  let alpha = (override?.alpha ?? 1) * appear;
  if (g.rot === 'dead' && !s.reducedMotion && !g.held) alpha *= flicker(s.nowMs, g.seed);
  const scale = (override?.scale ?? 1) * (0.6 + 0.4 * appear);
  const rise = (1 - appear) * w * 0.6;

  ctx.save();
  ctx.translate(g.cx, g.cy + rise);
  if (override?.spin) ctx.rotate(override.spin);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;

  // Glow and body.
  ctx.shadowColor = g.held || g.selected ? 'rgba(255, 224, 102, 0.9)' : pal.glow;
  ctx.shadowBlur = g.held || g.selected ? 30 : pal.glowBlur;
  const grad = ctx.createLinearGradient(0, -w / 2, 0, w * 0.75);
  grad.addColorStop(0, pal.top);
  grad.addColorStop(1, pal.bottom);
  ctx.fillStyle = grad;
  ctx.fill(body.path, 'evenodd');
  ctx.shadowBlur = 0;

  if (g.rot !== 'fresh') drawDrips(ctx, g, body, w, s);
  if (g.rot === 'rotting' || g.rot === 'dead') drawStitches(ctx, w, g.seed);
  drawFace(ctx, g, w, s);
  drawBadge(ctx, g, w);
  if (g.rot === 'dead') drawCrawlies(ctx, g, body, w, s);

  if (g.selected || g.hovered || g.held) {
    ctx.lineWidth = Math.max(2, w * 0.025);
    ctx.strokeStyle = g.held || g.selected ? '#ffe066' : '#7dffb2';
    if (g.hovered && !g.selected && !g.held) ctx.setLineDash([w * 0.06, w * 0.04]);
    ctx.stroke(body.path);
    ctx.setLineDash([]);
  }
  ctx.restore();

  if (!override) drawLabel(ctx, g, g.cx, g.cy + rise + w * 0.62 * scale, g.w, alpha);
}

function drawDrips(ctx: CanvasRenderingContext2D, g: GhostView, body: Body, w: number, s: SceneView): void {
  const rand = mulberry32(g.seed ^ 0x9e3779b9);
  const count = g.rot === 'stale' ? 2 : g.rot === 'rotting' ? 3 : 2;
  ctx.fillStyle = PALETTE[g.rot].bottom;
  const t = s.reducedMotion ? 0.5 : (s.nowMs / 2400 + rand()) % 1;
  for (let i = 0; i < count; i++) {
    const p = body.hem[1 + Math.floor(rand() * (body.hem.length - 2))] as Point;
    const len = w * (0.06 + rand() * 0.1) * (g.rot === 'stale' ? 0.7 : 1);
    const phase = (t + i * 0.37) % 1;
    const dy = s.reducedMotion ? 0 : phase * len * 0.6;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + len * 0.5 + dy, w * 0.018, len * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawStitches(ctx: CanvasRenderingContext2D, w: number, seed: number): void {
  const rand = mulberry32(seed ^ 0x51ed);
  ctx.strokeStyle = 'rgba(30, 40, 30, 0.75)';
  ctx.lineWidth = Math.max(1, w * 0.012);
  const x0 = (rand() - 0.5) * w * 0.4;
  const y0 = -w * 0.3 + rand() * w * 0.1;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0 + w * 0.18, y0 + w * 0.12);
  for (let i = 0; i < 4; i++) {
    const tx = x0 + (w * 0.18 * (i + 0.5)) / 4;
    const ty = y0 + (w * 0.12 * (i + 0.5)) / 4;
    ctx.moveTo(tx - w * 0.02, ty + w * 0.025);
    ctx.lineTo(tx + w * 0.02, ty - w * 0.025);
  }
  ctx.stroke();
}

function drawFace(ctx: CanvasRenderingContext2D, g: GhostView, w: number, s: SceneView): void {
  const eyeY = -w * 0.1;
  const ex = w * 0.15;
  // Pupils look toward the reticle (or straight ahead).
  let lookX = 0;
  let lookY = 0;
  if (s.reticle) {
    const dx = s.reticle.x - g.cx;
    const dy = s.reticle.y - (g.cy + eyeY);
    const d = Math.hypot(dx, dy) || 1;
    lookX = (dx / d) * w * 0.025;
    lookY = (dy / d) * w * 0.025;
  }
  ctx.fillStyle = INK;
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';

  if (g.rot === 'dead') {
    ctx.lineWidth = Math.max(2, w * 0.035);
    for (const x of [-ex, ex]) {
      const r = w * 0.05;
      ctx.beginPath();
      ctx.moveTo(x - r, eyeY - r);
      ctx.lineTo(x + r, eyeY + r);
      ctx.moveTo(x + r, eyeY - r);
      ctx.lineTo(x - r, eyeY + r);
      ctx.stroke();
    }
    // Stitched mouth.
    ctx.lineWidth = Math.max(1.5, w * 0.018);
    ctx.beginPath();
    ctx.moveTo(-w * 0.1, w * 0.06);
    ctx.lineTo(w * 0.1, w * 0.06);
    for (let i = -2; i <= 2; i++) {
      ctx.moveTo(i * w * 0.04, w * 0.035);
      ctx.lineTo(i * w * 0.04, w * 0.085);
    }
    ctx.stroke();
    return;
  }

  const sizes = g.rot === 'rotting' ? [1.25, 0.85] : [1, 1];
  [-ex, ex].forEach((x, i) => {
    const k = sizes[i] as number;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(x + lookX, eyeY + lookY, w * 0.055 * k, w * 0.08 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    if (g.rot === 'fresh') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + lookX - w * 0.015, eyeY + lookY - w * 0.03, w * 0.016, 0, Math.PI * 2);
      ctx.fill();
    }
    if (g.rot === 'stale') {
      // Droopy lids.
      ctx.fillStyle = PALETTE.stale.top;
      ctx.fillRect(x - w * 0.07, eyeY - w * 0.1, w * 0.14, w * 0.085);
    }
  });

  ctx.lineWidth = Math.max(1.5, w * 0.022);
  ctx.beginPath();
  if (g.rot === 'fresh') {
    ctx.ellipse(0, w * 0.06, w * 0.035, w * 0.045, 0, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
  } else if (g.rot === 'stale') {
    ctx.moveTo(-w * 0.07, w * 0.07);
    ctx.lineTo(w * 0.07, w * 0.07);
    ctx.stroke();
  } else {
    ctx.moveTo(-w * 0.09, w * 0.08);
    ctx.lineTo(-w * 0.03, w * 0.05);
    ctx.lineTo(w * 0.02, w * 0.09);
    ctx.lineTo(w * 0.09, w * 0.06);
    ctx.stroke();
  }
}

function drawCrawlies(ctx: CanvasRenderingContext2D, g: GhostView, body: Body, w: number, s: SceneView): void {
  const pts = body.outline;
  const n = pts.length;
  const rand = mulberry32(g.seed ^ 0xbadc0de);
  ctx.strokeStyle = '#141a14';
  ctx.fillStyle = '#141a14';
  ctx.lineWidth = Math.max(1, w * 0.008);
  for (let k = 0; k < 3; k++) {
    const speed = 0.02 + rand() * 0.03;
    const u = ((s.reducedMotion ? 0 : s.nowMs / 1000) * speed + rand()) % 1;
    const f = u * n;
    const a = pts[Math.floor(f) % n] as Point;
    const b = pts[(Math.floor(f) + 1) % n] as Point;
    const t = f - Math.floor(f);
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const size = w * 0.028;
    const wig = s.reducedMotion ? 0 : Math.sin(s.nowMs / 60 + k) * 0.4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.ellipse(0, 0, size, size * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    for (let leg = -1; leg <= 1; leg++) {
      const lx = leg * size * 0.6;
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx + size * (0.3 + wig * leg), -size * 1.3);
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx + size * (0.3 - wig * leg), size * 1.3);
    }
    ctx.stroke();
    ctx.restore();
  }
}

/** Favicon (when it can be shown without the network) or a generated sigil, on the ghost's belly. */
function drawBadge(ctx: CanvasRenderingContext2D, g: GhostView, w: number): void {
  const size = Math.max(12, Math.min(28, w * 0.18));
  const y = w * 0.3;
  ctx.fillStyle = 'rgba(10, 21, 16, 0.85)';
  ctx.beginPath();
  ctx.arc(0, y, size * 0.62, 0, Math.PI * 2);
  ctx.fill();
  if (g.favicon && g.favicon.complete && g.favicon.naturalWidth > 0) {
    ctx.drawImage(g.favicon, -size / 2, y - size / 2, size, size);
    return;
  }
  // Rune ring around the host's initial.
  ctx.strokeStyle = 'rgba(125, 255, 178, 0.8)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (g.seed % 7);
    ctx.moveTo(Math.cos(a) * size * 0.5, y + Math.sin(a) * size * 0.5);
    ctx.lineTo(Math.cos(a) * size * 0.6, y + Math.sin(a) * size * 0.6);
  }
  ctx.stroke();
  ctx.fillStyle = '#effff4';
  ctx.font = `700 ${Math.round(size * 0.6)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(g.sigil, 0, y + 1);
}

function drawLabel(ctx: CanvasRenderingContext2D, g: GhostView, cx: number, top: number, boxW: number, alpha: number): void {
  const fs = Math.max(11, Math.min(15, boxW * 0.11));
  const maxW = Math.max(boxW * 1.3, 70);
  ctx.save();
  ctx.globalAlpha = Math.max(alpha, 0.85);
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  const tw = Math.min(maxW, ctx.measureText(g.label).width);
  ctx.font = `600 ${fs * 0.85}px system-ui, sans-serif`;
  const gw = Math.min(maxW, ctx.measureText(g.tag).width);
  const plateW = Math.max(tw, gw) + 14;
  const plateH = fs * 2.3 + 6;
  ctx.fillStyle = 'rgba(4, 10, 7, 0.9)';
  ctx.beginPath();
  ctx.roundRect(cx - plateW / 2, top, plateW, plateH, 6);
  ctx.fill();
  if (g.selected || g.held) {
    ctx.strokeStyle = '#ffe066';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#effff4';
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  ctx.fillText(g.label, cx, top + 3, maxW);
  ctx.fillStyle = g.rot === 'dead' ? '#ffd0d0' : g.rot === 'rotting' ? '#f2e6a6' : '#b7e6c8';
  ctx.font = `600 ${fs * 0.85}px system-ui, sans-serif`;
  ctx.fillText(g.tag, cx, top + 5 + fs * 1.15, maxW);
  ctx.restore();
}

// ---------- Departures ----------

const easeIn = (t: number) => t * t;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function drawDeparture(ctx: CanvasRenderingContext2D, d: Departure, s: SceneView): void {
  const t = Math.max(0, Math.min(1, d.t));
  if (d.kind === 'banish') {
    const k = easeIn(t);
    const trail = s.reducedMotion ? 0 : 4;
    for (let i = trail; i >= 0; i--) {
      const kt = Math.max(0, k - i * 0.05);
      const x = d.from.x + (d.to.x - d.from.x) * kt;
      const y = d.from.y + (d.to.y - d.from.y) * kt;
      drawGhost(ctx, { ...d.ghost, cx: x, cy: y, held: false, selected: false, hovered: false }, s, {
        alpha: (1 - t) * (i === 0 ? 1 : 0.25 / i),
        scale: 1 - 0.3 * t,
        spin: t * 2.5,
      });
    }
  } else {
    const k = easeInOut(t);
    const x = d.from.x + (d.to.x - d.from.x) * k;
    const y = d.from.y + (d.to.y - d.from.y) * k - Math.sin(k * Math.PI) * 60;
    drawGhost(ctx, { ...d.ghost, cx: x, cy: y, held: false, selected: false, hovered: false }, s, {
      alpha: 1 - 0.6 * t,
      scale: 1 - 0.85 * k,
      spin: k * Math.PI * 3,
    });
  }
}

// ---------- Jar ----------

function drawJar(ctx: CanvasRenderingContext2D, s: SceneView): void {
  const { x, y, w, h } = s.jar;
  const lidH = h * 0.1;
  const bodyY = y + lidH + h * 0.04;
  const bodyH = h - lidH - h * 0.04;
  ctx.save();

  ctx.shadowColor = s.jarHot ? 'rgba(255, 224, 102, 0.9)' : 'rgba(125, 255, 178, 0.45)';
  ctx.shadowBlur = s.jarHot ? 36 : 16;
  ctx.fillStyle = 'rgba(180, 255, 220, 0.08)';
  ctx.strokeStyle = s.jarHot ? '#ffe066' : 'rgba(190, 255, 220, 0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(x, bodyY, w, bodyH, [w * 0.12, w * 0.12, w * 0.2, w * 0.2]);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Ectoplasm level shows how many souls are jarred.
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, bodyY + 3, w - 6, bodyH - 6, [w * 0.1, w * 0.1, w * 0.18, w * 0.18]);
  ctx.clip();
  const level = Math.min(0.85, 0.12 + s.jarCount * 0.08);
  const surface = bodyY + bodyH * (1 - level);
  const t = s.reducedMotion ? 0 : s.nowMs / 600;
  const liquid = ctx.createLinearGradient(0, surface, 0, bodyY + bodyH);
  liquid.addColorStop(0, 'rgba(90, 255, 160, 0.75)');
  liquid.addColorStop(1, 'rgba(20, 140, 80, 0.9)');
  ctx.fillStyle = liquid;
  ctx.beginPath();
  ctx.moveTo(x, bodyY + bodyH);
  for (let i = 0; i <= 12; i++) {
    const px = x + (i / 12) * w;
    ctx.lineTo(px, surface + Math.sin(t + i * 0.9) * 3);
  }
  ctx.lineTo(x + w, bodyY + bodyH);
  ctx.closePath();
  ctx.fill();
  // Trapped wisps.
  const rand = mulberry32(7);
  for (let i = 0; i < Math.min(s.jarCount, 12); i++) {
    const wx = x + w * (0.2 + rand() * 0.6) + (s.reducedMotion ? 0 : Math.sin(t * 0.7 + i) * 4);
    const wy = surface + (bodyY + bodyH - surface) * (0.2 + rand() * 0.6);
    ctx.fillStyle = 'rgba(240, 255, 245, 0.7)';
    ctx.beginPath();
    ctx.arc(wx, wy, 4 + rand() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Glass shine.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.16, bodyY + bodyH * 0.18);
  ctx.lineTo(x + w * 0.16, bodyY + bodyH * 0.55);
  ctx.stroke();

  // Lid.
  ctx.fillStyle = '#5b3a1e';
  ctx.strokeStyle = '#2b1a0c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x + w * 0.08, y + (s.jarHot ? -6 : 0), w * 0.84, lidH, 5);
  ctx.fill();
  ctx.stroke();

  // Label plate (AA contrast: light ink on dark plate).
  ctx.fillStyle = 'rgba(4, 10, 7, 0.9)';
  const lw = w * 0.8;
  ctx.beginPath();
  ctx.roundRect(x + (w - lw) / 2, bodyY + bodyH * 0.22, lw, 40, 6);
  ctx.fill();
  ctx.fillStyle = '#effff4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText('Spirit jar', x + w / 2, bodyY + bodyH * 0.22 + 13);
  ctx.fillStyle = '#b7e6c8';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText(`${s.jarCount} kept`, x + w / 2, bodyY + bodyH * 0.22 + 29);

  if (s.jarHot) {
    ctx.fillStyle = 'rgba(4, 10, 7, 0.9)';
    ctx.beginPath();
    ctx.roundRect(x + w / 2 - 70, y - 40, 140, 28, 8);
    ctx.fill();
    ctx.fillStyle = '#ffe066';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText('Release to jar', x + w / 2, y - 26);
  }
  ctx.restore();
}

// ---------- Aim, beam, tether ----------

function drawAim(ctx: CanvasRenderingContext2D, s: SceneView): void {
  if (!s.reticle || s.paused) return;
  const { x, y } = s.reticle;
  ctx.save();
  if (s.beamFrom && !s.holding) drawBeam(ctx, s.beamFrom, s.reticle, s);
  if (s.holding) {
    ctx.restore();
    return;
  }
  const color = s.locked ? '#ffe066' : '#7dffb2';
  const r = s.locked ? 14 : 20;
  const spin = s.reducedMotion ? 0 : s.nowMs / 900;
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = spin + (i * Math.PI) / 2;
    ctx.moveTo(x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4));
    ctx.lineTo(x + Math.cos(a) * (r + 12), y + Math.sin(a) * (r + 12));
  }
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (!s.reducedMotion && Math.random() < 0.35) {
    particles.push({ x, y, vx: (Math.random() - 0.5) * 0.08, vy: -0.03 - Math.random() * 0.05, life: 0, max: 500, size: 1.5, color: s.locked ? '255, 224, 102' : '125, 255, 178' });
  }
}

function wavyLine(ctx: CanvasRenderingContext2D, a: Point, b: Point, amp: number, phase: number): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const steps = Math.max(4, Math.round(len / 10));
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const off = Math.sin(t * Math.PI) * Math.sin(t * 14 + phase) * amp;
    ctx.lineTo(a.x + dx * t + nx * off, a.y + dy * t + ny * off);
  }
  ctx.stroke();
}

function drawBeam(ctx: CanvasRenderingContext2D, from: Point, to: Point, s: SceneView): void {
  const phase = s.reducedMotion ? 0 : s.nowMs / 70;
  const amp = s.reducedMotion ? 0 : 4;
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighter';
  const color = s.locked ? '255, 224, 102' : '125, 255, 178';
  ctx.strokeStyle = `rgba(${color}, 0.15)`;
  ctx.lineWidth = 16;
  wavyLine(ctx, from, to, amp, phase);
  ctx.strokeStyle = `rgba(${color}, 0.55)`;
  ctx.lineWidth = 6;
  wavyLine(ctx, from, to, amp, phase);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 2;
  wavyLine(ctx, from, to, amp * 0.5, phase + 1);
  // Fingertip flare.
  const g = ctx.createRadialGradient(from.x, from.y, 0, from.x, from.y, 18);
  g.addColorStop(0, `rgba(${color}, 0.9)`);
  g.addColorStop(1, `rgba(${color}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(from.x - 18, from.y - 18, 36, 36);
  ctx.globalCompositeOperation = 'source-over';
}

function drawTether(ctx: CanvasRenderingContext2D, s: SceneView): void {
  const held = s.ghosts.find((g) => g.held);
  if (!held || !s.reticle) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 224, 102, 0.5)';
  ctx.lineWidth = 3;
  ctx.setLineDash([6, 6]);
  ctx.lineDashOffset = s.reducedMotion ? 0 : -s.nowMs / 30;
  ctx.beginPath();
  ctx.arc(s.reticle.x, s.reticle.y, held.w * 0.55, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawPausedVeil(ctx: CanvasRenderingContext2D, s: SceneView): void {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(0, 0, s.w, s.h);
}
