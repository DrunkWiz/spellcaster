// UI review checks: tab count, empty state, mouse preference, summary
// dismissal, help banner, and HUD/field composition at laptop sizes.
// Isolated Playwright Chromium profile, disposable data: tabs, fake or no camera.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jarRect, layoutGhosts } from '../../src/core/layout';
import { countTabs, fieldArea, ghostTabs, launch, type Harness } from './harness';
import type { Page } from 'playwright';

type Box = { x: number; y: number; width: number; height: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Counts getUserMedia calls in every page of the profile (installed before any navigation). */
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

describe('no camera: mouse choice is remembered and never triggers a camera retry', () => {
  let h: Harness;
  let page: Page;
  beforeAll(async () => {
    h = await launch({ width: 1024, height: 600 }, { camera: 'missing' });
    await countCameraCalls(h);
    for (const t of ['Mouse A', 'Mouse B']) await h.addTab(t);
    page = await h.openConsole('', { reducedMotion: true });
  }, 120_000);
  afterAll(async () => h?.close());

  it('missing camera: no permission steps or settings link; Use the mouse is the primary action', async () => {
    expect(await page.textContent('#camera-help-title')).toBe('No camera found');
    expect(await page.isHidden('#camera-help-denied')).toBe(true);
    expect(await page.isVisible('text=chrome://settings')).toBe(false);
    expect(await page.getAttribute('#btn-dismiss', 'class')).toContain('primary');
    // The banner sits below the header and above the ghost field, never over a ghost.
    const banner = (await page.locator('#camera-help').boundingBox()) as Box;
    const field = await fieldArea(page);
    expect(field.y).toBeGreaterThanOrEqual(banner.y + banner.height);
  });

  it('Use the mouse → End → Escape → Continue → reload: never asks for the camera again', async () => {
    const before = await gum(page);
    expect(before).toBe(1);
    await page.click('#btn-dismiss');
    expect(await page.isHidden('#camera-help')).toBe(true);
    expect(await page.isVisible('#btn-camera')).toBe(true); // explicit Try camera stays discoverable

    await page.click('#btn-end');
    expect(await page.evaluate(() => (document.getElementById('summary') as HTMLDialogElement).open)).toBe(true);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (document.getElementById('summary') as HTMLDialogElement).open)).toBe(false);
    expect(await page.textContent('#gesture')).toBe('Ended');
    expect(await page.textContent('#btn-end')).toBe('Summary');

    await page.click('#btn-end'); // reopens the summary
    await page.click('#btn-again'); // Continue
    await page.waitForTimeout(500);
    expect(await page.textContent('#gesture')).toBe('Mouse mode');
    expect(await page.isHidden('#camera-help')).toBe(true);

    await page.reload();
    await page.waitForFunction(() => document.getElementById('gesture')?.textContent === 'Mouse mode', null, { timeout: 30_000 });
    await page.waitForTimeout(800);
    expect(await gum(page)).toBe(0); // fresh page: zero camera requests
    expect(await page.isHidden('#camera-help')).toBe(true);
  });

  it('explicit Try camera clears the preference and does try again', async () => {
    await page.click('#btn-camera');
    await expect.poll(() => gum(page)).toBe(1);
    await expect.poll(() => page.isVisible('#camera-help')).toBe(true);
    expect(await page.evaluate(() => sessionStorage.getItem('spellcaster.mouseOnly'))).toBeNull();
  });

  it('no external requests or page errors', () => {
    expect(h.externalRequests).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  });
});

