// WCAG 2.2 AA contrast for HUD and canvas text colours. Pure maths on the
// colour values; no DOM. Semi-transparent plates are composited over pure
// white (the worst case behind them) before measuring.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type RGB = [number, number, number];

function hex(h: string): RGB {
  const m = /^#([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) throw new Error(`bad colour ${h}`);
  const n = Number.parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function over(fg: RGB, alpha: number, bg: RGB): RGB {
  return fg.map((c, i) => c * alpha + (bg[i] as number) * (1 - alpha)) as RGB;
}
function lum([r, g, b]: RGB): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a: RGB, b: RGB): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const css = readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8');
function cssVar(name: string): RGB {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`--${name} not found`);
  return hex(m[1] as string);
}
const WHITE: RGB = [255, 255, 255];

describe('HUD contrast (WCAG AA 4.5:1 for normal text)', () => {
  // HUD panels are rgba(7,17,12,0.9): measure on the worst case, over white.
  const panel = over(cssVar('panel'), 0.9, WHITE);
  it.each(['ink', 'muted', 'gold'])('--%s on the HUD panel', (name) => {
    expect(ratio(cssVar(name), panel)).toBeGreaterThanOrEqual(4.5);
  });
  it('--ecto title (28px, large text: 3:1) on the HUD panel', () => {
    expect(ratio(cssVar('ecto'), panel)).toBeGreaterThanOrEqual(3);
  });
  it.each(['btn', 'btn-hover', 'danger', 'danger-hover'])('button text on --%s', (name) => {
    expect(ratio(cssVar('ink'), cssVar(name))).toBeGreaterThanOrEqual(4.5);
  });
  it('primary buttons: dark ink on amber', () => {
    expect(ratio(cssVar('primary-ink'), cssVar('gold'))).toBeGreaterThanOrEqual(4.5);
  });
  it('keycaps: amber on black', () => {
    expect(ratio(cssVar('gold'), [0, 0, 0])).toBeGreaterThanOrEqual(4.5);
  });
  it('panels carry no glow: no box-shadow or text-shadow in the HUD stylesheet', () => {
    expect(css).not.toMatch(/box-shadow|text-shadow/);
  });
  it('dialog and toast text on the opaque panel', () => {
    expect(ratio(cssVar('ink'), cssVar('panel'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(cssVar('muted'), cssVar('panel'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('canvas label contrast', () => {
  // Labels sit on rgba(4,10,7,0.9) plates (render.ts).
  const plate = over([4, 10, 7], 0.9, WHITE);
  it.each(['#effff4', '#b7e6c8', '#f2e6a6', '#ffd0d0', '#ffe066'])('%s on a label plate', (c) => {
    expect(ratio(hex(c), plate)).toBeGreaterThanOrEqual(4.5);
  });
});
