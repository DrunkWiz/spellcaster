# Design: Spellcaster

## Overview

Spellcaster has two runtime pieces:

- **`background.ts`**, the MV3 service worker. It is the only code that calls
  `chrome.tabs`, `chrome.bookmarks` and `chrome.sessions`.
- **`console.html`**, an extension page. It owns the camera, the hand tracker,
  the Canvas 2D scene and the HUD. It asks the background to list, close, jar
  and restore tabs through typed runtime messages.

The console follows a *pure core / thin shell* split. Everything that decides
something (gesture classification, pinch hysteresis, rot, layout, the
interaction state machine, scoring) lives in `src/core` as pure functions that
take time as `nowMs`. Everything that touches the outside world lives in
`src/shell` and in `background.ts`.

```
 toolbar click
      │
      ▼
┌──────────────┐  listTabs / banish / jar / undo   ┌───────────────────────────┐
│ background.ts│◀──────────────────────────────────│ console.html (main.ts)    │
│ chrome.tabs  │──────────────────────────────────▶│                           │
│ bookmarks    │  tabsChanged broadcast            │ shell/camera   (mirror)   │
│ sessions     │                                   │ shell/tracker  (MediaPipe)│
└──────────────┘                                   │ shell/render   (Canvas 2D)│
                                                   │ shell/hud, mouse, sound   │
                                                   │        │                  │
                                                   │        ▼                  │
                                                   │ core/* pure functions     │
                                                   └───────────────────────────┘
```

## Frame pipeline (console)

Each `requestAnimationFrame`:

1. `tracker.detect(video, perfNow)` returns raw normalised landmarks and a
   confidence, or `null`. It only runs when the video has a new frame.
2. `camera.toView(raw)` converts to screen pixels: normalised → video pixels →
   **mirror x** → cover-fit into the canvas. This is a single uniform scale plus
   translation, so palm-normalised ratios are preserved. This is the only place
   x is mirrored. `camera.drawFrame` draws the video with the same transform.
3. `core/interaction.step(state, {nowMs, hand}, world)` returns the next state
   and a list of events. `world` provides pure `hitTest(point)` and
   `inJar(point)` callbacks built from the current layout.
4. The shell handles events: `banish` / `jar` send a request to the
   background and update the score only on success. `undo` restores.
   `togglePause` flips the pause flag.
5. `core/layout` places ghosts, `core/rot` grades them, and `shell/render`
   draws video, tint, ghosts, jar, reticle and beam.
6. `shell/hud` updates DOM text (gesture name, score, status).

## Core modules

### `core/geometry.ts`
`Point {x, y}`, `dist`, `rectsOverlapArea`, a seeded PRNG (`mulberry32`) and a
string hash (`hashString`) for deterministic per-ghost variation.

### `core/hysteresis.ts`
`hysteresis(prev, value, {engageBelow, releaseAbove})`: returns `true` if
`value < engageBelow`, `false` if `value > releaseAbove`, otherwise `prev`.
Non-finite values release. `PINCH_BAND = {engageBelow: 0.25, releaseAbove: 0.35}`.

### `core/gestures.ts`
- `handFeatures(landmarks)` validates input (exactly 21 points, finite x and y,
  palm size above a small epsilon) and returns `null` when it is invalid.
  Features use 2D distances only, divided by palm size:
  - `pinchRatio = d(4, 8) / palm`
  - per finger (index, middle, ring, pinky): `ext = d(0, tip) / d(0, pip)`.
    Extended if `ext > 1.15`, curled if `ext < 1.0`, otherwise ambiguous.
  - `indexReach = d(0, 8) / palm`