describe('fake camera: summary Escape does not silently restart the camera; Continue does', () => {
  let h: Harness;
  let page: Page;
  beforeAll(async () => {
    h = await launch({ width: 1280, height: 720 });
    await countCameraCalls(h);
    await h.addTab('Camera tab');
    page = await h.openConsole('', { reducedMotion: true });
  }, 120_000);
  afterAll(async () => h?.close());

  it('End stops the camera; Escape keeps it off; Continue turns it back on', async () => {
    expect(await gum(page)).toBe(1);
    await page.click('#btn-end');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => !!(document.getElementById('cam') as HTMLVideoElement).srcObject)).toBe(false);
    expect(await gum(page)).toBe(1);
    await page.click('#btn-end');
    await page.click('#btn-again');
    await expect.poll(() => gum(page)).toBe(2);
    await page.waitForFunction(() => document.getElementById('gesture')?.textContent === 'Raise one hand', null, { timeout: 30_000 });
  });

  it('no external requests or page errors', () => {
    expect(h.externalRequests).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  });
});

describe('tab count, empty state and honest helper copy', () => {
  let h: Harness;
  let page: Page;
  beforeAll(async () => {
    h = await launch({ width: 1366, height: 768 }, { camera: 'missing' });
    for (const t of ['Count A', 'Count B', 'Pinned keep']) await h.addTab(t);
    await h.sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ title: 'Pinned keep' });
      await chrome.tabs.update(t!.id!, { pinned: true });
    });
    page = await h.openConsole('', { reducedMotion: true });
    await page.click('#btn-dismiss');
  }, 120_000);
  afterAll(async () => h?.close());

  it('counts only closable tabs (not pinned, not the console)', async () => {
    await expect.poll(() => page.textContent('#tabs-left')).toBe('2');
    expect(await page.textContent('#tabs-left-label')).toBe('tabs to clear');
    expect(await page.textContent('.helper')).toMatch(/Banish.*closes.*Jar — Bookmark & close.*then closes.*Undo.*back.*Pinned tabs and tabs playing sound/s);
  });

  it('buttons say what they do, with keycaps and shortcuts', async () => {
    for (const [id, key] of [
      ['#btn-banish', 'Del'],
      ['#btn-jar', 'J'],
      ['#btn-undo', 'Ctrl Z'],
    ] as const) {
      expect(await page.textContent(`${id} kbd`)).toBe(key);
      expect(await page.getAttribute(id, 'aria-keyshortcuts')).toBeTruthy();
    }
    expect(await page.getAttribute('#btn-banish', 'title')).toMatch(/close/i);
    expect(await page.getAttribute('#btn-jar', 'title')).toMatch(/bookmark.*then close/i);
    expect(await page.getAttribute('#btn-undo', 'title')).toMatch(/reopen/i);
  });

  it('clearing every tab shows the empty state; Undo last brings one back', async () => {
    expect(await page.isHidden('#empty-state')).toBe(true);
    await page.focus('#scene');
    for (const t of ['Count A', 'Count B']) {
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Delete');
      await expect.poll(() => countTabs(h, t)).toBe(0);
    }
    await expect.poll(() => page.isVisible('#empty-state')).toBe(true);
    expect(await page.textContent('#tabs-left')).toBe('0');
    expect(await page.isVisible('#btn-empty-undo')).toBe(true);
    await page.click('#btn-empty-undo');
    await expect.poll(() => countTabs(h, 'Count B'), { timeout: 5000 }).toBe(1);
    await expect.poll(() => page.isHidden('#empty-state')).toBe(true);
    expect(await page.textContent('#tabs-left-label')).toBe('tab to clear');
    expect(await countTabs(h, 'Pinned keep')).toBe(1);
  });

  it('summary leads with the real total and keeps oldest-tab and ectoplasm lines', async () => {
    await page.click('#btn-end');
    expect(await page.textContent('#sum-cleared')).toBe('1'); // 2 banished, 1 undone
    expect(await page.textContent('#sum-cleared-label')).toBe('tab cleared');
    expect(await page.textContent('#sum-oldest')).toMatch(/^Count A \(/);
    expect(await page.textContent('#sum-ecto')).toBe('1');
  });
});

/**
 * Test-only hooks, installed before the console loads:
 * - __freeze(): stop delivering animation frames (layout/render), __thaw() resumes.
 * - __holdLists(): queue every listTabs response; __releaseList() applies the oldest.
 */
