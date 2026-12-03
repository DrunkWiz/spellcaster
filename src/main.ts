// Console entry point: wires camera, tracker, pure core, renderer, HUD and
// the background together. netguard must be imported first.
import './shell/netguard';

import { hashString, pointInRect, type Point, type Rect } from './core/geometry';
import {
  cancelHold,
  initialState,
  setPaused,
  step,
  type InteractionEvent,
  type World,
} from './core/interaction';
import { jarRect, layoutGhosts, playArea, truncateTitle, type GhostSlot } from './core/layout';
import { ECTOPLASM, formatAge, rotLevel, tabAgeMs } from './core/rot';
import { EMPTY_SCORE, dropLast, lastEntry, record, summarize, undoLast, type ActionKind } from './core/score';
import { CameraError, startCamera, stopCamera, toView, viewTransform, watchCameraPermission } from './shell/camera';
import { Hud, POSE_NAMES } from './shell/hud';
import { isBroadcast, send, type GhostTab } from './shell/messages';
import { PointerControl } from './shell/pointer';
import { renderScene, type GhostView } from './shell/render';
import { Sound } from './shell/sound';
import { createTracker, type Tracker } from './shell/tracker';

// ---------- Setup ----------

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
const video = document.getElementById('cam') as HTMLVideoElement;

const windowParam = Number.parseInt(new URLSearchParams(location.search).get('window') ?? '', 10);
const windowId = Number.isSafeInteger(windowParam) && windowParam >= 0 ? windowParam : null;

const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotion = motionQuery.matches;
motionQuery.addEventListener('change', () => {
  reducedMotion = motionQuery.matches;
});

let tabs: GhostTab[] = [];
let tabsById = new Map<string, GhostTab>();
let score = EMPTY_SCORE;
let ix = initialState();
let tracker: Tracker | null = null;
let cameraOn = false;
let ended = false;
let undoBusy = false;
let slots: GhostSlot[] = [];
let jar: Rect = { x: 0, y: 0, w: 0, h: 0 };
const pending = new Set<string>();
const favicons = new Map<string, HTMLImageElement>();
const sound = new Sound();

const world: World = {
  hitTest: (p) => hitTest(p),
  inJar: (p) => inJar(p),
};

function hitTest(p: Point): string | null {
  const pad = 8;
  for (let i = slots.length - 1; i >= 0; i--) {
    const s = slots[i] as GhostSlot;
    const b = s.box;
    if (pointInRect(p, { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad })) return s.id;
  }
  return null;
}

function inJar(p: Point): boolean {
  const pad = 16;
  return pointInRect(p, { x: jar.x - pad, y: jar.y - pad, w: jar.w + 2 * pad, h: jar.h + 2 * pad });
}

const hud = new Hud({
  onBanish: () => {
    if (pointer.selected) void perform('banish', pointer.selected);
  },
  onJar: () => {
    if (pointer.selected) void perform('jar', pointer.selected);
  },
  onUndo: () => void performUndo(),
  onPause: () => togglePause(),
  onSound: () => {
    sound.enabled = !sound.enabled;
    hud.setSound(sound.enabled);
  },
  onEnd: () => endHunt(),
  onRetryCamera: () => void startHunt(),
  onHuntAgain: () => {
    if (ended) void startHunt();
  },
});

const pointer = new PointerControl(canvas, {
  hitTest,
  inJar,
  ids: () => slots.map((s) => s.id),
  canDrag: (id) => ix.heldId !== id && !pending.has(id),
  onSelect: (id) => hud.setSelection(id ? (tabsById.get(id)?.title ?? null) : null),
  onBanish: () => {
    if (pointer.selected) void perform('banish', pointer.selected);
  },
  onJar: (id) => void perform('jar', id),
  onUndo: () => void performUndo(),
  onUserGesture: () => sound.unlock(),
});
document.addEventListener('pointerdown', () => sound.unlock(), { capture: true });

// ---------- Tabs ----------

let refreshing = false;
let refreshAgain = false;

