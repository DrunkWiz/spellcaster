// Shared setup for the browser checks (npm run test:browser).
//
// Isolation guarantees:
// - Launches Playwright's own Chromium build, never the user's Chrome.
// - Uses a brand-new temporary profile directory (and temporary HOME / XDG
//   dirs), deleted afterwards, so no real tabs, bookmarks, history or
//   settings are visible or touched.
// - Camera input is Chromium's synthetic test pattern
//   (--use-fake-device-for-media-stream); no real webcam is opened.
// - Every tab the checks close, jar or restore is a data: URL created by the
//   checks inside that temporary profile.
//
// Limit: the fake camera shows no hand, so these checks cannot validate
// real-hand recognition or gesture thresholds.

import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContext, type Page, type Worker } from 'playwright';

export const DIST = resolve(import.meta.dirname, '../../dist');

export interface Harness {
  readonly ctx: BrowserContext;
  readonly sw: Worker;
  readonly extId: string;
  readonly windowId: number;
  /** Non-extension, non-data network requests seen anywhere in the profile. */
  readonly externalRequests: string[];
  /** Page errors and CSP violations from console pages. */
  readonly pageErrors: string[];
  /** Opens the console and waits until the camera/tracker start-up has settled (unless waitFor is 'none'). */
  openConsole(query?: string, opts?: { reducedMotion?: boolean; waitFor?: 'ready' | 'none' }): Promise<Page>;
  /** Opens a disposable data: URL tab with the given title in the test window. */
  addTab(title: string, body?: string): Promise<Page>;
  close(): Promise<void>;
}

export interface LaunchOptions {
  /**
   * - 'fake' (default): Chromium's synthetic test pattern, permission granted.
   * - { photo }: a real JPEG shown as a still camera frame (MJPEG file capture).
   * - 'denied': a fake camera exists, but permission prompts are auto-denied.
   * - 'missing': no camera device at all.
   */
  readonly camera?: 'fake' | 'denied' | 'missing' | { readonly photo: string };
  /** Let real tab audio play (Playwright mutes it by default). */
  readonly unmuteAudio?: boolean;
}

