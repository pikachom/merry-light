// Aerial backgrounds, one per zoom layer: pixel-art images (LayerDef.image), with code-drawn placeholders until they load.
// Each layer's art is a list of shapes and window lights in world units, built once from a fixed seed.
// The geography backdrop (sea, land, globe, space) is shared by the outer layers so their coastlines always agree.

import { rng } from '../core/rng';
import {
  ASIA_CITIES, EAST_ASIA_LAND, GLOBE_RADIUS, KOREA_CITIES, KOREA_COAST, WORLD_CITIES, WORLD_LAND,
  facesSeoul, globe, globeRim, local, type LatLon, type Pt,
} from '../data/geo';
import { IMAGE_FRAMES } from '../data/imageFrames';
import { LAYERS, type LayerDef } from '../data/layers';

export interface View {
  g: CanvasRenderingContext2D;
  w: number;
  h: number;
  cx: number;
  cy: number;
  /** Screen pixels per world unit. */
  k: number;
  /** Seconds, for twinkling. */
  t: number;
}

export const PAL = {
  ground: '#151c38',
  snow: '#262f5a',
  snowTop: '#8c96c9',
  road: '#0c1026',
  roadEdge: '#1e2650',
  ocean: '#07102e',
  space: '#03040b',
  roofs: ['#4a3550', '#3b2d4f', '#55393d', '#34405e', '#2f3b4f'],
  greens: ['#0b2420', '#0f3128', '#143d2f', '#1a4a37', '#22593f'],
  blocks: ['#1d2550', '#222b5a', '#1a2148', '#262f60'],
  wood: '#5b4636',
  warm: ['#ffcf7a', '#ffe3a3', '#ffb35c', '#fff0c8'],
  presents: ['#d8404a', '#3fa45b', '#4a7bd8', '#e0b23c'],
};

type Shape =
  | { t: 'rect'; x: number; y: number; w: number; h: number; c: string }
  | { t: 'poly'; pts: Pt[]; c: string }
  | { t: 'line'; pts: Pt[]; c: string; w: number }
  | { t: 'circle'; x: number; y: number; r: number; c: string };

type Box = [number, number, number, number];
type Placed = Shape & { bb: Box };

/** A window or street light: brightens as the layer fills with player lights. */
interface Glow {
  x: number;
  y: number;
  r: number;
  c: string;
  ph: number;
}

interface Art {
  shapes: Placed[];
  glows: Glow[];
}

const pt = (x: number, y: number): Pt => ({ x, y });

function bbox(s: Shape): Box {
  switch (s.t) {
    case 'rect':
      return [s.x, s.y, s.x + s.w, s.y + s.h];
    case 'circle':
      return [s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r];
    default: {
      const pad = s.t === 'line' ? s.w / 2 : 0;
      let b: Box = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of s.pts) b = [Math.min(b[0], p.x), Math.min(b[1], p.y), Math.max(b[2], p.x), Math.max(b[3], p.y)];
      return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
    }
  }
}

function inPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const circlePts = (r: number, n = 48, cx = 0, cy = 0) =>
  Array.from({ length: n + 1 }, (_, i) => pt(cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)));

function star(r: number, points: number, inner: number, rot: number): Pt[] {
  return Array.from({ length: points * 2 }, (_, i) => {
    const a = rot + (i / (points * 2)) * Math.PI * 2;
    const rr = i % 2 ? r * inner : r;
    return pt(rr * Math.cos(a), rr * Math.sin(a));
  });
}

