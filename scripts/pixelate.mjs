// Turns generated "pixel-style" artwork into true pixel art: snaps it to a low-res grid and a limited palette.
//   npm run pixelate                      → every art-src/*.png → public/art/<name>.png
//   npm run pixelate -- art-src/home.png  → one file
// Options: --w 256 --h 192 (output grid) --colors 48 (palette size)
// Dependency-free: minimal PNG decode/encode on node:zlib.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const W = opt('w', 256);
const H = opt('h', 192);
const COLORS = opt('colors', 48);
const files = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const inputs = files.length ? files : readdirSync('art-src').filter((f) => f.endsWith('.png')).map((f) => join('art-src', f));

// ── PNG ──
function decodePng(buf) {
  let pos = 8;
  let w = 0, h = 0, type = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const name = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (name === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error('only 8-bit non-interlaced PNG is supported');
      type = data[9];
    } else if (name === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const bpp = { 2: 3, 6: 4 }[type];
  if (!bpp) throw new Error(`unsupported PNG color type ${type}`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(w * h * 4);
  const prev = Buffer.alloc(stride);
  const cur = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    raw.copy(cur, 0, y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = cur[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      out[(y * w + x) * 4] = cur[x * bpp];
      out[(y * w + x) * 4 + 1] = cur[x * bpp + 1];
      out[(y * w + x) * 4 + 2] = cur[x * bpp + 2];
      out[(y * w + x) * 4 + 3] = bpp === 4 ? cur[x * bpp + 3] : 255;
    }
    cur.copy(prev);
  }
  return { w, h, px: out };
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
function encodePng(w, h, px) {
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ── Grid snap: each output pixel takes the dominant color of its source block (keeps edges crisp). ──
function snap(img) {
  const out = new Float64Array(W * H * 3);
  for (let gy = 0; gy < H; gy++) for (let gx = 0; gx < W; gx++) {
    const x0 = Math.floor((gx * img.w) / W), x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * img.w) / W));
    const y0 = Math.floor((gy * img.h) / H), y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * img.h) / H));
    const buckets = new Map();
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * img.w + x) * 4;
      const r = img.px[i], g = img.px[i + 1], b = img.px[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const e = buckets.get(key) ?? [0, 0, 0, 0];
      e[0] += r; e[1] += g; e[2] += b; e[3] += 1;
      buckets.set(key, e);
    }
    let best = null;
    for (const e of buckets.values()) if (!best || e[3] > best[3]) best = e;
    const o = (gy * W + gx) * 3;
    out[o] = best[0] / best[3];
    out[o + 1] = best[1] / best[3];
    out[o + 2] = best[2] / best[3];
  }
  return out;
}

// ── Palette: k-means in RGB, seeded by spreading over the brightness range. ──
function quantize(rgb) {
  const n = rgb.length / 3;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => lum(rgb, a) - lum(rgb, b));
  let centers = Array.from({ length: COLORS }, (_, k) => {
    const i = order[Math.floor(((k + 0.5) / COLORS) * n)];
    return [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
  });
  const assign = new Uint16Array(n);
  for (let iter = 0; iter < 12; iter++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let bi = 0, bd = Infinity;
      for (let k = 0; k < centers.length; k++) {
        const c = centers[k];
        const d = (rgb[i * 3] - c[0]) ** 2 + (rgb[i * 3 + 1] - c[1]) ** 2 + (rgb[i * 3 + 2] - c[2]) ** 2;
        if (d < bd) { bd = d; bi = k; }
      }
      assign[i] = bi;
      const s = sums[bi];
      s[0] += rgb[i * 3]; s[1] += rgb[i * 3 + 1]; s[2] += rgb[i * 3 + 2]; s[3] += 1;
    }
    centers = centers.map((c, k) => (sums[k][3] ? [sums[k][0] / sums[k][3], sums[k][1] / sums[k][3], sums[k][2] / sums[k][3]] : c));
  }
  const px = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const c = centers[assign[i]];
    px[i * 4] = Math.round(c[0]);
    px[i * 4 + 1] = Math.round(c[1]);
    px[i * 4 + 2] = Math.round(c[2]);
    px[i * 4 + 3] = 255;
  }
  return px;
}
const lum = (rgb, i) => rgb[i * 3] * 0.3 + rgb[i * 3 + 1] * 0.59 + rgb[i * 3 + 2] * 0.11;

mkdirSync('public/art', { recursive: true });
for (const file of inputs) {
  const img = decodePng(readFileSync(file));
  const out = join('public/art', basename(file));
  writeFileSync(out, encodePng(W, H, quantize(snap(img))));
  console.log(`${file} (${img.w}x${img.h}) → ${out} (${W}x${H}, ${COLORS} colors)`);
}
