# Demo script (under 3 minutes)

A recording plan for Spellcaster. It only shows features that exist in the
build. Gestures have **not** been validated on a real hand yet, so do the
rehearsal first, and use the mouse fallback for any gesture that doesn't work
reliably on your camera.

## Before recording (not part of the video)

1. `npm ci && npm run build`, then load `dist/` with **Load unpacked** in
   `chrome://extensions`.
2. Use a **dedicated Chrome profile or window** with throwaway tabs only.
   Banish and jar really close tabs, and jar really creates bookmarks in a
   "Spellcaster Jar" folder. Open 8 to 12 harmless tabs. Pin one, and start
   audio in another so you can show that both are protected.
3. Only tabs that haven't been used for a while look stale, rotting or dead
   (rot comes from `tab.lastAccessed`). If you want all four rot levels on
   screen, open some tabs a day or more ahead and don't touch them. Otherwise
   you'll mostly see fresh ghosts. Say so honestly in the voice-over.
4. Rehearse with the tuning panel (`…/console.html?window=<id>&debug=1`):
   1. Check that **point**, **pinch**, **fist** and **open palm** are
      recognised in your lighting.
   2. If real pinches show "blocks new pinch", lower *New pinch needs index
      reach* until pinches engage and fists still don't.
   3. Close the panel before recording. Saved values stay active until you
      press Reset.
5. Point with your index finger up, flat to the camera's plane, not aimed at
   the lens.

## Recording (about 2:30)

| Time | Show | Say (suggested) |
|---|---|---|
| 0:00–0:15 | Tab bar full of tabs, then click the Spellcaster icon | "Too many tabs. Spellcaster turns them into ghosts I can clean up by hand." |
| 0:15–0:40 | Console: mirrored, green-tinted feed with ghosts. Hover near a few labels | "Each ghost is a tab, labelled with its title. The older the tab, the more rotten the ghost looks: shape, face and a text tag, not just colour." |
| 0:40–0:55 | Point at the bottom line, then the pinned and audible tabs in the tab bar | "Video never leaves this device. It's all on-device, with no network permissions. Pinned tabs and tabs playing sound never get a ghost." |
| 0:55–1:20 | **Point** (beam and reticle), **pinch** a ghost, **flick**. Score goes up | "Point to aim, pinch to grab, flick to banish. Older tabs give more ectoplasm." |
| 1:20–1:40 | Pinch another ghost, drag it to the jar, release. Show the bookmark folder | "Drop it in the jar and it's bookmarked into Spellcaster Jar before it closes." |
| 1:40–1:55 | **Fist** (thumb tucked over the fingers) held for about 0.6 s. A tab comes back and the score drops | "A fist undoes the last banish or jar, using Chrome's own session restore." |
| 1:55–2:10 | **Open palm** held for 1 s (paused), then again (resumed) | "An open palm pauses tracking." |
| 2:10–2:25 | Mouse: click a ghost, press **Banish**, press Ctrl+Z | "Everything also works with the mouse and keyboard, including when the camera is blocked." |
| 2:25–2:40 | Press **End** to show the summary | "End stops the camera and shows tabs cleared, the oldest one and the ectoplasm total." |

If a gesture doesn't respond on camera, do that step with the mouse and say so.
Don't edit the video to make a gesture look like it worked.

## Optional cut-ins (if there's time)

- `.kiro/specs/spellcaster/tasks.md`, showing the phases, with the
  end-to-end demo committed before polish.
- `npm run check` passing in a terminal.
