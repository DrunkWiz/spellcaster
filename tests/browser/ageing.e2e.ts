// Ghost ageing showcase: four SAMPLE ghosts (fresh, stale, rotting, dead) drawn
// by the real renderer. Isolated profile, disposable data: tabs, no camera.
// Checks labels, isolation (no background action messages, real state
// unchanged), the return path and layout at small sizes.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { layoutGhosts } from '../../src/core/layout';
import { fieldArea, launch, type Harness } from './harness';
import type { Page } from 'playwright';

type Box = { x: number; y: number; width: number; height: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const SAMPLE_IDS = ['sample:fresh', 'sample:stale', 'sample:rotting', 'sample:dead'];

/** Records every action message the console sends to the background. */
async function recordActions(h: Harness): Promise<void> {
  await h.ctx.addInitScript(() => {
    if (!location.href.includes('console.html')) return;
    const w = window as unknown as { __actions: string[] };
    w.__actions = [];
    const real = chrome.runtime.sendMessage.bind(chrome.runtime) as (m: unknown) => Promise<unknown>;
    (chrome.runtime as unknown as { sendMessage: (m: unknown) => Promise<unknown> }).sendMessage = (m: unknown) => {
      const t = (m as { type?: string })?.type;
      if (t === 'banish' || t === 'jar' || t === 'undo') w.__actions.push(t);
      return real(m);
    };
  });
}
const actions = (p: Page) => p.evaluate(() => (window as unknown as { __actions: string[] }).__actions);
const realState = (h: Harness) =>
  h.sw.evaluate(async (wid) => ({
    tabs: (await chrome.tabs.query({ windowId: wid })).map((t) => t.title).sort(),
    tree: JSON.stringify(await chrome.bookmarks.getTree()),
  }), h.windowId);

for (const [w, hgt] of [
  [1024, 600],
  [1280, 720],
] as const) {
  describe(`ghost ageing showcase at ${w}x${hgt} (sample data, no camera)`, () => {
    let h: Harness;
    let page: Page;
    let before: Awaited<ReturnType<typeof realState>>;
    beforeAll(async () => {
      h = await launch({ width: w, height: hgt }, { camera: 'missing' });
      await recordActions(h);
      for (const t of ['Real tab A', 'Real tab B', 'Real tab C']) await h.addTab(t);
      page = await h.openConsole('', { reducedMotion: true });
      await page.click('#btn-dismiss');
      await page.waitForFunction(() => document.getElementById('tabs-left')?.textContent === '3', null, { timeout: 10_000 });
      before = await realState(h);
    }, 120_000);
    afterAll(async () => h?.close());

    it('opens from the Spellbook into practice, labelled as sample data', async () => {
      await page.click('#spellbook summary');
      await page.click('#btn-spellbook-ageing');
      expect(await page.isVisible('#practice-bar')).toBe(true);
      expect(await page.isVisible('#ageing')).toBe(true);
      expect(await page.isHidden('#practice-lesson')).toBe(true);
      expect(await page.textContent('#ageing')).toMatch(/Sample data, not your tabs.*Ghost ageing.*fresh, stale, rotting, dead.*Old doesn't automatically mean unwanted/s);
      expect(await page.textContent('#practice-label')).toMatch(/Real tabs are safe/);
      expect(await page.textContent('#btn-ageing')).toBe('Back to lesson');
      expect(await page.textContent('#tabs-left')).toBe('3'); // the real count
    });

    it('shows all four levels, laid out clear of the bar, header and footer', async () => {
      await page.waitForFunction(
        () => Number((document.getElementById('scene')!.dataset.field ?? '').split(',')[1]) >= document.getElementById('practice-bar')!.getBoundingClientRect().bottom,
        null,
        { timeout: 5000 },
      );
      const slots = layoutGhosts(SAMPLE_IDS, await fieldArea(page), 0, { reducedMotion: true });
      expect(slots).toHaveLength(4);
      const boxes = await Promise.all(['#practice-bar', '.hud-top', '.hud-bottom'].map((q) => page.locator(q).boundingBox()));
      for (const s of slots) {
        const g = { x: s.box.x, y: s.box.y, width: s.box.w, height: s.box.h };
        for (const b of boxes) expect(hit(g, b as Box)).toBe(false);
        expect(s.box.x + s.box.w).toBeLessThanOrEqual(w);
      }
      const head = await page.evaluate(() => {
        const e = document.querySelector('.hud-top') as HTMLElement;
        return { overflow: e.scrollWidth > e.clientWidth + 1, h: e.getBoundingClientRect().height };
      });
      expect(head.overflow).toBe(false);
      expect(head.h).toBeLessThanOrEqual(72);
      for (const id of ['#btn-ageing', '#btn-practice-exit']) expect(await page.isVisible(id)).toBe(true);
    });

    it('samples are not actionable: click, keys, Delete, J, Ctrl+Z and buttons do nothing', async () => {
      const slots = layoutGhosts(SAMPLE_IDS, await fieldArea(page), 0, { reducedMotion: true });
      for (const s of slots) await page.mouse.click(s.box.x + s.box.w / 2, s.box.y + s.box.w / 2);
      expect(await page.textContent('#selection')).toBe('No ghost selected');
      await page.focus('#scene');
      for (const k of ['ArrowRight', 'Delete', 'j', 'Control+z']) await page.keyboard.press(k);
      expect(await page.isDisabled('#btn-banish')).toBe(true);
      expect(await page.isDisabled('#btn-jar')).toBe(true);
      expect(await page.isDisabled('#btn-undo')).toBe(true);
      expect(await actions(page)).toEqual([]);
      expect(await realState(h)).toEqual(before);
    });

    it('Back to lesson returns to step 1 with the practice ghost; Exit restores live tabs untouched', async () => {
      await page.click('#btn-ageing');
      expect(await page.isHidden('#ageing')).toBe(true);
      expect(await page.isVisible('#practice-lesson')).toBe(true);
      expect(await page.textContent('#practice-step-title')).toBe('Point');
      expect(await page.isHidden('.helper:not(.focus-hint)')).toBe(true); // no duplicated footer helper in the lesson
      await page.focus('#scene');
      await page.keyboard.press('ArrowRight');
      expect(await page.textContent('#selection')).toBe('Selected: Practice ghost');
      // Back to the showcase from the bar, then exit straight from it.
      await page.click('#btn-ageing');
      expect(await page.textContent('#selection')).toBe('No ghost selected'); // selection not carried over
      await page.click('#btn-practice-exit');
      expect(await page.isHidden('#practice-bar')).toBe(true);
      await page.focus('#scene');
      await page.keyboard.press('ArrowRight');
      expect(await page.textContent('#selection')).toBe('Selected: Real tab A');
      expect(await actions(page)).toEqual([]);
      expect(await realState(h)).toEqual(before);
    });

    it('no external requests or page errors', () => {
      expect(h.externalRequests).toEqual([]);
      expect(h.pageErrors).toEqual([]);
    });
  });
}
