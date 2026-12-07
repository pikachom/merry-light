// Camera framing. The view is always centered on the first bulb; only the zoom changes.
// `span` = world units across the shorter side of the screen.

import { layerProgress, type LightNode } from '../core/network';
import { LAYERS } from '../data/layers';

/** Closest auto view: one bulb fills the screen. */
export const MIN_SPAN = 0.35;
/** Room left around a finished layer (span = its farthest light × this). */
export const FRAME_MARGIN = 2.5;
/** Every lit light stays on screen (span ≥ farthest lit light × this). */
const KEEP_IN_VIEW = 2.1;
/** Limits for pinch/wheel looking around. */
export const USER_MIN_SPAN = 0.12;
export const USER_MAX_SPAN = LAYERS[LAYERS.length - 1].size * 1.5;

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
export function autoSpan(lit: number, net: LightNode[]): number {
  const frames = framesFor(net);
  const { layer, progress } = layerProgress(lit);
  const from = layer > 0 ? frames[layer - 1] : MIN_SPAN;
  const to = frames[layer];
  let ext = 0;
  for (let i = 0; i < Math.min(lit, net.length); i++) ext = Math.max(ext, Math.abs(net[i].x), Math.abs(net[i].y));
  return Math.max(from * Math.pow(to / from, progress), ext * KEEP_IN_VIEW);
}

export class Camera {
  /** Shown span, in log space so zooming feels even at every scale. */
  logSpan = Math.log(MIN_SPAN);
  /** Pinch/wheel offset (log). Drifts back to 0 once the player lets go. */
  userLog = 0;
  private idleFor = 0;

  /** Jump straight to the target (on load). */
  snap(target: number) {
    this.logSpan = Math.log(target);
    this.userLog = 0;
  }

  /** Ease toward the target, at most e× per second so every layer is seen on the way out. */
  update(target: number, dt: number) {
    const d = Math.log(target) - this.logSpan;
    const step = d * (1 - Math.exp(-dt * 3));
    const max = 1.0 * dt;
    this.logSpan += Math.max(-max, Math.min(max, step));
    this.idleFor += dt;
    if (this.idleFor > 1.2) this.userLog *= Math.exp(-dt * 2.2);
    if (Math.abs(this.userLog) < 1e-4) this.userLog = 0;
  }

  /** Add a zoom offset from the player (positive = zoom out). */
  look(deltaLog: number) {
    this.setUser(this.userLog + deltaLog);
  }

  setUser(userLog: number) {
    const lo = Math.log(USER_MIN_SPAN) - this.logSpan;
    const hi = Math.log(USER_MAX_SPAN) - this.logSpan;
    this.userLog = Math.max(lo, Math.min(hi, userLog));
    this.idleFor = 0;
  }

  /** Keep the player's offset while a finger is down. */
  hold() {
    this.idleFor = 0;
  }

  get span() {
    return Math.exp(this.logSpan + this.userLog);
  }
}
