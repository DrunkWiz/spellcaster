// Console entry point: wires camera, tracker, pure core, renderer, HUD and
// the background together. netguard must be imported first.
import './shell/netguard';

import { hashString, pointInRect, type Point, type Rect } from './core/geometry';
import { focusFeedback, holdProgress, releaseProgress, type Focus, type HoldProgress } from './core/feedback';
import {
  cancelHold,
  initialState,
  resetForModeSwitch,
  setPaused,
  step,
  type InteractionEvent,
  type World,
} from './core/interaction';
import {
  ageingSamples,
  initialPractice,
  PRACTICE_GHOST_ID,
  PRACTICE_GHOST_TAG,
  PRACTICE_GHOST_TITLE,
  practiceStep,
  practiceView,
  type PracticeEvent,
  type PracticeInput,
} from './core/practice';
import { handFeatures, pinchState, poseFromFeatures } from './core/gestures';
import { jarRect, layoutGhosts, playArea, truncateTitle, type GhostSlot } from './core/layout';
import { ECTOPLASM, formatAge, rotLevel, tabAgeMs } from './core/rot';
import { EMPTY_SCORE, dropLast, lastEntry, record, summarize, undoLast, type ActionKind } from './core/score';
import { CameraError, startCamera, stopCamera, toView, viewTransform, watchCameraPermission } from './shell/camera';
import { loadThresholds, SpeedMeter, TuningPanel } from './shell/debug';
import { Hud, POSE_NAMES } from './shell/hud';
import { isBroadcast, send, type GhostTab } from './shell/messages';
import { PointerControl } from './shell/pointer';
import { burst, renderScene, type GhostView } from './shell/render';
import { Sound } from './shell/sound';
import { createTracker, type Tracker } from './shell/tracker';

// ---------- Setup ----------

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
const video = document.getElementById('cam') as HTMLVideoElement;
const bottomHud = document.querySelector('.hud-bottom') as HTMLElement;
const topHud = document.querySelector('.hud-top') as HTMLElement;
const cameraHelp = document.getElementById('camera-help') as HTMLElement;
const practiceBar = document.getElementById('practice-bar') as HTMLElement;

const cssVars = new Map<string, number>();
/** Sets a px CSS variable on :root, only when it changes. */
function setVar(name: string, px: number): void {
  const v = Math.round(px);
  if (cssVars.get(name) === v) return;
  cssVars.set(name, v);
  document.documentElement.style.setProperty(name, `${v}px`);
}
/** Lets overlays (the tuning panel) start where the ghost field starts. */
function setFieldTop(px: number): void {
  setVar('--field-top', px);
}

let lastField = '';
/** Exposes the ghost field rectangle as data-field="x,y,w,h" (used by tests to aim clicks). */
function publishField(r: Rect): void {
  const v = [r.x, r.y, r.w, r.h].map((n) => n.toFixed(2)).join(',');
  if (v === lastField) return;
  lastField = v;
  canvas.dataset.field = v;
}

const windowParam = Number.parseInt(new URLSearchParams(location.search).get('window') ?? '', 10);
const windowId = Number.isSafeInteger(windowParam) && windowParam >= 0 ? windowParam : null;

const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotion = motionQuery.matches;
motionQuery.addEventListener('change', () => {
  reducedMotion = motionQuery.matches;
});

let tabs: GhostTab[] = [];
/** True once the first tab list has arrived (so "0 tabs" means 0, not "unknown"). */
let tabsLoaded = false;

// "Use the mouse" is remembered for this console tab only (sessionStorage, no permission).
const MOUSE_ONLY_KEY = 'spellcaster.mouseOnly';
let mouseOnly = (() => {
  try {
    return sessionStorage.getItem(MOUSE_ONLY_KEY) === '1';
  } catch {
    return false;
  }
})();
function setMouseOnly(v: boolean): void {
  mouseOnly = v;
  try {
    if (v) sessionStorage.setItem(MOUSE_ONLY_KEY, '1');
    else sessionStorage.removeItem(MOUSE_ONLY_KEY);
  } catch {
    // Storage unavailable: the choice still holds for this page.
  }
}
let tabsById = new Map<string, GhostTab>();
let score = EMPTY_SCORE;
let ix = initialState();
let tracker: Tracker | null = null;
let cameraOn = false;
/** True while getUserMedia is pending, so the HUD doesn't claim "Camera off" during start-up. */
let cameraStarting = false;
let ended = false;
let undoBusy = false;
let slots: GhostSlot[] = [];
let jar: Rect = { x: 0, y: 0, w: 0, h: 0 };
const pending = new Set<string>();
/**
 * Tabs this console closed successfully. A listTabs snapshot taken before the
 * close can arrive after it; these ids stay hidden until a snapshot no longer
 * lists them. (Undo reopens a tab under a new id, so this never hides it.)
 */
