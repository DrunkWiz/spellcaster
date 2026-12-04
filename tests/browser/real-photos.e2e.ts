// REAL photos (official MediaPipe test assets, see tests/fixtures/mediapipe/
// SOURCES.md) fed to Chromium as the camera, through the bundled
// HandLandmarker and the app's own classifier and state machine. Results are
// read from the existing tuning panel (?debug=1) and the HUD.
//
// What this is: a still photo repeated as every camera frame (no motion).
// What this is not: a webcam test. Motion gestures (flick, drag-to-jar by
// hand) cannot be shown with a still image, and no licence-traceable real
// pinch photo exists in the set.

import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countTabs, launch, type Harness } from './harness';
import type { Page } from 'playwright';

const photo = (f: string) => resolve(import.meta.dirname, '../fixtures/mediapipe', f);
const readout = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('#tuning .tuning-live div')].map((d) => [d.querySelector('dt')!.textContent!, d.querySelector('dd')!.textContent!]),
    ),
  );

async function withPhoto(file: string, fn: (h: Harness, page: Page) => Promise<void>) {
  const h = await launch({ width: 1280, height: 800 }, { camera: { photo: photo(file) } });
  try {
    await h.addTab('Disposable tab A');
    await h.addTab('Disposable tab B');
    const page = await h.openConsole('&debug=1', { reducedMotion: true });
    // Wait for the model to report a hand from the photo.
    await expect.poll(() => readout(page).then((r) => r['Pose'] ?? ''), { timeout: 20_000 }).not.toMatch(/no hand|^–?$/);
    await fn(h, page);
    expect(h.externalRequests).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
}

/** Mouse: pause tracking, banish "Disposable tab A", resume. Returns once the tab is closed. */
async function banishWhilePaused(h: Harness, page: Page) {
  await page.click('#btn-pause');
  await page.focus('#scene');
  for (let i = 0; i < 4 && (await page.textContent('#selection')) !== 'Selected: Disposable tab A'; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await expect.poll(() => countTabs(h, 'Disposable tab A')).toBe(0);
  await page.click('#btn-pause'); // resume
}

describe('real photos through the bundled HandLandmarker (still image, not a webcam)', () => {
  it('pointing_up.jpg → Point, with the reticle shown and no action', async () => {
    await withPhoto('pointing_up.jpg', async (_h, page) => {
      const r = await readout(page);
      console.log('[measured] pointing_up.jpg', JSON.stringify(r));
      expect(r['Pose']).toBe('point');
      expect(r['Index tip/pip']).toMatch(/extended$/);
      expect(await page.textContent('#gesture')).toBe('Point');
      expect(await page.textContent('#score-banished')).toBe('0');
    });
  });

  it('fist.jpg → Fist; held, it undoes the last banish (once)', async () => {
    await withPhoto('fist.jpg', async (h, page) => {
      const r = await readout(page);
      console.log('[measured] fist.jpg', JSON.stringify(r));
      expect(r['Pose']).toBe('fist');
      expect(r['Thumb gap to fingers']).toMatch(/tucked$/);
      // The first 0.6 s hold fires while nothing has been done yet.
      await expect.poll(() => page.textContent('#toast'), { timeout: 5000 }).toContain('Nothing to undo');
      // Pausing resets the hold; after Resume the still-held fist counts again.
      // (Timing here starts during the pause: SIMULATED by the still photo.)
      await banishWhilePaused(h, page);
      await expect.poll(() => countTabs(h, 'Disposable tab A'), { timeout: 5000 }).toBe(1);
      await expect.poll(() => page.textContent('#score-banished')).toBe('0');
      await page.waitForTimeout(1500);
      expect(await countTabs(h, 'Disposable tab B')).toBe(1); // only one undo per hold
    });
  });

  it('thumb_up.jpg → not a fist: a held thumbs-up never undoes (regression)', async () => {
    await withPhoto('thumb_up.jpg', async (h, page) => {
      const r = await readout(page);
      console.log('[measured] thumb_up.jpg', JSON.stringify(r));
      expect(r['Pose']).toBe('none');
      expect(r['Thumb gap to fingers']).toMatch(/raised$/);
      await banishWhilePaused(h, page);
      await page.waitForTimeout(2500);
      expect(await countTabs(h, 'Disposable tab A')).toBe(0);
      expect(await page.textContent('#score-banished')).toBe('1');
    });
  });

  it('right_hands.jpg → Open palm; held 1 s it pauses tracking (once)', async () => {
    await withPhoto('right_hands.jpg', async (_h, page) => {
      const r = await readout(page);
      console.log('[measured] right_hands.jpg', JSON.stringify(r));
      expect(r['Pose']).toMatch(/^palm/);
      await expect.poll(() => page.textContent('#gesture'), { timeout: 5000 }).toBe('Gestures paused');
      expect(await page.getAttribute('#btn-pause', 'aria-pressed')).toBe('true');
      await page.waitForTimeout(2000);
      expect(await page.textContent('#gesture')).toBe('Gestures paused'); // a still palm toggles once, not repeatedly
    });
  });

  it('victory.jpg → no spell (not a Spellcaster gesture)', async () => {
    await withPhoto('victory.jpg', async (_h, page) => {
      const r = await readout(page);
      console.log('[measured] victory.jpg', JSON.stringify(r));
      expect(r['Pose']).toBe('none');
      expect(await page.textContent('#gesture')).toBe('No spell');
    });
  });
});
