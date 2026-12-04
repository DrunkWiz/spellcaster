// Scans UI copy, docs and assets for third-party trademarks and franchise
// references. Spellcaster's ghost-hunting theme must stay original.
// Scanned: console.html, README.md, CREDITS.md, src/**, public/** (text
// content plus every file name). Skipped: third-party MediaPipe binaries.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const banned = [
  /ghost\s*-?\s*busters?/i,
  /who\s+you\s+gonna\s+call/i,
  /afraid\s+of\s+no\s+ghost/i,
  /\bbustin'?\b/i,
  /\bslimer\b/i,
  /stay\s*-?\s*puft/i,
  /\becto\s*-?\s*1\b/i,
  /proton\s+(pack|stream|wand)/i,
  /ghost\s+trap/i,
  /\bpke\b/i,
  /\b(venkman|spengler|stantz|zeddemore|melnitz|tully|gozer|zuul|vigo)\b/i,
  /key\s*master/i,
  /ray\s+parker/i,
  /columbia\s+pictures/i,
  /sony\s+pictures/i,
  /\bcasper\b/i,
  /beetle\s*juice/i,
  /haunted\s+mansion/i,
  /\bscooby/i,
  /pac\s*-?\s*man/i,
  /danny\s+phantom/i,
  /luigi'?s\s+mansion/i,
  /\b(nintendo|disney|pok[eé]mon|gengar)\b/i,
];

const textExt = /\.(html?|css|ts|tsx|js|mjs|json|md|svg|txt)$/i;
const skipDirs = new Set([join(root, 'public', 'mediapipe')]);

function walk(dir) {
  if (!existsSync(dir) || skipDirs.has(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const targets = [
  ...['console.html', 'README.md', 'CREDITS.md'].map((f) => join(root, f)).filter(existsSync),
  ...walk(join(root, 'src')),
  ...walk(join(root, 'public')),
  ...walk(join(root, 'assets')),
  ...walk(join(root, 'docs')),
];

const hits = [];
for (const file of targets) {
  const rel = relative(root, file);
  for (const re of banned) if (re.test(rel)) hits.push(`${rel}: file name matches ${re}`);
  if (!textExt.test(file)) continue;
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    for (const re of banned) if (re.test(line)) hits.push(`${rel}:${i + 1}: matches ${re}\n    ${line.trim()}`);
  });
}

if (hits.length > 0) {
  console.error(`check-trademarks: third-party trademark or franchise reference found.\n${hits.join('\n')}`);
  process.exit(1);
}
console.log(`check-trademarks: ${targets.length} files clean.`);