class Builder {
  shapes: Shape[] = [];
  glows: Glow[] = [];
  r: () => number;
  constructor(seed: number) {
    this.r = rng(seed);
  }
  between(a: number, b: number) {
    return a + (b - a) * this.r();
  }
  pick<T>(list: T[]): T {
    return list[Math.floor(this.r() * list.length)];
  }
  gauss() {
    return (this.r() + this.r() + this.r() - 1.5) / 0.5;
  }
  rect(x: number, y: number, w: number, h: number, c: string) {
    this.shapes.push({ t: 'rect', x, y, w, h, c });
  }
  circle(x: number, y: number, r: number, c: string) {
    this.shapes.push({ t: 'circle', x, y, r, c });
  }
  poly(pts: Pt[], c: string) {
    this.shapes.push({ t: 'poly', pts, c });
  }
  line(pts: Pt[], c: string, w: number) {
    this.shapes.push({ t: 'line', pts, c, w });
  }
  glow(x: number, y: number, r: number, c = this.pick(PAL.warm)) {
    this.glows.push({ x, y, r, c, ph: this.r() * 6.28 });
  }
  /** A cluster of lights around a point (a town seen from far away). */
  cluster(at: Pt, count: number, spread: number, r: number) {
    for (let i = 0; i < count; i++) this.glow(at.x + this.gauss() * spread, at.y + this.gauss() * spread, r * this.between(0.7, 1.3));
  }
  done(): Art {
    return { shapes: this.shapes.map((s) => ({ ...s, bb: bbox(s) })), glows: this.glows };
  }
}

const KOREA_LOCAL = KOREA_COAST.map((c) => local(...c));
const onKoreanLand = (p: Pt) => inPoly(p, KOREA_LOCAL);
const ALL_LAND: LatLon[][] = [KOREA_COAST, ...EAST_ASIA_LAND, ...WORLD_LAND];
const latLonIn = (lat: number, lon: number, poly: LatLon[]) =>
  inPoly(pt(lon, lat), poly.map(([la, lo]) => pt(lo, la)));

