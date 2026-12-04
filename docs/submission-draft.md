# Spellcaster: project writeup (draft)

> **Draft, not submitted.** Entrant details, the public video link and form
> fields are deliberately left out. Add them only once they exist. Check the
> event's current rules before reusing this text.

**Category:** Costume Contest. **Repository:** https://github.com/DrunkWiz/spellcaster
(MIT licence). **Version:** 0.2.0. **Install:** the ready-built ZIP on the
GitHub release, then Chrome's **Load unpacked**.

## What it is

Spellcaster is a Manifest V3 Chrome extension that turns tab cleanup into a
haunted ghost hunt. The console shows your mirrored webcam feed with a green
ectoplasm tint, and every closable tab in that window floats over it as a
labelled ghost.
- **Point** aims a beam, **pinch** grabs a ghost, and a **flick** banishes it
  (closes the tab).
- **Dropping it in the jar** bookmarks the tab, then closes it.
- **A held fist** undoes, using Chrome's own session restore.
- **An open palm** pauses tracking.
- **The mouse and keyboard** do everything too.
- **Pinned tabs, tabs playing audio and the console** are never shown or
  closed. The service worker re-checks this before every close.

**The costume does work.** A ghost's rot shows how long its tab has gone
unused: fresh, stale, rotting or dead, each with its own silhouette, face and
text tag, so the information never depends on colour alone. The HUD meets
WCAG AA (checked by a test), and `prefers-reduced-motion` stops drift and
flicker.

**Learning it safely:**
- **Practice** teaches Point → Pinch → Flick → Undo on one labelled practice
  ghost, using the real gesture code. Nothing in practice reaches the
  background, so no tab is closed, bookmarked or reopened.
- **Ghost ageing** shows four labelled *sample* ghosts, one per rot level,
  that can't be acted on.
- **While a hand holds a ghost** the footer says "Holding: <title>". Fist and
  palm holds show a progress ring taken from the state machine's own timer.

## Privacy, and its limits

- Hand tracking (MediaPipe HandLandmarker) runs on-device as WebAssembly, with
  the runtime and model shipped inside the extension.
- The CSP allows connections only to the extension itself.
- MediaPipe's usage-metrics upload is disabled three ways: the build replaces
  the endpoint, an in-page guard refuses requests to other origins, and the
  CSP blocks them.
- The build fails if any remote URL appears in application code.
- Permissions are only `tabs`, `sessions` and `bookmarks`: no host
  permissions, no content scripts.
- **Limit:** this depends on the shipped code and Chrome enforcing the CSP. No
  third-party audit has been done.

## How Kiro was used (all in the repo)

- **Specs.** `.kiro/specs/spellcaster/` holds `requirements.md` (numbered
  requirements with acceptance criteria), `design.md` and `tasks.md` (phases,
  each committed and pushed). The tasks were ordered so a working end-to-end demo was committed
  before any visual polish.
- **Steering.** `.kiro/steering/` holds product, tech and structure rules
  every change had to keep: protected tabs, exact thresholds, three
  permissions, only the service worker touches tab APIs, a pure core with
  time passed in, mirror x once, and no franchise references.
- **Property-based tests (fast-check).** These cover:
  - classifier invariance under translation, scale and mirroring
  - pinch hysteresis
  - rot is total and monotonic
  - at most one action per grab for any frame sequence
  - undo is exactly symmetric in the score
  - 1–60 ghosts fit without overlap
  - slow releases and jitter never banish
  - saved tuning always sanitises to a valid config
- **Bugs the tests caught.** Each now has a regression test:
  - A property test found that ±0.09-palm jitter could reach the first flick
    travel threshold (0.2), so it was raised to 0.3.
  - Real MediaPipe test photos showed a thumbs-up classified as a fist, which
    could undo a tab. A scale-invariant thumb rule fixed it.
  - The browser harness found that Chrome reports `windowId: 0` for recently
    closed tabs, which broke undo.
- **Hooks.** `.kiro/hooks/` has three command hooks: core tests, core purity,
  and a trademark scan. Their format matches the documented v1 schema, and
  `npm run check:hooks` checks them. Their commands were run by hand. They
  were **not observed firing automatically**: the docs say file triggers run
  in the Kiro IDE and CLI, not in Kiro Web, where this was built.

## Validation status

**Verified by automated checks:**
- type checks, core purity, trademark scan and hook format
- the Node unit and property tests
- the build's manifest, CSP and no-remote-URL check
- `npm run test:browser`: the built extension in an isolated Chromium profile
  with disposable tabs. It covers tab actions, undo, the jar, protected tabs
  (including real tab audio), camera missing or denied, mouse fallback,
  practice isolation, the ageing showcase, holding feedback, the layout at
  three laptop sizes, and five real hand photos as still camera input.

**Separate demonstrations:**
- Genuine recorded ASL footage: point, pinch and fist were recognised, and
  gentle motion closed no tab.
- A clearly labelled simulated-landmark demo in a test-only build: a
  deliberate flick closed exactly one real disposable tab.

**Not verified:** gesture reliability on live webcams in general (other
hands, lighting and cameras).
