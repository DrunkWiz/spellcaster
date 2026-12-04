// Regression: on Windows, path.relative returns "mediapipe\\wasm\\...", which
// the old POSIX-only check did not recognise as vendor code, so the build failed.
import { posix, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isScannedAppFile, isVendorPath, remoteUrls, toPosix } from '../../scripts/dist-rules.mjs';

describe('check-dist path rules', () => {
  const vendor = ['mediapipe', 'wasm', 'vision_wasm_internal.js'];
  const app = ['assets', 'console-abc123.js'];

  it('Windows-style relative paths to MediaPipe files are exempt', () => {
    const rel = win32.relative('C:\\repo\\dist', win32.join('C:\\repo\\dist', ...vendor));
    expect(rel).toBe('mediapipe\\wasm\\vision_wasm_internal.js');
    expect(isVendorPath(rel)).toBe(true);
    expect(isScannedAppFile(rel)).toBe(false);
  });

  it('POSIX relative paths to MediaPipe files are exempt', () => {
    const rel = posix.relative('/repo/dist', posix.join('/repo/dist', ...vendor));
    expect(isVendorPath(rel)).toBe(true);
    expect(isScannedAppFile(rel)).toBe(false);
  });

  it('application files are still scanned on both separators', () => {
    for (const rel of [win32.join(...app), posix.join(...app), 'background.js', 'console.html', 'assets\\console.css']) {
      expect(isScannedAppFile(rel)).toBe(true);
    }
  });

  it('the exemption cannot be widened by look-alike or escaping paths', () => {
    for (const rel of ['assets\\mediapipe\\x.js', 'assets/mediapipe/x.js', 'mediapipe-evil.js', 'mediapipe\\..\\assets\\x.js', 'mediapipe/../console.html']) {
      expect(isVendorPath(rel)).toBe(false);
      expect(isScannedAppFile(rel)).toBe(true);
    }
  });

  it('non-code files are not scanned', () => {
    expect(isScannedAppFile('icons\\icon16.png')).toBe(false);
    expect(isScannedAppFile('manifest.json')).toBe(false);
  });

  it('remote URLs are still detected in application code', () => {
    expect(remoteUrls('fetch("https://example.invalid/log")')).toEqual(['https://example.invalid/log']);
    expect(remoteUrls("x='http://www.w3.org/2000/svg'")).toEqual([]);
    expect(remoteUrls('data:,ok chrome-extension://abc/')).toEqual([]);
  });

  it('toPosix only changes separators', () => {
    expect(toPosix('a\\b/c')).toBe('a/b/c');
  });
});
