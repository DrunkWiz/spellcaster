// Post-build checks on dist/:
// - the manifest requests exactly tabs, sessions, bookmarks; no host permissions,
//   no content scripts; the CSP has wasm-unsafe-eval and connect-src 'self'
// - the MediaPipe WASM and model are bundled
// - no remote http(s) URL appears in our HTML, CSS or JS (the MediaPipe WASM
//   loader is skipped: its only URLs are in comments and error strings)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { isScannedAppFile, remoteUrls, toPosix } from './dist-rules.mjs';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const problems = [];

const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
const perms = [...(manifest.permissions ?? [])].sort();
if (JSON.stringify(perms) !== JSON.stringify(['bookmarks', 'sessions', 'tabs'])) problems.push(`permissions are ${JSON.stringify(perms)}`);
if (manifest.host_permissions?.length) problems.push('host_permissions present');
if (manifest.optional_host_permissions?.length) problems.push('optional_host_permissions present');
if (manifest.content_scripts?.length) problems.push('content_scripts present');
const csp = manifest.content_security_policy?.extension_pages ?? '';
for (const part of ["script-src 'self' 'wasm-unsafe-eval'", "connect-src 'self'"]) if (!csp.includes(part)) problems.push(`CSP missing ${part}`);

for (const f of ['background.js', 'console.html', 'mediapipe/hand_landmarker.task', 'mediapipe/wasm/vision_wasm_internal.js', 'mediapipe/wasm/vision_wasm_internal.wasm']) {
  if (!existsSync(join(dist, f))) problems.push(`missing dist/${f}`);
}

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
let scanned = 0;
for (const file of walk(dist)) {
  // Normalise separators so the vendor exemption works on Windows too.
  const rel = toPosix(relative(dist, file));
  if (!isScannedAppFile(rel)) continue;
  scanned++;
  const remote = remoteUrls(readFileSync(file, 'utf8'));
  if (remote.length) problems.push(`${rel} contains remote URLs: ${remote.join(', ')}`);
}
// Guard against the scan silently matching nothing (e.g. a path bug).
for (const must of ['background.js', 'console.html']) {
  if (!isScannedAppFile(must)) problems.push(`${must} is not scanned`);
}
if (scanned < 3) problems.push(`only ${scanned} application files were scanned`);

if (problems.length) {
  console.error(`check-dist: FAILED\n - ${problems.join('\n - ')}`);
  process.exit(1);
}
console.log('check-dist: manifest, CSP, bundled MediaPipe and no-remote-URL checks passed.');
