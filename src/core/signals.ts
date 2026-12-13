// Things that just happened in the game (a sparkle caught, a blackout…), for sound and effects.
// The core only records them while a listener has switched them on, so headless runs (tests, bots) keep nothing.
// Positions are screen units: 0,0 is the screen center and 1 is the screen's shorter side (see core/field.ts).

import type { TargetKind } from './state';

export interface XY {
  x: number;
  y: number;
}

export type Signal =
  | { type: 'connect'; n: number; layer: number; progress: number }
  | { type: 'layer'; layer: number }
  | { type: 'harvest'; kind: TargetKind; value: number; at: XY; crit: boolean }
  | { type: 'hit'; at: XY }
  | { type: 'chain'; n: number; at: XY }
  | { type: 'zap'; from: XY; to: XY[] }
  | { type: 'fix'; value: number; at: XY }
  | { type: 'miss'; at: XY }
  | { type: 'ring' }
  | { type: 'free'; at: XY }
  | { type: 'offer'; evolution: boolean }
  | { type: 'pick'; id: string; evolution: boolean }
  | { type: 'roulette'; id: string }
  | { type: 'awaken'; id: string }
  | { type: 'chest'; from: string }
  | { type: 'blackout' }
  | { type: 'restore'; fixed: boolean }
  | { type: 'vent' }
  | { type: 'event'; kind: string }
  | { type: 'buff'; id: string }
  | { type: 'snowman' }
  | { type: 'piggy'; value: number };

const MAX_QUEUE = 300;
let queue: Signal[] = [];
let enabled = false;

export function listenSignals(on = true) {
  enabled = on;
  queue = [];
}

export function emit(sig: Signal) {
  if (!enabled) return;
  if (queue.length >= MAX_QUEUE) queue.shift();
  queue.push(sig);
}

/** Take everything that happened since the last call. */
export function drainSignals(): Signal[] {
  const out = queue;
  queue = [];
  return out;
}
