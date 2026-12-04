// Pure rules used by scripts/check-dist.mjs, kept separate so they can be unit
// tested (tests/scripts/dist-rules.test.ts) on any OS.

/** Converts an OS-specific relative path (Windows `\` or POSIX `/`) to POSIX form. */
export function toPosix(rel) {
  return String(rel).replace(/\\/g, '/');
}

/**
 * Third-party MediaPipe files are exempt from the remote-URL scan: their only
 * URLs are in comments and error strings. The exemption is exact: the path
 * must be inside dist/mediapipe/ itself, after separator normalisation.
 */
export function isVendorPath(rel) {
  const p = toPosix(rel);
  return p.startsWith('mediapipe/') && !p.split('/').includes('..');
}

/** Application files whose text is scanned for remote URLs. */
export function isScannedAppFile(rel) {
  return !isVendorPath(rel) && /\.(js|html|css)$/i.test(toPosix(rel));
}

/** Remote http(s) URLs in text, ignoring W3C namespace identifiers. */
export function remoteUrls(text) {
  const urls = String(text).match(/https?:\/\/[^\s"'`)]+/g) ?? [];
  return [...new Set(urls.filter((u) => !/^http:\/\/www\.w3\.org\//.test(u)))];
}
