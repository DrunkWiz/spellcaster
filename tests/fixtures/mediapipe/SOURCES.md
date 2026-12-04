# Real hand samples (third-party test assets)

These are genuine photos of real hands and MediaPipe's own expected
HandLandmarker outputs for them. They come from the official MediaPipe
test-asset bucket and are listed in the MediaPipe repository's
`mediapipe/tasks/testdata/vision/BUILD`, which declares
`licenses = ["notice"]  # Apache 2.0`. They are © Google LLC and the
MediaPipe Authors, licensed under Apache License 2.0
(https://www.apache.org/licenses/LICENSE-2.0). They are used here unmodified,
for tests only, and are not shipped in the extension.

Downloaded on 2026-12-04 from `https://storage.googleapis.com/mediapipe-assets/<file>`.

| File | Size (px) | SHA-256 | Notes |
|---|---|---|---|
| `pointing_up.jpg` | 358×376 | `ecf8ca2611d08fa25948a4fc10710af9120e88243a54da6356bacea17ff3e36e` | Matches the SHA-256 pinned in MediaPipe's `third_party/external_files.bzl` |
| `fist.jpg` | 358×354 | `43fa1cabf3f90d574accc9a56986e2ee48638ce59fc65af1846487f73bb2ef24` | Matches the pin |
| `thumb_up.jpg` | 382×406 | `5d673c081ab13b8a1812269ff57047066f9c33c07db5f4178089e8cb3fdc0291` | Matches the pin |
| `victory.jpg` | 342×362 | `84cb8853e3df614e0cb5c93a25e3e2f38ea5e4f92fd428ee7d867ed3479d5764` | Matches the pin |
| `right_hands.jpg` | 720×382 | `4b5134daa4cb60465535239535f9f74c2842aba3aa5fd30bf04ef5678f93d87f` | Matches the pin. Shows two right hands; the detector returns one (`numHands: 1`) |
| `pointing_up_landmarks.pbtxt` | – | `6bfcd360c0caa82559396d387ac30e1d59efab3b3d96b5512f4f018d0abae7c4` | MediaPipe's expected result for `pointing_up.jpg`. Listed in the BUILD file; no pin found in `external_files.bzl` |
| `fist_landmarks.pbtxt` | – | `4b0ad2b00d5f2d140450f9f168af0f7422ecf6b630b7d64a213bcf6f04fb078b` | Same, for `fist.jpg` |
| `thumb_up_landmarks.pbtxt` | – | `feddaa81e188b9bceae12a96766f71e8ff3b2b316b4a31d64054d8a329e6015e` | Same, for `thumb_up.jpg` |
| `victory_landmarks.pbtxt` | – | `73fb59741872bc66b79982d4c9765a4128d6308cc5d919100615080c0f4c0c55` | Same, for `victory.jpg` |

`tests/core/real-landmarks.test.ts` re-checks these hashes before using the files.

## Not included

There is **no licence-traceable real pinch sample** in the set.
`man-woman-okay.jpg` (an "OK" sign) is in the same bucket, but it is not
listed in the tasks test-data BUILD file or in `external_files.bzl`, so its
licence could not be traced and it is not committed or counted.
