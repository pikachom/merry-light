// Renders land/sea silhouettes of the map layers from the game's own geography (src/data/geo.ts),
// so generated map art can be asked to follow the same coastlines the lights are placed on.
//   npm run map-refs  → art-src/ref/<layer>.png (512×512, sea blue, land grey, space black)
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { EAST_ASIA_LAND, GLOBE_RADIUS, KOREA_COAST, WORLD_LAND, facesSeoul, globeRim, local, type LatLon, type Pt } from '../src/data/geo.ts';
import { IMAGE_FRAMES } from '../src/data/imageFrames.ts';

const N = 512;
const LAND: LatLon[][] = [KOREA_COAST, ...EAST_ASIA_LAND, ...WORLD_LAND];

function inPoly(p: Pt, poly: Pt[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(name: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(name, 'ascii'), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
}
function encodePng(rgb: Buffer, w: number, h: number) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const SEA = [16, 32, 80];
const GROUND = [200, 200, 200];
const SPACE = [0, 0, 0];

function render(id: string, project: (c: LatLon) => Pt, globe: boolean) {
  const half = IMAGE_FRAMES[id] / 2;
  const polys = LAND.filter((p) => !globe || facesSeoul(p)).map((p) => p.map(project));
  const rgb = Buffer.alloc(N * N * 3);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const p = { x: ((x + 0.5) / N - 0.5) * 2 * half, y: ((y + 0.5) / N - 0.5) * 2 * half };
      const c = globe && Math.hypot(p.x, p.y) > GLOBE_RADIUS ? SPACE : polys.some((poly) => inPoly(p, poly)) ? GROUND : SEA;
      rgb.set(c, (y * N + x) * 3);
    }
  }
  writeFileSync(`art-src/ref/${id}.png`, encodePng(rgb, N, N));
  console.log(`art-src/ref/${id}.png`);
}

mkdirSync('art-src/ref', { recursive: true });
render('korea', (c) => local(...c), false);
render('asia', (c) => local(...c), false);
render('earth', (c) => globeRim(...c), true);
