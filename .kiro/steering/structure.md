---
inclusion: always
---

# Structure

```
console.html              Console page (HUD markup). The canvas scene is drawn by src/main.ts
public/
  manifest.json           MV3 manifest (permissions: tabs, sessions, bookmarks)
  icons/                  Procedural PNG icons (scripts/make-icons.mjs)
  mediapipe/
    hand_landmarker.task  Committed model
    wasm/                 Copied from node_modules at build (gitignored)
src/
  background.ts           Service worker. ONLY place that calls chrome.tabs/bookmarks/sessions
  main.ts                 Console entry: frame loop, wiring, event handling
  styles.css              HUD styles (AA contrast palette)
  core/                   PURE. No browser APIs, time passed in as nowMs
    config.ts             DEFAULT_THRESHOLDS (all gesture thresholds), sanitizeThresholds, thresholdsSnippet
    geometry.ts           Point, dist, rect overlap, mulberry32, hashString
    hysteresis.ts         Generic hysteresis + PINCH_BAND
    gestures.ts           handFeatures, classify, aimPoint, pinchPoint, palmCenter
    rot.ts                rotLevel, ECTOPLASM, formatAge
    layout.ts             playArea, jarRect, layoutGhosts, truncateTitle
    interaction.ts        idle/aiming/holding state machine -> events
    score.ts              record, undoLast, dropLast, summarize
  shell/                  Side effects
    camera.ts             getUserMedia, the single x-mirror, cover-fit transform
    tracker.ts            MediaPipe HandLandmarker from the extension origin
    netguard.ts           Refuses non-extension-origin network requests
    messages.ts           Console <-> background protocol, validators, send()
    render.ts             Canvas 2D scene: feed, ghosts, jar, reticle, beam, effects
    debug.ts              Tuning panel (?debug=1): live hand features, threshold sliders, localStorage
    hud.ts                DOM HUD, buttons, summary, camera help, toasts
    pointer.ts            Mouse and keyboard fallback
    sound.ts              Runtime-synthesised sound cues
tests/core/               Vitest + fast-check, one file per core module
tests/ui/                 Pure UI checks (WCAG contrast of the palette)
tests/scripts/            Unit tests for build-script rules (dist-rules.mjs)
tests/browser/            npm run test:browser: Playwright Chromium, temp profile, fake camera, disposable tabs only
docs/                     demo-script.md, submission-draft.md, console.png
scripts/                  copy-mediapipe, check-core-purity, check-trademarks, make-icons
.kiro/specs/spellcaster/  requirements.md, design.md, tasks.md
.kiro/steering/           product.md, tech.md, structure.md
.kiro/hooks/              Agent hooks (core tests, purity, trademark scan)
```

## Conventions
- One core module, one test file: `src/core/x.ts` ↔ `tests/core/x.test.ts`.
- Core functions return new objects. Never mutate inputs.
- Tunable numbers are named constants at the top of their core module.
- UI copy lives in `console.html` and `src/shell/hud.ts`, so the trademark scan covers it.
- Commit to `main` after each phase in `.kiro/specs/spellcaster/tasks.md`. Mark tasks done as you go.
