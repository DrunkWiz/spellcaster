// Practice mode: Point → Pinch → Flick → Undo on ONE synthetic practice ghost.
// Pure and self-contained. It never sees real tabs, the real score or history;
// the shell routes every practice action here instead of to the background.

export const PRACTICE_GHOST_ID = 'practice:ghost';
export const PRACTICE_GHOST_TITLE = 'Practice ghost';
export const PRACTICE_GHOST_TAG = 'practice · not a real tab';

export type PracticeStep = 'point' | 'pinch' | 'flick' | 'undo' | 'done';
export type PracticeInput = 'gesture' | 'mouse';
export type LessonStep = Exclude<PracticeStep, 'done'>;
export const LESSON: readonly LessonStep[] = ['point', 'pinch', 'flick', 'undo'];

export interface PracticeState {
  readonly step: PracticeStep;
  /** Where the practice ghost is. */
  readonly ghost: 'field' | 'banished' | 'jarred';
  /** How each completed step was done (honest copy at the end). */
  readonly via: Readonly<Partial<Record<LessonStep, PracticeInput>>>;
  /** Practice-only action count (never added to the real score). */
  readonly actions: number;
}

export type PracticeEvent =
  | { readonly type: 'aim'; readonly input: 'gesture' }
  | { readonly type: 'grab'; readonly input: 'gesture' }
  | { readonly type: 'select'; readonly input: 'mouse' }
  | { readonly type: 'banish' | 'jar' | 'undo'; readonly input: PracticeInput };

export function initialPractice(): PracticeState {
  return { step: 'point', ghost: 'field', via: {}, actions: 0 };
}

const rank = (s: PracticeStep) => (s === 'done' ? LESSON.length : LESSON.indexOf(s));

/** Marks every lesson step before `upTo` (exclusive) as done via `input`, if not already. */
function fill(via: PracticeState['via'], upTo: PracticeStep, input: PracticeInput): PracticeState['via'] {
  const out: Partial<Record<LessonStep, PracticeInput>> = { ...via };
  for (const s of LESSON) if (rank(s) < rank(upTo) && !out[s]) out[s] = input;
  return out;
}

export interface PracticeResult {
  readonly state: PracticeState;
  /** Short feedback for the action, or '' if nothing changed. */
  readonly note: string;
}

export function practiceStep(s: PracticeState, e: PracticeEvent): PracticeResult {
  const same = { state: s, note: '' };
  switch (e.type) {
    case 'aim':
      if (s.step !== 'point' || s.ghost !== 'field') return same;
      return { state: { ...s, step: 'pinch', via: fill(s.via, 'pinch', 'gesture') }, note: 'Aimed.' };
    case 'grab':
      if (s.ghost !== 'field' || rank(s.step) > rank('pinch')) return same;
      return { state: { ...s, step: 'flick', via: fill(s.via, 'flick', 'gesture') }, note: 'Grabbed.' };
    case 'select':
      // With a mouse, one click does what Point and Pinch do with a hand.
      if (s.ghost !== 'field' || rank(s.step) > rank('pinch')) return same;
      return { state: { ...s, step: 'flick', via: fill(s.via, 'flick', 'mouse') }, note: 'Selected.' };
    case 'banish':
    case 'jar': {
      if (s.ghost !== 'field') return same;
      const ghost = e.type === 'banish' ? 'banished' : 'jarred';
      const step = s.step === 'done' ? 'done' : 'undo';
      const via = s.step === 'done' ? s.via : fill(s.via, 'undo', e.input);
      const note = e.type === 'banish' ? 'Banished. No real tab was closed.' : 'Jarred. No real bookmark was made.';
      return { state: { ...s, ghost, step, via, actions: s.actions + 1 }, note };
    }
    case 'undo': {
      if (s.ghost === 'field') return { state: s, note: 'Nothing to undo in practice yet.' };
      const step = 'done';
      const via = s.step === 'done' ? s.via : fill(s.via, 'done', e.input);
      return { state: { ...s, ghost: 'field', step, via, actions: s.actions + 1 }, note: 'The practice ghost is back.' };
    }
  }
}

export interface PracticeView {
  /** 1..4, or 4 when done. */
  readonly number: number;
  readonly total: number;
  readonly title: string;
  readonly instruction: string;
}

/**
 * Copy for the current step. `camera` = gestures are possible right now; when
 * false, the copy describes the mouse and keyboard and never claims gestures.
 */
export function practiceView(s: PracticeState, camera: boolean): PracticeView {
  const total = LESSON.length;
  switch (s.step) {
    case 'point':
      return {
        number: 1,
        total,
        title: 'Point',
        instruction: camera ? 'Point your index finger at the practice ghost (finger up, not at the lens). Or click it.' : 'Click the practice ghost to select it.',
      };
    case 'pinch':
      return { number: 2, total, title: 'Pinch', instruction: camera ? 'Pinch thumb and index together over the ghost to grab it.' : 'Click the practice ghost to select it.' };
    case 'flick':
      return {
        number: 3,
        total,
        title: 'Flick',
        instruction: camera
          ? 'While pinching, throw your hand quickly and let go to banish it. Letting go slowly cancels.'
          : 'Press Banish (Del), or drag the ghost onto the jar.',
      };
    case 'undo':
      return { number: 4, total, title: 'Undo', instruction: camera ? 'Make a fist and hold it until the ring fills (0.6 s).' : 'Press Undo (Ctrl Z).' };
    case 'done': {
      const byMouse = LESSON.filter((k) => s.via[k] === 'mouse');
      const instruction =
        byMouse.length === 0
          ? 'Practice complete using gesture controls. Restart to go again, or Exit practice to use real tabs.'
          : `Done. You used the mouse or keyboard for: ${byMouse.join(', ')}. That walks through the steps but doesn't test your gestures. With a camera, Restart and try them by hand.`;
      return { number: total, total, title: 'Complete', instruction };
    }
  }
}
