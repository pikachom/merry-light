// The light network: every light that will ever be connected in a run, in connection order.
// Built once per seed from the layer paths, so the game state only needs a count (`lit`).
// Each layer's lights are sampled along its paths outside the previous layer, nearest-to-center first,
// and wired to the nearest light already placed.

import { LAYERS } from '../data/layers';
import type { Pt } from '../data/geo';
import { rng } from './rng';

export interface LightNode {
  x: number;
  y: number;
  /** Where its wire comes from (the nearest earlier light). */
  px: number;
  py: number;
  layer: number;
}

/** Index of the first light of each layer, plus the total at the end. */
export const LAYER_START: number[] = LAYERS.reduce<number[]>((acc, l) => [...acc, acc[acc.length - 1] + l.nodes], [0]);
export const TOTAL_LIGHTS = LAYER_START[LAYERS.length];

function sample(paths: Pt[][], gap: number): Pt[] {
  const out: Pt[] = [];
  for (const path of paths) {
    let carry = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      for (let d = carry; d < len; d += gap) out.push({ x: a.x + ((b.x - a.x) * d) / len, y: a.y + ((b.y - a.y) * d) / len });
      carry = (((carry - len) % gap) + gap) % gap;
    }
    out.push(path[path.length - 1]);
  }
  return out;
}

function pathLength(paths: Pt[][]) {
  let len = 0;
  for (const p of paths) for (let i = 1; i < p.length; i++) len += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
  return len;
}

const cache = new Map<number, LightNode[]>();

export function buildNetwork(seed: number): LightNode[] {
  const hit = cache.get(seed);
  if (hit) return hit;
  const rand = rng(seed);
  const nodes: LightNode[] = [];
  LAYERS.forEach((layer, k) => {
    const paths = layer.paths();
    const half = k > 0 ? LAYERS[k - 1].size / 2 : -1;
    const outside = (p: Pt) => Math.abs(p.x) > half * 1.02 || Math.abs(p.y) > half * 1.02;
    let gap = pathLength(paths) / (layer.nodes * 2);
    let pts: Pt[] = [];
    for (let tries = 0; tries < 8; tries++) {
      pts = sample(paths, gap).filter(outside);
      // Drop near-duplicates where paths cross.
      const seen = new Set<string>();
      const cell = gap * 0.4;
      pts = pts.filter((p) => {
        const key = `${Math.round(p.x / cell)},${Math.round(p.y / cell)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (pts.length >= layer.nodes) break;
      gap /= 2;
    }
    // Grow outward from the center, with a little seeded jitter so runs differ (the first bulb stays first).
    const keyed = pts.map((p) => ({ p, key: Math.hypot(p.x, p.y) + (k > 0 ? rand() * layer.size * 0.08 : 0) }));
    keyed.sort((a, b) => a.key - b.key);
    for (const { p } of keyed.slice(0, layer.nodes)) {
      let best: LightNode | null = null;
      let bd = Infinity;
      for (const n of nodes) {
        const d = (n.x - p.x) ** 2 + (n.y - p.y) ** 2;
        if (d < bd) {
          bd = d;
          best = n;
        }
      }
      nodes.push({ x: p.x, y: p.y, px: best ? best.x : p.x, py: best ? best.y : p.y, layer: k });
    }
  });
  cache.set(seed, nodes);
  return nodes;
}

/** Which layer a light count has reached, and how full that layer is (0..1). */
export function layerProgress(lit: number): { layer: number; progress: number } {
  for (let k = 0; k < LAYERS.length; k++) {
    if (lit < LAYER_START[k + 1]) return { layer: k, progress: (lit - LAYER_START[k]) / LAYERS[k].nodes };
  }
  return { layer: LAYERS.length - 1, progress: 1 };
}

/** Lights lit in each layer. */
export function litPerLayer(lit: number): number[] {
  return LAYERS.map((l, k) => Math.max(0, Math.min(l.nodes, lit - LAYER_START[k])));
}