const BUILDERS: Record<string, () => Art> = {
  // Close-up of the branch the first bulb hangs from.
  bulb() {
    const b = new Builder(11);
    const arms = Array.from({ length: 7 }, (_, i) => (i / 7) * Math.PI * 2 + 0.4);
    for (const a of arms) b.line([pt(0, 0), pt(0.8 * Math.cos(a), 0.8 * Math.sin(a))], PAL.greens[1], 0.035);
    for (let i = 0; i < 260; i++) {
      const a = b.pick(arms) + b.between(-0.12, 0.12);
      const d = b.between(0.04, 0.8);
      const dir = a + (b.r() < 0.5 ? -1 : 1) * b.between(0.4, 0.9);
      const len = b.between(0.05, 0.09);
      const x = d * Math.cos(a);
      const y = d * Math.sin(a);
      b.line([pt(x, y), pt(x + len * Math.cos(dir), y + len * Math.sin(dir))], b.pick(PAL.greens.slice(2)), 0.009);
    }
    return b.done();
  },

  // The whole tree from above, with presents underneath.
  tree() {
    const b = new Builder(12);
    [2.95, 2.4, 1.8, 1.2, 0.7].forEach((r, i) => b.poly(star(r, 9, 0.74, i * 0.35), PAL.greens[i]));
    for (let i = 0; i < 420; i++) {
      const a = b.r() * Math.PI * 2;
      const d = b.between(0.5, 2.85);
      const len = b.between(0.12, 0.28);
      b.line([pt(d * Math.cos(a), d * Math.sin(a)), pt((d + len) * Math.cos(a + 0.05), (d + len) * Math.sin(a + 0.05))], b.pick(PAL.greens.slice(1)), 0.04);
    }
    [[-2.75, 2.2], [2.3, 2.45], [2.5, -2.6], [-2.6, -2.55]].forEach(([x, y], i) => {
      b.rect(x, y, 0.55, 0.45, PAL.presents[i]);
      b.line([pt(x + 0.27, y), pt(x + 0.27, y + 0.45)], '#f4e7c0', 0.07);
      b.line([pt(x, y + 0.22), pt(x + 0.55, y + 0.22)], '#f4e7c0', 0.07);
    });
    return b.done();
  },

  home() {
    const b = new Builder(13);
    b.rect(-17, -17, 34, 34, PAL.snow);
    b.circle(0.6, 0.6, 3.4, '#10162e');
    b.rect(-1, 3, 2, 14, PAL.road);
    b.rect(4.4, -14.6, 11.2, 11.2, '#241c33');
    b.rect(5, -14, 10, 5, PAL.roofs[0]);
    b.rect(5, -9, 10, 5, PAL.roofs[1]);
    b.rect(5, -14, 10, 1.4, PAL.snowTop);
    b.line([pt(5, -9), pt(15, -9)], PAL.snowTop, 0.5);
    b.rect(12, -13, 1.6, 1.6, '#6b4a3a');
    b.line([pt(-16, -16), pt(16, -16), pt(16, 16), pt(-16, 16), pt(-16, -16)], PAL.wood, 0.35);
    for (const [x, y, r] of [[-13, -12, 1.5], [-12, 12, 1.2], [13, 12, 1.6], [9, 3, 1.1], [-6, -13, 1.3]]) {
      b.circle(x, y, r, PAL.greens[1]);
      b.circle(x - r * 0.25, y - r * 0.25, r * 0.55, PAL.greens[3]);
    }
    b.circle(-9, 9, 1.4, '#c7cff2');
    b.circle(-9, 7.6, 1, '#e6ebff');
    for (const [x, y] of [[4.6, -12], [4.6, -7], [15.4, -12], [15.4, -7], [8, -3.6], [12, -3.6]]) b.glow(x, y, 0.45);
    b.glow(0, 3, 0.7);
    return b.done();
  },

  alley() {
    const b = new Builder(14);
    b.rect(-108, 20, 216, 8, PAL.road);
    b.rect(-28, -108, 8, 216, PAL.road);
    const roads = (x: number, y: number, w: number, h: number) =>
      (y < 32 && y + h > 16) || (x < -16 && x + w > -32) || (Math.abs(x + w / 2) < 22 + w / 2 && Math.abs(y + h / 2) < 22 + h / 2);
    const placed: Box[] = [];
    const house = (x: number, y: number, w: number, h: number) => {
      placed.push([x - 4, y - 4, x + w + 4, y + h + 4]);
      b.rect(x - 3, y - 3, w + 6, h + 6, PAL.snow);
      const roof = b.pick(PAL.roofs);
      const split = b.r() < 0.5;
      if (split) {
        b.rect(x, y, w, h / 2, roof);
        b.rect(x, y + h / 2, w, h / 2, PAL.roofs[(PAL.roofs.indexOf(roof) + 1) % PAL.roofs.length]);
        b.line([pt(x, y + h / 2), pt(x + w, y + h / 2)], PAL.snowTop, 0.9);
      } else {
        b.rect(x, y, w / 2, h, roof);
        b.rect(x + w / 2, y, w / 2, h, PAL.roofs[(PAL.roofs.indexOf(roof) + 1) % PAL.roofs.length]);
        b.line([pt(x + w / 2, y), pt(x + w / 2, y + h)], PAL.snowTop, 0.9);
      }
      for (let i = 0; i < 3; i++) b.glow(x + b.between(0, w), b.r() < 0.5 ? y - 0.6 : y + h + 0.6, 0.8);
    };
    for (const [x, y] of [[-70, -70], [40, -70], [-70, 45], [45, 45], [75, -15], [-95, -10]]) house(x, y, 28, 22);
    for (let tries = 0; tries < 400 && placed.length < 30; tries++) {
      const w = b.between(16, 30);
      const h = b.between(13, 24);
      const x = b.between(-104, 104 - w);
      const y = b.between(-104, 104 - h);
      if (roads(x, y, w, h)) continue;
      if (placed.some((p) => x < p[2] && x + w > p[0] && y < p[3] && y + h > p[1])) continue;
      house(x, y, w, h);
    }
    for (let x = -100; x <= 100; x += 18) b.glow(x, 19.2, 1.1, PAL.warm[3]);
    for (let y = -100; y <= 100; y += 18) b.glow(-29, y, 1.1, PAL.warm[3]);
    return b.done();
  },

  town() {
    const b = new Builder(15);
    const lines = [-550, -330, -150, 150, 330, 550];
    for (const v of lines) {
      b.rect(v - 7, -648, 14, 1296, PAL.road);
      b.rect(-648, v - 7, 1296, 14, PAL.road);
    }
    const edges = [-648, ...lines, 648];
    for (let i = 0; i < edges.length - 1; i++) {
      for (let j = 0; j < edges.length - 1; j++) {
        const x0 = edges[i] + 10;
        const x1 = edges[i + 1] - 10;
        const y0 = edges[j] + 10;
        const y1 = edges[j + 1] - 10;
        if (x0 < 0 && x1 > 0 && y0 < 0 && y1 > 0) continue; // the alley lives here
        if (i === 1 && j === 5) {
          b.rect(x0, y0, x1 - x0, y1 - y0, PAL.greens[0]);
          for (let n = 0; n < 24; n++) b.circle(b.between(x0, x1), b.between(y0, y1), b.between(6, 12), b.pick(PAL.greens.slice(1, 4)));
          continue;
        }
        const n = Math.min(26, Math.floor(((x1 - x0) * (y1 - y0)) / 2600));
        for (let m = 0; m < n; m++) {
          const w = b.between(18, 46);
          const h = b.between(18, 46);
          const x = b.between(x0, x1 - w);
          const y = b.between(y0, y1 - h);
          b.rect(x, y, w, h, b.pick(PAL.roofs));
          b.rect(x, y, w, Math.min(5, h / 3), PAL.snowTop);
          if (b.r() < 0.8) b.glow(x + b.between(0, w), y + h + 1.5, 2.2);
        }
      }
    }
    b.circle(330, -330, 52, PAL.snow);
    b.circle(330, -330, 14, PAL.greens[2]);
    b.circle(330, -330, 8, PAL.greens[4]);
    for (const v of lines) for (let u = -620; u <= 620; u += 62) {
      b.glow(v + 8.5, u, 2.6, PAL.warm[3]);
      b.glow(u, v - 8.5, 2.6, PAL.warm[3]);
    }
    return b.done();
  },

  seoul() {
    const b = new Builder(16);
    const river = (x: number) => 1400 + 450 * Math.sin(x / 1500);
    const hills: [number, number, number][] = [[300, 700, 260], [-1300, -2600, 700], [-2400, -1600, 500], [2600, -2300, 600], [-3000, 2800, 500], [3000, 2900, 550]];
    for (const [x, y, r] of hills) {
      b.circle(x, y, r, PAL.greens[0]);
      b.circle(x - r * 0.2, y - r * 0.2, r * 0.6, PAL.greens[1]);
    }
    for (let i = 0; i < 1100; i++) {
      const w = b.between(60, 190);
      const h = b.between(60, 190);
      const x = b.between(-3880, 3880 - w);
      const y = b.between(-3880, 3880 - h);
      const c = pt(x + w / 2, y + h / 2);
      if (Math.abs(c.y - river(c.x)) < 260 + h / 2) continue;
      if (Math.abs(c.x) < 700 && Math.abs(c.y) < 700) continue;
      if (hills.some(([hx, hy, r]) => Math.hypot(c.x - hx, c.y - hy) < r)) continue;
      if (!onKoreanLand(c)) continue;
      b.rect(x, y, w, h, b.pick(PAL.blocks));
      if (b.r() < 0.6) b.glow(c.x + b.between(-w, w) / 2, c.y + b.between(-h, h) / 2, 16);
    }
    const top: Pt[] = [];
    const bottom: Pt[] = [];
    for (let x = -3900; x <= 3900; x += 100) {
      top.push(pt(x, river(x) - 150));
      bottom.unshift(pt(x, river(x) + 150));
    }
    b.poly([...top, ...bottom], PAL.ocean);
    for (let x = -3500; x <= 3500; x += 700) {
      b.line([pt(x, river(x) - 260), pt(x, river(x) + 260)], PAL.roadEdge, 32);
      for (let d = -200; d <= 200; d += 130) b.glow(x, river(x) + d, 22, PAL.warm[3]);
    }
    b.line(circlePts(2300, 72), PAL.roadEdge, 45);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      b.line([pt(700 * Math.cos(a), 700 * Math.sin(a)), pt(3880 * Math.cos(a), 3880 * Math.sin(a))], PAL.roadEdge, 35);
    }
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      b.glow(2300 * Math.cos(a), 2300 * Math.sin(a), 20, PAL.warm[3]);
    }
    return b.done();
  },

  korea() {
    const b = new Builder(17);
    for (const path of LAYERS[6].paths()) b.line(path, PAL.roadEdge, 170);
    for (const c of Object.values(KOREA_CITIES)) b.cluster(local(...c), 26, 900, 170);
    for (let i = 0; i < 400; i++) {
      const p = pt(b.between(-23300, 23300), b.between(-23300, 23300));
      if (onKoreanLand(p)) b.glow(p.x, p.y, 110);
    }
    return b.done();
  },

  asia() {
    const b = new Builder(18);
    for (const c of ASIA_CITIES) b.cluster(local(...c), 36, 9000, 1100);
    for (let i = 0; i < 700; i++) {
      const lat = b.between(10, 55);
      const lon = b.between(95, 150);
      if (!ALL_LAND.some((poly) => latLonIn(lat, lon, poly))) continue;
      const p = local(lat, lon);
      if (Math.abs(p.x) < 140000 && Math.abs(p.y) < 140000) b.glow(p.x, p.y, 650);
    }
    return b.done();
  },

  earth() {
    const b = new Builder(19);
    for (const c of [...WORLD_CITIES, ...ASIA_CITIES]) {
      const p = globe(...c);
      if (p) b.cluster(p, 14, 16000, 5200);
    }
    for (let i = 0; i < 900; i++) {
      const lat = b.between(-50, 75);
      const lon = b.between(-180, 180);
      const p = globe(lat, lon);
      if (p && ALL_LAND.some((poly) => latLonIn(lat, lon, poly))) b.glow(p.x, p.y, 3600);
    }
    return b.done();
  },
};

