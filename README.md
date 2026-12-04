# Spellcaster

**A gesture-controlled, haunted tab cleaner for Chrome.** Every open tab is a
ghost floating over your own mirrored webcam feed. Point to aim, pinch to grab,
flick to banish a tab, or drop it in the jar to bookmark it first. A fist undoes
the last action.

Built for **Kiroween 2026**, Costume Contest category. The costume does real
work: how rotten a ghost looks tells you how long it has been since you used
that tab, so the creepiest ghosts are the ones worth closing.

![The actual Spellcaster app showing the Ghost ageing showcase: four ghosts labelled as SAMPLE data, fresh, stale, rotting and dead, side by side](https://github.com/DrunkWiz/spellcaster/releases/download/v0.2.0/Spellcaster-showcase.png)

*The actual app's Ghost ageing showcase. These four ghosts are clearly
labelled **SAMPLE** data that show the rot levels. They are not real tabs and
not real tab ages.*

**Demo video:** [Spellcaster-final-demo.mp4](https://github.com/DrunkWiz/spellcaster/releases/download/v0.2.0/Spellcaster-final-demo.mp4)
(release download). Each input is labelled on screen:
- **MOUSE:** real clicks on real, disposable tabs.
- **RECORDED HAND:** genuine pre-recorded camera footage played through the
  real pipeline.
- **SIMULATED HAND:** synthetic landmarks in a test-only build, never the
  distributed extension.

It is not a live-webcam recording. The competition also requires a separate
public YouTube video; that link will be added here once it is published.

Video never leaves this device.

---

## Install

### Ready-built release (no Node needed)

1. Download **[Spellcaster-v0.2.0.zip](https://github.com/DrunkWiz/spellcaster/releases/latest/download/Spellcaster-v0.2.0.zip)**
   from the [latest release](https://github.com/DrunkWiz/spellcaster/releases/latest) and unzip it.
2. In Chrome 121+, open `chrome://extensions`, turn on **Developer mode**, click
   **Load unpacked** and choose the `Spellcaster-v0.2.0` folder (the one
   containing `manifest.json`). `INSTALL.txt` inside repeats these steps.
3. Pin Spellcaster from the puzzle-piece menu and click its icon. The console
   opens for that window; clicking again focuses the same console.
4. Allow the camera when asked, or choose **Use the mouse**. Everything works
   with the mouse and keyboard too.

New here? Press **Practice** to learn the gestures on a practice ghost, and
**Ghost ageing** (in Practice or the Spellbook) to see what fresh, stale,
rotting and dead ghosts look like. Neither touches your real tabs.

### Build from source

You need Node.js 22+.

```bash
git clone https://github.com/DrunkWiz/spellcaster.git
cd spellcaster
npm ci
npm run build      # type-checks, builds dist/, verifies the manifest and no remote URLs
npm run package    # optional: build + release/Spellcaster-v<version>.zip
```

Then **Load unpacked** the `dist/` folder. `npm run dev` rebuilds `dist/` on
every change (press the reload button on the extension card afterwards).

## Gestures

Use one hand, held up in front of the camera.

| Gesture | How | What it does |
|---|---|---|
| **Point** | Index finger out, other fingers curled | Moves the aim reticle. A beam comes from your fingertip, and ghosts' eyes follow it. |
| **Pinch** | Thumb tip to index tip | Grabs the ghost under the reticle (or the one you aimed at in the last 0.4 s). |
| **Flick** | Release the pinch with a quick, deliberate throw: faster than 1.2 palm-widths per second and at least 0.3 palm-widths of fairly straight travel within 150 ms | **Banish**: closes the tab. |
| **Drop in jar** (Jar — Bookmark & close) | Release the pinch over the jar (bottom right) | **Jar**: bookmarks the tab into a folder called *Spellcaster Jar* (created if missing), then closes it. |
| **Slow release** | Release anywhere else, slowly | Nothing. The ghost floats back. |
| **Fist** | Hold for 0.6 s, with the thumb tucked over the fingers (a thumbs-up doesn't count) | **Undo** the last banish or jar. The tab comes back through `chrome.sessions.restore`, and a jarred bookmark is removed. |
| **Open palm** | Hold for 1 s | Pause or resume gestures (gesture actions only; the camera stays on). **End session** stops the camera. |

**Pointing tip:** hold your index finger *up*, roughly flat to the camera's
plane, as if pointing at something on a wall beside the screen. Don't aim it
straight at the lens. Aimed at the lens, the finger is foreshortened, so its
tip barely moves away from the knuckle in the image and reads as curled.

Details:
- All distances are measured in palm sizes (wrist to the middle-finger
  knuckle), so they work at any distance from the camera.
- The pinch engages below 0.25 and only releases above 0.35, so it doesn't
  flicker at the threshold.
- **What "confidence 0.7" means here.** Two layers apply, and neither is a
  single "is this a real hand" probability:
  1. MediaPipe's own thresholds (`minHandDetectionConfidence` for palm
     detection, `minHandPresenceConfidence` for hand presence, and
     `minTrackingConfidence`) are all set to 0.7. The last one is a
     bounding-box overlap (IoU) threshold between frames, not a probability.
     Hands that fail them are never returned, and MediaPipe does not expose
     their per-frame scores.
  2. For each returned hand, Spellcaster also ignores the frame when the
     *handedness* score is below 0.7. That score is MediaPipe's probability
     for the Left/Right label. It is used as a per-frame quality proxy, not as
     a detection confidence.
- If no hand is seen for 1 s, the HUD shows **Tracking lost** and drops any
  held ghost without acting on it.
- If you release over the jar while moving fast, jar wins over flick, because
  it is the gentler action.
- **Smoothing and forgiveness** (all time-based, measured in palm sizes):
  - Once you point, aiming continues while the hand still looks roughly like
    a point, and survives up to 150 ms of misread frames. Fist, palm and pinch
    end it immediately.
  - The reticle is smoothed, more when still and less when moving.
  - A held ghost is released only after the pinch has read open for 100 ms,
    so one noisy frame or a short tracking blip doesn't drop it.
  - Shaking, jitter, slow releases and a hand re-detected after a gap can't
    count as a flick.

## Practice mode

Press **Practice** in the header to try **Point → Pinch → Flick → Undo** on a
single labelled practice ghost. It never starts on its own.
- **Real tabs are safe.** A gold bar stays up while you practise. Nothing
  there closes a tab, makes a bookmark or reopens a tab, and the real score,
  history and tab count don't change.
- **Same gestures as live.** The real classifier and state machine run
  against the practice ghost.
- **Without a camera** it works with the mouse and keyboard. The copy says so,
  and the final step points out that mouse steps don't test your gestures.
- **Controls.** **Restart** starts over and **Exit practice** returns to your
  real tabs. Neither starts the camera if you chose the mouse. A reload always
  starts live.
- **Switching is safe.** Switching modes or restarting drops any held ghost
  without acting, and the disarm survives Pause/Resume. Gestures stay disarmed ("Point or relax your fingers to continue"; an open palm is a command, not neutral) until your hand is open and neutral, so a pinch or fist held
  across the switch can't act in the other mode.

### Ghost ageing showcase

**Ghost ageing** (a button in the practice bar, or in the Spellbook) shows four
**sample** ghosts side by side: fresh (under 1 h), stale (1 h to 1 day),
rotting (1 day to 3 days) and dead (3 days or more). They are drawn by the same
renderer and labelled from the same rot rule as real ghosts, carry no dates,
and can't be selected, closed, jarred or undone. Ageing is a cue for what to
review, not a verdict: an old tab isn't automatically unwanted. **Back to
lesson** returns to the practice ghost; **Exit practice** returns to your tabs.

## Feedback while you hold

- **Footer.** It says **Holding: <title>** (or **Dragging: <title>**) while a
  ghost is in your hand or on the mouse, with what letting go will do. Banish
  and Jar are disabled meanwhile, so they can't hit a different, older
  selection.
- **Fist and palm ring.** Holding a fist (undo, 0.6 s) or an open palm
  (pause or resume, 1 s) shows a ring near your hand and a meter in the
  header. Both come from the state machine's own hold timer, so they reset if
  tracking drops and never refill after the action fires. For screen readers,
  the meter's value changes only in 10% steps.
- **Releasing.** A small ring shows while a release is being confirmed.

## Tuning (optional)

The defaults are meant to work without tuning, and the controlled default demo
and the ASL replay at `ba8b27f` used untouched defaults. The tuning panel
(`?debug=1`, or **Spellbook → Tuning panel**) is still there if your camera or
hand needs it:
- It shows the live classifier values and has sliders for every threshold.
- Values are saved in `localStorage`. **Reset to defaults** clears them, and
  **Copy thresholds** exports them.
- Changes are clamped to safe ranges, and confidence never goes below 0.7.

## Mouse and keyboard

With no camera (or after you choose **Use the mouse**), Spellcaster stays in
mouse mode for that console tab, including after **Continue** or a reload. It
won't ask for the camera again until you press **Try camera**. The header
shows how many tabs are left to clear (pinned tabs, tabs playing sound and the
console aren't counted). When none are left, the field says so and offers
Undo.

| Input | What it does |
|---|---|
| Click a ghost | Select it |
| Drag a ghost onto the jar | Jar it |
| **Banish** / **Jar** buttons | Act on the selected ghost |
| **Undo** button, Ctrl+Z, ⌘Z | Undo |
| **Pause** button | Pause or resume gesture tracking |
| Arrow keys (with the ghost field focused) | Cycle the selection |
| Delete / Backspace | Banish the selected ghost |
| J | Jar the selected ghost |
| **End** | Stop the camera and show the summary |

## Rot

| Last used | Level | Looks like | Ectoplasm |
|---|---|---|---|
| under 1 hour | fresh | smooth, glowing, bright eyes | 1 |
| under 1 day | stale | sagging, droopy eyelids, drips | 2 |
| under 3 days | rotting | jagged hem, holes, stitches, crooked mouth | 3 |
| 3 days or more unused | dead | tattered, X eyes, crawlies, flickers | 5 |

Age is time since a tab was last used (`tab.lastAccessed`), never time since it was opened. Rot never relies on colour alone. Each level has a different silhouette and
face, and every ghost carries a text tag such as `rotting · 2 d`. With
`prefers-reduced-motion`, ghosts stop drifting and dead ghosts stop
flickering.

**Never touched:** pinned tabs, tabs playing audio, and the console itself
get no ghost. The background re-checks all three, plus the window, right
before every close.

The HUD shows the current gesture, souls banished, souls jarred and
ectoplasm points (a game score). Undo subtracts exactly what the action added. **End** shows tabs
cleared, the oldest tab cleared and its age, and the ectoplasm total.

## Privacy guarantee

**Video never leaves this device.** In fact Spellcaster makes no network
requests at all, and the build enforces this in several layers:

- **On-device tracking.** MediaPipe HandLandmarker runs as WebAssembly inside
  the console page. The WASM runtime and the model are bundled in the
  extension and loaded from its own `chrome-extension://` origin. Nothing is
  loaded from a CDN.
- **Browser-enforced CSP.** The extension page policy is `script-src 'self'
  'wasm-unsafe-eval'; connect-src 'self'; img-src 'self' data:; …`, so the page
  cannot open connections to anywhere else.
- **MediaPipe metrics disabled.** The MediaPipe Tasks library includes a
  usage-metrics uploader that sends to a Google endpoint. It sends performance
  statistics, not video, but it is still a network call. Spellcaster blocks it
  three ways:
  1. The build replaces the endpoint with an inert URL.
  2. `src/shell/netguard.ts` refuses any `fetch`, XHR or beacon to a different
     origin.
  3. The CSP blocks it.
- **Checked on every build.** `scripts/check-dist.mjs` fails the build if any
  remote URL appears in the output, if the permissions differ from `tabs`,
  `sessions` and `bookmarks`, or if host permissions or content scripts sneak in.
- **Minimal permissions.** `tabs` (titles and last-used times), `sessions`
  (undo) and `bookmarks` (the jar). There are no host permissions and no
  content scripts, so Spellcaster cannot read or change any web page.
- **Remote favicons are not loaded**, because loading them would be a network
  request. Inline (`data:`) favicons are shown. Otherwise the ghost wears a
  generated sigil with the site's initial.
- **End stops the camera.** Video frames are never stored or recorded.

## How it's built

```
src/background.ts   service worker: the only code that calls chrome.tabs / bookmarks / sessions
src/main.ts         console page: frame loop and wiring
src/core/           pure functions, no browser APIs, time passed in as nowMs
  config.ts         every gesture threshold (DEFAULT_THRESHOLDS), sanitizing, snippet
  gestures.ts       21 landmarks → point / pinch / fist / palm / none
  hysteresis.ts     pinch band (0.25 / 0.35)
  rot.ts            lastAccessed → fresh / stale / rotting / dead, ectoplasm
  layout.ts         grid layout with drift, jar and play area, title truncation
  interaction.ts    idle → aiming → holding state machine → events
  score.ts          record / undo / summary
src/shell/          side effects
  camera.ts         getUserMedia and the ONE place x is mirrored
  tracker.ts        MediaPipe HandLandmarker from the extension origin
  render.ts         Canvas 2D: feed treatment, procedural ghosts, jar, beam
  debug.ts          tuning panel: live features, threshold sliders (localStorage)
  hud.ts, pointer.ts, sound.ts, messages.ts, netguard.ts
```

There is no UI framework: TypeScript, Vite and Canvas 2D only. Sounds are
synthesised with Web Audio at runtime, and all art is procedural. See
[CREDITS.md](CREDITS.md).

## How Kiro was used

**Spec.** `.kiro/specs/spellcaster/` holds `requirements.md` (numbered
requirements with acceptance criteria), `design.md` (architecture, every core
module's algorithm, the state machine and the testing strategy) and
`tasks.md`. The tasks were ordered so that a working end-to-end demo was
committed (phase 3) before any visual polish (phase 4), with one commit per
phase. The spec also records the decisions the brief didn't settle:
- Jar beats flick.
- Undoing a jar also removes its bookmark.
- Unknown tab ages count as fresh.
- Remote favicons are replaced by sigils.

**Steering.** `.kiro/steering/product.md`, `tech.md` and `structure.md` are
always included. They hold the rules that must survive every change:
- protected tabs
- the exact gesture thresholds
- the permission list and CSP
- "only background.ts calls chrome.tabs/bookmarks/sessions"
- pure core / thin shell
- mirror x once
- no franchise references

**Hooks.** `.kiro/hooks/` contains three command hooks, each defined for the
`PostFileSave` and `PostFileCreate` triggers:

| Hook | Fires on | Runs |
|---|---|---|
| `core-tests-on-change.json` | `src/core/**`, `tests/core/**` | `npm run test:core` (the Vitest + fast-check suite) |
| `core-purity-check.json` | `src/core/**` | `npm run check:purity`: compiles `src/core` with no DOM or chrome types, then rejects `chrome.*`, browser globals, `Date.now`, `performance`, timers and `Math.random` (core uses a seeded PRNG) |
| `trademark-scan.json` | `console.html`, `README.md`, `CREDITS.md`, `src/**`, `public/**`, `assets/**` | `npm run check:trademarks`: scans UI copy, docs and asset names for third-party franchise names |

What has and hasn't been validated about the hooks:
- **Format.** The hook files were checked against the official format at
  [kiro.dev/docs/hooks](https://kiro.dev/docs/hooks/) and the trigger list at
  [kiro.dev/docs/hooks/types](https://kiro.dev/docs/hooks/types/), both read
  on 2026-12-04. They use `version: "v1"`, PascalCase triggers, a regex
  `matcher` against the file path, `timeout` in seconds and a `command`
  action, all as documented. No changes were needed.
- **`npm run check:hooks`** re-checks the documented fields and trigger names.
  It also tests each matcher against sample paths that should and should not
  match, and confirms each command is an existing npm script.
- **Commands.** Each hook command was run by hand and exits 0 on a clean tree.
  The purity and trademark checks were also shown to exit 1 on a planted
  violation. Per the docs, a non-zero exit sends stderr to the agent.
- **Firing was not observed.** The docs say File Save and File Create triggers
  run in the Kiro IDE and CLI V3, while Kiro Web sessions run only Prompt
  Submit, Agent Stop, Session Start, Pre Tool Use and Post Tool Use. This
  project was built in Kiro Web, so in this repo's development the hooks
  served as documented, runnable checks. The same commands were run directly,
  and they were not seen firing automatically. They should fire when the repo
  is opened in the Kiro IDE or CLI V3, but that has not been verified.

**Property-based tests.** `tests/core/` uses fast-check:
- **Classifier invariance.** Translating, uniformly scaling or mirroring a hand
  never changes the result. Coordinates are generated on a dyadic grid with
  power-of-two scales, so the transformed hands produce bit-identical ratios,
  and the test can demand exact equality, not "close enough". A second property
  checks that canonical poses survive realistic rotation, scale and position.
- **Invalid input.** Short arrays, long arrays, NaN or infinite coordinates, and
  arbitrary junk all give `none`.
- **Pinch hysteresis.** For any distance in [0.25, 0.35], and for any sequence
  of in-band distances, the pinch state never changes.
- **Rot.** Rot is total (every input, including NaN, ±∞ and missing values,
  gives a level) and monotonic.
- **One action per grab.** For random sequences of up to 120 frames (mixed
  poses, positions, confidences, gaps, junk frames and Pause-button presses)
  the state machine emits at most one banish or jar per grab, always for the
  grabbed ghost.
- **Low confidence.** Frames whose confidence value (the handedness score in
  the real tracker) is below 0.7 never produce an event, for any tuned config.
- **Undo symmetry.** `undoLast(record(s, e))` deep-equals `s` for any reachable
  `s`, and counters are never negative.
- **Layout.** 1 to 60 ghosts on viewports from 320×240 to 3840×2160 stay inside
  the play area, overlap pairwise by less than 20%, and never cover the jar.

Example-based tests script real gesture sequences: flick, slow release, jar
drop, fist undo held for 3 s (exactly one undo), palm pause and resume,
tracking loss mid-hold, and the confidence gate. `tests/ui/contrast.test.ts`
checks every HUD and label colour against WCAG AA. Tests run in Node and never
touch the network, the camera or chrome APIs.

`tests/scripts/dist-rules.test.ts` covers the build's remote-URL scan. It
checks that Windows (`mediapipe\wasm\…`) and POSIX paths are handled the same
way, and that application code is still scanned.

```bash
npm test               # unit, property, contrast and script-rule tests (Node only)
npm run check          # type checks + purity + trademarks + hook format + tests
```

### Browser checks (`npm run test:browser`)

These checks drive the built extension in a real Chromium:

```bash
npm run browser:install   # once: downloads Playwright's own Chromium build
npm run test:browser      # builds dist/, then runs tests/browser/*.e2e.ts
```

- **Isolated.** Each run launches Playwright's Chromium, not your Chrome, with
  a brand-new temporary profile (and temporary HOME) that is deleted
  afterwards. Your tabs, bookmarks, history and webcam are never seen or
  touched. Every tab the checks close, jar or restore is a disposable `data:`
  page the checks created inside that profile.
- **Fake camera.** Input is Chromium's synthetic test pattern
  (`--use-fake-device-for-media-stream`).
- **Covered:**
  - the camera starts and MediaPipe loads under the CSP
  - which tabs get ghosts (pinned and console tabs are excluded)
  - banish, undo, jar and undoing a jar, via both keyboard and mouse
  - the background refusing protected tabs and malformed requests
  - the summary
  - no external requests and no CSP errors
  - tuning panel: toggling, saving to `localStorage`, sanitising tampered
    values, Copy thresholds (with its fallback), Reset
  - with the tuning panel open at 1366×768, 1280×720 and 1024×600: no ghost
    under the panel or the jar, every ghost clickable, no HUD button covered,
    and no drift under reduced motion
  - **Real hand photos** (`real-photos.e2e.ts`): five official MediaPipe test
    photos, used as a still camera image, run through the bundled
    HandLandmarker. They show point, fist (held, it undoes once), open palm
    (held, it pauses once), and that thumbs-up and victory trigger nothing.
    Results and limits are in
    [docs/real-hand-validation.md](docs/real-hand-validation.md).
  - **Camera missing and camera denied** (`fallback.e2e.ts`): the right help
    message, then click-to-Banish, Ctrl+Z, drag to jar, the Undo button and
    End all work by mouse.
  - **Audible tabs**, with real (unmuted) tab audio: no ghost, and the close
    is refused. The test reports itself as skipped on a machine with no audio
    output.
- **Not covered:**
  - **Live webcams and moving hands.** A still photo can't flick, drag or
    pinch-and-release.
  - **Pinch from a real hand.** No licence-traceable real pinch photo was
    found.
  - **Other hands and lighting.** The thresholds have been checked on five
    real photos only.
- **Bounded.** Tests time out after 60 s, setup after 120 s and polls after 5 s.

## Known limitations

- **Hand model.** The brief asked for the *lite* model, but MediaPipe
  publishes only one HandLandmarker bundle for the Tasks API
  (`hand_landmarker.task`, 7.8 MB). That is the file bundled here. A lite
  bundle could be swapped in later without code changes.
- **Gesture thresholds** follow the brief exactly. Testing so far:
  synthetic hands, plus five real still photos (point, fist, palm, thumbs-up,
  victory) through the real model. They have **not** been tested on a live
  webcam, on moving hands, or on a real pinch. Use the tuning panel (above).
- **Thumbs-up vs fist.** A fist only counts when the thumb is tucked: its tip
  must be within `thumbOutGap` (0.5 palm sizes) of a finger joint. That stops
  a thumbs-up from undoing. It was checked on only 5 real photos. A fist with
  the thumb sticking out sideways might not register. If real fists don't
  undo, **raise** "Thumb raised…" in the tuning panel (a fist needs gap ≤
  threshold). Lower it only if a thumbs-up still undoes.
- **Favicons.** Most sites' favicons are remote, so those ghosts show a sigil.
  Adding the `favicon` permission to the manifest would let the background
  serve Chrome's cached favicons from the extension origin, still with no
  network. The code already supports it.
- **Audible tabs** are protected whenever Chrome reports them as playing
  sound. That state changes from moment to moment.

## Licence

[MIT](LICENSE) © 2026 DrunkWiz. Third-party notices are in [CREDITS.md](CREDITS.md).