const closedIds = new Set<string>();
const favicons = new Map<string, HTMLImageElement>();
const sound = new Sound();

// ---------- Practice mode ----------
// One synthetic ghost, handled entirely by core/practice.ts. While practising,
// no action reaches the background (no close, bookmark or restore), and the
// real score, history, pending set and tab list are never touched. Not
// persisted: a reload always starts live.
let mode: 'live' | 'practice' = 'live';
let practice = initialPractice();
let practiceNote = '';
/** Ghost ageing showcase (inside practice): four sample ghosts, never actionable. */
let showcase = false;
const SAMPLES = ageingSamples();
let focus: Focus = { kind: 'none', text: 'No ghost selected', hint: '', actionTarget: null };

// Gesture thresholds: defaults from core/config.ts, optionally overridden by the tuning panel.
let thresholds = loadThresholds();
const speedMeter = new SpeedMeter();
let tuningPinched = false;
const tuning = new TuningPanel(document.getElementById('btn-tuning') as HTMLButtonElement, thresholds, (t) => {
  const confChanged = t.minConfidence !== thresholds.minConfidence;
  thresholds = t;
  if (confChanged) tracker?.setMinConfidence(t.minConfidence);
});
if (new URLSearchParams(location.search).get('debug') === '1') tuning.setOpen(true);

// Display state for animation (shell only; the core layout stays pure).
interface Shown {
  cx: number;
  cy: number;
  w: number;
}
interface Flight {
  readonly ghost: GhostView;
  readonly kind: 'banish' | 'jar';
  readonly start: number;
  readonly from: Point;
  readonly to: Point;
}
const shown = new Map<string, Shown>();
const appearAt = new Map<string, number>();
let knownIds: Set<string> | null = null;
let flights: Flight[] = [];
let lastViews = new Map<string, GhostView>();
let displayBoxes: { id: string; box: Rect }[] = [];
const BANISH_MS = 650;
const JAR_MS = 700;
const APPEAR_MS = 600;

const world: World = {
  hitTest: (p) => hitTest(p),
  inJar: (p) => inJar(p),
};

/** Hit-tests where ghosts are drawn (eased positions), falling back to layout slots on the first frame. */
function hitTest(p: Point): string | null {
  const pad = 8;
  const boxes = displayBoxes.length > 0 ? displayBoxes : slots;
  for (let i = boxes.length - 1; i >= 0; i--) {
    const s = boxes[i] as { id: string; box: Rect };
    const b = s.box;
    if (!isActionable(s.id)) continue; // last frame may still show a just-closed ghost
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
    const id = actionTarget();
    if (id) void perform('banish', id);
  },
  onJar: () => {
    const id = actionTarget();
    if (id) void perform('jar', id);
  },
  onUndo: () => void performUndo(),
  onPause: () => togglePause(),
  onSound: () => {
    sound.enabled = !sound.enabled;
    hud.setSound(sound.enabled);
  },
  onEnd: () => {
    exitPractice(); // End always reports the real hunt
    if (ended) hud.showSummary(summarize(score));
    else endHunt();
  },
  onRetryCamera: () => {
    // Explicit request: forget "mouse only" and try the camera now.
    setMouseOnly(false);
    void startHunt();
  },
  onUseMouse: () => setMouseOnly(true),
  onPracticeEnter: () => enterPractice(),
  onPracticeRestart: () => restartPractice(),
  onPracticeExit: () => exitPractice(),
  onAgeing: () => toggleAgeing(),
  onContinue: () => {
    ended = false;
    hud.setEnded(false);
    // Respect the mouse choice: no camera start, no permission prompt.
    if (!mouseOnly) void startHunt();
  },
});

