import { LAYERS } from '../data/layers';
import { COST_GROWTH } from '../data/tuning';
import { addGauge, measureEarnings, openOffer } from './draft';
import { onLayer, onLight, spawnGoldBulb, stepField } from './field';
import { LAYER_START, TOTAL_LIGHTS, layerProgress } from './network';
import { stepPower } from './power';
import { emit } from './signals';
import type { GameState } from './state';
import { awake, br, computeStats, owns, type Stats } from './stats';

/**
 * Earned light: spendable and counted for the run. It also fills the card gauge, except light that cards pay
 * for themselves (`fillsGauge = false`) so picks cannot feed themselves in a loop.
 */
export function gain(s: GameState, amount: number, fillsGauge = true) {
  s.light += amount;
  s.runLight += amount;
  if (fillsGauge) addGauge(s, amount);
}

/** Time stops while cards are offered or an upgrade roulette spins. */
export function isPaused(s: GameState) {
  return s.draft.offer !== null || s.draft.roulette !== null;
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
    s.lit += 1;
    onLight(s, s.lit - 1);
    if (layerProgress(s.lit).layer > layerProgress(s.lit - 1).layer) {
      emit({ type: 'layer', layer: layerProgress(s.lit).layer });
      onLayer(s);
    }
  }
  const n = s.lit - before;
  if (n > 0) {
    const now = layerProgress(s.lit);
    emit({ type: 'connect', n, layer: now.layer, progress: now.progress });
  }
  return n;
}

/** Piggy bank: how many times its contents pay when broken now (grows with age up to ×5, C raises the cap). */
export function piggyMult(s: GameState): number {
  const a = br(s, 'piggy', 'a');
  const cap = 5 + br(s, 'piggy', 'c') + (owns(s, 'goose') ? 3 : 0);
  return Math.min(cap, 1 + (s.fx.piggy.age / 30) * (1 + 0.25 * a));
}

/** Most the piggy bank holds (before its multiplier) before it bursts by itself, paying half. */
export function piggyCap(s: GameState, stats: Stats): number {
  return stats.P * 120 * (1 + 0.5 * br(s, 'piggy', 'b'));
}

/** Break the piggy bank. `full` = it burst by itself (half pay). */
export function breakPiggy(s: GameState, full = false): number {
  const pg = s.fx.piggy;
  if (!owns(s, 'piggy') || pg.stored <= 0) return 0;
  const value = pg.stored * piggyMult(s) * (full ? 0.5 : 1) * (owns(s, 'goose') ? 3 : 1);
  gain(s, value);
  emit({ type: 'piggy', value });
  pg.stored = 0;
  pg.age = awake(s, 'piggy') ? pg.age / 2 : 0;
  if (owns(s, 'goose')) for (let k = 0; k < 5; k++) spawnGoldBulb(s);
  return value;
}

/** Advance time: the grid, the field, idle production, connections and card offers. */
export function tick(s: GameState, dt: number) {
  if (isPaused(s)) return;
  s.fx.time += dt;
  let stats = computeStats(s);
  stepPower(s, dt, stats);
  stepField(s, dt, stats);
  stats = computeStats(s);
  if (owns(s, 'piggy')) {
    const pg = s.fx.piggy;
    pg.stored += stats.idle * dt;
    pg.age += dt;
    if (pg.stored >= piggyCap(s, stats)) breakPiggy(s, true);
  } else gain(s, stats.idle * dt);
  connect(s, stats);
  measureEarnings(s, dt);
  if (s.draft.pending > 0) openOffer(s);
}

/** Light earned while away: idle production (no buffs, no blackout) at the moment of leaving. */
export function offlineGain(s: GameState, now: number, stats: Stats = computeStats(s)) {
  const seconds = Math.min(Math.max(0, (now - s.lastSeen) / 1000), stats.offlineMaxSec);
  return { seconds, amount: stats.idle * stats.offlineRate * seconds };
}

/** Timed effects do not carry over an absence: clear buffs, the field and blackouts. */
export function settleFx(s: GameState) {
  s.fx.buffs = {};
  s.fx.out = 0;
  s.fx.heat = 0;
  s.fx.vent = 0;
  s.fx.beatStreak = 0;
  s.fx.snowing = 0;
  s.field.targets = [];
  s.field.dark = {};
}
