// Tuning overlay: live hand features plus sliders for every gesture threshold.
// Open it with console.html?debug=1 or the "Tuning panel" button in the
// Spellbook. Overrides are kept in localStorage (no new permissions) and are
// always run through the pure sanitizeThresholds before use.
// All DOM is built with textContent; nothing is parsed as HTML.

import {
  DEFAULT_THRESHOLDS,
  flatten,
  fromFlat,
  sameThresholds,
  sanitizeThresholds,
  THRESHOLD_RANGES,
  thresholdsSnippet,
  type GestureThresholds,
  type ThresholdKey,
} from '../core/config';
import type { Point } from '../core/geometry';
import { palmCenter, type HandFeatures, type Pose } from '../core/gestures';
import { FLICK_WINDOW_MS, flickMetrics, isFlick, SAMPLE_GAP_MS, type FlickMetrics, type Sample } from '../core/interaction';

const STORAGE_KEY = 'spellcaster.thresholds.v1';

export function loadThresholds(): GestureThresholds {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeThresholds(JSON.parse(raw)) : DEFAULT_THRESHOLDS;
  } catch {
    return DEFAULT_THRESHOLDS;
  }
}

function saveThresholds(t: GestureThresholds): void {
  try {
    if (sameThresholds(t, DEFAULT_THRESHOLDS)) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(t));
  } catch {
    // Storage full or disabled: the values still apply for this session.
  }
}

/** Palm-centre speed in palm sizes per second, measured the same way as a flick. */
export class SpeedMeter {
  private samples: Sample[] = [];

  /** Same measurement the flick test uses (core flickMetrics), over the last 150 ms. */
  push(nowMs: number, lm: readonly Point[] | null, palm: number): FlickMetrics | null {
    if (!lm || !(palm > 0)) {
      this.samples = [];
      return null;
    }
    const c = palmCenter(lm);
    const last = this.samples[this.samples.length - 1];
    if (last && nowMs - last.t > SAMPLE_GAP_MS) this.samples = [];
    this.samples.push({ t: nowMs, x: c.x, y: c.y, palm });
    this.samples = this.samples.filter((s) => nowMs - s.t <= FLICK_WINDOW_MS);
    return flickMetrics(this.samples, nowMs);
  }
}

export interface TuningReadout {
  /** Null when no hand was detected in the last frame. */
  readonly confidence: number | null;
  readonly features: HandFeatures | null;
  readonly pose: Pose;
  readonly pinched: boolean;
  readonly motion: FlickMetrics | null;
  readonly paused: boolean;
}

const SLIDERS: ReadonlyArray<{ key: ThresholdKey; label: string }> = [
  { key: 'extendedRatio', label: 'Finger extended above (tip/pip)' },
  { key: 'curledRatio', label: 'Finger curled below (tip/pip)' },
  { key: 'pinchEngageBelow', label: 'Pinch engages below' },
  { key: 'pinchReleaseAbove', label: 'Pinch releases above' },
  { key: 'pinchMinIndexReach', label: 'New pinch needs index reach of at least' },
  { key: 'palmMinPinchRatio', label: 'Open palm needs thumb gap above' },
  { key: 'thumbOutGap', label: 'Thumb raised (not a fist) above this gap; raise it if fists fail' },
  { key: 'flickSpeed', label: 'Flick faster than (palms/s)' },
  { key: 'flickMinTravel', label: 'Flick must travel at least (palms, in 150 ms)' },
  { key: 'minConfidence', label: 'Ignore handedness score below; also MediaPipe detector thresholds (floor 0.7)' },
];

const FINGER_NAMES = ['Index', 'Middle', 'Ring', 'Pinky'] as const;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const f2 = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : '–');

export class TuningPanel {
  private readonly root: HTMLElement;
  private readonly values = new Map<string, HTMLElement>();
  private readonly inputs = new Map<ThresholdKey, HTMLInputElement>();
  private readonly outputs = new Map<ThresholdKey, HTMLOutputElement>();
  private readonly custom: HTMLElement;
  private readonly status: HTMLElement;
  private readonly snippetBox: HTMLTextAreaElement;
  private lastPaint = 0;
  private cfg: GestureThresholds;

