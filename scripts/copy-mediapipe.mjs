// Copies the MediaPipe Tasks WASM runtime from node_modules into
// public/mediapipe/wasm so it ships inside the extension and is loaded from the
// extension origin. Nothing is downloaded at runtime.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const dest = join(root, 'public', 'mediapipe', 'wasm');
const model = join(root, 'public', 'mediapipe', 'hand_landmarker.task');

if (!existsSync(src)) {
  console.error(`copy-mediapipe: ${src} not found. Run "npm ci" first.`);
  process.exit(1);
}
if (!existsSync(model)) {
  console.error(`copy-mediapipe: ${model} is missing. It is committed to the repo; restore it with git.`);
  process.exit(1);
}

mkdirSync(dest, { recursive: true });
// Only the classic (non-module) loader is used: FilesetResolver.forVisionTasks(base, false).
const wanted = readdirSync(src).filter((f) => f.startsWith('vision_wasm_internal.'));
for (const file of wanted) cpSync(join(src, file), join(dest, file));
console.log(`copy-mediapipe: copied ${wanted.join(', ')} to public/mediapipe/wasm`);