const artCache = new Map<string, Art>();

function artFor(id: string): Art {
  let a = artCache.get(id);
  if (!a) {
    a = BUILDERS[id]?.() ?? { shapes: [], glows: [] };
    artCache.set(id, a);
  }
  return a;
}

const X = (v: View, x: number) => v.cx + x * v.k;
const Y = (v: View, y: number) => v.cy + y * v.k;

function offscreen(v: View, bb: Box) {
  return X(v, bb[2]) < 0 || X(v, bb[0]) > v.w || Y(v, bb[3]) < 0 || Y(v, bb[1]) > v.h;
}

function drawShape(v: View, s: Placed) {
  const { g, k } = v;
  if (offscreen(v, s.bb)) return;
  if ((s.bb[2] - s.bb[0]) * k < 0.4 && (s.bb[3] - s.bb[1]) * k < 0.4) return;
  g.fillStyle = s.c;
  switch (s.t) {
    case 'rect': {
      // Snap to whole pixels so blocks stay crisp.
      const x0 = Math.round(X(v, s.x));
      const y0 = Math.round(Y(v, s.y));
      const x1 = Math.max(x0 + 1, Math.round(X(v, s.x + s.w)));
      const y1 = Math.max(y0 + 1, Math.round(Y(v, s.y + s.h)));
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
      return;
    }
    case 'circle':
      g.beginPath();
      g.arc(X(v, s.x), Y(v, s.y), Math.max(0.5, s.r * k), 0, Math.PI * 2);
      g.fill();
      return;
    case 'poly':
      g.beginPath();
      s.pts.forEach((p, i) => (i ? g.lineTo(X(v, p.x), Y(v, p.y)) : g.moveTo(X(v, p.x), Y(v, p.y))));
      g.fill();
      return;
    case 'line': {
      const w = s.w * k;
      if (w < 0.25) return;
      g.strokeStyle = s.c;
      g.lineWidth = Math.max(1, w);
      g.lineCap = 'round';
      g.beginPath();
      s.pts.forEach((p, i) => (i ? g.lineTo(X(v, p.x), Y(v, p.y)) : g.moveTo(X(v, p.x), Y(v, p.y))));
      g.stroke();
    }
  }
}

