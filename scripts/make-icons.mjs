// Generates PWA icons (PNG) from the in-game bulb pixel art. Run: npm run icons
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const INK = '#0b0d1f';
const PAL = { Y: '#ffe066', W: '#fff6d5', O: '#f7a531', s: '#8b9bb4' };
const BULB = ['...YY...', '..YWYY..', '.YWYYYY.', '.YYYYYY.', '.YYYYYY.', '..YYYY..', '...OO...', '..ssss..', '...ss...', '..ssss..'];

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
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

function png(size) {
  const grid = BULB;
  const gw = Math.max(...grid.map((r) => r.length));
  const gh = grid.length;
  const bg = hex(INK);
  const glow = hex('#ffe066');
  const px = new Array(size * size).fill(bg);
  // soft warm glow behind the bulb
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.hypot(x - size / 2, y - size * 0.42) / (size * 0.45);
    if (d < 1) px[y * size + x] = mix(bg, glow, 0.35 * (1 - d) ** 2);
  }
  const scale = Math.floor((size * 0.6) / gh);
  const ox = Math.floor((size - gw * scale) / 2);
  const oy = Math.floor((size - gh * scale) / 2);
  const solid = (gx, gy) => gy >= 0 && gy < gh && gx >= 0 && gx < grid[gy].length && grid[gy][gx] !== '.';
  for (let gy = -1; gy <= gh; gy++) for (let gx = -1; gx <= gw; gx++) {
    let col = null;
    if (solid(gx, gy)) col = PAL[grid[gy][gx]];
    else if (solid(gx - 1, gy) || solid(gx + 1, gy) || solid(gx, gy - 1) || solid(gx, gy + 1)) col = INK;
    if (!col) continue;
    for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) {
      const X = ox + gx * scale + x;
      const Y = oy + gy * scale + y;
      if (X >= 0 && Y >= 0 && X < size && Y < size) px[Y * size + X] = hex(col);
    }
  }
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) px[y * size + x].forEach((v, i) => (raw[y * (size * 3 + 1) + 1 + x * 3 + i] = v));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

for (const s of [192, 512]) writeFileSync(new URL(`../public/icon-${s}.png`, import.meta.url), png(s));
console.log('icons written');
