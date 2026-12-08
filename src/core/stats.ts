// The one place where every bonus is combined.
// Cards, color sets and evolutions (and later the star tree) contribute plain Effects; a stat is evaluated as
// (base + sum of adds) * product of muls. Timed buffs and the power grid are applied on top here as well.
//
// Stat keys (bases for some live in data/tuning.ts BASE_STATS):
//   prod.all          production multiplier (base 1); prod.idle multiplies only idle production (not taps)
//   chain.rate        + production per lit light;  layer.add  + production per layer passed
//   layer.mul         production × (1 + layer.mul) per layer passed;  giant.mult  every 10th light × this
//   tap.mult, tap.base, tap.prodShare, tap.critChance, tap.critMult, tap.comboStep, tap.critChain, tesla
//   rhythm.on, rhythm.window, rudolph.chance, rudolph.mult, gauge.perTap, gauge.target
//   cost.all, branch.chance, branch.cascade, connect.bonusSec
//   draft.bonusSec, draft.choices, draft.extraChance, interest.rate, interest.cap
//   event.freq, event.good, snow.freq, snow.prod, snow.always, prism.rate, sleigh.freq, sleigh.reward,
//   choir.freq, choir.duration, lumi.freq
//   power.demand, power.capacity, blackout.duration, blackout.keep, battery.share, gamble.mult, festival,
//   fuse.tap, fuse.bonusSec
//   mods.boost        enlarges every add to prod.all and tap.mult (glitter)

import { CARD_BY_ID, COLORS, type CardColor, type CardCtx, type Tag } from '../data/cards';
import { LAYERS } from '../data/layers';
import { setEffects } from '../data/sets';
import { BASE_STATS, CHOIR_MULT, POWER_HEADROOM } from '../data/tuning';
import { layerProgress, litPerLayer } from './network';
import type { GameState } from './state';

export interface Effect {
  stat: string;
  op: 'add' | 'mul';
  value: number;
}

export type EffectSource = (s: GameState) => Effect[];

/** Stats whose adds are enlarged by mods.boost. */
const BOOSTED = new Set(['prod.all', 'tap.mult']);

export class Mods {
  private adds = new Map<string, number>();
  private muls = new Map<string, number>();
  private boost = 0;

  constructor(effects: Effect[]) {
    for (const e of effects) {
      if (e.op === 'add') this.adds.set(e.stat, (this.adds.get(e.stat) ?? 0) + e.value);
      else this.muls.set(e.stat, (this.muls.get(e.stat) ?? 1) * e.value);
    }
    this.boost = this.adds.get('mods.boost') ?? 0;
  }

  /** (base + adds + extra) * muls. */
  get(stat: string, base = 0, extra = 0): number {
    let adds = (this.adds.get(stat) ?? 0) + extra;
    if (BOOSTED.has(stat)) adds *= 1 + this.boost;
    return (base + adds) * (this.muls.get(stat) ?? 1);
  }

  base(stat: keyof typeof BASE_STATS, extra = 0): number {
    return this.get(stat, BASE_STATS[stat], extra);
  }

  has(stat: string): boolean {
    return (this.adds.get(stat) ?? 0) > 0;
  }
}

/** Owned cards per color and per tag. */
export function cardCtx(s: GameState): CardCtx {
  const colors = Object.fromEntries(COLORS.map((c) => [c, 0])) as Record<CardColor, number>;
  const tags = {} as Record<Tag, number>;
  for (const tag of ['connect', 'tap', 'snow', 'power', 'blackout', 'carol', 'gift', 'star', 'time'] as Tag[]) tags[tag] = 0;
  for (const [id, lv] of Object.entries(s.cards)) {
    const def = CARD_BY_ID[id];
    if (!def || lv <= 0) continue;
    colors[def.color] += 1;
    for (const tag of def.tags) tags[tag] += 1;
  }
  return { colors, tags };
}

const cardEffects: EffectSource = (s) => {
  const ctx = cardCtx(s);
  return [
    ...Object.entries(s.cards).flatMap(([id, lv]) => (lv > 0 ? (CARD_BY_ID[id]?.effects?.(lv, ctx) ?? []) : [])),
    ...setEffects(ctx.colors),
  ];
};

const sources: EffectSource[] = [cardEffects];

/** Add an effect source; returns a function that removes it again. */
export function registerEffectSource(src: EffectSource): () => void {
  sources.push(src);
  return () => {
    const i = sources.indexOf(src);
    if (i >= 0) sources.splice(i, 1);
  };
}

export interface PowerStats {
  /** True once a blue card is owned. */
  active: boolean;
  demand: number;
  capacity: number;
  duration: number;
  /** Share of production that keeps running during a blackout. */
  keep: number;
  battery: number;
  gambleMult: number;
  festival: boolean;
  fuseTap: boolean;
  fuseBonusSec: number;
}

export interface EventStats {
  freq: number;
  good: number;
  weights: { snow: number; sleigh: number; choir: number; lumi: number };
  snowAlways: boolean;
  sleighReward: number;
  choirDuration: number;
}

