// End-to-end checks of the built extension in an isolated Chromium profile.
// The steps share one profile and run in order, using only disposable data:
// tabs. See harness.ts for the isolation rules and the no-real-hand limit.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jarRect, layoutGhosts } from '../../src/core/layout';
import { countTabs, ghostTabs, launch, type Harness, fieldArea } from './harness';
import type { Page } from 'playwright';

let h: Harness;
let page: Page;
let audible = false;

const score = async () => ({
  b: await page.textContent('#score-banished'),
  j: await page.textContent('#score-jarred'),
  e: await page.textContent('#score-ecto'),
});
const selectTitle = async (t: string) => {
  await page.focus('#scene');
  for (let i = 0; i < 12 && (await page.textContent('#selection')) !== `Selected: ${t}`; i++) await page.keyboard.press('ArrowRight');
  expect(await page.textContent('#selection')).toBe(`Selected: ${t}`);
};

beforeAll(async () => {
  h = await launch();
  await h.addTab('Alpha recipe notes');
  await h.addTab('Bravo quarterly report that has a very long title indeed');
  await h.addTab('Charlie');
  await h.addTab('Pinned mail');
  await h.addTab(
    'Audible radio',
    '<script>const c=new AudioContext();const o=c.createOscillator();const g=c.createGain();g.gain.value=0.2;o.connect(g).connect(c.destination);o.start();</script>',
  );
  await h.sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ title: 'Pinned mail' });
    await chrome.tabs.update(t!.id!, { pinned: true });
  });
  await new Promise((r) => setTimeout(r, 1500));
  audible = await h.sw.evaluate(async () => !!(await chrome.tabs.query({ title: 'Audible radio' }))[0]?.audible);
  page = await h.openConsole('', { reducedMotion: true });
}, 120_000);

afterAll(async () => {
  await h?.close();
});