  constructor(
    private readonly toggle: HTMLButtonElement,
    initial: GestureThresholds,
    private readonly onChange: (t: GestureThresholds) => void,
  ) {
    this.cfg = initial;
    this.root = make('section', 'hud tuning');
    this.root.id = 'tuning';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Gesture tuning panel');

    const head = make('div', 'tuning-head');
    head.append(make('h2', undefined, 'Tuning'));
    const close = make('button', 'tuning-close', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => this.setOpen(false));
    head.append(close);
    this.root.append(head);

    this.custom = make('p', 'tuning-note');
    this.root.append(this.custom);

    const live = make('dl', 'tuning-live');
    const row = (key: string, label: string) => {
      const d = make('div');
      const v = make('dd', undefined, '–');
      d.append(make('dt', undefined, label), v);
      live.append(d);
      this.values.set(key, v);
    };
    row('pose', 'Pose');
    row('pinched', 'Pinched');
    row('pinchRatio', 'Pinch ratio');
    row('indexReach', 'Index reach');
    FINGER_NAMES.forEach((n, i) => row(`finger${i}`, `${n} tip/pip`));
    row('thumb', 'Thumb gap to fingers');
    row('confidence', 'Handedness score');
    row('speed', 'Hand speed');
    this.root.append(live);
    this.root.append(
      make(
        'p',
        'tuning-note',
        'Handedness score is MediaPipe’s Left/Right label probability, used as a frame-quality proxy. Detection and presence scores are not exposed; MediaPipe drops hands below its own thresholds before they reach Spellcaster.',
      ),
    );

    const sliders = make('fieldset', 'tuning-sliders');
    sliders.append(make('legend', undefined, 'Thresholds'));
    for (const { key, label } of SLIDERS) {
      const r = THRESHOLD_RANGES[key];
      const id = `tune-${key}`;
      const wrap = make('div', 'tuning-slider');
      const lab = make('label', undefined, label);
      lab.htmlFor = id;
      const input = make('input');
      input.type = 'range';
      input.id = id;
      input.min = String(r.min);
      input.max = String(r.max);
      input.step = String(r.step);
      const out = make('output');
      out.htmlFor.add(id);
      input.addEventListener('input', () => this.fromSliders());
      wrap.append(lab, input, out);
      sliders.append(wrap);
      this.inputs.set(key, input);
      this.outputs.set(key, out);
    }
    this.root.append(sliders);

    const buttons = make('div', 'buttons');
    const copy = make('button', undefined, 'Copy thresholds');
    copy.type = 'button';
    copy.id = 'btn-copy-thresholds';
    copy.addEventListener('click', () => void this.copy());
    const reset = make('button', undefined, 'Reset to defaults');
    reset.type = 'button';
    reset.id = 'btn-reset-thresholds';
    reset.addEventListener('click', () => this.apply(DEFAULT_THRESHOLDS));
    buttons.append(copy, reset);
    this.root.append(buttons);

    this.snippetBox = make('textarea', 'tuning-snippet');
    this.snippetBox.readOnly = true;
    this.snippetBox.rows = 11;
    this.snippetBox.wrap = 'off';
    this.snippetBox.hidden = true;
    this.snippetBox.setAttribute('aria-label', 'Threshold snippet');
    this.root.append(this.snippetBox);

    this.status = make('p', 'tuning-note');
    this.status.setAttribute('aria-live', 'polite');
    this.root.append(this.status);

    document.body.append(this.root);
    this.toggle.addEventListener('click', () => this.setOpen(!this.open));
    this.syncSliders();
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  /**
   * Keeps the panel clear of the bottom HUD, then returns the x the ghost
   * field must stay right of (0 when closed). Ghosts are laid out beside the
   * panel, never under it, so the panel can't hide or swallow clicks on them.
   */
  fit(bottomLimitPx: number): number {
    if (!this.open) return 0;
    const top = this.root.getBoundingClientRect().top;
    const maxH = `${Math.max(120, Math.floor(bottomLimitPx - top - 8))}px`;
    if (this.root.style.maxHeight !== maxH) this.root.style.maxHeight = maxH;
    return this.root.getBoundingClientRect().right + 8;
  }

  setOpen(open: boolean): void {
    this.root.hidden = !open;
    this.toggle.setAttribute('aria-pressed', String(open));
  }

  private apply(t: GestureThresholds): void {
    this.cfg = t;
    saveThresholds(t);
    this.syncSliders();
    this.onChange(t);
  }

  private fromSliders(): void {
    const flat: Partial<Record<ThresholdKey, number>> = {};
    for (const [k, input] of this.inputs) flat[k] = Number(input.value);
    this.apply(fromFlat(flat));
  }

  private syncSliders(): void {
    const f = flatten(this.cfg);
    for (const [k, input] of this.inputs) {
      input.value = String(f[k]);
      (this.outputs.get(k) as HTMLOutputElement).value = f2(f[k]);
    }
    this.custom.textContent = sameThresholds(this.cfg, DEFAULT_THRESHOLDS)
      ? 'Using the default thresholds.'
      : 'Custom thresholds are active in this browser (saved in localStorage).';
  }

  private async copy(): Promise<void> {
    const text = thresholdsSnippet(this.cfg);
    try {
      await navigator.clipboard.writeText(text);
      this.snippetBox.hidden = true;
      this.status.textContent = 'Copied as a TypeScript snippet.';
    } catch {
      this.snippetBox.value = text;
      this.snippetBox.hidden = false;
      this.snippetBox.focus();
      this.snippetBox.select();
      this.status.textContent = 'Clipboard unavailable. The snippet is selected: press Ctrl+C (Cmd+C on a Mac).';
    }
  }

  private set(key: string, text: string): void {
    const v = this.values.get(key);
    if (v && v.textContent !== text) v.textContent = text;
  }

  /** Repaints the live readout at most ten times a second. */
  update(r: TuningReadout, nowMs: number): void {
    if (!this.open || nowMs - this.lastPaint < 100) return;
    this.lastPaint = nowMs;
    const c = this.cfg;
    const f = r.features;
    if (r.confidence === null || !f) {
      this.set('pose', r.confidence === null ? 'no hand' : 'invalid landmarks');
      for (const k of ['pinched', 'pinchRatio', 'indexReach', 'finger0', 'finger1', 'finger2', 'finger3', 'thumb', 'speed']) this.set(k, '–');
      this.set('confidence', r.confidence === null ? '–' : f2(r.confidence));
      return;
    }
    const gated = r.confidence < c.minConfidence;
    this.set('pose', gated ? `${r.pose} (frame ignored)` : r.paused ? `${r.pose} (paused)` : r.pose);
    this.set('pinched', r.pinched ? 'yes' : 'no');
    const band = c.pinchBand;
    const where = f.pinchRatio < band.engageBelow ? 'engage zone' : f.pinchRatio > band.releaseAbove ? 'release zone' : 'in band (holds state)';
    this.set('pinchRatio', `${f2(f.pinchRatio)} · ${where}`);
    this.set('indexReach', `${f2(f.indexReach)}${f.indexReach < c.pinchMinIndexReach ? ' · blocks new pinch' : ''}`);
    f.ratios.forEach((ratio, i) => this.set(`finger${i}`, `${f2(ratio)} · ${f.fingers[i]}`));
    this.set('thumb', `${f2(f.thumbGap)} · ${f.thumbOut ? 'raised' : 'tucked'}`);
    this.set('confidence', `${f2(r.confidence)}${gated ? ' · below threshold, ignored' : ''}`);
    const m = r.motion;
    this.set('speed', m ? `${f2(m.speed)} palms/s · travel ${f2(m.travel)} · straight ${f2(m.straightness)}${isFlick(m, c) ? ' · flick' : ''}` : '–');
  }
}
