// Packages the built extension as release/Spellcaster-v<version>.zip:
//   Spellcaster-v<version>/            <- choose this folder in "Load unpacked"
//     manifest.json, background.js, ... (dist/)
//     LICENSE, CREDITS.md, INSTALL.txt
//     licenses/Apache-2.0.txt, licenses/THIRD_PARTY_NOTICES.txt
// No dependencies: a plain deflate ZIP written with node:zlib, with fixed
// timestamps and sorted entries so the same inputs give the same bytes.
// Run via `npm run package` (builds first).
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const { version } = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
if (version !== pkg) throw new Error(`manifest ${version} != package.json ${pkg}`);

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const REPO = 'https://github.com/DrunkWiz/spellcaster';
const INSTALL = `Spellcaster v${version}: install
=============================

1. Unzip this archive. You get a folder named Spellcaster-v${version}.
2. In Chrome 121 or later, open chrome://extensions
3. Turn on "Developer mode" (top right).
4. Click "Load unpacked" and choose the Spellcaster-v${version} folder
   (the one that contains manifest.json).
5. Pin Spellcaster from the puzzle-piece menu and click its icon.
6. Allow the camera, or choose "Use the mouse". Press Practice to learn
   the gestures; real tabs are never touched there.

Permissions: tabs, sessions, bookmarks only. No network requests.
Video never leaves this device.

Source, docs and issues: ${REPO}
Licence: MIT (LICENSE). Third-party notices: licenses/THIRD_PARTY_NOTICES.txt
`;

const walk = (d) => readdirSync(d).sort().flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

const DOS_TIME = 0;
const DOS_DATE = (2026 - 1980) << 9 | 12 << 5 | 5; // fixed date: reproducible archives
const locals = [];
const centrals = [];
let offset = 0;
const top = `Spellcaster-v${version}/`;
const entries = [
  ...walk(dist).map((f) => [top + relative(dist, f).split('\\').join('/'), readFileSync(f)]),
  [`${top}LICENSE`, readFileSync(join(root, 'LICENSE'))],
  [`${top}CREDITS.md`, readFileSync(join(root, 'CREDITS.md'))],
  [`${top}INSTALL.txt`, Buffer.from(INSTALL.replace(/\r?\n/g, '\r\n'), 'utf8')],
  [`${top}licenses/Apache-2.0.txt`, readFileSync(join(root, 'licenses', 'Apache-2.0.txt'))],
  [`${top}licenses/THIRD_PARTY_NOTICES.txt`, readFileSync(join(root, 'licenses', 'THIRD_PARTY_NOTICES.txt'))],
].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
for (const [n, data] of entries) {
  const name = Buffer.from(n, 'utf8');
  const comp = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
  lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12); lh.writeUInt32LE(crc, 14);
  lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
  locals.push(lh, name, comp);
  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
  ch.writeUInt16LE(DOS_TIME, 12); ch.writeUInt16LE(DOS_DATE, 14); ch.writeUInt32LE(crc, 16);
  ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
  centrals.push(ch, name);
  offset += lh.length + name.length + comp.length;
}
const cd = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
mkdirSync(join(root, 'release'), { recursive: true });
const out = join(root, 'release', `Spellcaster-v${version}.zip`);
writeFileSync(out, Buffer.concat([...locals, cd, end]));
console.log(`package-zip: wrote ${relative(root, out)} (${centrals.length / 2} files)`);