async function installRaceHooks(h: Harness): Promise<void> {
  await h.ctx.addInitScript(() => {
    if (!location.href.includes('console.html')) return;
    type W = Record<string, unknown>;
    const w = window as unknown as W;
    let frozen = false;
    let queued: FrameRequestCallback[] = [];
    const realRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      if (frozen) {
        queued.push(cb);
        return 0;
      }
      return realRaf(cb);
    };
    w.__freeze = () => {
      frozen = true;
    };
    // Frames waiting to run. Once ≥ 1, the frame scheduled before __freeze has run.
    w.__queued = () => queued.length;
    w.__thaw = () => {
      frozen = false;
      const q = queued;
      queued = [];
      for (const cb of q) realRaf(cb);
    };
    let hold = false;
    const held: Array<() => Promise<void>> = [];
    w.__holdLists = () => {
      hold = true;
    };
    w.__heldLists = () => held.length;
    w.__releaseList = async () => {
      const next = held.shift();
      if (next) await next();
    };
    w.__releaseAll = async () => {
      hold = false;
      while (held.length) await (held.shift() as () => Promise<void>)();
    };
    const real = chrome.runtime.sendMessage.bind(chrome.runtime) as (m: unknown) => Promise<unknown>;
    (chrome.runtime as unknown as { sendMessage: (m: unknown) => Promise<unknown> }).sendMessage = (m: unknown) => {
      const p = real(m); // the snapshot is taken now…
      if (!hold || (m as { type?: string })?.type !== 'listTabs') return p;
      return new Promise((resolve) => {
        // …but delivered only when the test says so. Resolve, then let the awaiting code run.
        held.push(async () => {
          resolve(await p);
          await new Promise((r) => setTimeout(r, 0));
        });
      });
    };
  });
}
const call = (page: Page, fn: string) => page.evaluate(async (f) => (window as unknown as Record<string, () => unknown>)[f]!(), fn);

describe('consecutive actions never target a just-closed tab', () => {
  let h: Harness;
  let page: Page;
  beforeAll(async () => {
    h = await launch({ width: 1366, height: 768 }, { camera: 'missing' });
    await installRaceHooks(h);
    for (const t of ['Race A', 'Race B', 'Race C', 'Race D']) await h.addTab(t);
    page = await h.openConsole('', { reducedMotion: true });
    await page.click('#btn-dismiss');
    await page.waitForFunction(() => document.getElementById('tabs-left')?.textContent === '4', null, { timeout: 10_000 });
  }, 120_000);
  afterAll(async () => h?.close());

  it('with rendering frozen (no new layout), Delete A then ArrowRight + Delete closes B', async () => {
    await page.focus('#scene');
    await page.keyboard.press('ArrowRight');
    expect(await page.textContent('#selection')).toBe('Selected: Race A');
    await call(page, '__freeze');
    await expect.poll(() => call(page, '__queued')).toBeGreaterThanOrEqual(1); // in-flight frame drained
    await page.keyboard.press('Delete');
    await expect.poll(() => countTabs(h, 'Race A')).toBe(0);
    await expect.poll(() => page.textContent('#score-banished')).toBe('1'); // perform() finished
    // No animation frame has run since: the rendered slots still contain A.
    await page.keyboard.press('ArrowRight');
    expect(await page.textContent('#selection')).toBe('Selected: Race B');
    await page.keyboard.press('Delete');
    await expect.poll(() => countTabs(h, 'Race B')).toBe(0);
    await expect.poll(() => page.textContent('#score-banished')).toBe('2');
    await call(page, '__thaw');
    await expect.poll(() => page.textContent('#tabs-left')).toBe('2');
  });

  it('a stale listTabs snapshot (taken before the close) cannot bring the closed tab back', async () => {
    await call(page, '__holdLists');
    // Start a refresh now: its snapshot still lists C.
    await h.sw.evaluate(() => chrome.runtime.sendMessage({ type: 'tabsChanged' }).catch(() => undefined));
    await expect.poll(() => call(page, '__heldLists')).toBe(1);
    await page.focus('#scene');
    await page.keyboard.press('ArrowRight');
    expect(await page.textContent('#selection')).toBe('Selected: Race C');
    await page.keyboard.press('Delete');
    await expect.poll(() => countTabs(h, 'Race C')).toBe(0);
    await expect.poll(() => page.textContent('#score-banished')).toBe('3');
    await call(page, '__releaseList'); // the stale snapshot (with C) is applied now
    expect(await page.textContent('#tabs-left')).toBe('1'); // C stays gone
    await page.keyboard.press('ArrowRight');
    expect(await page.textContent('#selection')).toBe('Selected: Race D');
    await page.keyboard.press('Delete');
    await expect.poll(() => countTabs(h, 'Race D')).toBe(0);
    await call(page, '__releaseAll');
    await expect.poll(() => page.isVisible('#empty-state')).toBe(true);
    expect(await page.textContent('#tabs-left')).toBe('0');
  });

  it('undo still brings a closed tab back as a ghost (new id, not hidden)', async () => {
    await page.click('#btn-empty-undo');
    await expect.poll(() => countTabs(h, 'Race D'), { timeout: 5000 }).toBe(1);
    await expect.poll(() => page.textContent('#tabs-left')).toBe('1');
    expect(await page.textContent('#score-banished')).toBe('3');
  });

  it('no external requests or page errors', () => {
    expect(h.externalRequests).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  });
});