export async function launch(viewport = { width: 1280, height: 800 }, opts: LaunchOptions = {}): Promise<Harness> {
  if (!existsSync(join(DIST, 'manifest.json'))) throw new Error('dist/ is missing: run "npm run build" first (npm run test:browser does this).');
  const root = mkdtempSync(join(tmpdir(), 'spellcaster-browser-'));
  const profile = join(root, 'profile');
  const home = join(root, 'home');
  const camera = opts.camera ?? 'fake';
  const cameraArgs: string[] = [];
  if (camera === 'fake') cameraArgs.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream');
  else if (camera === 'denied') cameraArgs.push('--use-fake-device-for-media-stream', '--deny-permission-prompts');
  else if (camera === 'missing') cameraArgs.push('--use-fake-ui-for-media-stream'); // no device in headless
  else {
    // Chromium reads an MJPEG file as the camera. A single baseline JPEG is a
    // one-frame MJPEG stream, repeated as a still image.
    const mjpeg = join(root, 'camera.mjpeg');
    copyFileSync(camera.photo, mjpeg);
    cameraArgs.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${mjpeg}`);
  }
  const args = [
    `--disable-extensions-except=${DIST}`,
    `--load-extension=${DIST}`,
    ...cameraArgs,
    '--autoplay-policy=no-user-gesture-required',
    '--no-first-run',
    '--no-default-browser-check',
  ];
  // Some Linux containers can't use Chromium's zygote process.
  if (process.platform === 'linux') args.push('--no-zygote');
  let ctx: BrowserContext;
  try {
    ctx = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      viewport,
      ...(opts.unmuteAudio ? { ignoreDefaultArgs: ['--mute-audio'] } : {}),
      env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_CACHE_HOME: join(home, '.cache') },
      args,
    });
  } catch (e) {
    rmSync(root, { recursive: true, force: true });
    const msg = e instanceof Error ? e.message : String(e);
    if (/Executable doesn't exist|browserType\.launch/.test(msg)) {
      throw new Error(`Playwright's Chromium is not installed. Run: npx playwright install chromium\n${msg}`);
    }
    throw e;
  }

  const externalRequests: string[] = [];
  ctx.on('request', (r) => {
    const u = r.url();
    if (!/^(chrome-extension|data|about|blob):/.test(u)) externalRequests.push(u);
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const extId = new URL(sw.url()).host;
  const windowId = await sw.evaluate(async () => (await chrome.windows.getAll())[0]!.id!);
  const pageErrors: string[] = [];

  return {
    ctx,
    sw,
    extId,
    windowId,
    externalRequests,
    pageErrors,
    async openConsole(query = '', o = {}) {
      const page = await ctx.newPage();
      if (o.reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
      page.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (/Content Security Policy|Refused to/i.test(m.text())) pageErrors.push(`csp: ${m.text()}`);
      });
      await page.goto(`chrome-extension://${extId}/console.html?window=${windowId}${query}`);
      await page.bringToFront();
      if (o.waitFor !== 'none') {
        if (camera === 'denied' || camera === 'missing') {
          // Ready = the start attempt failed for real: help panel shown AND mouse mode.
          await page.waitForFunction(
            () => !(document.getElementById('camera-help') as HTMLElement).hidden && document.getElementById('gesture')?.textContent === 'Mouse mode',
            null,
            { timeout: 60_000 },
          );
        } else {
          // Ready = a live stream is playing AND the tracker has loaded and reported a state.
          // "Mouse mode" never counts here: in these modes it would mean the camera failed.
          await page.waitForFunction(
            () => {
              const v = document.getElementById('cam') as HTMLVideoElement;
              const g = document.getElementById('gesture')?.textContent ?? '';
              const live = v.srcObject instanceof MediaStream && v.videoWidth > 0 && !v.paused;
              const settled = g !== '' && !/^(Starting|Waking|Summoning|Mouse mode)/.test(g);
              return live && settled;
            },
            null,
            { timeout: 60_000 },
          );
        }
      }
      return page;
    },
    async addTab(title, body = 'x') {
      const blank = ctx.pages().find((p) => p.url() === 'about:blank');
      const p = blank ?? (await ctx.newPage());
      await p.goto(`data:text/html,<title>${encodeURIComponent(title)}</title>${body}`);
      return p;
    },
    async close() {
      await ctx.close().catch(() => undefined);
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** Number of tabs with this exact title in the test profile. */
export function countTabs(h: Harness, title: string): Promise<number> {
  return h.sw.evaluate(async (t) => (await chrome.tabs.query({ title: t })).length, title);
}

/** Closable tabs in display order, exactly as the background lists them. */
export function ghostTabs(h: Harness): Promise<{ id: string; title: string }[]> {
  return h.sw.evaluate(async (wid) => {
    const tabs = await chrome.tabs.query({ windowId: wid });
    return tabs
      .filter((t) => !t.pinned && !t.audible && !(t.url ?? '').startsWith('chrome-extension://'))
      .sort((a, b) => a.index - b.index)
      .map((t) => ({ id: String(t.id), title: t.title ?? '' }));
  }, h.windowId);
}

/**
 * The ghost field the app actually laid out this frame (data-field="x,y,w,h"
 * on #scene), which accounts for the real header, help banner, footer and
 * tuning panel. Use it with layoutGhosts(..., reducedMotion: true) to aim clicks.
 */
export async function fieldArea(page: Page): Promise<{ x: number; y: number; w: number; h: number }> {
  const raw = await page.waitForFunction(() => document.getElementById('scene')?.dataset.field ?? '', null, { timeout: 5000 });
  const [x, y, w, h] = String(await raw.jsonValue()).split(',').map(Number) as [number, number, number, number];
  return { x, y, w, h };
}