async function refreshTabs(): Promise<void> {
  if (windowId === null) return;
  if (refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = true;
  try {
    const res = await send({ type: 'listTabs', windowId });
    if (!res.ok) {
      hud.toast(res.error);
      return;
    }
    tabs = [...res.tabs].sort((a, b) => a.index - b.index);
    tabsById = new Map(tabs.map((t) => [String(t.id), t]));
    for (const id of [pointer.selected, pointer.drag?.id]) if (id && !tabsById.has(id)) pointer.forget(id);
    if (ix.heldId && !tabsById.has(ix.heldId)) ix = cancelHold(ix).state;
    if (pointer.selected) hud.setSelection(tabsById.get(pointer.selected)?.title ?? null);
  } finally {
    refreshing = false;
    if (refreshAgain) {
      refreshAgain = false;
      void refreshTabs();
    }
  }
}

chrome.runtime.onMessage.addListener((msg: unknown) => {
  if (isBroadcast(msg)) void refreshTabs();
});
setInterval(() => void refreshTabs(), 5000);

function visibleTabs(): GhostTab[] {
  return tabs.filter((t) => !pending.has(String(t.id)));
}

// ---------- Actions ----------

async function perform(kind: ActionKind, id: string): Promise<void> {
  const tab = tabsById.get(id);
  if (!tab || pending.has(id) || windowId === null) return;
  pending.add(id);
  pointer.forget(id);
  const now = Date.now();
  const ageMs = tabAgeMs(tab.lastAccessed, now);
  const level = rotLevel(tab.lastAccessed, now);
  const res = await send({ type: kind, windowId, tabId: tab.id });
  pending.delete(id);
  if (!res.ok) {
    sound.play('error');
    hud.toast(res.error);
    void refreshTabs();
    return;
  }
  score = record(score, {
    kind,
    tabId: tab.id,
    title: tab.title,
    ageMs,
    ectoplasm: ECTOPLASM[level],
    ...(res.sessionId ? { sessionId: res.sessionId } : {}),
    ...(res.bookmarkId ? { bookmarkId: res.bookmarkId } : {}),
  });
  tabs = tabs.filter((t) => t.id !== tab.id);
  tabsById.delete(id);
  hud.setScore(score);
  sound.play(kind);
  const verb = kind === 'banish' ? 'Banished' : 'Jarred';
  hud.announce(`${verb} ${tab.title}. +${ECTOPLASM[level]} ectoplasm. Undo with a fist or Ctrl+Z.`);
  void refreshTabs();
}

async function performUndo(): Promise<void> {
  if (undoBusy) return;
  const entry = lastEntry(score);
  if (!entry) {
    hud.toast('Nothing to undo.');
    return;
  }
  if (!entry.sessionId) {
    score = dropLast(score).score;
    hud.setScore(score);
    hud.toast('Chrome did not keep that tab, so it cannot return.');
    return;
  }
  undoBusy = true;
  const res = await send({
    type: 'undo',
    sessionId: entry.sessionId,
    ...(entry.bookmarkId ? { bookmarkId: entry.bookmarkId } : {}),
  });
  undoBusy = false;
  if (res.ok) {
    score = undoLast(score).score;
    sound.play('undo');
    hud.announce(`${entry.title} returned. -${entry.ectoplasm} ectoplasm.`);
  } else {
    score = dropLast(score).score;
    sound.play('error');
    hud.toast(res.error);
  }
  hud.setScore(score);
  void refreshTabs();
}

function togglePause(): void {
  ix = setPaused(ix, !ix.paused).state;
  hud.setPaused(ix.paused);
  sound.play('pause');
}

function handleEvents(events: readonly InteractionEvent[]): void {
  for (const e of events) {
    switch (e.type) {
      case 'grab':
        if (!tabsById.has(e.id) || pending.has(e.id) || pointer.drag?.id === e.id) ix = cancelHold(ix).state;
        else sound.play('grab');
        break;
      case 'banish':
      case 'jar':
        void perform(e.type, e.id);
        break;
      case 'undo':
        void performUndo();
        break;
      case 'togglePause':
        hud.setPaused(e.paused);
        sound.play('pause');
        hud.announce(e.paused ? 'Tracking paused.' : 'Tracking resumed.');
        break;
      case 'trackingLost':
        hud.announce('Tracking lost.');
        break;
      case 'release':
      case 'trackingFound':
        break;
    }
  }
}

// ---------- Camera and tracker ----------

async function startHunt(): Promise<void> {
  ended = false;
  ix = initialState();
  hud.setPaused(false);
  hud.setGesture('Waking the mirror…');
  const trackerP = tracker ? Promise.resolve(tracker) : createTracker();
  try {
    await startCamera(video);
    cameraOn = true;
    hud.hideCameraHelp();
  } catch (e) {
    cameraOn = false;
    hud.showCameraHelp(e instanceof CameraError ? e.kind : 'other', e instanceof Error ? e.message : undefined);
  }
  try {
    tracker = await trackerP;
  } catch (e) {
    console.error('Spellcaster: tracker failed to load', e);
    if (cameraOn) hud.showCameraHelp('tracker', e instanceof Error ? e.message : String(e));
  }
}

function endHunt(): void {
  ended = true;
  cameraOn = false;
  stopCamera(video);
  ix = initialState();
  hud.showSummary(summarize(score));
}

void watchCameraPermission((state) => {
  if (state === 'granted' && !cameraOn && !ended) void startHunt();
});

// ---------- Frame loop ----------

let cssW = 0;
let cssH = 0;
function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w === cssW && h === cssH && canvas.width === Math.round(w * dpr)) return;
  cssW = w;
  cssH = h;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function faviconImage(url: string | null): HTMLImageElement | null {
  if (!url) return null;
  let img = favicons.get(url);
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    img.src = url;
    favicons.set(url, img);
  }
  return img;
}