describe('names: Jar, gestures pause, End session, points, and the practice count', () => {
  let h: Harness;
  let page: Page;
  beforeAll(async () => {
    h = await launch({ width: 1024, height: 600 });
    for (const t of ['Name A', 'Name B']) await h.addTab(t);
    page = await h.openConsole('', { reducedMotion: true });
  }, 120_000);
  afterAll(async () => h?.close());

  const nameOf = (sel: string) => page.locator(sel).evaluate((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim());

  it('Jar says what it does, in the button, its accessible name, helper and Spellbook', async () => {
    expect(await nameOf('#btn-jar')).toMatch(/^Jar — Bookmark & close/);
    expect(await page.textContent('.helper')).toMatch(/Jar — Bookmark & close/);
    expect(await page.textContent('#spellbook')).toMatch(/Jar — Bookmark & close/);
    expect(await page.textContent('.score')).toMatch(/Ectoplasm pts/);
  });

  it('Pause gestures ↔ Resume gestures keeps the camera on; End session stops it; then Summary', async () => {
    const camOn = () => page.evaluate(() => !!(document.getElementById('cam') as HTMLVideoElement).srcObject);
    expect(await nameOf('#btn-pause')).toBe('Pause gestures');
    expect(await page.getAttribute('#btn-pause', 'title')).toMatch(/camera stays on/i);
    await page.click('#btn-pause');
    expect(await nameOf('#btn-pause')).toBe('Resume gestures');
    expect(await page.textContent('#gesture')).toBe('Gestures paused');
    expect(await camOn()).toBe(true);
    await page.click('#btn-pause');
    expect(await nameOf('#btn-pause')).toBe('Pause gestures');
    expect(await nameOf('#btn-end')).toBe('End session');
    expect(await page.getAttribute('#btn-end', 'title')).toMatch(/stop the camera/i);
    await page.click('#btn-end');
    expect(await camOn()).toBe(false);
    expect(await page.textContent('#summary')).toMatch(/Ectoplasm points \(game score\)/);
    await page.keyboard.press('Escape');
    expect(await nameOf('#btn-end')).toBe('Summary');
  });

  it('practice shows "Real tabs: N (safe)" with the same N, and exit restores "N tabs to clear"', async () => {
    const pill = () => page.locator('#tabs-left-pill').evaluate((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim());
    expect(await pill()).toBe('2 tabs to clear');
    await page.click('#btn-practice');
    await expect.poll(pill).toBe('Real tabs: 2 (safe)');
    await page.click('#btn-ageing');
    expect(await pill()).toBe('Real tabs: 2 (safe)');
    expect(await page.textContent('#ageing')).toMatch(/last used, not since it was opened.*unused for 3\+ days/s);
    await page.click('#btn-practice-exit');
    await expect.poll(pill).toBe('2 tabs to clear');
  });

  it('longer labels fit at 1024x600: one button row, no truncation, header within bounds', async () => {
    const m = await page.evaluate(() => {
      const btns = [...document.querySelectorAll('.hud-bottom .buttons button')].filter((b) => !(b as HTMLElement).hidden) as HTMLElement[];
      const head = document.querySelector('.hud-top') as HTMLElement;
      return {
        rows: new Set(btns.map((b) => Math.round(b.getBoundingClientRect().top))).size,
        clipped: btns.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.id),
        headOverflow: head.scrollWidth > head.clientWidth + 1,
        headH: head.getBoundingClientRect().height,
      };
    });
    expect(m.rows).toBe(1);
    expect(m.clipped).toEqual([]);
    expect(m.headOverflow).toBe(false);
    expect(m.headH).toBeLessThanOrEqual(72);
  });
});

for (const [w, hgt] of [
  [1366, 768],
  [1280, 720],
  [1024, 600],
] as const) {
  describe(`composition at ${w}x${hgt} with 9 tabs`, () => {
    let h: Harness;
    let page: Page;
    beforeAll(async () => {
      h = await launch({ width: w, height: hgt });
      for (let i = 1; i <= 9; i++) await h.addTab(`Ghost tab ${i}`);
      page = await h.openConsole('', { reducedMotion: true });
      await page.waitForTimeout(400);
    }, 120_000);
    afterAll(async () => h?.close());

    it('ghosts use two or more rows and never touch the header, footer or jar', async () => {
      const tabs = await ghostTabs(h);
      const slots = layoutGhosts(tabs.map((t) => t.id), await fieldArea(page), 0, { reducedMotion: true });
      expect(new Set(slots.map((s) => Math.round(s.box.y))).size).toBeGreaterThanOrEqual(2);
      const header = (await page.locator('.hud-top').boundingBox()) as Box;
      const footer = (await page.locator('.hud-bottom').boundingBox()) as Box;
      const jr = jarRect({ w, h: hgt });
      const jar = { x: jr.x, y: jr.y, width: jr.w, height: jr.h };
      for (const [i, s] of slots.entries()) {
        const b = { x: s.box.x, y: s.box.y, width: s.box.w, height: s.box.h };
        for (const [name, o] of [['header', header], ['footer', footer], ['jar', jar]] as const) expect(hit(b, o), `ghost ${i} under the ${name}`).toBe(false);
        const cx = s.box.x + s.box.w / 2;
        const cy = s.box.y + s.box.w / 2;
        expect(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.id, [cx, cy])).toBe('scene');
      }
      // Tab order: reading order equals tab order.
      await page.mouse.click(slots[0]!.box.x + slots[0]!.box.w / 2, slots[0]!.box.y + slots[0]!.box.w / 2);
      expect(await page.textContent('#selection')).toBe(`Selected: ${tabs[0]!.title}`);
    });

    it('header and footer fit on their rows without wrapping or overflowing', async () => {
      const m = await page.evaluate(() => {
        const head = document.querySelector('.hud-top') as HTMLElement;
        const btns = document.querySelector('.hud-bottom .buttons') as HTMLElement;
        const ys = [...btns.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => Math.round(b.getBoundingClientRect().top));
        return { headH: head.getBoundingClientRect().height, headOverflow: head.scrollWidth > head.clientWidth + 1, buttonRows: new Set(ys).size };
      });
      expect(m.headH).toBeLessThanOrEqual(72);
      expect(m.headOverflow).toBe(false);
      expect(m.buttonRows).toBe(1);
    });

    it('no external requests or page errors', () => {
      expect(h.externalRequests).toEqual([]);
      expect(h.pageErrors).toEqual([]);
    });
  });
}
