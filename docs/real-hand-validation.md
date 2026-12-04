# Webcam-free validation on real hand photos

Date: 2026-12-04. Build: `main` after this commit. Environment: Linux,
headless Playwright Chromium (Chrome for Testing 159), CPU/SwiftShader, no
webcam.

**Read this first.** No webcam was used. Each hand result below comes from a
**still photo** of a real hand, shown to Chromium as the camera (one MJPEG
frame, repeated). It passes through the bundled MediaPipe HandLandmarker and
Spellcaster's own classifier and state machine. A still photo has no motion,
so flick, drag-to-jar by hand, and hand speed are **not** tested. Live hands,
real cameras and real lighting remain **unvalidated**.

## Samples

Five official MediaPipe test photos, plus MediaPipe's expected landmark
output for four of them. Sources, licence (Apache 2.0) and SHA-256 hashes are
in [`tests/fixtures/mediapipe/SOURCES.md`](../tests/fixtures/mediapipe/SOURCES.md).
The image hashes match the ones MediaPipe pins in its own build files.

## 1. Photos through the bundled model (`tests/browser/real-photos.e2e.ts`)

The values below were read from the app's tuning panel (`?debug=1`). Ratios
are in palm sizes; tip/pip is the ratio of wrist-to-tip over wrist-to-PIP.

| Photo | Model's result → Spellcaster pose | Key measurements | Behaviour checked |
|---|---|---|---|
| `pointing_up.jpg` | **point** | index 1.33 (extended); middle/ring/pinky 0.57/0.59/0.69 (curled); handedness 0.99 | HUD shows "Point"; reticle shown; no action |
| `fist.jpg` | **fist** | all four 0.63–0.70 (curled); thumb gap 0.09 (tucked); handedness 1.00 | Held: the first hold reports "Nothing to undo". After a mouse banish and resume, the held fist **restored the tab**, and only once (a second tab was unaffected) |
| `thumb_up.jpg` | **none** (before the fix: **fist**) | four fingers 0.66–0.70 (curled); thumb gap **0.87 (raised)** | Held for 2.5 s after a banish: **no undo** (regression test) |
| `right_hands.jpg` | **palm** | all four 1.36–1.42 (extended); pinch ratio 1.12; handedness 0.93 | Held: **paused** after about 1 s, and stayed paused (toggled once) |
| `victory.jpg` | **none** | index and middle extended, ring and pinky curled | HUD shows "No spell"; correctly not a Spellcaster gesture |

Every run made no external requests and had no page errors or CSP violations.

## 2. MediaPipe's expected landmarks in Node (`tests/core/real-landmarks.test.ts`)

These tests use MediaPipe's own stored expected HandLandmarker output for
`pointing_up`, `fist`, `thumb_up` and `victory`, with each file's hash checked
before use.
- **Classifier.** Gives point, fist, none and none respectively.
- **Labelled transforms.** Mirroring, ×0.5 scale with translation, and ×4
  scale don't change any result.
- **Replay** (a real frame repeated at 30 fps; the hold time is simulated):
  - A fist held 3 s undoes exactly once, and not before 0.6 s.
  - A thumbs-up held 3 s never undoes.
  - A pointing hand aims with no actions.
  - A fist below the 0.7 gate does nothing.

## 3. Defect found and fixed: a thumbs-up counted as a fist

The real `thumb_up.jpg` classified as **fist**, because the fist rule only
looked at the four fingers. Holding a thumbs-up for 0.6 s would therefore
undo, which reopens a tab the user didn't ask for.

**The fix.** A fist now also needs the thumb to be tucked. The new feature,
*thumb gap*, is the thumb tip's distance to the nearest of the 16 finger
joints (landmarks 5 to 20), divided by palm size. It is a ratio of 2D
distances, so mirroring, scale and translation don't affect it (a property
test checks this on synthetic hands). The thumb counts as raised when the gap
exceeds `thumbOutGap = 0.5`.
- The value is in the shared config. It can be adjusted live in the tuning
  panel and is shown as "Thumb gap to fingers".
- It is the only threshold added. No existing threshold changed.

**Why 0.5, and how far to trust it.** 0.5 means "half a palm clear of the
fingers". It sits in a wide gap between the measured values:

| Hand | Thumb gap |
|---|---|
| Tucked thumbs (fist, point, victory) | 0.05 to 0.13 |
| Raised thumbs (thumb-up, open palm) | 0.71 to 0.87 |

That is still only **5 photos**, mostly of one person's hand. Two cases are
untested:
- A fist with the thumb wrapped outside and pointing sideways may sit closer
  to 0.5.
- A loose "half" thumbs-up could fall either side.

**Tuning direction.** A fist needs `thumb gap ≤ thumbOutGap`.
- If a real fist doesn't undo and the panel shows "· raised", **raise** the
  "Thumb raised…" slider a little above the measured gap. That tolerates a
  thumb farther from the fingers.