const MAX_GLOW_PX = 3;

/** How strongly a layer's own art shows: fades in as it grows from a dot, out once the camera is deep inside it. */
export function layerAlpha(size: number, span: number, shortSide: number): number {
  const px = (size / span) * shortSide;
  const small = Math.min(1, Math.max(0, (px - 4) / 24));
  const ratio = size / span;
  // Details drawn for this layer's own scale look coarse once the camera is two layers further in.
  const big = 1 - Math.min(1, Math.max(0, (ratio - 10) / 10));
  return small * big;
}

/** Share of the image width that fades out at each edge, so a layer melts into the one around it. */
const FEATHER = 0.12;
/** Brightness of a layer nobody has lit yet; it brightens to full as its lights are connected. */
const UNLIT_BRIGHTNESS = 0.45;
/** Screen pixels per image pixel outside which layer art is drawn smoothed. */
const SMOOTH_ABOVE = 1.6;
const SMOOTH_BELOW = 0.8;

interface LayerImage {
  lit: HTMLCanvasElement;
  dark: HTMLCanvasElement;
}

const layerImages = new Map<string, LayerImage | 'loading' | 'failed'>();

/** Globe art reaches a little past the globe so its atmosphere rim survives the cut-out. */
const GLOBE_MASK = 1.05;

