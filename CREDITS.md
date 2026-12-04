# Credits

## Art
All ghost, jar, reticle, beam, particle and icon art is procedural and
original to this project. It is drawn at runtime with Canvas 2D
(`src/shell/render.ts`) or rasterised by `scripts/make-icons.mjs`. The
project contains no image files from third parties.

## Sound
All sounds are synthesised at runtime with the Web Audio API
(`src/shell/sound.ts`): oscillators and filtered white noise. They are
original to this project. The project contains no audio files and no
sampled or CC0 recordings.

## Fonts
System fonts only (`system-ui`, Georgia). No web fonts are bundled or downloaded.

## Third-party software shipped in the extension
- **MediaPipe Tasks Vision** (`@mediapipe/tasks-vision` 1.2.3), Apache License 2.0,
  © Google LLC. <https://github.com/google-ai-edge/mediapipe>.
  WASM runtime in `public/mediapipe/wasm` (copied at build time).
- **MediaPipe Hand Landmarker model** (`hand_landmarker.task`, float16, version 1),
  Apache License 2.0, © Google LLC. It was downloaded once from
  <https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task>
  and committed to
  `public/mediapipe/hand_landmarker.task`
  (SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`).

  The full Apache 2.0 text and a notice file are in `licenses/` (also
  shipped in the release ZIP).

  Spellcaster disables MediaPipe's built-in usage-metrics upload (see
  README, *Privacy*).

## Test fixtures (not shipped)
`tests/fixtures/mediapipe/` holds five official MediaPipe test photos of real
hands and MediaPipe's expected landmark files for four of them, © Google LLC /
The MediaPipe Authors, Apache License 2.0. Sources and SHA-256 hashes are in
`tests/fixtures/mediapipe/SOURCES.md`. They are used only by tests and are
never copied into `dist/`.

## Development tools (not shipped)
TypeScript, Vite, Vitest, fast-check (MIT), `@types/chrome` (MIT).
