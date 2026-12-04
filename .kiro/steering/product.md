---
inclusion: always
---

# Product: Spellcaster

Spellcaster is a Manifest V3 Chrome extension and a gesture-controlled tab
cleaner, built for Kiroween 2026 (Costume Contest). The haunted look has to
*carry information*. It is never decoration only.

## What it does
- Clicking the toolbar icon opens or focuses `console.html` for the current window.
- The console shows the user's mirrored webcam feed, darkened with a green ectoplasm tint.
- Every closable tab in the source window is a ghost labelled with its title
  (at most 28 chars, an ellipsis counts as one) and its favicon or a generated sigil.
- **Protected tabs never get a ghost and are never closed**: pinned tabs,
  audible tabs and any console tab.
- Rot comes from `tab.lastAccessed`: fresh < 1 h, stale < 1 day, rotting < 3 days,
  dead ≥ 3 days. Dead ghosts are tattered, flicker and have crawlies.
  **Rot never relies on colour alone.** Each level has a different shape and a text tag.

## Gestures (one hand, MediaPipe HandLandmarker)
| Gesture | Effect |
|---|---|
| Point (index out, others curled) | Moves the aim reticle; a beam comes from the fingertip |
| Pinch (engage < 0.25, release > 0.35 palm sizes) | Grabs the ghost under the reticle |
| Release over the jar | Jar: bookmark into "Spellcaster Jar" (created if missing), then close |
| Release after a deliberate move: > 1.2 palm sizes/s **and** ≥ 0.3 palm sizes of fairly straight travel over 150 ms | Banish: close the tab |
| Slow release elsewhere | Nothing |
| Fist held 0.6 s (thumb tucked; a thumbs-up is not a fist) | Undo the last banish or jar (`chrome.sessions.restore`) |
| Open palm held 1 s | Pause or resume tracking |

- Distances are normalised by palm size (wrist to middle MCP).
- Never act on a frame with confidence below 0.7.
- No hand for 1 s means "Tracking lost", and a held ghost is released with no action.
- Jar beats flick when the release point is over the jar.

## Score
Souls banished, souls jarred, ectoplasm (1 fresh, 2 stale, 3 rotting, 5 dead).
Undo subtracts exactly what was added. Counters are never negative. The score
only changes after the background confirms the close. End shows tabs cleared,
the oldest tab cleared and its age, and total ectoplasm.

## Must always hold
- The HUD always shows **"Video never leaves this device."** This must be
  literally true: no network calls of any kind.
- HUD style: graphite surfaces and hairlines, no panel glow. Mint is for the
  ghosts and jar; amber is the one accent (selection, keycaps, primary,
  focus). Never fabricate counts or impact statistics in the UI.
- "Use the mouse" is remembered for the console tab (sessionStorage).
  Continue and reload must not start the camera until the user presses Try
  camera.
- Every action also works with the mouse: click to select, drag to the jar,
  Banish button, Ctrl/Cmd+Z undo.
- Camera denied: explain how to allow it and keep the ghosts usable by mouse.
- HUD text meets WCAG AA. `prefers-reduced-motion` stops drift and flicker.

## Originality
- No film-franchise names, logos, quotes or music. In particular, nothing from
  the 1984 ghost-catching film franchise (its title, characters, car, equipment
  names, logo or theme song). `npm run check:trademarks` enforces this.
- Ghost art is procedural. Sounds are synthesised at runtime (original) or CC0,
  and every source is listed in `CREDITS.md`.
