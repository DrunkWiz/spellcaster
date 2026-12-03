// Mouse and keyboard fallback. Click selects, dragging onto the jar jars,
// arrow keys cycle the selection, Delete/Backspace banishes, J jars,
// Ctrl/Cmd+Z undoes, Escape clears the selection.

import type { Point } from '../core/geometry';

export interface PointerHooks {
  hitTest(p: Point): string | null;
  inJar(p: Point): boolean;
  /** Ghost ids in display order, for arrow-key cycling. */
  ids(): readonly string[];
  canDrag(id: string): boolean;
  onSelect(id: string | null): void;
  onBanish(): void;
  onJar(id: string): void;
  onUndo(): void;
  onUserGesture(): void;
}

export interface MouseDrag {
  readonly id: string;
  readonly at: Point;
  readonly moved: boolean;
}

const DRAG_THRESHOLD_PX = 6;

export class PointerControl {
  drag: MouseDrag | null = null;
  selected: string | null = null;
  private start: Point | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly hooks: PointerHooks,
  ) {
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', () => this.cancel());
    window.addEventListener('keydown', (e) => this.key(e));
  }

  private pos(e: PointerEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  select(id: string | null): void {
    this.selected = id;
    this.hooks.onSelect(id);
  }

  /** Forget a ghost that no longer exists. */
  forget(id: string): void {
    if (this.drag?.id === id) this.cancel();
    if (this.selected === id) this.select(null);
  }

  private down(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.hooks.onUserGesture();
    this.canvas.focus();
    const p = this.pos(e);
    const id = this.hooks.hitTest(p);
    this.select(id);
    if (id && this.hooks.canDrag(id)) {
      this.drag = { id, at: p, moved: false };
      this.start = p;
      this.canvas.setPointerCapture(e.pointerId);
    }
  }

  private move(e: PointerEvent): void {
    const p = this.pos(e);
    if (!this.drag || !this.start) {
      this.canvas.style.cursor = this.hooks.hitTest(p) ? 'grab' : 'crosshair';
      return;
    }
    const moved = this.drag.moved || Math.hypot(p.x - this.start.x, p.y - this.start.y) > DRAG_THRESHOLD_PX;
    this.drag = { id: this.drag.id, at: p, moved };
    this.canvas.style.cursor = 'grabbing';
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    this.start = null;
    this.canvas.style.cursor = 'crosshair';
    if (!d || !d.moved) return;
    if (this.hooks.inJar(this.pos(e))) this.hooks.onJar(d.id);
    // Dropped anywhere else: it floats back. No action.
  }

  cancel(): void {
    this.drag = null;
    this.start = null;
  }

  private key(e: KeyboardEvent): void {
    if (e.target instanceof HTMLElement && e.target.closest('dialog, input, textarea, select')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      this.hooks.onUserGesture();
      this.hooks.onUndo();
      return;
    }
    // The remaining keys act on the ghost field only, so buttons keep their normal keys.
    if (e.target !== this.canvas && e.target !== document.body) return;
    if (mod || e.altKey) return;
    const ids = this.hooks.ids();
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowUp': {
        if (ids.length === 0) return;
        e.preventDefault();
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
        const i = this.selected ? ids.indexOf(this.selected) : -1;
        const next = i < 0 ? (dir > 0 ? 0 : ids.length - 1) : (i + dir + ids.length) % ids.length;
        this.select(ids[next] ?? null);
        return;
      }
      case 'Delete':
      case 'Backspace':
        if (this.selected) {
          e.preventDefault();
          this.hooks.onUserGesture();
          this.hooks.onBanish();
        }
        return;
      case 'j':
      case 'J':
        if (this.selected) {
          e.preventDefault();
          this.hooks.onUserGesture();
          this.hooks.onJar(this.selected);
        }
        return;
      case 'Escape':
        this.select(null);
        return;
    }
  }
}
