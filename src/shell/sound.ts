// Sound cues. Phase 3 placeholder with the final interface; cues are added in phase 4.

export type Cue = 'grab' | 'banish' | 'jar' | 'undo' | 'pause' | 'error';

export class Sound {
  enabled = true;

  /** Call from a user gesture (click or key) so the audio context may start. */
  unlock(): void {}

  play(_cue: Cue): void {}
}
