// DOM HUD: gesture readout, score, buttons, camera help, summary, toasts and
// screen-reader announcements. All user-facing copy outside console.html is here.

import type { Focus, HoldProgress } from '../core/feedback';
import type { Pose } from '../core/gestures';
import type { PracticeView } from '../core/practice';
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
  onPracticeEnter(): void;
  onPracticeRestart(): void;
  onPracticeExit(): void;
  /** Toggle the ghost ageing showcase (inside practice). */
  onAgeing(): void;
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
    el('btn-practice').addEventListener('click', () => (this.practicing ? h.onPracticeExit() : h.onPracticeEnter()));
    el('btn-practice-restart').addEventListener('click', h.onPracticeRestart);
    el('btn-practice-exit').addEventListener('click', h.onPracticeExit);
    el('btn-ageing').addEventListener('click', h.onAgeing);
    el('btn-spellbook-ageing').addEventListener('click', () => {
      (document.getElementById('spellbook') as HTMLDetailsElement).open = false;
      h.onAgeing();
    });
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
    this.setUndoAvailable(s.history.length > 0);
    el('btn-empty-undo').hidden = s.history.length === 0;
    el('empty-undo-hint').hidden = s.history.length === 0;
  }

  /** Live: real history exists. Practice: the practice ghost is away. */
  setUndoAvailable(on: boolean): void {
    this.btnUndo.disabled = !on;
  }

  /** Eligible ghosts (closable tabs) right now, or null while unknown. */
  setTabsLeft(n: number | null): void {
    this.set(el('tabs-left'), n === null ? '–' : String(n));
    const practising = document.body.classList.contains('practicing');
    el('tabs-left-prefix').hidden = !practising;
    this.set(el('tabs-left-label'), practising ? '(safe)' : n === 1 ? 'tab to clear' : 'tabs to clear');
    el('tabs-left-pill').title = practising
      ? 'Your real closable tabs. Practice never closes, bookmarks or reopens them.'
      : 'Tabs in this window that Spellcaster may close. Pinned tabs, tabs playing sound and this console are not counted.';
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
    this.set(b, ended ? 'Summary' : 'End session');
    b.title = ended ? 'Show the summary again' : 'End session: stop the camera and show the summary';
  }

  /** Footer feedback from core/feedback.ts focusFeedback (the single decision point). */
  setFocus(f: Focus): void {
    this.set(this.selection, f.text);
    const hint = el('focus-hint');
    this.set(hint, f.hint);
    hint.hidden = f.hint === '';
    (document.querySelector('.helper:not(.focus-hint)') as HTMLElement).hidden = f.hint !== '';
    this.btnBanish.disabled = f.actionTarget === null;
    this.btnJar.disabled = f.actionTarget === null;
  }

  private practicing = false;

  /** Shows or hides the practice bar. `note` is the latest practice feedback. */
  setPractice(v: PracticeView | null, note = ''): void {
    this.practicing = v !== null;
    const bar = el('practice-bar');
    bar.hidden = v === null;
    const b = el<HTMLButtonElement>('btn-practice');
    b.setAttribute('aria-pressed', String(v !== null));
    this.set(b, v ? 'Exit practice' : 'Practice');
    document.body.classList.toggle('practicing', v !== null);
    if (!v) return;
    this.set(el('practice-step-num'), v.title === 'Complete' ? 'Done' : `Step ${v.number} of ${v.total}:`);
    this.set(el('practice-step-title'), v.title);
    this.set(el('practice-instruction'), v.instruction);
    this.set(el('practice-note'), note);
  }

  setAgeing(on: boolean): void {
    el('ageing').hidden = !on;
    el('practice-lesson').hidden = on;
    const b = el<HTMLButtonElement>('btn-ageing');
    b.setAttribute('aria-pressed', String(on));
    this.set(b, on ? 'Back to lesson' : 'Ghost ageing');
    el<HTMLButtonElement>('btn-practice-restart').hidden = on;
  }

  get practiceBarVisible(): boolean {
    return !el('practice-bar').hidden;
  }

  private lastMeterStep = -1;
  /**
   * Fist/palm hold meter. The fill tracks the fraction every frame; the
   * accessible value changes only in 10% steps and on completion, and the
   * meter is not a live region, so screen readers aren't flooded.
   */
  setHoldMeter(p: HoldProgress | null): void {
    const m = el('hold-meter');
    if (!p) {
      if (!m.hidden) m.hidden = true;
      this.lastMeterStep = -1;
      return;
    }
    m.hidden = false;
    m.style.setProperty('--fill', String(p.fraction));
    const label = p.kind === 'undo' ? (p.done ? 'Undone' : 'Hold fist to undo') : p.kind === 'pause' ? (p.done ? 'Paused' : 'Hold palm to pause') : p.done ? 'Resumed' : 'Hold palm to resume';
    this.set(el('hold-meter-label'), label);
    const stepped = p.done ? 100 : Math.floor(p.fraction * 10) * 10;
    if (stepped !== this.lastMeterStep) {
      this.lastMeterStep = stepped;
      m.setAttribute('aria-valuenow', String(stepped));
      m.setAttribute('aria-label', label);
    }
    m.classList.toggle('done', p.done);
  }

  setSelection(title: string | null): void {
    this.setFocus(title ? { kind: 'selected', text: `Selected: ${title}`, hint: '', actionTarget: title } : { kind: 'none', text: 'No ghost selected', hint: '', actionTarget: null });
  }

  setPaused(paused: boolean): void {
    this.btnPause.setAttribute('aria-pressed', String(paused));
    this.set(this.btnPause, paused ? 'Resume gestures' : 'Pause gestures');
    this.btnPause.title = paused
      ? 'Resume gesture actions (the camera has stayed on)'
      : 'Pause gesture actions. The camera stays on; End session stops it.';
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
