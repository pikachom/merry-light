// The power grid, in play only once a blue card is owned.
// Demand above capacity heats the grid; a full heat meter blows the fuse: a blackout that stops (part of)
// production. When the lights come back the battery pays back what it saved and the gamble burst starts.
// Blackout festival: a planned blackout every FESTIVAL_EVERY seconds.

import { COOL_SEC, FESTIVAL_EVERY, GAMBLE_SEC, HEAT_SEC } from '../data/tuning';
import { gain } from './economy';
import { emit } from './signals';
import type { GameState } from './state';
import type { Stats } from './stats';

export function stepPower(s: GameState, dt: number, stats: Stats) {
  const p = s.fx.power;
  const pw = stats.power;
  if (!pw.active) {
    p.heat = 0;
    p.out = 0;
    p.stored = 0;
    return;
  }
  if (p.out > 0) {
    // What the blackout costs, partly saved by the battery.
    const lost = stats.steadyProd * (1 - pw.keep) * dt;
    p.stored += lost * pw.battery;
    p.out -= dt;
    if (p.out <= 0) restore(s, stats);
    return;
  }
  const load = pw.capacity > 0 ? pw.demand / pw.capacity : 0;
  p.heat = load > 1 ? p.heat + ((load - 1) * dt) / HEAT_SEC : Math.max(0, p.heat - dt / COOL_SEC);
  if (pw.festival) {
    p.cycle += dt;
    if (p.cycle >= FESTIVAL_EVERY) {
      p.cycle = 0;
      blackout(s, stats);
      return;
    }
  }
  if (p.heat >= 1) blackout(s, stats);
}

export function blackout(s: GameState, stats: Stats) {
  const p = s.fx.power;
  p.heat = 0;
  p.out = stats.power.duration;
  p.stored = 0;
  emit({ type: 'blackout' });
}

/** Lights back on: pay the battery, start the gamble burst. */
export function restore(s: GameState, stats: Stats) {
  const p = s.fx.power;
  p.out = 0;
  const paid = p.stored;
  p.stored = 0;
  if (paid > 0) gain(s, paid);
  if (stats.power.gambleMult > 1) s.fx.buffs.gamble = GAMBLE_SEC;
  emit({ type: 'restore', paid });
}

/** 0..1 load for the HUD (1 = at capacity). */
export function powerLoad(stats: Stats) {
  return stats.power.capacity > 0 ? stats.power.demand / stats.power.capacity : 0;
}
