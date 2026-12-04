# Requirements: Spellcaster

Spellcaster is a Manifest V3 Chrome extension that turns tab cleanup into a
gesture-controlled ghost hunt. Every closable tab in a window is a ghost that
floats over the user's own mirrored webcam feed. The user points, pinches and
flicks to banish ghosts (close tabs) or drops them into a jar (bookmark, then
close). The haunted styling carries information: how rotten a ghost looks is
how long ago the tab was last used.

Built for the Kiroween 2026 hackathon, Costume Contest category.

## Glossary

- **Console**: the extension page `console.html`. One console belongs to one
  browser window, the *source window*.
- **Ghost**: the on-screen representation of one closable tab in the source window.
- **Protected tab**: a tab that is pinned, audible, or is a console tab. Protected
  tabs never get a ghost and are never closed.
- **Palm size**: 2D distance from the wrist landmark (0) to the middle-finger
  MCP landmark (9). All hand distances and speeds are measured in palm sizes.
- **Pinch ratio**: distance from thumb tip (4) to index tip (8) divided by palm size.
- **Banish**: close a tab. **Jar**: bookmark a tab into the *Spellcaster Jar*
  folder, then close it. **Undo**: reopen the most recently banished or jarred
  tab with `chrome.sessions.restore`.
- **Confident frame**: a tracker frame with exactly one hand whose confidence is
  at least 0.7. The tracker returns only hands that pass MediaPipe's
  detection, presence and tracking thresholds (all 0.7). The per-hand value
  checked here is MediaPipe's handedness score, used as a proxy because no
  per-frame detection score is exposed.

## Requirement 1: Open the console

**User story:** As a user, I want one click on the toolbar icon to take me to
the console for my current window, so I never end up with duplicates.

1. WHEN the user clicks the toolbar icon AND no console exists for the current
   window THEN the extension SHALL open `console.html` in a new tab in that
   window, recording the window ID as the source window.
2. WHEN the user clicks the toolbar icon AND a console for the current window
   already exists THEN the extension SHALL activate that tab and focus its window
   instead of opening another one.

## Requirement 2: Ghosts for tabs

**User story:** As a user, I want each tab to appear as a labelled ghost so I
can recognise what I'm about to close.

1. The console SHALL show one ghost for every tab in the source window that is
   not protected, and no others.
2. Each ghost SHALL be labelled with the tab title truncated to at most 28
   characters (an ellipsis counts as one character) and with the tab's favicon,
   or a generated sigil when no favicon can be shown without a network request.
3. WHEN tabs in the source window are created, closed, updated, moved, pinned,
   unpinned, or start or stop playing audio THEN the ghost set SHALL update
   within 2 seconds.
4. The layout SHALL keep every ghost, for any count from 1 to 60, fully inside
   the play area, with any two ghosts overlapping by less than 20% of the
   smaller ghost's area.

## Requirement 3: Rot

**User story:** As a user, I want old tabs to look rotten so I can spot the
ones worth closing at a glance.

1. The rot level SHALL be computed from `tab.lastAccessed` and the current time:
   *fresh* under 1 hour, *stale* under 1 day, *rotting* under 3 days, *dead* at
   3 days or more.
2. The rot function SHALL be total (it returns a level for every input,
   including missing, non-finite or future timestamps) and monotonic (an older
   tab never has a lower level than a newer one).
3. Dead ghosts SHALL look tattered, flicker, and have crawlies.
4. Rot SHALL NOT be conveyed by colour alone. Each level SHALL differ in shape
   and SHALL carry a text tag naming the level and the age.

## Requirement 4: Camera

**User story:** As a user, I want to see myself through a haunted lens, and to
know my video stays private.

1. The console SHALL show the webcam feed mirrored horizontally, darkened, with
   a green ectoplasm tint.
2. The horizontal mirror SHALL be applied in exactly one module (`shell/camera.ts`),
   both to the drawn video and to the landmark coordinates.
3. The HUD SHALL always show the line "Video never leaves this device."
4. IF camera permission is denied or no camera is available THEN the console SHALL
   explain how to allow camera access, offer a retry, and keep every ghost
   action available by mouse and keyboard.

## Requirement 5: Gestures

**User story:** As a user, I want to clean tabs with my hand.

1. The tracker SHALL use MediaPipe HandLandmarker tracking one hand, with its
   WASM runtime and model loaded from the extension's own origin.
2. *Point* (index extended; middle, ring and pinky curled) SHALL move an aim
   reticle with a beam drawn from the index fingertip.
