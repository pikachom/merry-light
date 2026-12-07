// The one place where every bonus is combined.
// Any system (cards now; color sets, evolutions, star tree, events later) contributes plain Effects
// through an EffectSource. A stat is evaluated as (base + sum of adds) * product of muls.
//
// Stat keys in use:
//   prod.all          light production multiplier (base 1)
//   tap.mult          tap multiplier (base 1)
//   cost.all          connection cost multiplier (base 1)
//   connect.bonusSec  seconds of one light's output paid on each connection
//   draft.bonusSec    seconds of total output paid on each card pick
//   tap.base, tap.prodShare, branch.chance, offline.rate, offline.maxHours, draft.choices  (bases in data/tuning.ts)

import { CARD_BY_ID } from '../data/cards';
import { LAYERS } from '../data/layers';
import { BASE_STATS } from '../data/tuning';
import { litPerLayer } from './network';
import type { GameState } from './state';

export interface Effect {
  stat: string;
  op: 'add' | 'mul';
  value: number;
}

export type EffectSource = (s: GameState) => Effect[];

export class Mods {
  private adds = new Map<string, number>();
  private muls = new Map<string, number>();

  constructor(effects: Effect[]) {
    for (const e of effects) {
      if (e.op === 'add') this.adds.set(e.stat, (this.adds.get(e.stat) ?? 0) + e.value);
      else this.muls.set(e.stat, (this.muls.get(e.stat) ?? 1) * e.value);
    }
  }

  get(stat: string, base = 0): number {
    return (base + (this.adds.get(stat) ?? 0)) * (this.muls.get(stat) ?? 1);
  }

  base(stat: keyof typeof BASE_STATS): number {
    return this.get(stat, BASE_STATS[stat]);
  }
}

const cardEffects: EffectSource = (s) =>
  Object.entries(s.cards).flatMap(([id, lv]) => CARD_BY_ID[id]?.effects?.(lv) ?? []);

const sources: EffectSource[] = [cardEffects];

/** Add an effect source; returns a function that removes it again. */
export function registerEffectSource(src: EffectSource): () => void {
  sources.push(src);
  return () => {
    const i = sources.indexOf(src);
    if (i >= 0) sources.splice(i, 1);
  };
}

export interface Stats {
  mods: Mods;
  prodMult: number;
  /** Light/sec. */
  prodPerSec: number;
  tapValue: number;
  costMult: number;
  branchChance: number;
  connectBonusSec: number;
  draftBonusSec: number;
  draftChoices: number;
  offlineRate: number;
  offlineMaxSec: number;
}

export function computeStats(s: GameState): Stats {
  const mods = new Mods(sources.flatMap((src) => src(s)));
  const prodMult = mods.get('prod.all', 1);
  const perLayer = litPerLayer(s.lit);
  const prodPerSec = perLayer.reduce((sum, n, k) => sum + n * LAYERS[k].prod, 0) * prodMult;
  return {
    mods,
    prodMult,
    prodPerSec,
    tapValue: (mods.base('tap.base') + mods.base('tap.prodShare') * prodPerSec) * mods.get('tap.mult', 1),
    costMult: mods.get('cost.all', 1),
    branchChance: Math.min(1, mods.base('branch.chance')),
    connectBonusSec: mods.get('connect.bonusSec'),
    draftBonusSec: mods.get('draft.bonusSec'),
    draftChoices: Math.round(mods.base('draft.choices')),
    offlineRate: mods.base('offline.rate'),
    offlineMaxSec: mods.base('offline.maxHours') * 3600,
  };
}