const pointer = new PointerControl(canvas, {
  hitTest,
  inJar,
  ids: () => actionableIds(),
  canDrag: (id) => ix.phase !== 'holding' && isActionable(id),
  onSelect: (id) => {
    if (id === PRACTICE_GHOST_ID) applyPractice({ type: 'select', input: 'mouse' });
    updateFocus();
  },
  onBanish: () => {
    const id = actionTarget();
    if (id) void perform('banish', id);
  },
  onJar: (id) => {
    const f = updateFocus();
    if (f.kind === 'holding' || f.kind === 'releasing') return; // the hand owns a ghost right now
    void perform('jar', id);
  },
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
    const listed = new Set(res.tabs.map((t) => String(t.id)));
    for (const id of closedIds) if (!listed.has(id)) closedIds.delete(id); // snapshot caught up
    tabs = res.tabs.filter((t) => !closedIds.has(String(t.id))).sort((a, b) => a.index - b.index);
    tabsLoaded = true;
    tabsById = new Map(tabs.map((t) => [String(t.id), t]));
    const ids = new Set(tabsById.keys());
    if (knownIds) for (const id of ids) if (!knownIds.has(id)) appearAt.set(id, performance.now());
    knownIds = ids;
    if (mode === 'live') {
      for (const id of [pointer.selected, pointer.drag?.id]) if (id && !isActionable(id)) pointer.forget(id);
      if (ix.heldId && !isActionable(ix.heldId)) ix = cancelHold(ix).state;
    }
    updateFocus();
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

/**
 * Tabs the user can act on right now: the latest snapshot minus tabs with an
 * action in flight and tabs this console already closed. This is the single
 * source of truth for keyboard cycling, hit-testing, layout and the count.
 */
function visibleTabs(): GhostTab[] {
  return tabs.filter((t) => !pending.has(String(t.id)) && !closedIds.has(String(t.id)));
}
/** Ghost ids on the field right now: real tabs live, or the practice ghost. */
function actionableIds(): string[] {
  if (mode === 'practice' && showcase) return [];
  if (mode === 'practice') return practice.ghost === 'field' ? [PRACTICE_GHOST_ID] : [];
  return visibleTabs().map((t) => String(t.id));
}
function isActionable(id: string): boolean {
  if (mode === 'practice' && showcase) return false;
  if (mode === 'practice') return id === PRACTICE_GHOST_ID && practice.ghost === 'field';
  return tabsById.has(id) && !pending.has(id) && !closedIds.has(id);
}
function titleOf(id: string): string | null {
  if (!isActionable(id)) return null;
  return mode === 'practice' ? PRACTICE_GHOST_TITLE : (tabsById.get(id)?.title ?? null);
}

/** Recomputes the footer feedback (hand hold > mouse drag > selection) and applies it. */
function updateFocus(): Focus {
  const d = pointer.drag;
  focus = focusFeedback({
    heldId: ix.phase === 'holding' ? ix.heldId : null,
    releasing: ix.releaseSinceMs !== null,
    overJar: ix.overJar,
    dragId: d?.moved ? d.id : null,
    dragOverJar: !!d?.moved && inJar(d.at),
    selectedId: pointer.selected,
    titleOf,
  });
  hud.setFocus(focus);
  return focus;
}
/** Keyboard/button actions only act on a plain selection, never while a ghost is held. */
function actionTarget(): string | null {
  return updateFocus().actionTarget;
}

/** Applies practice HUD state now (not only on the next frame). */
function renderPractice(): void {
  const gestures = cameraOn && tracker !== null && !ended;
  hud.setPractice(mode === 'practice' ? practiceView(practice, gestures) : null, practiceNote);
  hud.setUndoAvailable(mode === 'practice' ? !showcase && practice.ghost !== 'field' : score.history.length > 0);
}

function applyPractice(e: PracticeEvent): void {
  if (mode !== 'practice') return;
  const r = practiceStep(practice, e);
  if (r.state === practice) {
    if (r.note) practiceNote = r.note;
    return;
  }
  const done = r.state.step === 'done' && practice.step !== 'done';
  practice = r.state;
  practiceNote = r.note;
  renderPractice();
  if (r.note) hud.announce(`Practice: ${r.note}${done ? ' Practice complete.' : ''}`);
}

/** Leaves the current mode's interaction behind: no events, re-arm only after a neutral hand. */
function switchReset(): void {
  ix = resetForModeSwitch(ix);
  pointer.cancel();
  pointer.select(null);
  flights = [];
  updateFocus();
}

function setShowcase(on: boolean): void {
  if (showcase === on) return;
  showcase = on;
  switchReset(); // nothing carries between the lesson and the showcase
  hud.setAgeing(on);
  if (on) hud.announce('Ghost ageing: four sample ghosts, fresh to dead. Not your tabs.');
  else appearAt.set(PRACTICE_GHOST_ID, performance.now());
}
function toggleAgeing(): void {
  if (mode !== 'practice') enterPractice();
  setShowcase(!showcase);
}

function enterPractice(): void {
  if (mode === 'practice') return;
  mode = 'practice';
  practice = initialPractice();
  practiceNote = '';
  switchReset();
  hud.hideCameraHelp(); // the footer's Try camera stays available
  appearAt.set(PRACTICE_GHOST_ID, performance.now());
  renderPractice();
}
function restartPractice(): void {
  if (mode !== 'practice') return;
  if (showcase) setShowcase(false);
  practice = initialPractice();
  practiceNote = 'Restarted.';
  switchReset();
  appearAt.set(PRACTICE_GHOST_ID, performance.now());
  renderPractice();
}
/** Exit never touches real tabs/bookmarks/history and never starts the camera. */
function exitPractice(): void {
  if (mode !== 'practice') return;
  showcase = false;
  hud.setAgeing(false);
  mode = 'live';
  practiceNote = '';
  switchReset();
  renderPractice();
  hud.announce('Practice ended. Back to your real tabs.');
  void refreshTabs(); // read-only listing
}

// ---------- Actions ----------

/** Flight animation for a banished or jarred ghost. */
function animateDeparture(kind: ActionKind, id: string, dir: Point): Flight | null {
  const view = lastViews.get(id);
  let flight: Flight | null = null;
  if (view && !reducedMotion) {
    const from = { x: view.cx, y: view.cy };
    const len = Math.hypot(dir.x, dir.y) || 1;
    const reach = Math.max(cssW, cssH) * 1.1;
    const to =
      kind === 'banish'
        ? { x: from.x + (dir.x / len) * reach, y: from.y + (dir.y / len) * reach }
        : { x: jar.x + jar.w / 2, y: jar.y + jar.h * 0.6 };
    flight = { ghost: { ...view, held: false }, kind, start: performance.now(), from, to };
    flights.push(flight);
    if (kind === 'banish') burst(from.x, from.y, 'banish', reducedMotion);
  }
  return flight;
}

async function perform(kind: ActionKind, id: string, dir: Point = { x: 0, y: -1 }, input: PracticeInput = 'mouse'): Promise<void> {
  if (mode === 'practice') {
    // Local only: never sent to the background.
    if (!isActionable(id)) return;
    pointer.forget(id);
    animateDeparture(kind, id, dir);
    sound.play(kind);
    if (kind === 'jar') burst(jar.x + jar.w / 2, jar.y + jar.h * 0.3, 'jar', reducedMotion);
    applyPractice({ type: kind, input });
    updateFocus();
    return;
  }
  const tab = tabsById.get(id);
  if (!tab || pending.has(id) || closedIds.has(id) || windowId === null) return;
  pending.add(id);
  pointer.forget(id);
  const flight = animateDeparture(kind, id, dir);
  const now = Date.now();
  const ageMs = tabAgeMs(tab.lastAccessed, now);
  const level = rotLevel(tab.lastAccessed, now);
  const res = await send({ type: kind, windowId, tabId: tab.id });
  pending.delete(id);
  if (!res.ok) {
    if (flight) flights = flights.filter((f) => f !== flight);
    appearAt.set(id, performance.now()); // Float back in.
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
  closedIds.add(id);
  tabs = tabs.filter((t) => t.id !== tab.id);
  tabsById.delete(id);
  hud.setScore(score);
  sound.play(kind);
  if (kind === 'jar') burst(jar.x + jar.w / 2, jar.y + jar.h * 0.3, 'jar', reducedMotion);
  const verb = kind === 'banish' ? 'Banished' : 'Jarred';
  hud.announce(`${verb} ${tab.title}. +${ECTOPLASM[level]} ectoplasm points. Undo with a fist or Ctrl+Z.`);
  void refreshTabs();
}

async function performUndo(input: PracticeInput = 'mouse'): Promise<void> {
  if (mode === 'practice' && showcase) return; // samples: no actions at all
  if (mode === 'practice') {
    const back = practice.ghost !== 'field';
    applyPractice({ type: 'undo', input });
    if (back) {
      sound.play('undo');
      appearAt.set(PRACTICE_GHOST_ID, performance.now());
    } else hud.toast('Nothing to undo in practice yet.');
    return;
  }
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
    burst(cssW / 2, cssH * 0.8, 'undo', reducedMotion);
    hud.announce(`${entry.title} returned. -${entry.ectoplasm} ectoplasm points.`);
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

function handleEvents(events: readonly InteractionEvent[], flickDir: Point): void {
  for (const e of events) {
    switch (e.type) {
      case 'grab':
        if (!isActionable(e.id) || pointer.drag?.id === e.id) ix = cancelHold(ix).state;
        else {
          sound.play('grab');
          applyPractice({ type: 'grab', input: 'gesture' });
        }
        break;
      case 'banish':
        void perform('banish', e.id, flickDir, 'gesture');
        break;
      case 'jar':
        void perform('jar', e.id, undefined, 'gesture');
        break;
      case 'undo':
        void performUndo('gesture');
        break;
      case 'togglePause':
        hud.setPaused(e.paused);
        sound.play('pause');
        hud.announce(e.paused ? 'Gestures paused. The camera stays on.' : 'Gestures resumed.');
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
  if (cameraStarting) return; // Retry pressed, or permission granted, while a start is in flight.
  ended = false;
  hud.setEnded(false);
  ix = initialState();
  hud.setPaused(false);
  hud.setGesture('Waking the mirror…');
  const trackerP = tracker ? Promise.resolve(tracker) : createTracker(thresholds.minConfidence);
  cameraStarting = true;
  try {
    await startCamera(video);
    cameraOn = true;
    hud.hideCameraHelp();
  } catch (e) {
    cameraOn = false;
    hud.showCameraHelp(e instanceof CameraError ? e.kind : 'other', e instanceof Error ? e.message : undefined);
  } finally {
    cameraStarting = false;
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
  hud.setEnded(true);
  hud.showSummary(summarize(score));
}

void watchCameraPermission((state) => {
  if (state === 'granted' && !cameraOn && !cameraStarting && !ended && !mouseOnly) void startHunt();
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
let lastFrameMs = performance.now();

function updateHudText(): void {
  if (cameraStarting) {
    hud.setGesture('Waking the mirror…');
    hud.setStatus('');
    return;
  }
  if (!cameraOn) {
    hud.setGesture(ended ? 'Ended' : 'Mouse mode');
    hud.setStatus(ended ? 'Continue from the summary, or Try camera' : 'Click a ghost to select it');
    return;
  }
  if (!tracker) {
    hud.setGesture('Summoning the tracker…');
    hud.setStatus('');
    return;
  }
  if (ix.paused) {
    hud.setGesture('Gestures paused');
    hud.setStatus('Camera on. Hold an open palm 1 s or press Resume gestures');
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
  if (ix.phase === 'holding') status = ix.releaseSinceMs !== null ? 'Letting go…' : ix.overJar ? 'Let go to jar it' : 'Holding a ghost';
  else if (ix.needNeutral) status = 'Point or relax your fingers to continue';
  else if (ix.poseHold && !ix.poseHold.fired) status = ix.poseHold.pose === 'fist' ? (ix.paused ? '' : 'Hold to undo…') : ix.paused ? 'Hold to resume…' : 'Hold to pause…';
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
  const fieldIdList = mode === 'practice' && showcase ? SAMPLES.map((x) => x.id) : actionableIds();
  // Reserve the real HUD areas so ghosts and labels never sit under them.
  const footerTop = bottomHud.getBoundingClientRect().top;
  const headerBottom = topHud.getBoundingClientRect().bottom + 8;
  setVar('--header-bottom', headerBottom);
  let fieldTop = headerBottom;
  if (hud.cameraHelpVisible) fieldTop = Math.max(fieldTop, cameraHelp.getBoundingClientRect().bottom + 8);
  setVar('--practice-top', fieldTop);
  if (hud.practiceBarVisible) fieldTop = Math.max(fieldTop, practiceBar.getBoundingClientRect().bottom + 8);
  setFieldTop(fieldTop);
  const area = playArea(vp, { left: tuning.fit(footerTop), top: fieldTop, bottom: vp.h - footerTop + 8 });
  publishField(area);
  slots = layoutGhosts(fieldIdList, area, perfNow, { reducedMotion });
  // The count is always the REAL closable tabs, unchanged by practice.
  hud.setTabsLeft(tabsLoaded ? visible.length : null);
  hud.setEmpty(mode === 'live' && tabsLoaded && windowId !== null && visible.length === 0 && pending.size === 0);
  const gestures = cameraOn && tracker !== null && !ended;
  renderPractice();
  hud.setCameraOffer(!cameraOn && !cameraStarting);

  let transform = null;
  if (cameraOn && video.videoWidth > 0) transform = viewTransform(video.videoWidth, video.videoHeight, vp.w, vp.h);
  if (cameraOn && tracker && transform && !ended) {
    try {
      const raw = tracker.detect(video, perfNow);
      if (raw !== undefined) {
        const hand = raw ? { landmarks: toView(transform, raw.landmarks), confidence: raw.confidence } : null;
        // Flick direction comes from the palm trail before the release clears it.
        const trail = ix.samples;
        const r = step(ix, { nowMs: perfNow, hand }, world, thresholds);
        ix = r.state;
        const a = trail[0];
        const b = trail[trail.length - 1];
        const dir = a && b && (a.x !== b.x || a.y !== b.y) ? { x: b.x - a.x, y: b.y - a.y } : { x: 0, y: -1 };
        handleEvents(r.events, dir);
        if (mode === 'practice' && ix.phase === 'aiming' && ix.hoverId === PRACTICE_GHOST_ID) applyPractice({ type: 'aim', input: 'gesture' });
        if (tuning.open) {
          // Raw features for every detected hand, even ones the core ignores for low confidence.
          const features = hand ? handFeatures(hand.landmarks, thresholds) : null;
          const pinched = features ? pinchState(features, tuningPinched, thresholds) : false;
          tuningPinched = pinched;
          tuning.update(
            {
              confidence: hand ? hand.confidence : null,
              features,
              pose: features ? poseFromFeatures(features, pinched, thresholds) : 'none',
              pinched,
              motion: speedMeter.push(perfNow, features && hand ? hand.landmarks : null, features?.palm ?? 0),
              paused: ix.paused,
            },
            perfNow,
          );
        }
      }
      trackerErrors = 0;
    } catch (e) {
      if (++trackerErrors === 30) {
        console.error('Spellcaster: tracker keeps failing', e);
        hud.showCameraHelp('tracker', e instanceof Error ? e.message : String(e));
      }
    }
  }

  const dtMs = Math.max(0, perfNow - lastFrameMs);
  lastFrameMs = perfNow;
  const ease = reducedMotion ? 1 : Math.min(1, dtMs / 140);
  const drag = pointer.drag;
  const live = new Set<string>();
  const boxes: { id: string; box: Rect }[] = [];
  const ghosts: GhostView[] = slots.map((s) => {
    live.add(s.id);
    const isPractice = s.id === PRACTICE_GHOST_ID;
    const sample = SAMPLES.find((x) => x.id === s.id) ?? null;
    const tab: GhostTab =
      isPractice || sample
        ? { id: -1, title: sample ? sample.title : PRACTICE_GHOST_TITLE, url: '', favIconUrl: null, lastAccessed: null, index: 0 }
        : (tabsById.get(s.id) as GhostTab);
    const age = tabAgeMs(tab.lastAccessed, wallNow);
    // Samples carry a rot level, not a fabricated date.
    const rot = sample ? sample.rot : rotLevel(tab.lastAccessed, wallNow);
    // Ease toward the layout slot so ghosts glide when others leave.
    const target = { cx: s.box.x + s.box.w / 2, cy: s.box.y + s.box.w / 2, w: s.box.w };
    let pos = shown.get(s.id);
    if (!pos) {
      pos = { ...target };
      shown.set(s.id, pos);
    } else {
      pos.cx += (target.cx - pos.cx) * ease;
      pos.cy += (target.cy - pos.cy) * ease;
      pos.w += (target.w - pos.w) * ease;
    }
    const heldAt =
      ix.heldId === s.id && ix.heldPoint ? ix.heldPoint : drag?.id === s.id && drag.moved ? drag.at : null;
    const born = appearAt.get(s.id);
    const appear = reducedMotion || born === undefined ? 1 : Math.min(1, (perfNow - born) / APPEAR_MS);
    if (born !== undefined && appear >= 1) appearAt.delete(s.id);
    boxes.push({ id: s.id, box: { x: pos.cx - pos.w / 2, y: pos.cy - pos.w / 2, w: pos.w, h: s.box.h } });
    return {
      id: s.id,
      label: truncateTitle(tab.title),
      tag: sample ? sample.tag : isPractice ? PRACTICE_GHOST_TAG : Number.isFinite(age) ? `${rot} · ${formatAge(age)}` : `${rot} · age unknown`,
      rot,
      cx: heldAt ? heldAt.x : pos.cx,
      cy: heldAt ? heldAt.y : pos.cy,
      w: pos.w,
      favicon: faviconImage(tab.favIconUrl),
      sigil: sample ? 'S' : isPractice ? 'P' : sigilFor(tab),
      seed: hashString(s.id),
      selected: pointer.selected === s.id,
      hovered: ix.hoverId === s.id,
      held: heldAt !== null,
      appear,
    };
  });
  displayBoxes = boxes;
  for (const id of shown.keys()) if (!live.has(id)) shown.delete(id);
  lastViews = new Map(ghosts.map((g) => [g.id, g]));

  // Hold feedback comes only from the core's accepted dwell (see core/feedback.ts).
  const hp = gestures ? holdProgress(ix, perfNow) : null;
  flights = flights.filter((f) => perfNow - f.start < (f.kind === 'banish' ? BANISH_MS : JAR_MS));
  const departures = flights.map((f) => ({
    ghost: f.ghost,
    kind: f.kind,
    from: f.from,
    to: f.to,
    t: (perfNow - f.start) / (f.kind === 'banish' ? BANISH_MS : JAR_MS),
  }));

  renderScene(ctx, {
    w: vp.w,
    h: vp.h,
    nowMs: perfNow,
    dtMs,
    reducedMotion,
    feed: transform ? { video, transform } : null,
    ghosts,
    departures,
    jar,
    jarHot: (ix.phase === 'holding' && ix.overJar) || (!!drag?.moved && inJar(drag.at)),
    jarCount: score.jarred,
    reticle: cameraOn ? ix.reticle : null,
    beamFrom: cameraOn ? ix.beamFrom : null,
    locked: ix.hoverId !== null,
    holding: ix.phase === 'holding',
    paused: ix.paused,
    hold: holdRing(hp),
    releaseFraction: gestures ? releaseProgress(ix) : null,
  });
  hud.setHoldMeter(hp);
  updateFocus();
  updateHudText();
  requestAnimationFrame(frame);
}

function holdRing(p: HoldProgress | null) {
  if (!p || !ix.palmAt) return null;
  const label = p.kind === 'undo' ? (p.done ? 'Undone' : 'Undo') : p.kind === 'pause' ? (p.done ? 'Paused' : 'Pause') : p.done ? 'Resumed' : 'Resume';
  return { at: ix.palmAt, fraction: p.fraction, done: p.done, label };
}

// ---------- Go ----------

hud.setScore(score);
updateFocus();
hud.setSound(sound.enabled);
hud.setTabsLeft(null);
if (windowId === null) hud.toast('Open Spellcaster from its toolbar icon to haunt a window.', 8000);
void refreshTabs();
// A remembered "Use the mouse" choice means no camera start (and no prompt) on reload.
if (!mouseOnly) void startHunt();
requestAnimationFrame(frame);