function sigilFor(tab: GhostTab): string {
  try {
    const host = new URL(tab.url).hostname.replace(/^www\./, '');
    const ch = Array.from(host || tab.title)[0];
    return (ch ?? '?').toUpperCase();
  } catch {
    return (Array.from(tab.title)[0] ?? '?').toUpperCase();
  }
}

let trackerErrors = 0;

function updateHudText(): void {
  if (!cameraOn) {
    hud.setGesture(ended ? 'Ended' : 'Mouse mode');
    hud.setStatus(ended ? '' : 'Camera off. Click ghosts instead.');
    return;
  }
  if (!tracker) {
    hud.setGesture('Summoning the tracker…');
    hud.setStatus('');
    return;
  }
  if (ix.paused) {
    hud.setGesture('Paused');
    hud.setStatus('Hold an open palm for 1 s to resume');
    return;
  }
  if (ix.lastSeenMs === null) {
    hud.setGesture('Raise one hand');
    hud.setStatus('');
    return;
  }
  if (ix.trackingLost) {
    hud.setGesture('Tracking lost');
    hud.setStatus('Show one hand to the camera');
    return;
  }
  hud.setGesture(POSE_NAMES[ix.pose]);
  let status = '';
  if (ix.phase === 'holding') status = ix.overJar ? 'Let go to jar it' : 'Flick to banish, or drop in the jar';
  else if (ix.poseHold && !ix.poseHold.fired) status = ix.poseHold.pose === 'fist' ? 'Hold to undo…' : 'Hold to pause…';
  else if (ix.phase === 'aiming') status = ix.hoverId ? 'Pinch to grab' : 'Aim at a ghost';
  hud.setStatus(status);
}

function frame(): void {
  resize();
  const perfNow = performance.now();
  const wallNow = Date.now();
  const vp = { w: cssW, h: cssH };
  jar = jarRect(vp);
  const visible = visibleTabs();
  slots = layoutGhosts(
    visible.map((t) => String(t.id)),
    playArea(vp),
    perfNow,
    { reducedMotion },
  );

  let transform = null;
  if (cameraOn && video.videoWidth > 0) transform = viewTransform(video.videoWidth, video.videoHeight, vp.w, vp.h);
  if (cameraOn && tracker && transform && !ended) {
    try {
      const raw = tracker.detect(video, perfNow);
      if (raw !== undefined) {
        const hand = raw ? { landmarks: toView(transform, raw.landmarks), confidence: raw.confidence } : null;
        const r = step(ix, { nowMs: perfNow, hand }, world);
        ix = r.state;
        handleEvents(r.events);
      }
      trackerErrors = 0;
    } catch (e) {
      if (++trackerErrors === 30) {
        console.error('Spellcaster: tracker keeps failing', e);
        hud.showCameraHelp('tracker', e instanceof Error ? e.message : String(e));
      }
    }
  }

  const drag = pointer.drag;
  const ghosts: GhostView[] = slots.map((s) => {
    const tab = tabsById.get(s.id) as GhostTab;
    const age = tabAgeMs(tab.lastAccessed, wallNow);
    const rot = rotLevel(tab.lastAccessed, wallNow);
    const heldAt =
      ix.heldId === s.id && ix.heldPoint ? ix.heldPoint : drag?.id === s.id && drag.moved ? drag.at : null;
    return {
      id: s.id,
      label: truncateTitle(tab.title),
      tag: Number.isFinite(age) ? `${rot} · ${formatAge(age)}` : `${rot} · age unknown`,
      rot,
      box: s.box,
      favicon: faviconImage(tab.favIconUrl),
      sigil: sigilFor(tab),
      seed: hashString(s.id),
      selected: pointer.selected === s.id,
      hovered: ix.hoverId === s.id,
      heldAt,
    };
  });

  renderScene(ctx, {
    w: vp.w,
    h: vp.h,
    nowMs: perfNow,
    reducedMotion,
    feed: transform ? { video, transform } : null,
    ghosts,
    jar,
    jarHot: (ix.phase === 'holding' && ix.overJar) || (!!drag?.moved && inJar(drag.at)),
    reticle: cameraOn ? ix.reticle : null,
    beamFrom: cameraOn ? ix.beamFrom : null,
    holding: ix.phase === 'holding',
    paused: ix.paused,
  });
  updateHudText();
  requestAnimationFrame(frame);
}

// ---------- Go ----------

hud.setScore(score);
hud.setSelection(null);
hud.setSound(sound.enabled);
if (windowId === null) hud.toast('Open Spellcaster from its toolbar icon to haunt a window.', 8000);
void refreshTabs();
void startHunt();
requestAnimationFrame(frame);
