// Things that just happened in the game (a light connected, a blackout…), for sound and effects.
// The core only records them while a listener has switched them on, so headless runs (tests, bots) keep nothing.

export type Signal =
  | { type: 'connect'; n: number; layer: number; progress: number }
  | { type: 'layer'; layer: number }
  | { type: 'crit'; value: number }
  | { type: 'offer'; evolution: boolean }
  | { type: 'pick'; id: string; evolution: boolean }
  | { type: 'blackout' }
  | { type: 'restore'; paid: number }
  | { type: 'event'; kind: string }
  | { type: 'caught'; kind: string; value: number }
  | { type: 'rudolph' };

const MAX_QUEUE = 200;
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