/**
 * Bright and dimmed copies of the image. Inner layers get feathered square edges so they melt into the
 * layer around them; the Earth is cut out to its disc so the drawn starfield shows around it.
 */
function prepare(img: HTMLImageElement, layer: LayerDef): LayerImage {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const globe = layer === LAYERS[LAYERS.length - 1];
  const f = Math.max(1, Math.round(w * FEATHER));
  const ramp = (d: number) => {
    const t = Math.min(1, Math.max(0, d / f));
    return t * t * (3 - 2 * t);
  };
  const disc = ((GLOBE_RADIUS * GLOBE_MASK) / (IMAGE_FRAMES[layer.id] ?? layer.size)) * w;
  const edge = (x: number, y: number) =>
    globe
      ? Math.min(1, Math.max(0, disc - Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2)))
      : ramp(Math.min(x, w - 1 - x)) * ramp(Math.min(y, h - 1 - y));
  const make = (brightness: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        d.data[i] *= brightness;
        d.data[i + 1] *= brightness;
        d.data[i + 2] *= brightness;
        d.data[i + 3] *= edge(x, y);
      }
    }
    g.putImageData(d, 0, 0);
    return c;
  };
  return { lit: make(1), dark: make(UNLIT_BRIGHTNESS) };
}

/** The layer's pixel-art background once loaded, else null (the code placeholder is drawn meanwhile). */
function layerImage(layer: LayerDef): LayerImage | null {
  const src = layer.image;
  if (!src) return null;
  const hit = layerImages.get(src);
  if (hit && hit !== 'loading' && hit !== 'failed') return hit;
  if (!hit) {
    layerImages.set(src, 'loading');
    const img = new Image();
    img.onload = () => layerImages.set(src, prepare(img, layer));
    img.onerror = () => layerImages.set(src, 'failed');
    img.src = src;
  }
  return null;
}

/** Start loading every layer image now (the title screen calls this, so zooming out never shows a placeholder). */
export function preloadLayerArt() {
  for (const l of LAYERS) layerImage(l);
}

/** Draw one layer's art. `fill` (0..1) is how much of the layer the player has lit; it brightens the layer. */
export function drawLayer(v: View, layer: LayerDef, alpha: number, fill: number) {
  if (alpha <= 0.01) return;
  const { g } = v;
  const img = layerImage(layer);
  if (img) {
    const size = (IMAGE_FRAMES[layer.id] ?? layer.size) * v.k;
    const x = Math.round(v.cx - size / 2);
    const y = Math.round(v.cy - size / 2);
    const s = Math.round(size);
    // Smooth the art when it is magnified or shrunk a lot: the screen's own pixel grid keeps it crisp,
    // instead of blocks several screen pixels wide (or shimmering dropped pixels when far away).
    const m = s / img.lit.width;
    g.imageSmoothingEnabled = m > SMOOTH_ABOVE || m < SMOOTH_BELOW;
    g.globalAlpha = alpha;
    g.drawImage(img.dark, x, y, s, s);
    g.globalAlpha = alpha * fill;
    if (fill > 0) g.drawImage(img.lit, x, y, s, s);
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = false;
    return;
  }
  const art = artFor(layer.id);
  g.globalAlpha = alpha;
  for (const s of art.shapes) drawShape(v, s);
  const bright = alpha * (0.14 + 0.86 * fill);
  for (const gl of art.glows) {
    const sx = X(v, gl.x);
    const sy = Y(v, gl.y);
    if (sx < -2 || sy < -2 || sx > v.w + 2 || sy > v.h + 2) continue;
    const size = gl.r * 2 * v.k;
    if (size < 0.15) continue;
    // Window lights stay small points even when the camera is close; big blocks would read as buildings.
    const d = Math.max(1, Math.min(MAX_GLOW_PX, Math.round(size)));
    g.globalAlpha = bright * Math.min(1, size * 1.5) * (0.72 + 0.28 * Math.sin(v.t * 1.4 + gl.ph));
    g.fillStyle = gl.c;
    g.fillRect(Math.round(sx - d / 2), Math.round(sy - d / 2), d, d);
  }
  g.globalAlpha = 1;
}

