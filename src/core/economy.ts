import { LAYERS } from '../data/layers';
import { COST_GROWTH } from '../data/tuning';
import { addGauge, openOffer } from './draft';
import { LAYER_START, TOTAL_LIGHTS, layerProgress } from './network';
import { rand } from './rng';
import type { GameState } from './state';
import { computeStats, type Stats } from './stats';

/**
 * Earned light: spendable and counted for the run. Production and taps also fill the card gauge;
 * card bonuses pass `fillsGauge = false` so picks cannot feed themselves in a loop.
 */
export function gain(s: GameState, amount: number, fillsGauge = true) {
  s.light += amount;
  s.runLight += amount;
  if (fillsGauge) addGauge(s, amount);
}

/** Time stops while cards are offered. */
export function isPaused(s: GameState) {
  return s.draft.offer !== null;
}

/** Price of the next light, or Infinity once the whole Earth is lit. */
export function nextCost(s: GameState, stats = computeStats(s)): number {
  if (s.lit >= TOTAL_LIGHTS) return Infinity;
  const { layer } = layerProgress(s.lit);
  return LAYERS[layer].cost * Math.pow(COST_GROWTH, s.lit - LAYER_START[layer]) * stats.costMult;
}

/** Connect lights while the next one is affordable. Returns how many were added. */
export function connect(s: GameState, stats = computeStats(s)): number {
  const before = s.lit;
  for (let guard = 0; guard < 2000 && s.lit < TOTAL_LIGHTS; guard++) {
    const cost = nextCost(s, stats);
    if (cost > s.light) break;
    s.light -= cost;
    const layer = layerProgress(s.lit).layer;
    s.lit += 1;
    if (stats.branchChance > 0 && s.lit < TOTAL_LIGHTS) {
      const [r, next] = rand(s.rng);
      s.rng = next;
      if (r < stats.branchChance) s.lit += 1;
    }
    if (stats.connectBonusSec > 0) gain(s, LAYERS[layer].prod * stats.prodMult * stats.connectBonusSec, false);
    stats = computeStats(s);
  }
  return s.lit - before;
}

/** Advance time: produce, connect, and open a card offer if one is earned. */
export function tick(s: GameState, dt: number, stats = computeStats(s)) {
  if (isPaused(s)) return;
  gain(s, stats.prodPerSec * dt);
  connect(s, stats);
  if (s.draft.pending > 0) openOffer(s);
}

/** Returns the light gained by one tap (0 while paused). */
export function tap(s: GameState, stats = computeStats(s)): number {
  if (isPaused(s)) return 0;
  gain(s, stats.tapValue);
  connect(s);
  if (s.draft.pending > 0) openOffer(s);
  return stats.tapValue;
}

/** Light earned while away, using the stats at the moment of leaving. */
export function offlineGain(s: GameState, now: number, stats: Stats = computeStats(s)) {
  const seconds = Math.min(Math.max(0, (now - s.lastSeen) / 1000), stats.offlineMaxSec);
  return { seconds, amount: stats.prodPerSec * stats.offlineRate * seconds };
}
