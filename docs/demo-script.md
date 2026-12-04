# Demo script (60–90 s)

Every input is labelled on screen as one of:
- **MOUSE**: real clicks and keys on real, disposable tabs.
- **RECORDED HAND**: genuine pre-recorded camera footage (for example the
  official TensorFlow `asl_hand.25fps.mp4`) played through Chromium's camera
  input into the real MediaPipe pipeline.
- **SIMULATED HAND**: synthetic landmarks in a separate test-only build. That
  build is never the distributed ZIP.

Never present recorded or simulated input as a live webcam. Use a fresh
Chrome profile with throwaway tabs only, default sliders, and empty saved
tuning.

| Time | Show | Say (suggested) |
|---|---|---|
| 0:00–0:10 | A tab bar full of throwaway tabs; click the Spellcaster icon | "Too many tabs? Spellcaster turns each one into a ghost." |
| 0:10–0:22 | **Ghost ageing** showcase (label: SAMPLE DATA) | "The longer a tab sits unused, the more its ghost rots. It's a cue to review, not a verdict." |
| 0:22–0:40 | **MOUSE**: click a ghost, **Banish**; drag another to the jar; **Undo** | "Banish closes it, the jar bookmarks it first, Undo brings it back. Pinned and audio tabs are never touched." |
| 0:40–0:55 | **RECORDED HAND**: point and pinch recognised; gentle motion closes nothing | "On recorded footage, point, pinch and fist are recognised, and slow releases never close a tab." |
| 0:55–1:10 | **SIMULATED HAND** in Practice: point, pinch, flick, fist with the progress ring | "Practice teaches each gesture on a practice ghost. Real tabs are safe here." |
| 1:10–1:25 | Privacy line; the spec, steering, hooks and tests in Kiro; `npm run check` passing | "No network, three permissions. Built with Kiro specs, steering, hooks and property tests." |

**Don't claim** general live-webcam reliability; it hasn't been verified.
