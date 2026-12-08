// Random events and timed buffs.
// Every EVENT_INTERVAL seconds on average (faster with event.freq) one event comes up, picked by weight:
//   snow    — production boost while it snows (first snow, prism)
//   choir   — production x2 for a while
//   sleigh  — flies across the screen for a few seconds; catching it pays seconds of production
//   lumi    — only with Lumi's blessing; catching her opens a card pick right away
// Catchable events live in fx.buffs as `sleigh` / `lumi` (seconds left on screen).

import { CHOIR_SEC, EVENT_INTERVAL, LUMI_SEC, SLEIGH_SEC, SNOW_SEC } from '../data/tuning';
import { gain } from './economy';
import { openOffer } from './draft';
import { rand } from './rng';
import { emit } from './signals';
import type { GameState } from './state';
import type { Stats } from './stats';

export type EventKind = 'snow' | 'sleigh' | 'choir' | 'lumi';

function roll(s: GameState): number {
  const [v, next] = rand(s.rng);
  s.rng = next;
  return v;
}

/** Count down buffs and maybe start an event. */
export function stepEvents(s: GameState, dt: number, stats: Stats) {
  const b = s.fx.buffs;
  for (const id of Object.keys(b)) {
    b[id] -= dt;
    if (b[id] <= 0) delete b[id];
  }
  s.fx.eventIn -= dt;
  if (s.fx.eventIn > 0) return;
  // Next one between 0.5x and 1.5x the average gap.
  s.fx.eventIn = (EVENT_INTERVAL / stats.events.freq) * (0.5 + roll(s));
  const w = stats.events.weights;
  const kinds = (Object.keys(w) as EventKind[]).filter((k) => w[k] > 0 && !(b[k] > 0));
  const total = kinds.reduce((t, k) => t + w[k], 0);
  if (total <= 0) return;
  let r = roll(s) * total;
  for (const k of kinds) {
    r -= w[k];
    if (r < 0) {
      startEvent(s, k, stats);
      return;
    }
  }
}

export function startEvent(s: GameState, kind: EventKind, stats: Stats) {
  const b = s.fx.buffs;
  if (kind === 'snow') b.snow = SNOW_SEC;
  else if (kind === 'choir') b.choir = CHOIR_SEC * stats.events.choirDuration;
  else if (kind === 'sleigh') b.sleigh = SLEIGH_SEC;
  else b.lumi = LUMI_SEC;
  emit({ type: 'event', kind });
}

/** The player caught a sleigh or Lumi. Returns the light paid (Lumi pays a card pick instead). */
export function catchEvent(s: GameState, kind: 'sleigh' | 'lumi', stats: Stats): number {
  if (!(s.fx.buffs[kind] > 0)) return 0;
  delete s.fx.buffs[kind];
  if (kind === 'sleigh') {
    const value = stats.steadyProd * stats.events.sleighReward * stats.events.good;
    gain(s, value, false);
    emit({ type: 'caught', kind, value });
    return value;
  }
  s.draft.pending += 1;
  openOffer(s);
  emit({ type: 'caught', kind, value: 0 });
  return 0;
}

export function isSnowing(s: GameState, stats: Stats) {
  return stats.events.snowAlways || (s.fx.buffs.snow ?? 0) > 0;
}