- If a thumbs-up still undoes, **lower** it below that hand's measured gap,
  which rejects raised thumbs more strictly.
- Keep the value between the two measured groups (tucked about 0.1, raised
  about 0.7 or more).

Point, pinch and palm don't use the thumb rule. Unit tests confirm they are
unchanged at the slider's extremes, 0.1 and 1.5.

## 4. Camera missing and camera denied (`tests/browser/fallback.e2e.ts`)

| Case | Message shown | Mouse fallback |
|---|---|---|
| No camera device | "No camera was found. Plug one in, then try again." | Passes |
| Permission denied (`--deny-permission-prompts`) | "Chrome blocked the camera for Spellcaster." with the how-to-allow steps | Passes |

In both cases the HUD shows "Mouse mode" and "Use the mouse" dismisses the
panel. Clicking a ghost then **Banish**, Ctrl+Z, dragging a ghost onto the
jar, the **Undo** button and **End** with its summary all worked. There were
no external requests.

## 5. Audible-tab protection, with real audio (not mocked)

Playwright mutes Chromium by default, which is why the earlier checks never
saw an audible tab. With muting turned off, a real, very quiet tone (40 Hz,
gain 0.0005) made Chrome report `tab.audible = true`. That tab got no ghost,
and the background refused to close it ("That tab is playing sound, so it
stays."). No browser flag was mocked. On a machine with no audio output the
test reports itself as **skipped**, not passed.

## Not validated

- **Pinch from a real hand.** No pinch photo with a traceable licence was
  available. The "OK sign" photo in the same bucket (`man-woman-okay.jpg`)
  read as a pinch in an informal check, but its licence couldn't be traced,
  so it is **not committed and not counted**.
- **Pinch grab, release, flick and jar by hand.** These need a real pinch and
  real motion, and a still photo has neither. They are covered only by
  state-machine tests on synthetic landmarks.
- **Live webcams**, other hands, skin tones, lighting, motion blur, distance,
  and camera angles, including pointing straight at the lens.
- **Throughput on real hardware.** The tests ran on CPU/SwiftShader in
  headless mode.

## Fixes after the checkpoint (`c9872cd`)

- **The only browser failure there (40/41)** was
  `extension.e2e.ts` › "starts the fake camera and loads MediaPipe…", which
  got "Mouse mode" instead of "Raise one hand".
  - **Cause.** The HUD showed "Mouse mode" while `getUserMedia` was still
    pending, and the new generic wait in `openConsole` accepted that as ready.
  - **App fix.** The HUD now says "Waking the mirror…" until the camera
    attempt finishes, and a second start can't overlap one in flight.
  - **Harness fix.** Readiness now depends on the mode. With the fake camera
    or a photo, the wait needs a live stream and a loaded tracker, and "Mouse
    mode" never counts. With the camera missing or denied, it needs the help
    panel shown *and* "Mouse mode".
  - **Result.** The full suite then passed 41/41 on Linux.
- **Windows checkouts.** `core.autocrlf` rewrote the `.pbtxt` fixtures, so the
  SHA-256 checks failed. `.gitattributes` now marks them `-text`, and a fresh
  `core.autocrlf=true` clone keeps the official bytes. The hash check itself
  is unchanged.
- **Slider direction.** An earlier version of this report said to *lower*
  the thumb slider for missed fists. That was backwards: a fist needs
  gap ≤ `thumbOutGap`, so you *raise* it.

## Phase 10: stable defaults (not validated on live video)

User report on 2026-12-04: running TensorFlow's
`hand-pose-detection/test_data/asl_hand.25fps.mp4` through Chromium's
fake-camera input and the production pipeline with the old defaults gave:
- only a brief Point
- repeated pinch grabs
- many Fist and No spell readings
- palm release speeds of about 0.07–0.32 palm sizes/s, so no close

Lowering the flick threshold to 0.2 by hand produced one close. That was a
**tuned** result, not a validation of the defaults.

Phase 10 changes **how** gestures are judged over time. It does not lower
any threshold:
- Aiming holds through brief misreads.
- The reticle is smoothed.
- A release waits 100 ms of open pinch.
- A flick needs speed, travel and a straight path.

`flickSpeed` stays 1.2 and a travel guard (0.3) was added, so slow releases
like those measured in the ASL clip still **do not** close tabs. That is by
design, because the clip contains little deliberate throwing.

**Evidence:** synthetic-landmark property tests (`tests/core/stability.test.ts`)
and the unchanged real-photo tests.

**Not shown:** that live webcams now point, pinch and flick smoothly for
everyone. One ASL clip and synthetic hands can't prove that. The user's fresh
untuned recorded-camera demo is the next check.

## How to rerun

```bash
npm run browser:install      # once
npm run test:browser         # all browser checks, including these
npx vitest run tests/core/real-landmarks.test.ts   # Node-only, about 1 s
```
