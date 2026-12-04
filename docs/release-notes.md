# Spellcaster release notes

## v0.2.0

Install: download `Spellcaster-v0.2.0.zip` from the release, unzip it, and
use **Load unpacked** in `chrome://extensions` (Chrome 121+). No Node needed.

### New
- **Practice mode.** Point → Pinch → Flick → Undo on one labelled practice
  ghost, using the real gesture code. Nothing in practice closes, bookmarks or
  reopens a tab, or changes the real score or tab count. It works by mouse and
  keyboard without a camera, and says honestly which steps were done by mouse.
- **Ghost ageing showcase.** Four labelled sample ghosts show fresh, stale,
  rotting and dead side by side. They can't be acted on.
- **Holding feedback.** The footer says "Holding:" or "Dragging:" with what
  letting go will do. Banish and Jar are disabled meanwhile.
- **Hold progress.** A ring near the hand and a header meter for Fist → Undo
  (0.6 s) and Palm → Pause/Resume (1 s), taken from the state machine's own
  timer.
- **Steadier default gestures.** Aiming survives brief misreads, the reticle
  is smoothed, a release waits 100 ms of open pinch, and a flick needs speed,
  travel and a straight path. No threshold was lowered: slow releases still
  don't close tabs.
- **Quieter HUD.** Graphite and hairlines, a tab count, keycaps, a docked
  camera banner, an empty state and a clearer summary.

### Fixed
- A thumbs-up no longer counts as a fist (it could undo a tab).
- Time with no confident hand no longer counts toward a release or a hold.
- Keyboard actions straight after a close can't target the just-closed tab.
- A failed restore keeps the tab in the summary.
- The build's remote-URL check works on Windows paths.

### Unchanged
- Permissions: `tabs`, `sessions`, `bookmarks` only. No host permissions, no
  content scripts, no network requests. Video never leaves the device.

### Known limits
- Gesture reliability on live webcams in general is unverified. Evidence so
  far: synthetic-landmark tests, five real still photos, one recorded ASL
  clip, and a clearly labelled simulated-landmark demo.
- A real pinch has only been seen in recorded footage, not a licence-traceable
  test photo.