export interface Stats {
  mods: Mods;
  prodMult: number;
  /** Light/sec right now (buffs and blackouts included). */
  prodPerSec: number;
  /** Light/sec without timed buffs or blackouts (used for offline progress). */
  steadyProd: number;
  /** Production that taps share in (no idle penalty, no blackout). */
  tapProd: number;
  tapValue: number;
  critChance: number;
  critMult: number;
  critChainStep: number;
  comboStep: number;
  rhythm: { on: boolean; window: number };
  rudolphChance: number;
  gaugePerTap: number;
  gaugeMult: number;
  costMult: number;
  branchChance: number;
  branchCascade: boolean;
  connectBonusSec: number;
  draftBonusSec: number;
  draftChoices: number;
  draftExtraChance: number;
  interestRate: number;
  interestCap: number;
  offlineRate: number;
  offlineMaxSec: number;
  events: EventStats;
  power: PowerStats;
}

export function computeStats(s: GameState): Stats {
  const mods = new Mods(sources.flatMap((src) => src(s)));
  const fx = s.fx;
  const buff = (id: string) => (fx.buffs[id] ?? 0) > 0;
  const layersPassed = layerProgress(s.lit).layer;

  const prodMult =
    mods.get('prod.all', 1, mods.get('chain.rate') * s.lit + mods.get('layer.add') * layersPassed) *
    Math.pow(1 + mods.get('layer.mul'), layersPassed);
  const giant = mods.get('giant.mult');
  const giantFactor = giant > 0 ? 1 + (giant - 1) / 10 : 1;
  const raw = litPerLayer(s.lit).reduce((sum, n, k) => sum + n * LAYERS[k].prod, 0) * giantFactor;

  const good = mods.get('event.good', 1);
  const snowAlways = mods.has('snow.always');
  const power: PowerStats = {
    active: cardCtx(s).colors.blue > 0,
    demand: s.lit * mods.get('power.demand', 1),
    capacity: s.lit * POWER_HEADROOM * mods.get('power.capacity', 1),
    duration: mods.base('blackout.duration'),
    keep: Math.min(1, mods.get('blackout.keep')),
    battery: Math.min(1, mods.get('battery.share')),
    gambleMult: mods.get('gamble.mult'),
    festival: mods.has('festival'),
    fuseTap: mods.has('fuse.tap'),
    fuseBonusSec: mods.get('fuse.bonusSec'),
  };

  let buffMult = 1;
  if (buff('rudolph')) buffMult *= mods.base('rudolph.mult');
  if (buff('choir')) buffMult *= 1 + (CHOIR_MULT - 1) * good;
  if (buff('snow') || snowAlways) buffMult *= 1 + (mods.base('snow.prod') - 1 + mods.get('prism.rate')) * good;
  if (buff('gamble') && power.gambleMult > 1) buffMult *= power.gambleMult;

  const steadyProd = raw * prodMult * mods.get('prod.idle', 1);
  const prodPerSec = steadyProd * buffMult * (power.active && fx.power.out > 0 ? power.keep : 1);
  const tapProd = raw * prodMult * buffMult;
  const tapMult = mods.get('tap.mult', 1) * (1 + mods.get('tesla') * Math.log2(s.lit + 1));

  return {
    mods,
    prodMult,
    prodPerSec,
    steadyProd,
    tapProd,
    tapValue: (mods.base('tap.base') + mods.base('tap.prodShare') * tapProd) * tapMult,
    critChance: mods.base('tap.critChance'),
    critMult: mods.base('tap.critMult'),
    critChainStep: mods.get('tap.critChain'),
    comboStep: mods.get('tap.comboStep'),
    rhythm: { on: mods.has('rhythm.on'), window: mods.base('rhythm.window') },
    rudolphChance: mods.get('rudolph.chance'),
    gaugePerTap: mods.get('gauge.perTap'),
    gaugeMult: mods.get('gauge.target', 1),
    costMult: mods.get('cost.all', 1),
    branchChance: Math.min(1, mods.base('branch.chance')),
    branchCascade: mods.has('branch.cascade'),
    connectBonusSec: mods.get('connect.bonusSec'),
    draftBonusSec: mods.get('draft.bonusSec'),
    draftChoices: Math.round(mods.base('draft.choices')),
    draftExtraChance: Math.min(1, mods.get('draft.extraChance')),
    interestRate: mods.get('interest.rate'),
    interestCap: mods.get('interest.cap'),
    offlineRate: mods.base('offline.rate'),
    offlineMaxSec: mods.base('offline.maxHours') * 3600,
    events: {
      freq: mods.get('event.freq', 1),
      good,
      weights: {
        snow: snowAlways ? 0 : mods.base('snow.freq'),
        sleigh: mods.base('sleigh.freq'),
        choir: mods.base('choir.freq'),
        lumi: mods.get('lumi.freq'),
      },
      snowAlways,
      sleighReward: mods.base('sleigh.reward'),
      choirDuration: mods.get('choir.duration', 1),
    },
    power,
  };
}
