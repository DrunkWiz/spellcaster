---
inclusion: always
---

# Tech rules

## Stack
- TypeScript (strict) and Vite. **No UI framework.** Rendering is Canvas 2D,
  and the HUD is plain DOM.
- `@mediapipe/tasks-vision` HandLandmarker, `numHands: 1`, VIDEO mode.
  The WASM files (`public/mediapipe/wasm`, copied by `scripts/copy-mediapipe.mjs`)
  and the model (`public/mediapipe/hand_landmarker.task`, committed) are loaded
  from the extension origin with `chrome.runtime.getURL`. **Never a CDN at runtime.**
- Tests: Vitest (node environment) and fast-check.

## Manifest and security
- Permissions: exactly `tabs`, `sessions`, `bookmarks`. No host permissions,
  no content scripts, no network calls.
- CSP for extension pages includes `script-src 'self' 'wasm-unsafe-eval'` and
  `connect-src 'self'`; `img-src 'self' data:`. Do not loosen it.
- MediaPipe Tasks contains a usage-metrics sender (`odml.pa.googleapis.com`).
  `shell/netguard.ts` refuses every non-extension-origin `fetch`, XHR and
  beacon before MediaPipe loads, and the CSP blocks them as a second layer.
  Keep both.
- Remote favicons are not loaded. Use `data:` favicons, otherwise a generated sigil.
- **Only `src/background.ts` calls `chrome.tabs`, `chrome.bookmarks`,
  `chrome.sessions` (and `chrome.windows`).** The console talks to it through
  `shell/messages.ts`.
- The background validates the sender (own extension ID, console URL) and
  **re-checks pinned, audible, console and window membership right before every close**.

## Pure core / thin shell
- `src/core/*` is pure: no DOM, no `chrome`, no `Date.now`, no `performance`,
  no timers, no unseeded `Math.random` (use `mulberry32` from `core/geometry.ts`).
  Time comes in as `nowMs`. Imports only from `src/core`.
- `src/shell/*` holds all side effects: camera, tracker, render, HUD,
  pointer, sound, messages, netguard.
- **Every gesture threshold lives in `DEFAULT_THRESHOLDS` in `src/core/config.ts`**
  (extended/curled ratios, pinch band, pinch index-reach guard, palm thumb gap,
  flick speed, min confidence). Core functions take the config as a parameter
  that defaults to it. Don't add loose threshold constants elsewhere.
- Overrides from the tuning panel (`shell/debug.ts`, `?debug=1`) are stored in
  `localStorage` (never `chrome.storage`, which would need a new permission)
  and always pass through `sanitizeThresholds`. `minConfidence` never goes
  below `CONFIDENCE_FLOOR` (0.7).
- Temporal stability lives in `core/interaction.ts` and is time-based and
  palm-normalised: point grace (150 ms) and point-like hold, a One Euro
  reticle filter, release confirmation (100 ms open), and the flick guards
  (speed, travel, straightness, span ≥ 60 ms, trail reset after gaps > 120 ms).
  Never loosen them to make one clip pass, and never let a slow release close
  a tab.
- Mirror x **once**, in `shell/camera.ts`. Everything downstream works in
  mirrored screen pixels.
- Hand maths uses 2D Euclidean distances divided by palm size, so the classifier
  is invariant under translation, uniform scale and mirroring.

## Commands
- `npm run build`: typecheck, then build `dist/` (Load unpacked).
- `npm run dev`: watch build into `dist/`. Reload the extension in `chrome://extensions`.
- `npm test`, `npm run test:core`, `npm run check:purity`, `npm run check:trademarks`,
  `npm run check` (everything).
- Never use watch-mode test runners in automation. Use `vitest run`.
- `npm run test:browser` (needs `npm run browser:install` once) must only ever
  use Playwright's Chromium with a temporary profile and data: tabs. Never
  point it at a real Chrome profile. It cannot validate real-hand gestures,
  so never claim it does.
- File Save and File Create hooks run in the Kiro IDE and CLI V3, not in Kiro
  Web (kiro.dev/docs/hooks/types). In Web sessions, run `npm run check` yourself.

## Property tests that must keep passing
Classifier invariance (translation, scale, mirror) and `none` for invalid input.
Pinch band invariance. Rot total and monotonic. At most one action per grab.
Exact undo symmetry with counters never negative. Layout keeps 1 to 60 ghosts
in frame with under 20% overlap.