- `classify(landmarks, pinchedPrev)` returns `{pose, pinched}`:
  - `pinched = hysteresis(pinchedPrev, pinchRatio)`, except that a new pinch
    cannot *engage* while `indexReach < 1.1`. This stops a fist, where the
    thumb rests near the curled index tip, from being read as a pinch.
  - pose priority: `pinch` (when pinched) → `fist` (all four curled **and the
    thumb tucked**: thumb tip within `thumbOutGap` = 0.5 palm sizes of a finger
    joint 5–20; otherwise `none`, so a thumbs-up can't undo) → `palm`
    (all four extended and `pinchRatio > 0.45`) → `point` (index extended,
    others curled) → `none`.
  - Invalid input returns `{pose: 'none', pinched: false}`.
- `aimPoint(lm)`: the index tip pushed 0.5 palm sizes further along the
  PIP→tip direction, so the finger doesn't cover the target. The beam is drawn
  from the fingertip to this point.
- `pinchPoint(lm)`: the midpoint of the thumb tip and index tip.
- `palmCenter(lm)`: the mean of the wrist and the four MCPs. Opening the fingers
  barely moves it, so it is used to measure flick speed.

Because every comparison uses ratios of Euclidean distances, the classifier is
invariant under translation, uniform scale and mirroring. The property test
uses dyadic coordinates and power-of-two scales so the transformed input gives
bit-identical ratios.

### `core/rot.ts`
- `rotLevel(lastAccessedMs, nowMs)`: age = now − lastAccessed. Missing or NaN
  gives `fresh` (unknown age earns no bonus). A negative age gives `fresh`.
  `+∞` age gives `dead`. Thresholds are 1 h, 24 h and 72 h.
- `ECTOPLASM = {fresh: 1, stale: 2, rotting: 3, dead: 5}`.
- `formatAge(ms)`: "just now", "42 min", "5 h", "3 d".

### `core/layout.ts`
- `playArea(viewport)` and `jarRect(viewport)`: the jar sits in the bottom-right
  corner, and ghosts use the area above the bottom band and below the HUD.
- `layoutGhosts(ids, area, nowMs, {reducedMotion})`: a grid sized from the
  count and the aspect ratio. Each ghost box is at most 70% of its cell (and
  at most 200 px wide) and drifts inside its cell with a seeded sine wobble.
  Boxes never leave their cell, so boxes never overlap. Reduced motion sets
  drift to zero.
- `truncateTitle(title, 28)`: counts code points and ends with `…` when cut.

### `core/interaction.ts`
State:

```ts
{
  phase: 'idle' | 'aiming' | 'holding',
  paused: boolean,
  pinched: boolean,
  pose: Pose,
  heldId: string | null,
  heldPoint: Point | null,
  reticle: Point | null, beamFrom: Point | null,
  hoverId: string | null,
  lastAim: { id, atMs } | null,
  samples: { t, x, y, palm }[],          // palm-centre trail while holding
  poseHold: { pose: 'fist' | 'palm', sinceMs, fired } | null,
  lastSeenMs: number | null,
  trackingLost: boolean,
  overJar: boolean,
}
```

`step(state, {nowMs, hand}, world)`:

1. **No confident frame** (hand is null or confidence < 0.7): if more than
   1000 ms have passed since `lastSeenMs`, set `trackingLost`. A held ghost is
   released with a `release` event and no action. `pinched`, `poseHold` and
   `samples` are reset. Otherwise the state is kept as it is.
2. **Classify** with the previous `pinched` value.
3. **Pose holds**: track how long the current `fist` or `palm` pose has been
   held. A palm reaching 1000 ms emits `togglePause` once. A fist reaching
   600 ms emits `undo` once, but not while paused. Any other pose resets the hold.
4. **Paused**: phase becomes `idle`, nothing else happens.
5. **Holding**: while pinched, append a palm-centre sample (keeping 150 ms) and
   move `heldPoint`. On release: if `inJar(heldPoint)` emit `jar`. Otherwise,
   if speed over the last 150 ms is above 1.2 palm sizes per second, emit
   `banish`. Otherwise emit only `release`. Then go to `idle` or `aiming`.
   *Jar wins over flick*, because a fast drop into the jar is clearly aimed at
   the jar, and jarring is the less destructive action.
6. **Not holding**: if the pose is `point`, phase is `aiming`, the reticle is
   `aimPoint`, and `hoverId = hitTest(reticle)`, which is remembered in
   `lastAim`. On a pinch *rising edge*, the target is `hitTest(pinchPoint)`,
   or else `lastAim.id` if that was set within 400 ms. A target means `grab`
   and phase `holding`.

Speed is the distance between the oldest and newest samples in the window,
divided by the elapsed time and the mean palm size. Fewer than two samples, or
a span under 40 ms, counts as speed 0.

Events: `grab`, `release`, `banish`, `jar`, `undo`, `togglePause`. Only
`banish` and `jar` close tabs, and they are only emitted on the release
transition out of `holding`, so each grab produces at most one of them.

### `core/score.ts`
`Score {banished, jarred, ectoplasm, history: Entry[]}`. An entry stores its
kind, tab title, age, ectoplasm, session ID and bookmark ID. `record(score, entry)`
appends and adds. `undoLast(score)` pops and subtracts the same entry, so
`undoLast(record(s, e)).score` deep-equals `s`. `summarize(score)` returns tabs
cleared, the oldest entry and the ectoplasm total.

## Shell modules

- **`shell/camera.ts`**: `startCamera()` (`getUserMedia`, video only, user-facing),
  `stopCamera()`, `viewTransform(videoW, videoH, canvasW, canvasH)` giving
  `toView(normalisedLandmarks)` and `drawFrame(ctx, video)`. This is where the
  mirror lives. Errors are mapped to `denied | missing | other`.
- **`shell/tracker.ts`**: `createTracker()` loads `HandLandmarker` with
  `FilesetResolver.forVisionTasks(chrome.runtime.getURL('mediapipe/wasm'))` and
  `modelAssetPath: chrome.runtime.getURL('mediapipe/hand_landmarker.task')`,
  in `VIDEO` mode with `numHands: 1` and MediaPipe's detection, presence and
  tracking (IoU) thresholds all at 0.7. It tries the
  GPU delegate first and falls back to the CPU. The frame confidence passed to
  the core is the *handedness* score, MediaPipe's Left/Right label
  probability. It is a quality proxy, because `HandLandmarkerResult` exposes
  no per-frame detection or presence score.
- **`shell/messages.ts`**: request and response types, `isConsoleRequest`
  validation (used by the background), and a typed `send()` wrapper around
  `chrome.runtime.sendMessage` for the console.
- **`shell/render.ts`**: the Canvas 2D scene, with procedural ghosts. Rot
  changes shape as well as colour:
  - fresh: a smooth rounded hem
  - stale: a wavy hem and a slight sag
  - rotting: a jagged hem, holes and drips
  - dead: a torn hem, holes, flicker and crawlies

  Labels sit on dark plates.
- **`shell/hud.ts`**: the DOM HUD and buttons. The DOM is used because it is
  accessible to screen readers and its contrast is easy to measure.
- **`shell/pointer.ts`**: mouse and keyboard control. Clicking selects, dragging
  to the jar jars, Banish and Jar buttons act on the selection, Ctrl/Cmd+Z undoes,
  arrow keys cycle the selection, and Delete banishes.
- **`shell/sound.ts`**: tiny Web Audio synth cues (whoosh, clink, chime),
  generated at runtime, with no audio files. They are muted until the first
  user click, and a toggle is available.

## Background

- `action.onClicked`: finds a tab whose URL is `console.html?window=<id>`. If one
  exists it is activated and its window focused. Otherwise one is created in
  that window.
- `isProtected(tab)` returns true for pinned, audible, or a URL starting with the
  console URL. This applies to `url` and `pendingUrl`.
- Message handler (`sendResponse` + `return true`). It rejects senders whose
  `id` isn't this extension or whose URL isn't the console page.
  - `listTabs {windowId}` returns the non-protected tabs in that window as
    `{id, title, url, favIconUrl (data: only, or _favicon when permitted), lastAccessed, index}`.
  - `banish {windowId, tabId}`: re-read the tab, check that it is not protected
    and is in the window, call `tabs.remove`, then find its `sessionId` in
    `sessions.getRecentlyClosed` (retrying briefly).
  - `jar {windowId, tabId}`: check, find or create the folder, create the
    bookmark, **check again**, then remove. If the second check fails, the
    bookmark is deleted.
  - `undo {sessionId, bookmarkId?}`: call `sessions.restore`, then remove the
    bookmark.
- Tab events (`onCreated`, `onRemoved`, `onUpdated`, `onMoved`, `onAttached`,
  `onDetached`) broadcast `{type: 'tabsChanged'}`. The console also polls every
  5 s as a backstop.

## Favicons and the no-network rule

`tab.favIconUrl` is usually a remote `https:` URL, and loading it would be a
network request. The CSP (`img-src 'self' data:`) blocks it anyway. Spellcaster
shows `data:` favicons directly. For everything else it draws a sigil: the
first letter of the host on a seeded rune shape. If the `favicon` permission
is ever added to the manifest, the background will return
`chrome-extension://<id>/_favicon/?pageUrl=…` URLs, which Chrome serves from
its local cache.

## Manifest and CSP

```json
"permissions": ["tabs", "sessions", "bookmarks"],
"background": { "service_worker": "background.js", "type": "module" },
"content_security_policy": {
  "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; default-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self'"
}
```

`connect-src 'self'` makes the no-network rule a browser-enforced guarantee.

## Build

Vite builds `console.html` and `src/background.ts`, and the output file for
`background.ts` is fixed as `background.js`. `scripts/copy-mediapipe.mjs`
(run by `predev` and `prebuild`) copies the WASM files from
`node_modules/@mediapipe/tasks-vision/wasm` to `public/mediapipe/wasm`. The
model lives at `public/mediapipe/hand_landmarker.task` and is committed, so
neither a build nor a run needs the network beyond `npm ci`.

## Testing strategy

Vitest runs in the `node` environment, so no DOM, camera or chrome APIs exist
in tests. fast-check properties:

| Property | File |
|---|---|
| Classifier invariant under translation, uniform scale, mirroring | `tests/core/gestures.test.ts` |
| Invalid or short landmarks give `none` | `tests/core/gestures.test.ts` |
| Pinch state unchanged for values in [0.25, 0.35] | `tests/core/hysteresis.test.ts` |
| Rot is total and monotonic | `tests/core/rot.test.ts` |
| At most one action per grab for any frame sequence | `tests/core/interaction.test.ts` |
| Undo is exactly symmetric, counters never negative | `tests/core/score.test.ts` |
| 1 to 60 ghosts in frame, under 20% pairwise overlap | `tests/core/layout.test.ts` |

There are also example-based tests on synthetic canonical hands (point, pinch,
fist, palm) and scripted gesture sequences (flick, slow release, jar drop, fist
undo, palm pause, tracking loss).

Guards:
- `tsconfig.core.json` type-checks `src/core` with `lib: ["ES2022"]` and no DOM
  types, so browser globals fail to compile.
- `scripts/check-core-purity.mjs` rejects `chrome.`, `Date.now`, `Math.random`,
  `performance`, timers and non-core imports in `src/core`.
- `scripts/check-trademarks.mjs` scans UI copy, README, CREDITS and assets for
  banned third-party names.

## Threshold config and tuning panel

`core/config.ts` exports `DEFAULT_THRESHOLDS`, the brief's values. `handFeatures`,
`classify`, `pinchState`, `poseFromFeatures` and `step` take it as an optional
last parameter. `sanitizeThresholds(unknown)` does three things:
- clamps each value to `THRESHOLD_RANGES`
- forces `curledRatio ≤ extendedRatio` and `engageBelow ≤ releaseAbove`
- keeps `minConfidence ≥ 0.7`

`shell/debug.ts` builds the panel with DOM APIs and `textContent` only. For
every detected hand it computes features from the same mirrored view-space
landmarks the core uses, including hands the core ignores for low confidence.
It measures speed with the core `flickSpeed` over a 150 ms palm-centre
trail. Overrides live in `localStorage` under `spellcaster.thresholds.v1` and
are removed when they equal the defaults. When `minConfidence` changes, the
tracker's MediaPipe thresholds are updated with `setOptions`.

## Phase 7 notes

- **Tuning panel overlap.** `playArea(viewport, { left })` reserves space
  for overlays. Each frame, `TuningPanel.fit` caps the panel's height above
  the bottom HUD and returns its right edge plus 8 px, so ghosts are laid out
  beside the panel, never under it. Closing the panel returns the space. The
  panel width is `min(340px, 42vw)`.
- **Failed restore.** `Score.settled` holds actions whose restore failed.
  They still count in the counters and the summary, and `undoLast` only pops
  `history`.
- **Vendor exemption in check-dist.** Paths are normalised to POSIX in
  `scripts/dist-rules.mjs` before the `mediapipe/` exemption is applied.
  Paths containing `..` are never exempt.

## Phase 9 notes (UI polish)

- **Layout.** Box width is `min(cellW × 0.7, cellH × 0.85 / 1.42, 200)`.
  `gridFor` picks the grid with the largest ghosts. From 5 ghosts it prefers a
  multi-row grid when ghosts keep at least 75% of that size; ties prefer fewer
  empty cells. `playArea(vp, {left, top, bottom})` gets its insets from the
  real header and help-banner bottom, the footer top, and the tuning panel's
  right edge, measured every frame in `main.ts`. The result is published as
  `#scene[data-field]`.
- **HUD state.** `mouseOnly` (sessionStorage `spellcaster.mouseOnly`) is set
  by Use the mouse and cleared by Try camera. While it is set, start-up,
  Continue and the permission watcher never call `getUserMedia`. The summary
  dialog only resumes when `returnValue === 'continue'`.

## Phase 10 notes (stable defaults)

- **Aiming.** A strict `point` starts aiming. While aiming, `pointLike`
  (index not curled, no other finger extended) keeps it going, and any other
  frame within `POINT_GRACE_MS` (150) keeps the last reticle. Fist, palm and
  pinch end it immediately. The reported pose is `point` while aiming.
- **Reticle.** A One Euro filter: cutoff = 1.5 Hz + 1 × speed (palm sizes/s),
  derivative cutoff 1 Hz. It resets on gaps over 0.5 s.
- **Release.** While holding, `classify` gets `prev = true`, so the band
  counts as pinched. An open reading starts `releaseSinceMs`; the release
  fires after 100 ms. The jar test uses the last pinched point.
- **Flick.** `flickMetrics` measures speed, travel, straightness and span over
  150 ms, for two windows: the one ending at the last pinched frame, and the
  one ending at confirmation. Either may pass `isFlick`. The trail restarts
  when samples are more than 120 ms apart.
- **Gaps.** A non-confident frame before the 1 s lost limit clears
  `releaseSinceMs` and an unfired `poseHold`, but keeps a fired one (so the
  same pose after a blip doesn't undo or toggle again), the held ghost and
  `lastSeenMs`.
- **Actionable tabs.** `visibleTabs()` (the snapshot minus `pending` minus
  `closedIds`) feeds the layout, the count, keyboard cycling and hit-testing.
  `closedIds` keeps successfully closed ids until a snapshot no longer lists
  them, since a `listTabs` reply taken before the close can land after it.
- **Defaults.** `flickSpeed` stays 1.2 (from the brief). The new
  `flickMinTravel` is 0.3: a property test found ±0.09-palm per-frame jitter
  reaching 0.2 travel, and 0.3 still leaves a 3 palm-sizes/s throw passing.

## Error handling

- A camera error shows a help panel with retry and keeps mouse mode working.
- A tracker load error shows a message and keeps mouse mode working.
- A failed background action returns the ghost to its place, shows a toast,
  and leaves the score unchanged.
- A failed undo drops the history entry. The tab is still closed, so the
  score still stands, and a toast explains what happened.
