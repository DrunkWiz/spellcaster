// Tuning panel checks in an isolated Chromium profile with a fake camera.
// The fake camera shows no hand, so the live readout can only be checked in
// its "no hand" state. Real-hand values are NOT validated here.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { layoutGhosts, playArea } from '../../src/core/layout';
import { ghostTabs, launch, type Harness } from './harness';
import type { Page } from 'playwright';

const KEY = 'spellcaster.thresholds.v1';
const setSlider = (page: Page, id: string, v: number) =>
  page.$eval(
    id,
    (el, val) => {
      (el as HTMLInputElement).value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    v,
  );

type Box = { x: number; y: number; width: number; height: number };
const intersects = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('tuning panel (fake camera, disposable profile)', () => {
  let h: Harness;
  let page: Page;

  beforeAll(async () => {
    h = await launch();
    await h.addTab('Test page 2');
    page = await h.openConsole();
  }, 120_000);
  afterAll(async () => h?.close());

  it('is hidden by default and toggled from the Spellbook', async () => {
    expect(await page.isHidden('#tuning')).toBe(true);
    await page.click('#spellbook summary');
    await page.click('#btn-tuning');
    expect(await page.isVisible('#tuning')).toBe(true);
    expect(await page.getAttribute('#btn-tuning', 'aria-pressed')).toBe('true');
    await expect.poll(() => page.textContent('#tuning .tuning-live')).toContain('no hand');
    expect(await page.textContent('#tuning')).toContain('Handedness score');
    await page.click('#btn-tuning');
    expect(await page.isHidden('#tuning')).toBe(true);
  });

  it('?debug=1 opens it; sliders persist to localStorage; tampered storage is sanitized', async () => {
    await page.goto(page.url().replace(/&debug=1$/, '') + '&debug=1');
    expect(await page.isVisible('#tuning')).toBe(true);
    await setSlider(page, '#tune-pinchMinIndexReach', 0.8);
    await setSlider(page, '#tune-flickSpeed', 2);
    const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), KEY);
    expect(stored).toMatchObject({ pinchMinIndexReach: 0.8, flickSpeed: 2 });
    expect(await page.$eval('#tune-minConfidence', (e) => (e as HTMLInputElement).min)).toBe('0.7');

    await page.evaluate(
      (k) => localStorage.setItem(k, JSON.stringify({ pinchMinIndexReach: 0.8, minConfidence: 0.1, pinchBand: { engageBelow: 0.4, releaseAbove: 0.2 } })),
      KEY,
    );
    await page.reload();
    const v = await page.evaluate(() => {
      const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
      return { reach: val('tune-pinchMinIndexReach'), conf: val('tune-minConfidence'), eng: Number(val('tune-pinchEngageBelow')), rel: Number(val('tune-pinchReleaseAbove')) };
    });
    expect(v.reach).toBe('0.8');
    expect(v.conf).toBe('0.7');
    expect(v.rel).toBeGreaterThanOrEqual(v.eng);
  });

  it('Copy thresholds writes a TypeScript snippet, with a selected fallback when the clipboard fails', async () => {
    await page.evaluate(() => {
      const real = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = async (t: string) => {
        (window as unknown as { copied: string }).copied = t;
        return real(t);
      };
    });
    await page.click('#btn-copy-thresholds');
    await expect.poll(() => page.textContent('#tuning [aria-live]'), { timeout: 5000 }).toContain('Copied');
    await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied ?? ''), { timeout: 5000 }).toContain('export const DEFAULT_THRESHOLDS');
    const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied);
    expect(copied).toMatch(/pinchMinIndexReach: 0\.8,/);

    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => {
        throw new Error('denied');
      };
    });
    await page.click('#btn-copy-thresholds');
    await expect.poll(() => page.isVisible('.tuning-snippet'), { timeout: 5000 }).toBe(true);
    expect(await page.$eval('.tuning-snippet', (e) => (e as HTMLTextAreaElement).value)).toContain('pinchMinIndexReach: 0.8');
    expect(await page.textContent('#tuning [aria-live]')).toContain('Ctrl+C');
  });

  it('Reset restores defaults and clears storage', async () => {
    await page.click('#btn-reset-thresholds');
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBeNull();
    expect(await page.$eval('#tune-pinchMinIndexReach', (e) => (e as HTMLInputElement).value)).toBe('1.1');
  });

  it('summary wording reads naturally for a just-used tab', async () => {
    await page.focus('#scene');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    await expect.poll(() => page.textContent('#score-banished')).toBe('1');
    await page.click('#btn-end');
    expect(await page.textContent('#sum-oldest')).toBe('Test page 2 (last used just now)');
  });

  it('no external requests, CSP violations or page errors', () => {
    expect(h.externalRequests).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  });
});