/** Projected land outlines for the globe, built once. */
let landCache: Pt[][] | null = null;
function landOutlines(): Pt[][] {
  if (!landCache) landCache = ALL_LAND.filter(facesSeoul).map((poly) => poly.map(([lat, lon]) => globeRim(lat, lon)));
  return landCache;
}

const STARS = (() => {
  const r = rng(99);
  return Array.from({ length: 90 }, () => ({ x: r(), y: r(), b: 0.3 + 0.7 * r(), ph: r() * 6.28 }));
})();

/** Sea, land, globe and space. Shown from city scale outward; faded out once the camera is down at street level. */
export function drawGeo(v: View, span: number) {
  const a = Math.min(1, Math.max(0, Math.log(span / 2500) / Math.log(9000 / 2500)));
  if (a <= 0) return;
  const { g } = v;
  g.globalAlpha = a;
  g.fillStyle = PAL.space;
  g.fillRect(0, 0, v.w, v.h);
  g.fillStyle = '#cfd8ff';
  for (const s of STARS) {
    g.globalAlpha = a * s.b * (0.6 + 0.4 * Math.sin(v.t * 0.9 + s.ph));
    g.fillRect(Math.floor(s.x * v.w), Math.floor(s.y * v.h), 1, 1);
  }
  const R = GLOBE_RADIUS * v.k;
  const halo = g.createRadialGradient(v.cx, v.cy, R * 0.98, v.cx, v.cy, R * 1.12);
  halo.addColorStop(0, 'rgba(90,140,255,0.45)');
  halo.addColorStop(1, 'rgba(90,140,255,0)');
  g.globalAlpha = a;
  g.fillStyle = halo;
  g.beginPath();
  g.arc(v.cx, v.cy, R * 1.12, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = PAL.ocean;
  g.beginPath();
  g.arc(v.cx, v.cy, R, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = PAL.ground;
  for (const poly of landOutlines()) {
    g.beginPath();
    poly.forEach((p, i) => (i ? g.lineTo(X(v, p.x), Y(v, p.y)) : g.moveTo(X(v, p.x), Y(v, p.y))));
    g.fill();
  }
  // Darken toward the rim so the globe reads as round.
  if (R < v.w * 3) {
    const shade = g.createRadialGradient(v.cx - R * 0.2, v.cy - R * 0.25, R * 0.3, v.cx, v.cy, R);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,8,0.55)');
    g.fillStyle = shade;
    g.beginPath();
    g.arc(v.cx, v.cy, R, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

/** The layer's light paths, faintly, so the player sees where the next lights will go. */
export function drawGuide(v: View, paths: Pt[][], alpha: number) {
  const { g } = v;
  g.globalAlpha = alpha;
  g.strokeStyle = '#9fb0ff';
  g.lineWidth = 1;
  g.setLineDash([1, 2]);
  for (const path of paths) {
    g.beginPath();
    path.forEach((p, i) => (i ? g.lineTo(X(v, p.x), Y(v, p.y)) : g.moveTo(X(v, p.x), Y(v, p.y))));
    g.stroke();
  }
  g.setLineDash([]);
  g.globalAlpha = 1;
}