3. *Pinch* SHALL engage when the pinch ratio drops below 0.25 and SHALL release
   only when it rises above 0.35. Inside that band the pinch state SHALL NOT change.
4. WHEN a pinch engages over a ghost (or within 400 ms of aiming at one) THEN
   that ghost SHALL be grabbed and follow the hand.
5. WHEN a held ghost is released over the jar THEN the ghost SHALL be jarred.
6. WHEN a held ghost is released elsewhere while the hand moved faster than 1.2
   palm sizes per second over the last 150 ms THEN the ghost SHALL be banished.
7. WHEN a held ghost is released elsewhere more slowly THEN nothing SHALL happen
   and the ghost SHALL return to its place.
8. A *fist* held for 0.6 s SHALL undo the last banish or jar, once per hold.
9. An *open palm* held for 1 s SHALL pause or resume gesture tracking, once per hold.
   While paused, only the open-palm resume gesture SHALL have an effect.
10. The system SHALL NOT act on any frame that is not a confident frame.
11. IF no confident frame arrives for 1 s THEN the HUD SHALL show "Tracking lost"
    and any held ghost SHALL be released without an action.
12. The gesture classifier SHALL give the same result for a hand that is
    translated, uniformly scaled, or mirrored horizontally, and SHALL return
    *none* for missing, short, or non-finite landmark input.
13. For any sequence of frames, the interaction state machine (states *idle*,
    *aiming*, *holding*) SHALL emit at most one banish-or-jar action per grab.

## Requirement 6: Tab actions

**User story:** As a user, I want closing to be safe and undoable.

1. Only the background service worker SHALL call `chrome.tabs`, `chrome.bookmarks`
   or `chrome.sessions`.
2. Before every close, the background SHALL re-read the tab and refuse to close it
   if it is pinned, audible, a console, or no longer in the source window.
3. Jarring SHALL bookmark the tab into a folder titled "Spellcaster Jar", creating
   the folder if it does not exist, and then close the tab.
4. Undo SHALL reopen the tab with `chrome.sessions.restore`. Undoing a jar SHALL
   also remove the bookmark it created.
5. The background SHALL only accept requests from the extension's own console pages.

## Requirement 7: Score and summary

**User story:** As a user, I want a score so cleaning feels like a game.

1. The HUD SHALL show the current gesture name, souls banished, souls jarred and
   ectoplasm collected.
2. Ectoplasm per cleared tab SHALL be 1 fresh, 2 stale, 3 rotting, 5 dead.
3. A score change SHALL only be applied after the background confirms the tab
   was closed.
4. Undo SHALL subtract exactly what the undone action added. No counter SHALL
   ever be negative.
5. WHEN the user presses End THEN the console SHALL stop the camera and show a
   summary: tabs cleared, the oldest tab cleared and its age, and total ectoplasm.

## Requirement 8: Mouse, keyboard and accessibility

**User story:** As a user without a camera, or who can't use gestures, I want
every action to work another way.

1. Clicking a ghost SHALL select it; dragging a ghost onto the jar SHALL jar it;
   a Banish button SHALL banish the selected ghost; Ctrl+Z (Cmd+Z on macOS) SHALL undo.
   Pause and End SHALL also be buttons.
2. HUD text SHALL meet WCAG 2.2 AA contrast (4.5:1 for normal text).
3. WHEN `prefers-reduced-motion: reduce` is set THEN ghosts SHALL NOT drift and
   dead ghosts SHALL NOT flicker.

## Requirement 9: Privacy, permissions and security

1. The manifest SHALL request only the `tabs`, `sessions` and `bookmarks`
   permissions, with no host permissions and no content scripts.
2. The extension SHALL make no network requests. The extension-page CSP SHALL be
   `script-src 'self' 'wasm-unsafe-eval'` and SHALL restrict `connect-src` and
   `img-src` to the extension itself (plus `data:` images).
3. No MediaPipe file SHALL be fetched from a CDN at runtime.

## Requirement 10: Architecture and tests

1. `src/core` SHALL contain only pure functions with no browser APIs, no
   `Date.now`, and no unseeded `Math.random`. Time SHALL be passed in as `nowMs`.
2. `src/shell` SHALL contain the camera, tracker, renderer and messaging code.
3. Vitest with fast-check property tests SHALL cover the properties in
   Requirements 2.4, 3.2, 5.3, 5.12, 5.13 and 7.4. Tests SHALL NOT touch the
   network, the camera or chrome APIs.

## Requirement 11: Originality and licensing

