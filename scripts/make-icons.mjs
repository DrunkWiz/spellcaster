// Procedurally renders the Spellcaster toolbar icons (a ghost in a jar-green
// glow) to PNG with no image dependencies: shapes are sampled analytically with
// 4x4 supersampling and encoded with node:zlib.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Shape tests in unit square coordinates (0..1).
const inRoundedSquare = (x, y) => {
  const r = 0.2, cx = Math.min(Math.max(x, r), 1 - r), cy = Math.min(Math.max(y, r), 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= 0 && x <= 1 && y >= 0 && y <= 1;
};
const inGhost = (x, y) => {
  const head = (x - 0.5) ** 2 + (y - 0.44) ** 2 <= 0.3 ** 2;
  const hem = 0.84 + 0.055 * Math.cos((x - 0.2) * Math.PI * 2 * 2.5);
  const body = x >= 0.2 && x <= 0.8 && y >= 0.44 && y <= hem;
  return head || body;
};
const inEye = (x, y) =>
  ((x - 0.4) / 0.055) ** 2 + ((y - 0.44) / 0.085) ** 2 <= 1 ||
  ((x - 0.6) / 0.055) ** 2 + ((y - 0.44) / 0.085) ** 2 <= 1;
const inMouth = (x, y) => ((x - 0.5) / 0.06) ** 2 + ((y - 0.6) / 0.045) ** 2 <= 1;

function shade(x, y) {
  if (!inRoundedSquare(x, y)) return [0, 0, 0, 0];
  if (inGhost(x, y) && !inEye(x, y) && !inMouth(x, y)) {
    const t = Math.min(1, Math.max(0, (y - 0.15) / 0.75));
    return [214 - 60 * t, 255, 226 - 40 * t, 255];
  }
  if (inEye(x, y) || inMouth(x, y)) return [12, 30, 18, 255];
  const d = Math.hypot(x - 0.5, y - 0.5);
  const glow = Math.max(0, 1 - d / 0.62);
  return [20 + 10 * glow, 10 + 120 * glow * glow, 34 + 40 * glow * glow, 255];
}

for (const size of [16, 32, 48, 128]) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const [cr, cg, cb, ca] = shade((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
          r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
        }
      }
      const i = (py * size + px) * 4;
      buf[i] = a ? Math.round(r / a) : 0;
      buf[i + 1] = a ? Math.round(g / a) : 0;
      buf[i + 2] = a ? Math.round(b / a) : 0;
      buf[i + 3] = Math.round(a / (ss * ss));
    }
  }
  writeFileSync(join(outDir, `icon${size}.png`), png(size, buf));
}
console.log('make-icons: wrote public/icons/icon{16,32,48,128}.png');