// Overlap: with the panel open, ghosts must sit beside it (never under it),
// be clickable, and the panel must not cover the bottom HUD buttons.
for (const viewport of [
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1024, height: 600 },
]) {
  describe(`tuning panel does not obscure ghosts at ${viewport.width}x${viewport.height}`, () => {
    let h: Harness;
    let page: Page;

    beforeAll(async () => {
      h = await launch(viewport);
      for (let i = 1; i <= 14; i++) await h.addTab(`Ghost ${String(i).padStart(2, '0')}`);
      page = await h.openConsole('&debug=1', { reducedMotion: true });
      await page.waitForTimeout(500);
    }, 120_000);
    afterAll(async () => h?.close());

    it('every ghost is outside the panel and the jar, and a click on it selects it', async () => {
      const panel = (await page.locator('#tuning').boundingBox()) as Box;
      expect(panel).not.toBeNull();
      const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
      const tabs = await ghostTabs(h);
      expect(tabs.length).toBe(14);
      const slots = layoutGhosts(tabs.map((t) => t.id), playArea(vp, { left: panel.x + panel.width + 8 }), 0, { reducedMotion: true });
      for (const [i, s] of slots.entries()) {
        const box = { x: s.box.x, y: s.box.y, width: s.box.w, height: s.box.h };
        expect(intersects(box, panel), `ghost ${i} overlaps the panel`).toBe(false);
        const cx = s.box.x + s.box.w / 2;
        const cy = s.box.y + s.box.w / 2;
        expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.id, [cx, cy])).toBe('scene');
        await page.mouse.click(cx, cy);
        expect(await page.textContent('#selection')).toBe(`Selected: ${tabs[i]!.title}`);
      }
    });

    it('the panel does not cover the bottom HUD controls and stays scrollable', async () => {
      const panel = (await page.locator('#tuning').boundingBox()) as Box;
      for (const id of ['#btn-banish', '#btn-jar', '#btn-undo', '#btn-pause', '#btn-end']) {
        const b = (await page.locator(id).boundingBox()) as Box;
        expect(intersects(panel, b), `${id} is under the panel`).toBe(false);
      }
      await page.click('#btn-pause');
      expect(await page.getAttribute('#btn-pause', 'aria-pressed')).toBe('true');
      await page.click('#btn-pause');
      const scrolls = await page.$eval('#tuning', (e) => e.scrollHeight <= e.clientHeight || getComputedStyle(e).overflowY === 'auto');
      expect(scrolls).toBe(true);
      await page.locator('#btn-reset-thresholds').scrollIntoViewIfNeeded();
      expect(await page.locator('#btn-reset-thresholds').isVisible()).toBe(true);
    });

    it('closing the panel gives the space back to the ghosts', async () => {
      await page.click('.tuning-close');
      await page.waitForTimeout(100);
      const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
      const tabs = await ghostTabs(h);
      const s0 = layoutGhosts(tabs.map((t) => t.id), playArea(vp), 0, { reducedMotion: true })[0]!;
      await page.mouse.click(s0.box.x + s0.box.w / 2, s0.box.y + s0.box.w / 2);
      expect(await page.textContent('#selection')).toBe(`Selected: ${tabs[0]!.title}`);
    });

    it('reduced motion: with the panel reopened, ghosts sit exactly at their drift-free slots over time', async () => {
      await page.click('#spellbook summary');
      await page.click('#btn-tuning');
      await page.click('#spellbook summary');
      expect(await page.isVisible('#tuning')).toBe(true);
      const tabs = await ghostTabs(h);
      const panel = (await page.locator('#tuning').boundingBox()) as Box;
      const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
      // Layout at t = 0 with reducedMotion equals the layout at any time only if there is no drift.
      const slots = layoutGhosts(tabs.map((t) => t.id), playArea(vp, { left: panel.x + panel.width + 8 }), 0, { reducedMotion: true });
      for (const wait of [300, 1500]) {
        await page.waitForTimeout(wait);
        for (const i of [0, slots.length - 1]) {
          const s = slots[i]!;
          // Click near the ghost's edge: drift would move it off this point.
          await page.mouse.click(s.box.x + s.box.w * 0.12, s.box.y + s.box.w / 2);
          expect(await page.textContent('#selection')).toBe(`Selected: ${tabs[i]!.title}`);
        }
      }
    });

    it('no external requests, CSP violations or page errors', () => {
      expect(h.externalRequests).toEqual([]);
      expect(h.pageErrors).toEqual([]);
    });
  });
}
