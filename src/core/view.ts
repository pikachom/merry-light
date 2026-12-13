// The automatic view: always centered on the first bulb, its span (world units across the screen's shorter side)
// widening as lights connect. Lives in the core so targets can be placed on screen in tests and bots too.

import { LAYERS } from '../data/layers';
import { layerProgress, type LightNode } from './network';

/** Closest auto view: one bulb fills the screen. */
export const MIN_SPAN = 0.35;
/** Room left around a finished layer (span = its farthest light × this). */
export const FRAME_MARGIN = 2.5;
/** Every lit light stays on screen (span ≥ farthest lit light × this). */
export const KEEP_IN_VIEW = 2.1;
const layerFrames = new WeakMap<LightNode[], number[]>();

/** Span that shows a whole layer's lights, per layer (never shrinking). */
function framesFor(net: LightNode[]): number[] {
  let f = layerFrames.get(net);
  if (!f) {
    f = [];
    let prev = MIN_SPAN;
    for (let k = 0; k < LAYERS.length; k++) {
      let ext = 0;
      for (const n of net) if (n.layer === k) ext = Math.max(ext, Math.abs(n.x), Math.abs(n.y));
      prev = Math.max(prev, ext * FRAME_MARGIN);
      f.push(prev);
    }
    layerFrames.set(net, f);
  }
  return f;
}

/**
 * The automatic view for a light count. Inside a layer it widens evenly (in log scale) from the previous
 * layer's frame to this layer's, so it never jumps at a layer boundary; it also always keeps every lit light on screen.
 */
let memo: { net: LightNode[]; lit: number; span: number } | null = null;

export function autoSpan(lit: number, net: LightNode[]): number {
  if (memo && memo.net === net && memo.lit === lit) return memo.span;
  const frames = framesFor(net);
  const { layer, progress } = layerProgress(lit);
  const from = layer > 0 ? frames[layer - 1] : MIN_SPAN;
  const to = frames[layer];
  let ext = 0;
  for (let i = 0; i < Math.min(lit, net.length); i++) ext = Math.max(ext, Math.abs(net[i].x), Math.abs(net[i].y));
  const span = Math.max(from * Math.pow(to / from, progress), ext * KEEP_IN_VIEW);
  memo = { net, lit, span };
  return span;
}
