// DOM HUD: gesture readout, score, buttons, camera help, summary, toasts and
// screen-reader announcements. All user-facing copy outside console.html is here.

import type { Pose } from '../core/gestures';
import { describeAge } from '../core/rot';
import type { Score, Summary } from '../core/score';
import type { CameraErrorKind } from './camera';

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing #${id}`);
  return e as T;
}

export const POSE_NAMES: Record<Pose, string> = {
  none: 'No spell',
  point: 'Point',
  pinch: 'Pinch',
  fist: 'Fist',
  palm: 'Open palm',
};

export interface HudHandlers {
  onBanish(): void;
  onJar(): void;
  onUndo(): void;
  onPause(): void;
  onSound(): void;
  onEnd(): void;
  /** Explicit "Try camera" / "Retry" (help panel or footer). */
  onRetryCamera(): void;
  /** Explicit "Use the mouse": remember it for this console session. */
  onUseMouse(): void;
  /** Explicit "Continue" in the summary. Escape or Close never calls this. */
  onContinue(): void;
}

export class Hud {
  private readonly gesture = el('gesture');
  private readonly status = el('status');
  private readonly banished = el('score-banished');
  private readonly jarred = el('score-jarred');
  private readonly ecto = el('score-ecto');
  private readonly selection = el('selection');
  private readonly btnBanish = el<HTMLButtonElement>('btn-banish');
  private readonly btnJar = el<HTMLButtonElement>('btn-jar');
  private readonly btnUndo = el<HTMLButtonElement>('btn-undo');
  private readonly btnPause = el<HTMLButtonElement>('btn-pause');
  private readonly btnSound = el<HTMLButtonElement>('btn-sound');
  private readonly cameraHelp = el('camera-help');
  private readonly cameraReason = el('camera-help-reason');
  private readonly summary = el<HTMLDialogElement>('summary');
  private readonly toastEl = el('toast');
  private readonly announcer = el('announce');
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private last = new Map<HTMLElement, string>();

  constructor(h: HudHandlers) {
    this.btnBanish.addEventListener('click', h.onBanish);
    this.btnJar.addEventListener('click', h.onJar);
    this.btnUndo.addEventListener('click', h.onUndo);
    this.btnPause.addEventListener('click', h.onPause);
    this.btnSound.addEventListener('click', h.onSound);
    el('btn-end').addEventListener('click', h.onEnd);
    el('btn-empty-end').addEventListener('click', h.onEnd);
    el('btn-empty-undo').addEventListener('click', h.onUndo);
    el('btn-retry').addEventListener('click', h.onRetryCamera);
    el('btn-camera').addEventListener('click', h.onRetryCamera);
    el('btn-dismiss').addEventListener('click', () => {
      this.hideCameraHelp();
      h.onUseMouse();
    });
    // Only an explicit Continue resumes. Escape ("cancel") and Close just dismiss.
    this.summary.addEventListener('close', () => {
      if (this.summary.returnValue === 'continue') h.onContinue();
    });
  }

  /** Sets text only when it changed, so screen readers aren't spammed every frame. */
  private set(e: HTMLElement, text: string): void {
    if (this.last.get(e) === text) return;
    this.last.set(e, text);
    e.textContent = text;
  }

  setGesture(text: string): void {
    this.set(this.gesture, text);
  }

  setStatus(text: string): void {
    this.set(this.status, text);
  }

  setScore(s: Score): void {
    this.set(this.banished, String(s.banished));
    this.set(this.jarred, String(s.jarred));
    this.set(this.ecto, String(s.ectoplasm));
    this.btnUndo.disabled = s.history.length === 0;
    el('btn-empty-undo').hidden = s.history.length === 0;
    el('empty-undo-hint').hidden = s.history.length === 0;
  }

  /** Eligible ghosts (closable tabs) right now, or null while unknown. */
  setTabsLeft(n: number | null): void {
    this.set(el('tabs-left'), n === null ? '–' : String(n));
    this.set(el('tabs-left-label'), n === 1 ? 'tab to clear' : 'tabs to clear');
  }

  setEmpty(empty: boolean): void {
    const e = el('empty-state');
    if (e.hidden === !empty) return;
    e.hidden = !empty;
  }

  /** Shows the footer "Try camera" button while the camera is off. */
  setCameraOffer(show: boolean): void {
    el('btn-camera').hidden = !show;
  }

  /** After End: the footer End button reopens the summary. */
  setEnded(ended: boolean): void {
    const b = el<HTMLButtonElement>('btn-end');
    this.set(b, ended ? 'Summary' : 'End');
    b.title = ended ? 'Show the summary again' : 'Stop the camera and show the summary';
  }

  setSelection(title: string | null): void {
    this.set(this.selection, title ? `Selected: ${title}` : 'No ghost selected');
    this.btnBanish.disabled = !title;
    this.btnJar.disabled = !title;
  }

  setPaused(paused: boolean): void {
    this.btnPause.setAttribute('aria-pressed', String(paused));
    this.set(this.btnPause, paused ? 'Resume' : 'Pause');
  }

  setSound(on: boolean): void {
    this.btnSound.setAttribute('aria-pressed', String(on));
    this.set(this.btnSound, on ? 'Sound on' : 'Sound off');
  }

  showCameraHelp(kind: CameraErrorKind | 'tracker', detail?: string): void {
    const reasons: Record<CameraErrorKind | 'tracker', string> = {
      denied: 'Chrome blocked the camera for Spellcaster.',
      missing: 'No camera was found. Plug one in and press Try camera, or carry on without one.',
      busy: 'Another app is using the camera. Close it, then try again.',
      other: `The camera could not start${detail ? ` (${detail})` : ''}.`,
      tracker: `The hand tracker could not load${detail ? ` (${detail})` : ''}.`,
    };
    const titles: Record<CameraErrorKind | 'tracker', string> = {
      denied: 'Camera blocked',
      missing: 'No camera found',
      busy: 'Camera busy',
      other: 'Camera unavailable',
      tracker: 'Hand tracker unavailable',
    };
    el('camera-help-title').textContent = titles[kind];
    this.cameraReason.textContent = reasons[kind];
    // Permission steps only make sense when permission was actually refused.
    el('camera-help-denied').hidden = kind !== 'denied';
    this.cameraHelp.hidden = false;
  }

  hideCameraHelp(): void {
    this.cameraHelp.hidden = true;
  }

  get cameraHelpVisible(): boolean {
    return !this.cameraHelp.hidden;
  }

  showSummary(s: Summary): void {
    el('sum-cleared').textContent = String(s.tabsCleared);
    el('sum-cleared-label').textContent = s.tabsCleared === 1 ? 'tab cleared' : 'tabs cleared';
    el('sum-oldest').textContent = s.oldest ? `${s.oldest.title} (${describeAge(s.oldest.ageMs)})` : 'None';
    el('sum-ecto').textContent = String(s.ectoplasm);
    this.summary.returnValue = '';
    if (!this.summary.open) this.summary.showModal();
  }

  toast(text: string, ms = 3500): void {
    this.toastEl.textContent = text;
    this.toastEl.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.hidden = true;
    }, ms);
  }

  announce(text: string): void {
    this.announcer.textContent = '';
    // A fresh text node makes screen readers repeat identical messages.
    requestAnimationFrame(() => {
      this.announcer.textContent = text;
    });
  }
}
