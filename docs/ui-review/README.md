# UI review: before and after

These are real screenshots of the built extension, taken on 2026-12-04 in an
isolated Playwright Chromium profile (the same setup as `npm run test:browser`),
using disposable `data:` tabs. The green field is Chromium's synthetic fake
camera pattern, not a real webcam or person. "nocamera" and "empty" were run
with no camera device. All tabs are "fresh" because they were just opened.

`before-*` is commit `5dcaf2c`; `after-*` is the Phase 9 commit.

| State | What changed |
|---|---|
| `1366x768-selected` | Quiet graphite HUD with hairlines, no panel glow; a tab count; plain helper copy; keycaps on Banish, Jar and Undo; amber is the one accent |
| `1024x600-camera` | Header no longer wraps; 9 ghosts in two rows; footer stacks text above one row of buttons |
| `1024x600-nocamera` | Help is a banner under the header (ghosts are laid out below it, never under it); "Use the mouse" is primary; no permission steps or settings link unless permission was actually denied |
| `1024x600-summary` | The real total leads; oldest tab and ectoplasm are kept; explicit **Continue** and **Close** (Escape and Close never restart the camera) |
| `1024x600-empty` | A clear "All clear" state with Undo last and See summary |
