// The one place where production, set bonuses and timed buffs are combined into the numbers the field uses.
// P is the base production: every lit light makes its layer's `prod` per second (dark bulbs make nothing).
// Light comes mostly from tapping things on the field (a plain sparkle is worth P ÷ spawn rate, so catching
// every sparkle earns about P per second); automatic production is only IDLE_SHARE of P.

import { ALL_CARDS, BRANCHES, CARD_BY_ID, COLORS, type Branch, type CardColor } from '../data/cards';
import { LAYERS } from '../data/layers';
import { setBonus, type SetBonus } from '../data/sets';
import {
  AWAKEN_AT,
  BLACKOUT_SEC,
  IDLE_SHARE,
  OFFLINE_MAX_HOURS,
  OFFLINE_RATE,
  SPARKLE_LIFE,
  SPARKLE_RATE,
  SPARKLE_YIELD,
} from '../data/tuning';
import { buildNetwork, layerProgress, litPerLayer } from './network';
import type { CardPoints, GameState } from './state';

/** Branch points of an owned card, or null. */
export function pts(s: GameState, id: string): CardPoints | null {
  return s.cards[id] ?? null;
}

/** Points on one branch (0 when the card is not owned). */
export function br(s: GameState, id: string, b: Branch): number {
  return s.cards[id]?.[b] ?? 0;
}

export function owns(s: GameState, id: string): boolean {
  return !!s.cards[id];
}

/** Some branch has reached AWAKEN_AT. */
export function awake(s: GameState, id: string): boolean {
  const p = s.cards[id];
  return !!p && BRANCHES.some((b) => p[b] >= AWAKEN_AT);
}

/** Owned cards per color (evolutions count for their color). */
export function colorCounts(s: GameState): Record<CardColor, number> {
  const out = Object.fromEntries(COLORS.map((c) => [c, 0])) as Record<CardColor, number>;
  for (const id of Object.keys(s.cards)) {
    const def = CARD_BY_ID[id];
    if (def) out[def.color] += 1;
  }
  return out;
}

/** The power grid runs once any blue card is owned. */
export function powerOn(s: GameState): boolean {
  return ALL_CARDS.some((c) => c.color === 'blue' && s.cards[c.id]);
}

export interface Stats {
  /** Base production per second (dark bulbs excluded). */
  P: number;
  set: SetBonus;
  /** On every light earned from the field (gold set, rainbow, star, burst, festival). */
  allMult: number;
  /** On sparkle-type targets only (red 4 set, overload, ornament). */
  sparkleMult: number;
  /** Lumi's blessing on everything tapped while she is on screen. */
  tapMult: number;
  /** One plain sparkle, every multiplier included. */
  sparkleValue: number;
  /** Automatic production per second (0 during a blackout). */
  idle: number;
  /** Sparkles spawned per second, and how long each stays. */
  rate: number;
  life: number;
  costMult: number;
  power: boolean;
  blackoutSec: number;
  offlineRate: number;
  offlineMaxSec: number;
}

/** Base production: lights × their layer's prod, less the dark ones, plus crossroads' branch lights. */
export function baseProd(s: GameState): number {
  const per = litPerLayer(s.lit);
  let p = 0;
  for (let k = 0; k < per.length; k++) p += per[k] * LAYERS[k].prod;
  const dark = Object.keys(s.field.dark);
  if (dark.length) {
    const net = buildNetwork(s.seed);
    for (const i of dark) p -= LAYERS[net[+i]?.layer ?? 0].prod;
  }
  const layer = layerProgress(s.lit).layer;
  const extra = br(s, 'crossroads', 'c');
  if (extra > 0) p += s.fx.branches * LAYERS[layer].prod * extra;
  return Math.max(0, p);
}

export function computeStats(s: GameState): Stats {
  const fx = s.fx;
  const set = setBonus(colorCounts(s));
  const P = baseProd(s);
  const layer = layerProgress(s.lit).layer;
  const power = powerOn(s);
  const out = fx.out > 0;

  // Bonuses add up inside each group (timed buffs; sparkle bonuses), and the groups multiply.
  let buffs = 1;
  if (fx.buffs.star > 0) buffs += 0.5 + 0.25 * br(s, 'star', 'b');
  if (fx.buffs.burst > 0) buffs += 0.5 + 0.25 * br(s, 'restore', 'b');
  if (fx.buffs.festival > 0) buffs += 0.3 + 0.1 * br(s, 'gamble', 'a') + (owns(s, 'festival') ? 2 : 0);
  const allMult = set.allMult * buffs;

  let sparkleMult = set.sparkleMult + 0.05 * br(s, 'ornament', 'c');
  if (owns(s, 'overload')) {
    sparkleMult += 0.5 + 0.1 * br(s, 'overload', 'a');
    if (awake(s, 'overload') && fx.heat >= 0.8) sparkleMult += 0.3;
  }
  if (fx.buffs.frenzy > 0) sparkleMult += 0.2 * br(s, 'fractal', 'c');
  if (out && owns(s, 'festival')) sparkleMult += 3;

  const lumiHere = s.field.targets.some((t) => t.kind === 'lumi');
  const tapMult = lumiHere && owns(s, 'lumi') ? 1.5 + 0.25 * br(s, 'lumi', 'b') : 1;

  let rate = SPARKLE_RATE[layer];
  if (fx.buffs.festival > 0) rate *= 2;
  if (out && owns(s, 'festival')) rate *= 4;
  if (fx.buffs.frenzy > 0) rate *= 3;
  // A plain sparkle is worth the base rate's share of P, so festivals and frenzies are pure extra.
  const sparkleValue = ((SPARKLE_YIELD * P) / SPARKLE_RATE[layer]) * allMult * sparkleMult * tapMult;

  const life = SPARKLE_LIFE + set.sparkleLife + (fx.buffs.festival > 0 ? br(s, 'gamble', 'c') : 0);

  return {
    P,
    set,
    allMult,
    sparkleMult,
    tapMult,
    sparkleValue,
    idle: out ? 0 : IDLE_SHARE * P * set.allMult,
    rate,
    life,
    costMult: set.costMult,
    power,
    blackoutSec: BLACKOUT_SEC * set.blackoutMult,
    offlineRate: OFFLINE_RATE,
    offlineMaxSec: OFFLINE_MAX_HOURS * 3600,
  };
}
