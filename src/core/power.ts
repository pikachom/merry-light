// The power grid (blue cards, docs/cards.md v2 §2): heat builds up; holding the fuse box cools it.
// A full meter blows the fuse: a blackout stops sparkles and idle production until it ends or is restored.

import { HEAT_FILL_SEC, VENT_SEC } from '../data/tuning';
import { gain } from './economy';
import { harvestAll, spawnOrder } from './field';
import { emit } from './signals';
import type { GameState } from './state';
import { awake, br, computeStats, owns, powerOn, pts, type Stats } from './stats';

/** Heat speed: overload runs hot, its B branch cools it. */
export function heatSpeed(s: GameState): number {
  return owns(s, 'overload') ? 1.5 * Math.max(0.3, 1 - 0.15 * br(s, 'overload', 'b')) : 1;
}

export function stepPower(s: GameState, dt: number, st: Stats) {
  const fx = s.fx;
  if (!st.power) {
    fx.heat = 0;
    fx.out = 0;
    return;
  }
  if (fx.out > 0) {
    fx.out -= dt;
    if (fx.out <= 0) endBlackout(s, false);
    return;
  }
  fx.heat += (dt / HEAT_FILL_SEC) * heatSpeed(s);
  if (fx.heat >= 1) blackout(s, st);
}

/** Holding the fuse box: after VENT_SEC the heat drops to zero. Returns true when it vented. */
export function vent(s: GameState, dt: number): boolean {
  const fx = s.fx;
  if (!powerOn(s) || fx.out > 0) return false;
  fx.vent += dt;
  if (fx.vent < VENT_SEC) return false;
  fx.vent = 0;
  fx.heat = 0;
  const c = br(s, 'overload', 'c');
  if (c > 0) {
    const st = computeStats(s);
    gain(s, st.P * 5 * c * st.allMult);
  }
  emit({ type: 'vent' });
  return true;
}

export function releaseVent(s: GameState) {
  s.fx.vent = 0;
}

export function blackout(s: GameState, st: Stats) {
  const fx = s.fx;
  fx.out = st.blackoutSec;
  fx.heat = 0;
  fx.vent = 0;
  fx.order = 1;
  const r = pts(s, 'restore');
  if (r) spawnOrder(s, Math.max(2, 4 - r.a));
  emit({ type: 'blackout' });
}

/** The lights come back: on their own (`fixed` false) or restored in order (restore card). */
export function endBlackout(s: GameState, fixed: boolean) {
  const fx = s.fx;
  fx.out = 0;
  s.field.targets = s.field.targets.filter((t) => t.kind !== 'order');
  const r = pts(s, 'restore');
  if (fixed && r) {
    fx.buffs.burst = 10 + 5 * r.c;
    emit({ type: 'buff', id: 'burst' });
    if (awake(s, 'restore')) harvestAll(s);
  }
  const g = pts(s, 'gamble');
  if (g) {
    fx.buffs.festival = (15 + 3 * g.b) * (owns(s, 'festival') ? 2 : 1);
    emit({ type: 'buff', id: 'festival' });
  }
  emit({ type: 'restore', fixed });
}