1. The project SHALL NOT use any film-franchise names, logos, quotes or music.
   Ghost art SHALL be procedural.
2. Any sound SHALL be original or CC0, with sources listed in `CREDITS.md`.
3. The repository SHALL include an MIT `LICENSE` for DrunkWiz and SHALL NOT
   gitignore `.kiro`.

## Requirement 12: Kiro setup and docs

1. `.kiro/steering` SHALL contain `product.md`, `tech.md` and `structure.md`.
2. `.kiro/hooks` SHALL contain hooks that (a) run the core test suite when
   `src/core` or `tests/core` changes, (b) check `src/core` purity, and (c) scan
   UI copy, README and assets for third-party trademarks.
3. The README SHALL cover installing with *Load unpacked*, a gestures table, the
   privacy guarantee, and how Kiro specs, steering, hooks and property-based tests
   were used.

## Requirement 13: Threshold tuning

**User story:** As the demo presenter, I want to tune gesture thresholds on
my own hand, because the defaults were only checked against synthetic hands.

1. Every gesture threshold (extended ratio, curled ratio, pinch index-reach
   guard, palm thumb gap, pinch band, flick speed, minimum confidence) SHALL be
   defined in one exported config object in `src/core/config.ts`.
2. WHEN the console is opened with `?debug=1`, or the user presses the
   Spellbook's Tuning panel button, THEN a panel SHALL show live: pose, pinched,
   pinch ratio, index reach, each finger's tip/pip ratio and state, tracker
   confidence and hand speed in palms per second.
3. The panel SHALL let the user adjust every threshold live with sliders. The
   values SHALL be kept in `localStorage`, with no new permissions, and SHALL
   be sanitized on load: clamped to range, with a band that is never inverted
   and confidence never below 0.7.
4. A Copy thresholds button SHALL copy the values as a TypeScript snippet. If
   the clipboard is unavailable, the snippet SHALL be shown, selected.
5. The summary's oldest-tab line SHALL read naturally for every age, for
   example "(last used just now)" or "(3 d old)".

## Requirement 14: Reproducible handoff

1. `npm run test:browser` SHALL build the extension and drive it in
   Playwright's Chromium, using a temporary profile deleted after the run, a
   fake camera, and only tabs it creates itself. It SHALL never open the
   user's browser, tabs or webcam, and the documentation SHALL state that it
   cannot validate real-hand recognition.
2. WHILE the tuning panel is open, no ghost SHALL be laid out under it, every
   ghost SHALL stay clickable, the panel SHALL NOT cover the bottom HUD
   controls, and reduced motion SHALL still stop drift. This SHALL hold at
   viewports down to 1024×600.
3. The hook files SHALL follow the documented Kiro v1 hook format, and the
   documentation SHALL state which triggers run on which Kiro surface.
4. `docs/demo-script.md` (a recording plan under 3 minutes) and
   `docs/submission-draft.md` SHALL describe only features that exist, and
   SHALL state that real-webcam validation is still outstanding.
5. The build's remote-URL check SHALL exempt MediaPipe vendor files on both
   Windows and POSIX paths, and SHALL keep scanning application code.
6. When a restore fails, the action SHALL keep counting in the score and the
   summary, and the next undo SHALL target the action before it.
7. Wording SHALL call the per-frame value the *handedness* score, and SHALL
   describe MediaPipe's detection, presence and tracking thresholds
   accurately.

## Requirement 15: Webcam-free validation

1. Real-hand tests SHALL use only genuine photos and expected landmarks with
   traceable licences and recorded hashes. They SHALL NOT present synthetic
   landmarks as real footage.
2. Real samples SHALL be run through the bundled HandLandmarker and the app's
   classifier and state machine. Any simulated time, motion or transform
   SHALL be labelled.
3. A raised thumb (thumbs-up) SHALL NOT be classified as a fist. The
   distinction SHALL be invariant to translation, scale and mirroring.
4. Camera missing and camera denied SHALL be tested with the full mouse
   fallback. Audible-tab protection SHALL be tested with real tab audio where
   available, or reported as skipped.
5. A report SHALL list measured results and everything not validated, and
   SHALL NOT count a blank fake camera or still photos as webcam validation.

## Requirement 16: Judge-focused UI polish

1. The HUD SHALL use quiet neutral surfaces and hairlines, with no glow or
   coloured shadows on panels, one accent colour (amber) for selection,
   keycaps, primary actions and focus, and readable text meeting WCAG AA. It
   SHALL fit without wrapping at 1366×768, 1280×720 and 1024×600.
