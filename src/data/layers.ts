// Zoom layers, innermost first. Each layer is a square of `size` world units centered on the origin,
// with the previous layer sitting in its middle. Lights grow outward along `paths`.
// Economy per layer: the first light costs `cost`, each next one ×COST_GROWTH; every light makes `prod`/sec.
// Name key: `layer.<id>.name`.

import { ASIA_CITIES, KOREA_CITIES, WORLD_CITIES, globe, local, type Pt } from './geo';

export interface LayerDef {
  id: string;
  size: number;
  /** Lights that fill this layer. */
  nodes: number;
  cost: number;
  prod: number;
  paths: () => Pt[][];
  /** Optional pixel-art background (public/), drawn over the code placeholder when loaded. */
  image?: string;
}

const pt = (x: number, y: number): Pt => ({ x, y });
const line = (...xy: number[]): Pt[] => Array.from({ length: xy.length / 2 }, (_, i) => pt(xy[i * 2], xy[i * 2 + 1]));
const rect = (x0: number, y0: number, x1: number, y1: number) => line(x0, y0, x1, y0, x1, y1, x0, y1, x0, y0);
const circle = (r: number, n = 48, cx = 0, cy = 0) =>
  Array.from({ length: n + 1 }, (_, i) => pt(cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)));
const spiral = (r0: number, r1: number, turns: number, n = 120) =>
  Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const a = t * turns * Math.PI * 2;
    const r = r0 + (r1 - r0) * t;
    return pt(r * Math.cos(a), r * Math.sin(a));
  });
const from = (to: Pt) => [pt(0, 0), to];

export const LAYERS: LayerDef[] = [
  {
    id: 'bulb',
    image: 'art/bulb.png',
    size: 1,
    nodes: 8,
    cost: 10,
    prod: 0.5,
    // A sagging wire through the first bulb.
    paths: () => [Array.from({ length: 21 }, (_, i) => pt(-0.5 + i * 0.05, 0.3 * (-0.5 + i * 0.05) ** 2))],
  },
  {
    id: 'tree',
    image: 'art/tree.png',
    size: 6,
    nodes: 24,
    cost: 60,
    prod: 3,
    // Seen from above: a garland spiralling out from the tree top.
    paths: () => [spiral(0.7, 2.6, 3)],
  },
  {
    id: 'home',
    image: 'art/home.png',
    size: 36,
    nodes: 30,
    cost: 5.2e3,
    prod: 22,
    paths: () => [rect(5, -14, 15, -4), line(5, -9, 15, -9), line(0, 4, 0, 15), rect(-16, -16, 16, 16)],
  },
  {
    id: 'alley',
    image: 'art/alley.png',
    size: 216,
    nodes: 36,
    cost: 1.8e5,
    prod: 170,
    paths: () => [
      line(-100, 24, 100, 24),
      line(-24, -100, -24, 100),
      ...[[-70, -70], [40, -70], [-70, 45], [45, 45], [75, -15], [-95, -10]].map(([x, y]) => rect(x, y, x + 28, y + 22)),
    ],
  },
  {
    id: 'town',
    image: 'art/town.png',
    size: 1296,
    nodes: 40,
    cost: 4.75e6,
    prod: 1.3e3,
    paths: () => [
      ...[-550, -330, -150, 150, 330, 550].map((v) => line(v, -620, v, 620)),
      ...[-550, -330, -150, 150, 330, 550].map((v) => line(-620, v, 620, v)),
      circle(45, 16, 330, -330),
    ],
  },
  {
    id: 'seoul',
    image: 'art/seoul.png',
    size: 7776,
    nodes: 44,
    cost: 1.2e8,
    prod: 1e4,
    paths: () => [
      Array.from({ length: 40 }, (_, i) => pt(-3800 + i * 195, 1400 + 450 * Math.sin((-3800 + i * 195) / 1500))),
      circle(2300, 64),
      ...Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + 0.3;
        return line(800 * Math.cos(a), 800 * Math.sin(a), 3800 * Math.cos(a), 3800 * Math.sin(a));
      }),
    ],
  },
  {
    id: 'korea',
    image: 'art/korea.png',
    size: 46656,
    nodes: 48,
    cost: 1.9e9,
    prod: 8e4,
    paths: () => {
      const c = (k: keyof typeof KOREA_CITIES) => local(...KOREA_CITIES[k]);
      return [
        [pt(0, 0), c('daejeon'), c('daegu'), c('busan')],
        [c('daejeon'), c('jeonju'), c('gwangju'), c('mokpo')],
        [pt(0, 0), c('gangneung')],
        [c('daegu'), c('pohang')],
        [pt(0, 0), c('pyongyang'), c('sinuiju')],
        [c('pyongyang'), c('wonsan'), c('chongjin')],
      ];
    },
  },
  {
    id: 'asia',
    image: 'art/asia.png',
    size: 279936,
    nodes: 52,
    cost: 2.8e10,
    prod: 6.5e5,
    paths: () => ASIA_CITIES.map((c) => from(local(...c))),
  },
  {
    id: 'earth',
    image: 'art/earth.png',
    size: 1679616,
    nodes: 60,
    cost: 4.2e11,
    prod: 5e6,
    paths: () => WORLD_CITIES.map((c) => globe(...c)).filter((p): p is Pt => p !== null).map(from),
  },
];

export const LAYER_INDEX: Record<string, number> = Object.fromEntries(LAYERS.map((l, i) => [l.id, i]));
