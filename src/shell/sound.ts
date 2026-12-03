// Sound cues synthesised at runtime with Web Audio. No audio files, so there
// is nothing to license (see CREDITS.md). Silent until the first click or
// key press (browser autoplay rules), with a mute toggle in the HUD.

export type Cue = 'grab' | 'banish' | 'jar' | 'undo' | 'pause' | 'error';

export class Sound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  /** Call from a user gesture (click or key) so the audio context may start. */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.35;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      } catch {
        this.ctx = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  play(cue: Cue): void {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || !this.master || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    switch (cue) {
      case 'grab':
        this.tone(520, 880, t, 0.12, 'triangle', 0.4);
        break;
      case 'banish':
        this.whoosh(t, 2400, 180, 0.55, 0.9);
        this.tone(330, 90, t, 0.5, 'sawtooth', 0.12);
        break;
      case 'jar':
        this.tone(1320, 1320, t, 0.35, 'sine', 0.35);
        this.tone(1980, 1980, t + 0.07, 0.3, 'sine', 0.25);
        this.tone(140, 70, t + 0.12, 0.12, 'square', 0.15);
        break;
      case 'undo':
        this.whoosh(t, 200, 2000, 0.45, 0.6);
        this.tone(660, 990, t + 0.25, 0.4, 'sine', 0.3);
        break;
      case 'pause':
        this.tone(440, 440, t, 0.12, 'sine', 0.25);
        this.tone(330, 330, t + 0.12, 0.16, 'sine', 0.25);
        break;
      case 'error':
        this.tone(110, 100, t, 0.25, 'square', 0.15);
        break;
    }
  }

  private tone(f0: number, f1: number, t: number, dur: number, type: OscillatorType, vol: number): void {
    const ctx = this.ctx as AudioContext;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master as GainNode);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private whoosh(t: number, f0: number, f1: number, dur: number, vol: number): void {
    const ctx = this.ctx as AudioContext;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(this.master as GainNode);
    src.start(t);
    src.stop(t + dur + 0.05);
  }
}
