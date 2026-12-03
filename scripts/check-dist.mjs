// Post-build checks on dist/:
// - the manifest requests exactly tabs, sessions, bookmarks; no host permissions,
//   no content scripts; the CSP has wasm-unsafe-eval and connect-src 'self'
// - the MediaPipe WASM and model are bundled
// - no remote http(s) URL appears in our HTML, CSS or JS (the MediaPipe WASM
//   loader is skipped: its only URLs are in comments and error strings)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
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
for (const file of walk(dist)) {
  const rel = relative(dist, file);
  if (rel.startsWith('mediapipe/') || !/\.(js|html|css)$/.test(rel)) continue;
  const urls = readFileSync(file, 'utf8').match(/https?:\/\/[^\s"'`)]+/g) ?? [];
  // The W3C SVG/XHTML namespace strings are identifiers, not requests.
  const remote = urls.filter((u) => !/^http:\/\/www\.w3\.org\//.test(u));
  if (remote.length) problems.push(`${rel} contains remote URLs: ${[...new Set(remote)].join(', ')}`);
}

if (problems.length) {
  console.error(`check-dist: FAILED\n - ${problems.join('\n - ')}`);
  process.exit(1);
}
console.log('check-dist: manifest, CSP, bundled MediaPipe and no-remote-URL checks passed.');
