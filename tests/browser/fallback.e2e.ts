// Camera missing / denied → help panel + full mouse and keyboard fallback,
// and audible-tab protection with REAL tab audio (not mocked).

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jarRect, layoutGhosts } from '../../src/core/layout';
import { countTabs, ghostTabs, launch, type Harness, fieldArea } from './harness';
import type { Page } from 'playwright';

for (const camera of ['missing', 'denied'] as const) {
  describe(`camera ${camera}: help panel and full mouse fallback`, () => {
    let h: Harness;
    let page: Page;
    beforeAll(async () => {
      h = await launch({ width: 1280, height: 800 }, { camera });
      for (const t of ['Fallback A', 'Fallback B', 'Fallback C']) await h.addTab(t);
      page = await h.openConsole('', { reducedMotion: true });
    }, 120_000);
    afterAll(async () => h?.close());

    it('explains the problem, and the mouse takes over', async () => {
      await expect.poll(() => page.isVisible('#camera-help')).toBe(true);
      const reason = await page.textContent('#camera-help-reason');
      console.log(`[measured] camera ${camera}: "${reason}"`);
      if (camera === 'denied') {
        expect(reason).toContain('blocked the camera');
        expect(await page.isVisible('#camera-help-steps')).toBe(true);
      } else {
        expect(reason).toMatch(/No camera was found|could not start/);
      }
      expect(await page.textContent('#gesture')).toBe('Mouse mode');
      await page.click('#btn-dismiss');
      expect(await page.isHidden('#camera-help')).toBe(true);
      expect(await page.textContent('.privacy')).toContain('Video never leaves this device.');
    });

    it('click + Banish, Ctrl+Z, drag to jar, Undo button and End all work without a camera', async () => {
      const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
      let tabs = await ghostTabs(h);
      let s = layoutGhosts(tabs.map((t) => t.id), await fieldArea(page), 0, { reducedMotion: true });
      await page.mouse.click(s[0]!.box.x + s[0]!.box.w / 2, s[0]!.box.y + s[0]!.box.w / 2);
      expect(await page.textContent('#selection')).toBe(`Selected: ${tabs[0]!.title}`);
      await page.click('#btn-banish');
      await expect.poll(() => countTabs(h, tabs[0]!.title)).toBe(0);
      await page.focus('#scene');
      await page.keyboard.press('Control+z');
      await expect.poll(() => countTabs(h, tabs[0]!.title), { timeout: 5000 }).toBe(1);

      await page.waitForTimeout(500);
      tabs = await ghostTabs(h);
      s = layoutGhosts(tabs.map((t) => t.id), await fieldArea(page), 0, { reducedMotion: true });
      const jr = jarRect(vp);
      const from = { x: s[1]!.box.x + s[1]!.box.w / 2, y: s[1]!.box.y + s[1]!.box.w / 2 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 30, from.y + 30, { steps: 5 });
      await page.mouse.move(jr.x + jr.w / 2, jr.y + jr.h / 2, { steps: 15 });
      await page.mouse.up();
      await expect.poll(() => countTabs(h, tabs[1]!.title)).toBe(0);
      expect(await page.textContent('#score-jarred')).toBe('1');
      await page.click('#btn-undo');
      await expect.poll(() => countTabs(h, tabs[1]!.title), { timeout: 5000 }).toBe(1);

      await page.click('#btn-end');
      expect(await page.evaluate(() => (document.getElementById('summary') as HTMLDialogElement).open)).toBe(true);
      expect(await page.textContent('#sum-cleared')).toBe('0');
    });

    it('no external requests or page errors', () => {
      expect(h.externalRequests).toEqual([]);
      expect(h.pageErrors).toEqual([]);
    });
  });
}

describe('audible-tab protection with real tab audio (unmuted headless Chromium, not mocked)', () => {
  let h: Harness;
  let page: Page;
  let audible = false;
  beforeAll(async () => {
    h = await launch({ width: 1280, height: 800 }, { unmuteAudio: true });
    await h.addTab('Quiet tab');
    // A real, very quiet 40 Hz tone (gain 0.0005) so Chrome marks the tab audible.
    await h.addTab(
      'Audible radio',
      '<script>const c=new AudioContext();const o=c.createOscillator();const g=c.createGain();g.gain.value=0.0005;o.frequency.value=40;o.connect(g).connect(c.destination);o.start();</script>',
    );
    for (let i = 0; i < 40 && !audible; i++) {
      audible = await h.sw.evaluate(async () => !!(await chrome.tabs.query({ title: 'Audible radio' }))[0]?.audible);
      if (!audible) await new Promise((r) => setTimeout(r, 200));
    }
    page = await h.openConsole('', { reducedMotion: true });
  }, 120_000);
  afterAll(async () => h?.close());

  it('Chrome reports the playing tab as audible, it gets no ghost, and the background refuses to close it', async (ctx) => {
    console.log(`[measured] tab.audible = ${audible}`);
    if (!audible) ctx.skip(); // no audio output device on this machine: reported as skipped, not passed
    await page.focus('#scene');
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowRight');
      seen.add((await page.textContent('#selection')) ?? '');
    }
    expect([...seen]).toContain('Selected: Quiet tab');
    expect([...seen].some((t) => t.includes('Audible'))).toBe(false);
    const id = await h.sw.evaluate(async () => (await chrome.tabs.query({ title: 'Audible radio' }))[0]!.id!);
    const res = await page.evaluate(([w, t]) => chrome.runtime.sendMessage({ type: 'banish', windowId: w, tabId: t }), [h.windowId, id]);
    expect(res).toEqual({ ok: false, error: 'That tab is playing sound, so it stays.' });
    expect(await countTabs(h, 'Audible radio')).toBe(1);
  });
});
