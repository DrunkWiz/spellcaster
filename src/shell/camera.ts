// Webcam access and the ONE place x is mirrored.
//
// Raw MediaPipe landmarks are normalised to the video frame (x by width, y by
// height). toView() converts them to video pixels, mirrors x and applies the
// same cover-fit as drawMirroredFrame(), giving mirrored screen pixels with a
// single uniform scale. Everything downstream works in that space.

import type { Point } from '../core/geometry';

export type CameraErrorKind = 'denied' | 'missing' | 'busy' | 'other';

export class CameraError extends Error {
  constructor(
    readonly kind: CameraErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export async function startCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('missing', 'This browser has no camera API.');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraError('denied', 'Camera permission was denied.');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraError('missing', 'No camera was found.');
    if (name === 'NotReadableError' || name === 'AbortError') throw new CameraError('busy', 'The camera is in use by another app.');
    throw new CameraError('other', e instanceof Error ? e.message : String(e));
  }
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  return stream;
}

export function stopCamera(video: HTMLVideoElement): void {
  const stream = video.srcObject;
  if (stream instanceof MediaStream) for (const track of stream.getTracks()) track.stop();
  video.srcObject = null;
}

/** Calls back when the camera permission changes (e.g. the user allows it in site settings). */
export async function watchCameraPermission(onChange: (state: PermissionState) => void): Promise<void> {
  try {
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
    status.addEventListener('change', () => onChange(status.state));
  } catch {
    // Permissions API unavailable: the Retry button still works.
  }
}

export interface ViewTransform {
  readonly videoW: number;
  readonly videoH: number;
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/** Cover-fit: the video fills the canvas, cropped on one axis. */
export function viewTransform(videoW: number, videoH: number, canvasW: number, canvasH: number): ViewTransform {
  const scale = Math.max(canvasW / videoW, canvasH / videoH);
  return {
    videoW,
    videoH,
    scale,
    offsetX: (canvasW - videoW * scale) / 2,
    offsetY: (canvasH - videoH * scale) / 2,
  };
}

/** Normalised video landmarks → mirrored screen pixels. The only landmark mirror. */
export function toView(t: ViewTransform, landmarks: readonly { x: number; y: number }[]): Point[] {
  return landmarks.map((p) => ({
    x: t.offsetX + (1 - p.x) * t.videoW * t.scale,
    y: t.offsetY + p.y * t.videoH * t.scale,
  }));
}

/** Draws the video mirrored with the same transform as toView(). The only video mirror. */
export function drawMirroredFrame(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, t: ViewTransform): void {
  ctx.save();
  ctx.translate(t.offsetX + t.videoW * t.scale, t.offsetY);
  ctx.scale(-t.scale, t.scale);
  ctx.drawImage(video, 0, 0, t.videoW, t.videoH);
  ctx.restore();
}
