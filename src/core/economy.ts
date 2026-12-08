import { LAYERS } from '../data/layers';
import { COMBO_GAP, COMBO_MAX, COST_GROWTH, RHYTHM_CRIT_ADD, RHYTHM_CRIT_MULT, RUDOLPH_SEC } from '../data/tuning';
import { addGauge, gaugeGoal, openOffer } from './draft';
import { stepEvents } from './events';
import { LAYER_START, TOTAL_LIGHTS, layerProgress } from './network';
import { restore, stepPower } from './power';
import { rand } from './rng';
import { emit } from './signals';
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

function roll(s: GameState): number {
  const [v, next] = rand(s.rng);
  s.rng = next;
  return v;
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

/**
 * Connect lights while the next one is affordable. A connection may branch into a free light;
 * with the fractal card a branch may branch again. Returns how many were added.
 */
export function connect(s: GameState, stats = computeStats(s)): number {
  const before = s.lit;
  for (let guard = 0; guard < 2000 && s.lit < TOTAL_LIGHTS; guard++) {
    const cost = nextCost(s, stats);
    if (cost > s.light) break;
    s.light -= cost;
    const layer = layerProgress(s.lit).layer;
    s.lit += 1;
    let free = 0;
    while (stats.branchChance > 0 && s.lit < TOTAL_LIGHTS && free < 8 && roll(s) < stats.branchChance) {
      s.lit += 1;
      free += 1;
      if (!stats.branchCascade) break;
    }
    if (stats.connectBonusSec > 0) gain(s, LAYERS[layer].prod * stats.prodMult * stats.connectBonusSec * (1 + free), false);
    stats = computeStats(s);
  }
  const n = s.lit - before;
  if (n > 0) {
    const now = layerProgress(s.lit);
    emit({ type: 'connect', n, layer: now.layer, progress: now.progress });
    if (now.layer > layerProgress(before).layer) emit({ type: 'layer', layer: now.layer });
  }
  return n;
}

/** Advance time: produce, run the power grid and events, connect, and open a card offer if one is earned. */
export function tick(s: GameState, dt: number, stats = computeStats(s)) {
  if (isPaused(s)) return;
  s.fx.time += dt;
  stepPower(s, dt, stats);
  stepEvents(s, dt, stats);
  stats = computeStats(s);
  gain(s, stats.prodPerSec * dt);
  if (stats.interestRate > 0) gain(s, Math.min(s.light * stats.interestRate, stats.prodPerSec * stats.interestCap) * dt);
  connect(s, stats);
  if (s.draft.pending > 0) openOffer(s);
}

export interface TapResult {
  value: number;
  crit: boolean;
  /** The tap brought the lights back (fuse master). */
  repaired: boolean;
}

/**
 * One tap. `onBeat` tells whether it landed on the music's beat (carol rhythm); the caller judges that
 * against the beat clock. Returns the light gained (0 while paused).
 */
export function tap(s: GameState, onBeat = false, stats = computeStats(s)): TapResult {
  if (isPaused(s)) return { value: 0, crit: false, repaired: false };
  const fx = s.fx;
  // Fuse master: a tap during a blackout fixes the fuse, and that tap is always critical.
  const repaired = stats.power.active && stats.power.fuseTap && fx.power.out > 0;
  if (repaired) {
    restore(s, stats);
    if (stats.power.fuseBonusSec > 0) gain(s, stats.steadyProd * stats.power.fuseBonusSec, false);
    stats = computeStats(s);
  }

  fx.combo = fx.time - fx.lastTap <= COMBO_GAP ? fx.combo + 1 : 0;
  fx.lastTap = fx.time;
  const comboBonus = Math.min(COMBO_MAX, fx.combo * stats.comboStep);

  let chance = stats.critChance + fx.critChain;
  if (stats.rhythm.on && onBeat) chance = (chance + RHYTHM_CRIT_ADD) * RHYTHM_CRIT_MULT;
  const crit = repaired || (chance > 0 && roll(s) < chance);
  fx.critChain = crit && stats.critChainStep > 0 ? Math.min(1, fx.critChain + stats.critChainStep) : 0;

  const value = stats.tapValue * (1 + comboBonus) * (crit ? stats.critMult : 1);
  gain(s, value);
  if (stats.gaugePerTap > 0) addGauge(s, gaugeGoal(s, stats) * stats.gaugePerTap);
  if (stats.rudolphChance > 0 && !(fx.buffs.rudolph > 0) && roll(s) < stats.rudolphChance) {
    fx.buffs.rudolph = RUDOLPH_SEC;
    emit({ type: 'rudolph' });
  }
  if (crit) emit({ type: 'crit', value });
  connect(s);
  if (s.draft.pending > 0) openOffer(s);
  return { value, crit, repaired };
}

/** Light earned while away: steady production (no timed buffs, no blackout) at the moment of leaving. */
export function offlineGain(s: GameState, now: number, stats: Stats = computeStats(s)) {
  const seconds = Math.min(Math.max(0, (now - s.lastSeen) / 1000), stats.offlineMaxSec);
  return { seconds, amount: stats.steadyProd * stats.offlineRate * seconds };
}

/** Timed effects do not carry over an absence: clear buffs, events on screen and blackouts. */
export function settleFx(s: GameState) {
  s.fx.buffs = {};
  s.fx.power.out = 0;
  s.fx.power.heat = 0;
  s.fx.power.stored = 0;
  s.fx.combo = 0;
  s.fx.critChain = 0;
}
