// Practice mode, holding feedback and hold progress in the built extension.
// Isolated Playwright Chromium profile, disposable data: tabs. Camera input is
// either none, or a GENUINE still photo of a real hand (official MediaPipe test
// asset, tests/fixtures/mediapipe/SOURCES.md) shown as every camera frame.
// Nothing here is a webcam test, and no test hook ships in the extension.

import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jarRect, layoutGhosts } from '../../src/core/layout';
import { countTabs, fieldArea, ghostTabs, launch, type Harness } from './harness';
import type { Page } from 'playwright';

type Box = { x: number; y: number; width: number; height: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Everything practice must never change: real tabs, the jar folder, closed-tab history, score, count. */
async function realState(h: Harness, page: Page) {
  const browser = await h.sw.evaluate(async (wid) => {
    const tabs = (await chrome.tabs.query({ windowId: wid })).map((t) => `${t.id}:${t.title}`).sort();
    const jar = (await chrome.bookmarks.search({ title: 'Spellcaster Jar' })).length;
    const closed = (await chrome.sessions.getRecentlyClosed({ maxResults: 25 })).length;
    return { tabs, jar, closed };
  }, h.windowId);
  const hud = await page.evaluate(() => ({
    banished: document.getElementById('score-banished')!.textContent,
    jarred: document.getElementById('score-jarred')!.textContent,
    ecto: document.getElementById('score-ecto')!.textContent,
    left: document.getElementById('tabs-left')!.textContent,
  }));
  return { ...browser, ...hud };
}

async function countCameraCalls(h: Harness): Promise<void> {
  await h.ctx.addInitScript(() => {
    const md = navigator.mediaDevices;
    if (!md?.getUserMedia) return;
    const real = md.getUserMedia.bind(md);
    const w = window as unknown as { __gum: number };
    w.__gum = 0;
    md.getUserMedia = (c?: MediaStreamConstraints) => {
      w.__gum++;
      return real(c);
    };
  });
}
const gum = (p: Page) => p.evaluate(() => (window as unknown as { __gum?: number }).__gum ?? 0);
const step = (p: Page) => p.evaluate(() => `${document.getElementById('practice-step-num')!.textContent} ${document.getElementById('practice-step-title')!.textContent}`);

describe('practice with the mouse (no camera): local only, real state untouched', () => {
  let h: Harness;
  let page: Page;
  let before: Awaited<ReturnType<typeof realState>>;
  let gum0 = 0; // the one start-up attempt that found no camera
  beforeAll(async () => {
    h = await launch({ width: 1280, height: 720 }, { camera: 'missing' });
    await countCameraCalls(h);
    for (const t of ['Real one', 'Real two', 'Real three']) await h.addTab(t);
    page = await h.openConsole('', { reducedMotion: true });
    await page.click('#btn-dismiss'); // remembered "Use the mouse"
    await page.waitForFunction(() => document.getElementById('tabs-left')?.textContent === '3', null, { timeout: 10_000 });
    before = await realState(h, page);
    gum0 = await gum(page);
  }, 120_000);
  afterAll(async () => h?.close());

  it('Practice is visible but opt-in: no lesson starts on its own', async () => {
    expect(await page.isVisible('#btn-practice')).toBe(true);
    expect(await page.isHidden('#practice-bar')).toBe(true);
  });

  it('entering shows the persistent safe label, step 1 with mouse copy, and only the practice ghost', async () => {
    await page.click('#btn-practice');
    expect(await page.isVisible('#practice-bar')).toBe(true);
    expect(await page.textContent('#practice-label')).toMatch(/Practice.*Real tabs are safe/);
    expect(await step(page)).toBe('Step 1 of 4: Point');
    expect(await page.textContent('#practice-instruction')).toBe('Click the practice ghost to select it.');
    await page.focus('#scene');
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowRight');
      seen.add((await page.textContent('#selection')) ?? '');
    }
    expect([...seen]).toEqual(['Selected: Practice ghost']);
    expect(await page.textContent('#tabs-left')).toBe('3'); // the real count, unchanged
    expect(await gum(page)).toBe(gum0); // no new camera request
  });

  it('Banish (Del) → Undo (Ctrl+Z) completes, with honest mouse copy; nothing real changes', async () => {
    expect(await step(page)).toBe('Step 3 of 4: Flick');
    await page.keyboard.press('Delete');
    await expect.poll(() => step(page)).toBe('Step 4 of 4: Undo');
    expect(await page.textContent('#practice-note')).toMatch(/No real tab was closed/);
    expect(await realState(h, page)).toEqual(before);
    await page.keyboard.press('Control+z');
    await expect.poll(() => step(page)).toBe('Done Complete');
    expect(await page.textContent('#practice-instruction')).toMatch(/mouse or keyboard.*doesn't test your gestures/);
    expect(await realState(h, page)).toEqual(before);
  });

  it('Restart, then drag to the jar (buttons disabled while dragging) and the Undo button', async () => {
    await page.click('#btn-practice-restart');
    expect(await step(page)).toBe('Step 1 of 4: Point');
    const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    const s = layoutGhosts(['practice:ghost'], await fieldArea(page), 0, { reducedMotion: true })[0]!;
    const jr = jarRect(vp);
    const from = { x: s.box.x + s.box.w / 2, y: s.box.y + s.box.w / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 30, { steps: 5 });
    expect(await page.textContent('#selection')).toBe('Dragging: Practice ghost');
    expect(await page.isDisabled('#btn-banish')).toBe(true);
    expect(await page.isDisabled('#btn-jar')).toBe(true);
    await page.mouse.move(jr.x + jr.w / 2, jr.y + jr.h / 2, { steps: 15 });
    expect(await page.textContent('#focus-hint')).toMatch(/Drop to jar it/);
    await page.mouse.up();
    await expect.poll(() => step(page)).toBe('Step 4 of 4: Undo');
    expect(await page.textContent('#practice-note')).toMatch(/No real bookmark was made/);
    await page.click('#btn-undo');
    await expect.poll(() => step(page)).toBe('Done Complete');
    expect(await realState(h, page)).toEqual(before);
  });

  it('Exit restores the real ghosts and state, without asking for the camera', async () => {
    await page.click('#btn-practice-exit');
    expect(await page.isHidden('#practice-bar')).toBe(true);
    expect(await page.textContent('#btn-practice')).toBe('Practice');
    expect(await realState(h, page)).toEqual(before);
    expect(await page.isDisabled('#btn-undo')).toBe(true); // real history is still empty
    expect(await page.isHidden('#camera-help')).toBe(true);
    expect(await gum(page)).toBe(gum0); // no new camera request
    await page.focus('#scene');
    await page.keyboard.press('ArrowRight');
    expect(await page.textContent('#selection')).toBe('Selected: Real one');
  });

  it('after exit, real actions work normally (the practice history is separate)', async () => {
    await page.keyboard.press('Delete');
    await expect.poll(() => countTabs(h, 'Real one')).toBe(0);
    expect(await page.textContent('#score-banished')).toBe('1');
    await page.keyboard.press('Control+z');
    await expect.poll(() => countTabs(h, 'Real one'), { timeout: 5000 }).toBe(1);
    expect(await page.textContent('#score-banished')).toBe('0');
  });

  it('repeated entry/exit and End from practice: summary reports only the real hunt', async () => {
    for (let i = 0; i < 3; i++) {
      await page.click('#btn-practice');
      await page.focus('#scene');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Delete'); // practice banish
      await page.click('#btn-practice-exit');
    }
    await page.click('#btn-practice');
    await page.click('#btn-end');
    expect(await page.isHidden('#practice-bar')).toBe(true);
    expect(await page.textContent('#sum-cleared')).toBe('0');
    await page.keyboard.press('Escape');
    const now = await realState(h, page);
    // Same real tabs by title (Real one was banished and restored earlier, so its id is new).
    const titles = (xs: string[]) => xs.map((x) => x.slice(x.indexOf(':') + 1)).sort();
    expect(titles(now.tabs)).toEqual(titles(before.tabs));
    expect(now.jar).toBe(0);
    expect(await countTabs(h, 'Real two')).toBe(1);
    expect(await gum(page)).toBe(gum0); // no new camera request
  });

  it('a reload starts live (practice is not persisted)', async () => {
    await page.click('#btn-practice');
    await page.reload();
    await page.waitForFunction(() => document.getElementById('gesture')?.textContent === 'Mouse mode', null, { timeout: 30_000 });
    expect(await page.isHidden('#practice-bar')).toBe(true);
  });

  it('no external requests or page errors', () => {
    expect(h.externalRequests).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  });
});

describe('live holding feedback (mouse drag) takes priority over selection', () => {
  let h: Harness;
  let page: Page;
  beforeAll(async () => {
    h = await launch({ width: 1280, height: 720 }, { camera: 'missing' });
    for (const t of ['Drag me', 'Other tab']) await h.addTab(t);
    page = await h.openConsole('', { reducedMotion: true });
    await page.click('#btn-dismiss');
  }, 120_000);
  afterAll(async () => h?.close());

  it('select Other, drag Drag me: "Dragging: Drag me", buttons off; drop elsewhere restores the selection', async () => {
    const tabs = await ghostTabs(h);
    const slots = layoutGhosts(tabs.map((t) => t.id), await fieldArea(page), 0, { reducedMotion: true });
    const at = (i: number) => ({ x: slots[i]!.box.x + slots[i]!.box.w / 2, y: slots[i]!.box.y + slots[i]!.box.w / 2 });
    const other = tabs.findIndex((t) => t.title === 'Other tab');
    const drag = tabs.findIndex((t) => t.title === 'Drag me');
    await page.mouse.click(at(other).x, at(other).y);
    expect(await page.textContent('#selection')).toBe('Selected: Other tab');
    await page.mouse.move(at(drag).x, at(drag).y);
    await page.mouse.down();
    await page.mouse.move(at(drag).x + 50, at(drag).y + 40, { steps: 5 });
    expect(await page.textContent('#selection')).toBe('Dragging: Drag me');
    expect(await page.isDisabled('#btn-banish')).toBe(true);
    await page.mouse.up(); // dropped away from the jar: cancelled
    await expect.poll(() => page.textContent('#selection')).toBe('Selected: Drag me');
    expect(await page.isEnabled('#btn-banish')).toBe(true);
    expect(await page.isHidden('#focus-hint')).toBe(true);
    expect(await countTabs(h, 'Drag me')).toBe(1);
  });
});

describe('hold progress and mode-switch safety on a GENUINE fist photo (still image, not a webcam)', () => {
  let h: Harness;
  let page: Page;
  beforeAll(async () => {
    h = await launch({ width: 1280, height: 720 }, { camera: { photo: resolve(import.meta.dirname, '../fixtures/mediapipe/fist.jpg') } });
    for (const t of ['Fist A', 'Fist B']) await h.addTab(t);
    page = await h.openConsole('', { reducedMotion: true });
  }, 120_000);
  afterAll(async () => h?.close());

  it('the meter fills from the core dwell, fires once, and stays done (no refill)', async () => {
    await expect.poll(() => page.getAttribute('#hold-meter', 'aria-valuenow'), { timeout: 15_000 }).toBe('100');
    expect(await page.textContent('#hold-meter-label')).toBe('Undone');
    expect(await page.textContent('#toast')).toContain('Nothing to undo');
    const samples: string[] = [];
    for (let i = 0; i < 8; i++) {
      samples.push((await page.getAttribute('#hold-meter', 'aria-valuenow')) ?? '');
      await page.waitForTimeout(150);
    }
    expect(new Set(samples)).toEqual(new Set(['100']));
  });

  it('normal pause/resume still lets a held fist undo once; a mode switch keeps it disarmed through pause/resume', async () => {
    // Pause tracking so the mouse banish happens without gesture input, then resume (held fist: already fired).
    await page.click('#btn-pause');
    await page.focus('#scene');
    for (let i = 0; i < 3 && (await page.textContent('#selection')) !== 'Selected: Fist A'; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    await expect.poll(() => countTabs(h, 'Fist A')).toBe(0);
    await page.click('#btn-pause'); // normal resume: the still fist dwells afresh and undoes once
    await expect.poll(() => countTabs(h, 'Fist A'), { timeout: 5000 }).toBe(1);
    // Banish another while paused, then switch modes (still paused, fist held) and resume:
    // the switch's disarm must survive Pause/Resume, so nothing may leak.
    await page.click('#btn-pause');
    await page.focus('#scene');
    for (let i = 0; i < 3 && (await page.textContent('#selection')) !== 'Selected: Fist B'; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    await expect.poll(() => countTabs(h, 'Fist B')).toBe(0);
    await page.click('#btn-practice'); // fist held across the switch
    await page.click('#btn-practice-exit'); // and back again
    await page.click('#btn-pause'); // resume
    await expect.poll(() => page.textContent('#status')).toBe('Point or relax your fingers to continue');
    await page.waitForTimeout(1500); // > 2× the 0.6 s dwell: a leak would have undone by now
    expect(await countTabs(h, 'Fist B')).toBe(0);
    expect(await page.isHidden('#hold-meter')).toBe(true);
    expect(await countTabs(h, 'Fist A')).toBe(1);
    expect(await page.textContent('#score-banished')).toBe('1');
  });

  it('in practice, the held fist cannot undo the practice ghost either (disarmed until neutral)', async () => {
    await page.click('#btn-practice');
    await page.focus('#scene');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    await expect.poll(() => step(page)).toBe('Step 4 of 4: Undo');
    expect(await page.textContent('#practice-instruction')).toMatch(/fist/); // camera on: gesture copy
    await page.waitForTimeout(1500);
    expect(await step(page)).toBe('Step 4 of 4: Undo');
    await page.click('#btn-practice-exit');
    expect(await countTabs(h, 'Fist B')).toBe(0);
  });

  it('no external requests or page errors', () => {
    expect(h.externalRequests).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  });
});

for (const [w, hgt] of [
  [1024, 600],
  [1280, 720],
] as const) {
  describe(`practice layout at ${w}x${hgt}`, () => {
    let h: Harness;
    let page: Page;
    beforeAll(async () => {
      h = await launch({ width: w, height: hgt }, { camera: 'missing' });
      await h.addTab('Layout tab');
      page = await h.openConsole('', { reducedMotion: true });
      await page.click('#btn-dismiss');
      await page.click('#btn-practice');
    }, 120_000);
    afterAll(async () => h?.close());

    it('the bar sits between header and field, nothing overlaps, and the ghost is clickable', async () => {
      // The field is laid out on the next animation frame after entry: wait for it, not a fixed delay.
      await page.waitForFunction(
        () => {
          const bar = document.getElementById('practice-bar')!.getBoundingClientRect();
          const y = Number((document.getElementById('scene')!.dataset.field ?? '').split(',')[1]);
          return !document.getElementById('practice-bar')!.hidden && y >= bar.bottom;
        },
        null,
        { timeout: 5000 },
      );
      const bar = (await page.locator('#practice-bar').boundingBox()) as Box;
      const head = (await page.locator('.hud-top').boundingBox()) as Box;
      const foot = (await page.locator('.hud-bottom').boundingBox()) as Box;
      expect(hit(bar, head)).toBe(false);
      expect(hit(bar, foot)).toBe(false);
      const field = await fieldArea(page);
      expect(field.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      const s = layoutGhosts(['practice:ghost'], field, 0, { reducedMotion: true })[0]!;
      const g = { x: s.box.x, y: s.box.y, width: s.box.w, height: s.box.h };
      for (const o of [bar, head, foot]) expect(hit(g, o)).toBe(false);
      await page.mouse.click(s.box.x + s.box.w / 2, s.box.y + s.box.w / 2);
      expect(await page.textContent('#selection')).toBe('Selected: Practice ghost');
      const m = await page.evaluate(() => {
        const e = document.querySelector('.hud-top') as HTMLElement;
        return { overflow: e.scrollWidth > e.clientWidth + 1, h: e.getBoundingClientRect().height };
      });
      expect(m.overflow).toBe(false);
      expect(m.h).toBeLessThanOrEqual(72);
    });
  });
}
