// What the HUD should say and show about the current interaction. Pure: it
// only reads the accepted core state (never raw detections or its own timers),
// so feedback can't disagree with what the state machine will actually do.

import { clamp } from './geometry';
import { PAUSE_HOLD_MS, RELEASE_CONFIRM_MS, UNDO_HOLD_MS, type InteractionState } from './interaction';

/** Hold feedback is shown only while the last confident frame is this recent. */
export const FRESH_FRAME_MS = 150;

export interface HoldProgress {
  /** What completing the hold does (or did, once done). */
  readonly kind: 'undo' | 'pause' | 'resume';
  /** 0..1 of the dwell, measured on confident frames only. */
  readonly fraction: number;
  /** The hold fired. It stays done (never refills) until the pose changes. */
  readonly done: boolean;
}

/**
 * Fist→Undo (0.6 s) and Palm→Pause/Resume (1 s) progress, from the core's own
 * poseHold. Null while the hand is unknown, stale, lost or low-confidence, and
 * for a fist while paused (undo doesn't fire while paused).
 */
export function holdProgress(s: InteractionState, nowMs: number): HoldProgress | null {
  if (s.trackingLost || s.lastSeenMs === null || s.needNeutral) return null;
  if (!(nowMs - s.lastSeenMs <= FRESH_FRAME_MS)) return null;
  const h = s.poseHold;
  if (!h) return null;
  if (h.pose === 'fist') {
    if (s.paused && !h.fired) return null;
    return { kind: 'undo', fraction: h.fired ? 1 : clamp((s.lastSeenMs - h.sinceMs) / UNDO_HOLD_MS, 0, 1), done: h.fired };
  }
  // Before firing: what will happen. After: what did happen (pause flipped).
  const kind = h.fired ? (s.paused ? 'pause' : 'resume') : s.paused ? 'resume' : 'pause';
  return { kind, fraction: h.fired ? 1 : clamp((s.lastSeenMs - h.sinceMs) / PAUSE_HOLD_MS, 0, 1), done: h.fired };
}

/** 0..1 of the pending pinch-release confirmation while holding, else null. */
export function releaseProgress(s: InteractionState): number | null {
  if (s.phase !== 'holding' || s.releaseSinceMs === null || s.lastSeenMs === null) return null;
  return clamp((s.lastSeenMs - s.releaseSinceMs) / RELEASE_CONFIRM_MS, 0, 1);
}

export interface FocusInput {
  /** Ghost held by the hand (phase === 'holding'), or null. */
  readonly heldId: string | null;
  readonly releasing: boolean;
  readonly overJar: boolean;
  /** Ghost being dragged with the mouse (after it actually moved), or null. */
  readonly dragId: string | null;
  readonly dragOverJar: boolean;
  readonly selectedId: string | null;
  /** Title of an actionable ghost, or null if it is gone / not actionable. */
  titleOf(id: string): string | null;
}

export type FocusKind = 'holding' | 'releasing' | 'dragging' | 'selected' | 'none';

export interface Focus {
  readonly kind: FocusKind;
  readonly text: string;
  /** Extra instruction for holding / dragging, else ''. */
  readonly hint: string;
  /**
   * The ghost the Banish and Jar buttons act on. Only a plain selection: while a
   * ghost is held or dragged the buttons are disabled, so they can't hit a
   * different, stale selection.
   */
  readonly actionTarget: string | null;
}

/** One place that decides the footer feedback. Hand hold > mouse drag > selection. */
export function focusFeedback(f: FocusInput): Focus {
  const held = f.heldId !== null ? f.titleOf(f.heldId) : null;
  if (f.heldId !== null && held !== null) {
    if (f.releasing) return { kind: 'releasing', text: `Letting go: ${held}`, hint: f.overJar ? 'Over the jar: it will be jarred' : 'Keep the pinch open to let go', actionTarget: null };
    return {
      kind: 'holding',
      text: `Holding: ${held}`,
      hint: f.overJar ? 'Let go to jar it (bookmark, then close)' : 'Flick and let go to banish it, let go over the jar to keep it, or let go slowly to cancel',
      actionTarget: null,
    };
  }
  const dragged = f.dragId !== null ? f.titleOf(f.dragId) : null;
  if (f.dragId !== null && dragged !== null) {
    return {
      kind: 'dragging',
      text: `Dragging: ${dragged}`,
      hint: f.dragOverJar ? 'Drop to jar it (bookmark, then close)' : 'Drop on the jar to jar it, or anywhere else to cancel',
      actionTarget: null,
    };
  }
  const sel = f.selectedId !== null ? f.titleOf(f.selectedId) : null;
  if (f.selectedId !== null && sel !== null) return { kind: 'selected', text: `Selected: ${sel}`, hint: '', actionTarget: f.selectedId };
  return { kind: 'none', text: 'No ghost selected', hint: '', actionTarget: null };
}
