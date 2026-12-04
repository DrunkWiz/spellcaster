// MediaPipe HandLandmarker, loaded entirely from the extension origin.
// WASM: public/mediapipe/wasm (copied from node_modules at build time).
// Model: public/mediapipe/hand_landmarker.task (committed).

import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { CONFIDENCE_FLOOR } from '../core/config';

export interface RawHand {
  /** 21 landmarks normalised to the (unmirrored) video frame. */
  readonly landmarks: readonly { x: number; y: number; z: number }[];
  /**
   * The hand's *handedness* score: the probability of its Left/Right label.
   * It is not a detection or presence confidence. HandLandmarkerResult does
   * not expose those per frame. Spellcaster uses it as a per-frame quality
   * proxy for the 0.7 gate, on top of MediaPipe's own thresholds below.
   */
  readonly confidence: number;
}

export interface Tracker {
  readonly delegate: 'GPU' | 'CPU';
  /** Runs detection if the video has a new frame. Returns undefined when there was no new frame. */
  detect(video: HTMLVideoElement, nowMs: number): RawHand | null | undefined;
  /** Updates MediaPipe's detector thresholds (see confidenceOptions) to the same value (live tuning). */
  setMinConfidence(v: number): void;
  close(): void;
}

/**
 * MediaPipe's own thresholds, all set to the gate value (≥ 0.7). Per the
 * MediaPipe Hand Landmarker docs:
 * - minHandDetectionConfidence: minimum palm-detection score.
 * - minHandPresenceConfidence: minimum hand-presence score from the landmark
 *   model. Below it, VIDEO mode re-runs palm detection.
 * - minTrackingConfidence: minimum bounding-box IoU between consecutive frames
 *   for tracking to count as successful. This is an overlap threshold, not a
 *   probability.
 * Hands failing these are not returned at all. Their scores are not exposed.
 */
const confidenceOptions = (v: number) => {
  const c = Math.max(CONFIDENCE_FLOOR, v);
  return { minHandDetectionConfidence: c, minHandPresenceConfidence: c, minTrackingConfidence: c };
};

async function create(delegate: 'GPU' | 'CPU', minConfidence: number): Promise<HandLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(chrome.runtime.getURL('mediapipe/wasm'), false);
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: chrome.runtime.getURL('mediapipe/hand_landmarker.task'), delegate },
    runningMode: 'VIDEO',
    numHands: 1,
    ...confidenceOptions(minConfidence),
  });
}

export async function createTracker(minConfidence: number): Promise<Tracker> {
  let landmarker: HandLandmarker;
  let delegate: 'GPU' | 'CPU' = 'GPU';
  try {
    landmarker = await create('GPU', minConfidence);
  } catch (e) {
    console.warn('Spellcaster: GPU delegate unavailable, using CPU.', e);
    delegate = 'CPU';
    landmarker = await create('CPU', minConfidence);
  }
  let lastVideoTime = -1;
  let lastTs = 0;
  return {
    delegate,
    detect(video, nowMs) {
      if (video.readyState < 2 || video.videoWidth === 0) return undefined;
      if (video.currentTime === lastVideoTime) return undefined;
      lastVideoTime = video.currentTime;
      const ts = Math.max(lastTs + 1, Math.round(nowMs)); // Timestamps must strictly increase.
      lastTs = ts;
      const result = landmarker.detectForVideo(video, ts);
      const lm = result.landmarks[0];
      if (!lm || lm.length === 0) return null;
      // Handedness (Left/Right) classification score, used as a frame-quality proxy. See RawHand.
      const confidence = result.handedness[0]?.[0]?.score ?? 0;
      return { landmarks: lm, confidence };
    },
    setMinConfidence(v) {
      landmarker.setOptions(confidenceOptions(v)).catch((e) => console.warn('Spellcaster: could not update tracker confidence', e));
    },
    close() {
      landmarker.close();
    },
  };
}