2. The HUD SHALL show the current number of eligible (closable) tabs, and a
   concise helper explaining that Banish closes a tab, Jar bookmarks it then
   closes it, Undo brings it back, and pinned or audio tabs are protected.
   Action buttons SHALL have descriptive titles and keycaps.
3. With no camera, the help SHALL make "Use the mouse" the primary action,
   and SHALL show permission steps only when permission was denied. An
   explicit mouse choice SHALL be remembered for the console tab and SHALL
   NOT be overridden by Continue or a reload. "Try camera" SHALL stay
   available and SHALL clear the choice.
4. With no eligible ghosts, the field SHALL show an empty state with Undo
   and summary actions. The summary SHALL lead with the real total, keep the
   oldest-tab and ectoplasm lines, and offer an explicit Continue. Escape or
   Close SHALL NOT restart the camera.
5. Typical 6–12 ghosts SHALL use two or more rows where they stay a usable
   size. Ghosts SHALL never be laid out under the header, help banner,
   footer, tuning panel or jar. Tab order and the 1–60 ghost guarantees SHALL
   hold.

## Requirement 17: Stable defaults

1. Aiming SHALL tolerate brief misclassified frames (up to 150 ms) and
   roughly-pointing hands after a clear point, and SHALL end at once on a
   fist, open palm or pinch. The reticle SHALL be smoothed adaptively, with
   palm-normalised speed so scale doesn't change the smoothing.
2. A held ghost SHALL be released only after the pinch reads open for
   100 ms. Low-confidence gaps under 1 s SHALL NOT release it.
3. A flick SHALL require speed above `flickSpeed`, at least `flickMinTravel`
   of net travel, a straightness of at least 0.6, and a measured span of at
   least 60 ms. Still-hand jitter, shaking, slow releases (≤ 1 palm size/s)
   and position jumps across tracking gaps SHALL NOT banish.
4. Jar priority, the fist-vs-thumb and fist-vs-pinch guards, confidence and
   tracking-loss safety, and at most one action per grab SHALL be preserved.
   Saved threshold overrides SHALL be kept; new fields fall back to defaults.
5. Unobserved time (null or low-confidence frames) SHALL NOT count toward a
   pending release or an unfired fist or palm hold; both restart from fresh
   confident frames. A held ghost, `lastSeenMs` and the 1 s lost rule are
   kept, and an already-fired hold SHALL NOT re-fire after a short gap.

## Requirement 18: Practice and feedback

1. An opt-in Practice mode SHALL teach Point → Pinch → Flick → Undo on one
   labelled practice ghost, using the real classifier and state machine. It
   SHALL show a persistent "Practice: real tabs are safe" bar with the step,
   Restart and Exit. It SHALL never call the background (no close, bookmark
   or restore), never change the real score, history or tab count, and SHALL
   NOT start or retry the camera.
2. Switching modes and Restart SHALL drop any hold or pending release
   without an action, and SHALL disarm grabs and fist/palm holds until a
   neutral hand is seen. Pause/Resume SHALL keep its original meaning but
   SHALL preserve an existing disarm.
3. Mouse and keyboard practice SHALL work without a camera, with
   input-specific copy that never claims a gesture was tested.
4. While a ghost is held by the hand or dragged by the mouse, the footer
   SHALL say so and the Banish/Jar buttons SHALL be disabled. One pure
   function (`focusFeedback`) SHALL decide this.
5. Fist/palm hold progress SHALL be derived only from the core `poseHold` on
   confident frames, clamped to 0..1, hidden when stale, lost or disarmed,
   and SHALL never refill after firing. A pending release MAY show progress.
   The accessible meter SHALL update in coarse steps, not every frame.

## Requirement 19: Ghost ageing showcase and release

1. An opt-in Ghost ageing showcase (from Practice or the Spellbook) SHALL show
   four sample ghosts, one per rot level, labelled as sample data with ranges
   derived from ROT_THRESHOLDS, drawn by the existing renderer, with no dates.
   The samples SHALL NOT be actionable and SHALL send no background messages.
2. The practice bar SHALL separate the step number, the step title (about
   18 px) and the instruction (about 15 px), and SHALL hide the footer's
   general helper while practising.
3. `npm run package` SHALL build and write `release/Spellcaster-v<version>.zip`.

## Known deviation

The brief asks for the *lite* hand model. MediaPipe only publishes one
HandLandmarker bundle for the Tasks API (`hand_landmarker.task`, float16,
about 7.8 MB). Spellcaster bundles that file. If a lite `.task` bundle is
published later, it can be swapped in without code changes.
