# Submission draft: Spellcaster

> **Draft only.** This has not been submitted anywhere. Check the event's
> actual form fields and rules before you reuse any of this. Fill in the
> placeholders yourself; nothing here invents entrant details.

- **Entrant / team:** _[fill in]_
- **Category:** Costume Contest (as stated in the original project brief)
- **Repository:** https://github.com/DrunkWiz/spellcaster (MIT licence)
- **Demo video:** _[fill in after recording; see docs/demo-script.md]_

## What it is

Spellcaster is a Manifest V3 Chrome extension that turns tab cleanup into a
hand-gesture ghost hunt. Clicking the toolbar icon opens a console showing
your mirrored webcam feed with a green "ectoplasm" tint. Every closable tab in
that window floats over the feed as a ghost, labelled with its title.

- **How you clean up:**
  - **Point** to aim a beam.
  - **Pinch** to grab a ghost.
  - **Flick** to banish it (close the tab).
  - **Drop it in the jar** to bookmark it, then close it.
  - Hold a **fist** to undo through `chrome.sessions.restore`.
  - Hold an **open palm** to pause tracking.
- **Protected tabs.** Pinned tabs, tabs playing audio and the console itself
  never get a ghost, and the background re-checks this before every close.
- **Mouse and keyboard fallback.** Every action also works without the camera.

**How the costume does work.** Rot shows how long ago a tab was used: fresh
under 1 hour, stale under 1 day, rotting under 3 days, dead after that. Each
level changes the ghost's silhouette and face (smooth, then sagging, then
holey, then tattered with crawlies and flicker), and every ghost carries a
text tag such as "rotting · 2 d". The scariest ghosts are the tabs most
worth closing, and the information never depends on colour alone. The HUD
text meets WCAG AA (checked by a unit test), and `prefers-reduced-motion`
stops drift and flicker.

## How Kiro was used (everything below is in the repo)

- **Spec.** `.kiro/specs/spellcaster/` holds `requirements.md` (13 numbered
  requirements with acceptance criteria), `design.md` and `tasks.md`.
  - Tasks were ordered so a working end-to-end demo was committed before any
    visual polish.
  - Each phase is its own commit on `main` (`git log`).
  - Later follow-ups were added to the spec as requirement 13 and phases 6
    and 7.
- **Steering.** `.kiro/steering/product.md`, `tech.md` and `structure.md`
  hold the rules every change has to keep:
  - protected tabs
  - exact gesture thresholds
  - permissions limited to `tabs`, `sessions` and `bookmarks`, with a strict CSP
  - only the service worker touches tab, bookmark and session APIs
  - a pure core with time passed in
  - mirror x exactly once
- **Hooks.** `.kiro/hooks/` has three command hooks, on the `PostFileSave` and
  `PostFileCreate` triggers:
  - core tests when `src/core` or `tests/core` changes
  - a purity check that `src/core` uses no browser APIs, `Date.now` or
    unseeded `Math.random`
  - a trademark scan of UI copy, docs and assets

  The files match the documented v1 format, `npm run check:hooks` checks them,
  and each command was run by hand. Kiro's docs say file triggers run in the
  IDE and CLI V3, not in Kiro Web, where this project was built. So during
  development the same checks were run directly. They were not observed
  firing automatically.
- **Property-based tests (fast-check).**
  - The classifier gives exactly the same result for translated, scaled or
    mirrored hands, under any valid threshold config.
  - Invalid landmark input always gives `none`.
  - Pinch state is stable inside the hysteresis band.
  - Rot is total and monotonic.
  - The state machine emits at most one action per grab for any frame sequence.
  - Undo is exactly symmetric in the score, counters are never negative, and
    a failed restore keeps the summary correct.
  - 1 to 60 ghosts stay in frame with under 20% overlap, never under the jar
    or the tuning panel.
  - Saved threshold overrides always sanitise to a valid config.
- **Bugs caught along the way** (fixed, with regression tests):
  - Chrome reports `windowId: 0` for recently closed tabs, which broke undo.
    Caught by the browser run.
  - The build's remote-URL scan failed on Windows paths.
  - A failed restore removed the oldest tab from the summary.

## Privacy, and its limits

- Hand tracking (MediaPipe HandLandmarker) runs on-device as WebAssembly. The
  WASM runtime and the model ship inside the extension and load from its own
  origin.
- The extension-page CSP allows connections only to the extension itself.
- MediaPipe's built-in usage-metrics upload is disabled three ways: the build
  replaces its endpoint, an in-page guard refuses requests to other origins,
  and the CSP blocks them.
- The build fails if any remote URL appears in the application code.
- There are no host permissions and no content scripts.
- **Limits:**
  - "Video never leaves this device" depends on the code shipped in this
    repo and on Chrome enforcing the CSP. No third-party audit has been done.
  - Remote favicons aren't loaded, so most ghosts show a letter sigil.
  - The browser checks confirm there are no external requests, but only for
    the flows they exercise, using a fake camera.

## Validation status (be explicit)

**Verified** with automated checks in this repo:
- type checks, the core purity check, the trademark scan and the hook format
  check
- the Node unit and property tests
- the build's manifest, CSP and no-remote-URL check
- `npm run test:browser`: the built extension in an isolated Chromium profile
  with a fake camera. This covers tab actions, undo, the jar, protected tabs,
  the summary, the tuning panel and panel overlap at three laptop sizes.

**Partly verified on real hand photos, but not on a webcam.** See
[real-hand-validation.md](real-hand-validation.md).
- Five official MediaPipe test photos went through the bundled model as a
  still camera image.
- Point, fist (a held fist undoes once) and open palm (held, it pauses once)
  were recognised. Thumbs-up and victory correctly trigger nothing.
- A real defect was found and fixed: a thumbs-up used to count as a fist.
- Camera missing and denied, with full mouse fallback, are verified.
- Audible-tab protection is verified with real tab audio.

**Not yet validated: live-webcam gesture recognition.**
- Moving hands, flick, drag-to-jar by hand, and pinch on a real hand have not
  been tested. No licence-traceable real pinch photo exists in the set.
- The thresholds have been checked on only 5 real still photos, not on a
  range of hands, cameras or lighting.
- A tuning panel (`?debug=1`) is provided for this. Record the outcome of the
  real-webcam rehearsal here before submitting: _[fill in]_
- The confidence gate uses MediaPipe's *handedness* score as a frame-quality
  proxy, plus MediaPipe's own detection, presence and tracking thresholds. It
  is not a single "is this a hand" probability.

