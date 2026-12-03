// DOM HUD: gesture readout, score, buttons, camera help, summary, toasts and
// screen-reader announcements. All user-facing copy outside console.html is here.

import type { Pose } from '../core/gestures';
import { formatAge } from '../core/rot';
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
  onRetryCamera(): void;
  onHuntAgain(): void;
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
    el('btn-retry').addEventListener('click', h.onRetryCamera);
    el('btn-dismiss').addEventListener('click', () => this.hideCameraHelp());
    this.summary.addEventListener('close', h.onHuntAgain);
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
      missing: 'No camera was found. Plug one in, then try again.',
      busy: 'Another app is using the camera. Close it, then try again.',
      other: `The camera could not start${detail ? ` (${detail})` : ''}.`,
      tracker: `The hand tracker could not load${detail ? ` (${detail})` : ''}.`,
    };
    this.cameraReason.textContent = reasons[kind];
    el('camera-help-steps').hidden = kind !== 'denied';
    this.cameraHelp.hidden = false;
  }

  hideCameraHelp(): void {
    this.cameraHelp.hidden = true;
  }

  showSummary(s: Summary): void {
    el('sum-cleared').textContent = String(s.tabsCleared);
    el('sum-oldest').textContent = s.oldest ? `${s.oldest.title} (${formatAge(s.oldest.ageMs)} old)` : 'None';
    el('sum-ecto').textContent = String(s.ectoplasm);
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
