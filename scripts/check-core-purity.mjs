// Fails if src/core uses browser or runtime APIs, wall-clock time, or unseeded
// randomness. Core functions must be pure, with time passed in as nowMs.
// tsconfig.core.json (no DOM lib) catches most globals at compile time; this
// script catches the things that are legal in ES2022 but impure.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const coreDir = join(root, 'src', 'core');

const rules = [
  [/\bchrome\s*\./, 'chrome.* API'],
  [/\bbrowser\s*\./, 'browser.* API'],
  [/\bDate\s*\.\s*now\b/, 'Date.now (pass nowMs instead)'],
  [/\bnew\s+Date\b/, 'new Date (pass nowMs instead)'],
  [/\bMath\s*\.\s*random\b/, 'Math.random (use seeded mulberry32)'],
  [/\bcrypto\b/, 'crypto (use seeded mulberry32)'],
  [/\bperformance\b/, 'performance clock (pass nowMs instead)'],
  [/\b(window|document|navigator|globalThis|self|localStorage|sessionStorage|indexedDB|location)\b/, 'browser global'],
  [/\b(fetch|XMLHttpRequest|WebSocket|EventSource|importScripts)\b/, 'network API'],
  [/\b(setTimeout|setInterval|requestAnimationFrame|queueMicrotask|requestIdleCallback)\b/, 'timer'],
  [/\b(HTMLElement|HTMLCanvasElement|HTMLVideoElement|CanvasRenderingContext2D|OffscreenCanvas|Image|Audio|AudioContext|MediaStream)\b/, 'DOM or media type'],
  [/\b(process|require|Buffer)\b/, 'Node API'],
  [/\bimport\s*\(/, 'dynamic import'],
  [/\bfrom\s+['"](?!\.\/)[^'"]+['"]/, 'import from outside src/core'],
];

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|js|mjs)$/.test(name) ? [p] : [];
  });
}

const problems = [];
for (const file of walk(coreDir)) {
  const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
  lines.forEach((line, i) => {
    for (const [re, why] of rules) {
      if (re.test(line)) problems.push(`${relative(root, file)}:${i + 1}: ${why}\n    ${line.trim()}`);
    }
  });
}

if (problems.length > 0) {
  console.error(`check-core-purity: src/core must stay pure.\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('check-core-purity: src/core is pure.');