describe('Spellcaster extension (fake camera, disposable profile)', () => {
  it('starts the fake camera and loads MediaPipe from the extension under the CSP', async () => {
    expect(await page.textContent('#gesture')).toBe('Raise one hand');
    expect(await page.isHidden('#camera-help')).toBe(true);
    expect(await page.textContent('.privacy')).toContain('Video never leaves this device.');
  });

  it('shows ghosts for normal tabs only (pinned, console and audible tabs excluded)', async () => {
    await page.focus('#scene');
    const titles = new Set<string>();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('ArrowRight');
      titles.add(((await page.textContent('#selection')) ?? '').replace('Selected: ', ''));
    }
    expect([...titles]).toContain('Charlie');
    expect([...titles]).toContain('Alpha recipe notes');
    expect([...titles].some((t) => t.includes('Pinned'))).toBe(false);
    expect([...titles].some((t) => t.includes('Spellcaster'))).toBe(false);
    // Headless Chromium mutes audio, so the tab may never report audible.
    if (audible) expect([...titles].some((t) => t.includes('Audible'))).toBe(false);
    else console.warn('[browser] audible-tab protection not exercised: Chromium did not report the tab as audible.');
  });

  it('Delete banishes, Ctrl+Z restores via chrome.sessions and keeps the console in front', async () => {
    await selectTitle('Charlie');
    await page.keyboard.press('Delete');
    await expect.poll(() => countTabs(h, 'Charlie')).toBe(0);
    await expect.poll(score).toEqual({ b: '1', j: '0', e: '1' });
    await page.keyboard.press('Control+z');
    await expect.poll(() => countTabs(h, 'Charlie'), { timeout: 5000 }).toBe(1);
    await expect.poll(score).toEqual({ b: '0', j: '0', e: '0' });
    const active = await h.sw.evaluate(async (wid) => (await chrome.tabs.query({ windowId: wid, active: true }))[0]?.url ?? '', h.windowId);
    expect(active).toContain('console.html');
  });

  it('J jars into a "Spellcaster Jar" folder; Undo restores and removes the bookmark', async () => {
    await selectTitle('Alpha recipe notes');
    await page.keyboard.press('j');
    await expect.poll(() => countTabs(h, 'Alpha recipe notes')).toBe(0);
    const jar = await h.sw.evaluate(async () => {
      const folders = (await chrome.bookmarks.search({ title: 'Spellcaster Jar' })).filter((n) => !n.url);
      const kids = folders[0] ? await chrome.bookmarks.getChildren(folders[0].id) : [];
      return { folders: folders.length, kids: kids.map((k) => k.title) };
    });
    expect(jar).toEqual({ folders: 1, kids: ['Alpha recipe notes'] });
    expect((await score()).j).toBe('1');
    await page.click('#btn-undo');
    await expect.poll(() => countTabs(h, 'Alpha recipe notes'), { timeout: 5000 }).toBe(1);
    const left = await h.sw.evaluate(async () => {
      const f = (await chrome.bookmarks.search({ title: 'Spellcaster Jar' })).filter((n) => !n.url)[0]!;
      return (await chrome.bookmarks.getChildren(f.id)).length;
    });
    expect(left).toBe(0);
  });

  it('the background refuses protected tabs and malformed requests', async () => {
    const pinnedId = await h.sw.evaluate(async () => (await chrome.tabs.query({ title: 'Pinned mail' }))[0]!.id!);
    const refused = await page.evaluate(([wid, tid]) => chrome.runtime.sendMessage({ type: 'banish', windowId: wid, tabId: tid }), [h.windowId, pinnedId]);
    expect(refused).toMatchObject({ ok: false });
    expect(await countTabs(h, 'Pinned mail')).toBe(1);
    const bad = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'banish', windowId: 'x', tabId: -1 }));
    expect(bad).toMatchObject({ ok: false });
  });

  it('mouse: dragging a ghost onto the jar jars it; click + Banish closes', async () => {
    await page.waitForTimeout(600);
    const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    const ids = await ghostTabs(h);
    const s0 = layoutGhosts(ids.map((i) => i.id), await fieldArea(page), 0, { reducedMotion: true })[0]!;
    const jr = jarRect(vp);
    const from = { x: s0.box.x + s0.box.w / 2, y: s0.box.y + s0.box.w / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 30, { steps: 5 });
    await page.mouse.move(jr.x + jr.w / 2, jr.y + jr.h / 2, { steps: 20 });
    await page.mouse.up();
    await expect.poll(() => countTabs(h, ids[0]!.title)).toBe(0);
    expect((await score()).j).toBe('1');

    const rest = ids.slice(1);
    await page.waitForTimeout(400);
    const s1 = layoutGhosts(rest.map((i) => i.id), await fieldArea(page), 0, { reducedMotion: true })[0]!;
    await page.mouse.click(s1.box.x + s1.box.w / 2, s1.box.y + s1.box.w / 2);
    expect(await page.textContent('#selection')).toBe(`Selected: ${rest[0]!.title}`);
    await page.click('#btn-banish');
    await expect.poll(() => countTabs(h, rest[0]!.title)).toBe(0);
  });

  it('End shows the summary and stops the camera', async () => {
    await page.click('#btn-end');
    const sum = await page.evaluate(() => ({
      open: (document.getElementById('summary') as HTMLDialogElement).open,
      cleared: document.getElementById('sum-cleared')!.textContent,
      oldest: document.getElementById('sum-oldest')!.textContent,
      camera: !!(document.getElementById('cam') as HTMLVideoElement).srcObject,
    }));
    expect(sum.open).toBe(true);
    expect(sum.cleared).toBe('2');
    expect(sum.camera).toBe(false);
    expect(sum.oldest).toMatch(/\((last used just now|\d+ (min|h|d) old)\)$/);
    expect(sum.oldest).not.toContain('just now old');
  });

  it('makes no external network requests and has no CSP violations or page errors', () => {
    expect(h.externalRequests).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  });
});
