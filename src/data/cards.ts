// Card pool: 39 cards in five colors plus 7 evolutions (docs/cards.md).
// Adding a card = an entry here plus `card.<id>.name` / `card.<id>.desc` in i18n.
// `effects(level, ctx)` feeds the effect pipeline (core/stats.ts); `ctx` gives the owned color/tag counts and
// progress so engines and tag scalers can grow. `onPick` runs once each time the card is taken.
// `desc(level)` supplies the numbers for the description at that level.
// Engines that scale with progress use dedicated stats (chain.rate, layer.add, layer.mul) resolved in stats.ts.

import type { Effect } from '../core/stats';
import type { GameState } from '../core/state';

export type CardColor = 'red' | 'green' | 'gold' | 'blue' | 'white';
export type Rarity = 'common' | 'rare' | 'legendary' | 'curse';
export type Tag = 'connect' | 'tap' | 'snow' | 'power' | 'blackout' | 'carol' | 'gift' | 'star' | 'time';

export const COLORS: CardColor[] = ['red', 'green', 'gold', 'blue', 'white'];

export interface CardCtx {
  /** Owned cards per color and per tag (each card counts once, whatever its level). */
  colors: Record<CardColor, number>;
  tags: Record<Tag, number>;
}

export interface CardDef {
  id: string;
  color: CardColor;
  rarity: Rarity;
  tags: Tag[];
  /** Evolutions only: the two cards that merge into it. */
  from?: [string, string];
  effects?: (level: number, ctx: CardCtx) => Effect[];
  onPick?: (s: GameState, level: number) => void;
  desc: (level: number) => Record<string, number>;
}

export const RARITY_WEIGHT: Record<Rarity, number> = { common: 60, rare: 28, legendary: 7, curse: 5 };

const pct = (v: number) => Math.round(v * 100);
const add = (stat: string, value: number): Effect => ({ stat, op: 'add', value });
const mul = (stat: string, value: number): Effect => ({ stat, op: 'mul', value });
const r1 = (v: number) => Math.round(v * 10) / 10;

export const CARDS: CardDef[] = [
  // ── red: tapping ──
  {
    id: 'sparkle',
    color: 'red',
    rarity: 'common',
    tags: ['tap'],
    effects: (lv) => [add('tap.critChance', 0.08 * lv)],
    desc: (lv) => ({ v: 8 * lv }),
  },
  {
    id: 'doubleTap',
    color: 'red',
    rarity: 'common',
    tags: ['tap'],
    effects: (lv) => [add('tap.mult', 1 * lv)],
    desc: (lv) => ({ v: pct(1 * lv) }),
  },
  {
    id: 'carolRhythm',
    color: 'red',
    rarity: 'rare',
    tags: ['tap', 'carol'],
    effects: (lv) => [add('rhythm.on', 1), add('rhythm.window', 0.02 * lv)],
    desc: (lv) => ({ v: 80 + 20 * lv }),
  },
  {
    id: 'fireFinger',
    color: 'red',
    rarity: 'rare',
    tags: ['tap'],
    effects: (lv) => [add('tap.prodShare', 0.05 * lv)],
    desc: (lv) => ({ v: 5 * lv }),
  },
  {
    id: 'combo',
    color: 'red',
    rarity: 'rare',
    tags: ['tap', 'time'],
    effects: (lv) => [add('tap.comboStep', 0.02 * lv)],
    desc: (lv) => ({ v: 2 * lv }),
  },
  {
    id: 'redNose',
    color: 'red',
    rarity: 'common',
    tags: ['tap', 'star'],
    effects: (lv) => [add('rudolph.chance', 0.02 * lv)],
    desc: (lv) => ({ v: 2 * lv }),
  },
  {
    id: 'handWarmer',
    color: 'red',
    rarity: 'common',
    tags: ['tap'],
    effects: (lv) => [add('gauge.perTap', 0.003 * lv)],
    desc: (lv) => ({ v: r1(0.3 * lv) }),
  },
  {
    id: 'frostbite',
    color: 'red',
    rarity: 'curse',
    tags: ['tap'],
    effects: (lv) => [mul('prod.idle', 0.4), mul('tap.mult', 4 + 4 * lv)],
    desc: (lv) => ({ c: 60, v: 4 + 4 * lv }),
  },

  // ── green: connecting ──
  {
    id: 'branching',
    color: 'green',
    rarity: 'rare',
    tags: ['connect'],
    effects: (lv) => [add('branch.chance', 0.15 * lv)],
    desc: (lv) => ({ v: 15 * lv }),
  },
  {
    id: 'fractal',
    color: 'green',
    rarity: 'legendary',
    tags: ['connect'],
    effects: (lv) => [add('branch.cascade', 1), mul('branch.chance', 1.4 + 0.1 * lv)],
    desc: (lv) => ({ v: r1(1.4 + 0.1 * lv) }),
  },
  {
    id: 'longWire',
    color: 'green',
    rarity: 'common',
    tags: ['connect'],
    effects: (lv) => [mul('cost.all', Math.pow(0.9, lv))],
    desc: (lv) => ({ v: pct(1 - Math.pow(0.9, lv)) }),
  },
  {
    id: 'celebrate',
    color: 'green',
    rarity: 'common',
    tags: ['connect'],
    effects: (lv) => [add('connect.bonusSec', 20 * lv)],
    desc: (lv) => ({ v: 20 * lv }),
  },
  {
    id: 'chainLight',
    color: 'green',
    rarity: 'rare',
    tags: ['connect', 'time'],
    effects: (lv) => [add('chain.rate', 0.01 * lv)],
    desc: (lv) => ({ v: lv }),
  },
  {
    id: 'pinecone',
    color: 'green',
    rarity: 'common',
    tags: ['connect'],
    effects: (lv) => [add('layer.add', 0.12 * lv)],
    desc: (lv) => ({ v: 12 * lv }),
  },
  {
    id: 'giantBulb',
    color: 'green',
    rarity: 'rare',
    tags: ['connect'],
    effects: (lv) => [add('giant.mult', 5 + 5 * lv)],
    desc: (lv) => ({ v: 5 + 5 * lv }),
  },
  {
    id: 'tangled',
    color: 'green',
    rarity: 'curse',
    tags: ['connect'],
    effects: (lv) => [mul('cost.all', 1.6), mul('prod.all', 2 + 2 * lv)],
    desc: (lv) => ({ c: 60, v: 2 + 2 * lv }),
  },

  // ── gold: multipliers ──
  {
    id: 'goldOrnament',
    color: 'gold',
    rarity: 'common',
    tags: ['star'],
    effects: (lv) => [add('prod.all', 0.3 * lv)],
    desc: (lv) => ({ v: pct(0.3 * lv) }),
  },
  {
    id: 'topStar',
    color: 'gold',
    rarity: 'rare',
    tags: ['star'],
    effects: (lv) => [add('layer.mul', 0.15 * lv)],
    desc: (lv) => ({ v: r1(1 + 0.15 * lv) }),
  },
  {
    id: 'goldenRibbon',
    color: 'gold',
    rarity: 'common',
    tags: ['gift'],
    effects: (lv) => [add('draft.bonusSec', 30 * lv)],
    desc: (lv) => ({ v: 30 * lv }),
  },
  {
    id: 'piggyBank',
    color: 'gold',
    rarity: 'rare',
    tags: ['time'],
    effects: (lv) => [add('interest.rate', 0.01 * lv), add('interest.cap', 2 * lv)],
    desc: (lv) => ({ v: lv, m: 2 * lv }),
  },
  {
    id: 'glitter',
    color: 'gold',
    rarity: 'common',
    tags: [],
    effects: (lv) => [add('mods.boost', 0.1 * lv)],
    desc: (lv) => ({ v: 10 * lv }),
  },
  {
    id: 'shootingStar',
    color: 'gold',
    rarity: 'legendary',
    tags: ['star'],
    effects: (lv, c) => [mul('prod.all', Math.pow(1.3 + 0.1 * lv, c.tags.star))],
    desc: (lv) => ({ v: r1(1.3 + 0.1 * lv) }),
  },
  {
    id: 'goldenXmas',
    color: 'gold',
    rarity: 'rare',
    tags: ['star'],
    effects: (lv, c) => [add('prod.all', 0.2 * lv * c.colors.gold)],
    desc: (lv) => ({ v: 20 * lv }),
  },
  {
    id: 'luxury',
    color: 'gold',
    rarity: 'curse',
    tags: [],
    effects: (lv) => [mul('gauge.target', 1.4), mul('prod.all', 2 + lv)],
    desc: (lv) => ({ c: 40, v: 2 + lv }),
  },

  // ── blue: power and blackouts (power exists only once a blue card is owned) ──
  {
    id: 'overload',
    color: 'blue',
    rarity: 'curse',
    tags: ['power'],
    effects: (lv) => [mul('prod.all', 2 + 2 * lv), mul('power.demand', 3)],
    desc: (lv) => ({ c: 3, v: 2 + 2 * lv }),
  },
  {
    id: 'generator',
    color: 'blue',
    rarity: 'common',
    tags: ['power'],
    effects: (lv) => [mul('power.capacity', 1 + lv), mul('blackout.duration', Math.pow(0.7, lv))],
    desc: (lv) => ({ v: 100 * lv, d: pct(1 - Math.pow(0.7, lv)) }),
  },
  {
    id: 'blackoutGamble',
    color: 'blue',
    rarity: 'legendary',
    tags: ['blackout'],
    effects: (lv) => [add('gamble.mult', 5 + 5 * lv)],
    desc: (lv) => ({ v: 5 + 5 * lv }),
  },
  {
    id: 'battery',
    color: 'blue',
    rarity: 'rare',
    tags: ['power'],
    effects: (lv) => [add('battery.share', 0.4 + 0.1 * lv)],
    desc: (lv) => ({ v: 40 + 10 * lv }),
  },
  {
    id: 'fuseMaster',
    color: 'blue',
    rarity: 'common',
    tags: ['blackout'],
    effects: (lv) => [add('fuse.tap', 1), add('fuse.bonusSec', 10 * lv)],
    desc: (lv) => ({ v: 10 * lv }),
  },
  {
    id: 'blueLed',
    color: 'blue',
    rarity: 'common',
    tags: ['power'],
    effects: (lv) => [mul('power.demand', Math.pow(0.75, lv)), add('prod.all', 0.15 * lv)],
    desc: (lv) => ({ d: pct(1 - Math.pow(0.75, lv)), v: 15 * lv }),
  },
  {
    id: 'tesla',
    color: 'blue',
    rarity: 'rare',
    tags: ['power', 'tap'],
    effects: (lv) => [add('tesla', 0.25 * lv)],
    desc: (lv) => ({ v: 25 * lv }),
  },

  // ── white: snow and events ──
  {
    id: 'firstSnow',
    color: 'white',
    rarity: 'common',
    tags: ['snow'],
    effects: (lv) => [add('snow.freq', 0.5 * lv), add('snow.prod', 0.5 * lv)],
    desc: (lv) => ({ f: 50 * lv, v: r1(1.2 + 0.5 * lv) }),
  },
  {
    id: 'snowmen',
    color: 'white',
    rarity: 'rare',
    tags: ['snow'],
    effects: (lv, c) => [mul('prod.all', Math.pow(1 + 0.25 * lv, c.tags.snow))],
    desc: (lv) => ({ v: r1(1 + 0.25 * lv) }),
  },
  {
    id: 'prism',
    color: 'white',
    rarity: 'legendary',
    tags: ['snow'],
    effects: (lv) => [add('prism.rate', 0.5 * lv)],
    desc: (lv) => ({ v: 50 * lv }),
  },
  {
    id: 'sleighLights',
    color: 'white',
    rarity: 'common',
    tags: ['gift'],
    effects: (lv) => [add('sleigh.freq', 1 * lv), mul('sleigh.reward', 1 + lv)],
    desc: (lv) => ({ f: 100 * lv, v: 1 + lv }),
  },
  {
    id: 'choir',
    color: 'white',
    rarity: 'common',
    tags: ['carol'],
    effects: (lv) => [add('choir.freq', 0.5 * lv), mul('choir.duration', 1 + lv)],
    desc: (lv) => ({ v: 100 * lv }),
  },
  {
    id: 'giftBox',
    color: 'white',
    rarity: 'rare',
    tags: ['gift'],
    onPick: (s, lv) => {
      s.draft.extraCharges += lv;
    },
    desc: (lv) => ({ v: lv }),
  },
  {
    id: 'wrapping',
    color: 'white',
    rarity: 'rare',
    tags: ['gift'],
    effects: (lv, c) => [mul('gauge.target', Math.pow(1 - 0.08 * lv, c.tags.gift))],
    desc: (lv) => ({ v: 8 * lv }),
  },
  {
    id: 'lumiBlessing',
    color: 'white',
    rarity: 'legendary',
    tags: ['star', 'carol'],
    effects: (lv) => [add('lumi.freq', 1 * lv)],
    desc: (lv) => ({ v: lv }),
  },
];

/** Legendary merges: offered once both materials reach EVOLVE_LEVEL. The materials stay owned (and keep counting toward sets). */
export const EVOLUTIONS: CardDef[] = [
  {
    id: 'infiniteFractal',
    color: 'green',
    rarity: 'legendary',
    tags: ['connect'],
    from: ['branching', 'fractal'],
    effects: () => [add('branch.chance', 1), add('branch.cascade', 1)],
    desc: () => ({}),
  },
  {
    id: 'santaHand',
    color: 'red',
    rarity: 'legendary',
    tags: ['tap', 'carol'],
    from: ['sparkle', 'carolRhythm'],
    effects: () => [mul('tap.critMult', 5), add('tap.critChain', 0.2)],
    desc: () => ({ v: 50, c: 20 }),
  },
  {
    id: 'blizzardKingdom',
    color: 'white',
    rarity: 'legendary',
    tags: ['snow'],
    from: ['firstSnow', 'prism'],
    effects: () => [add('snow.always', 1), mul('prism.rate', 5)],
    desc: () => ({ v: 5 }),
  },
  {
    id: 'blackoutFestival',
    color: 'blue',
    rarity: 'legendary',
    tags: ['blackout', 'power'],
    from: ['overload', 'blackoutGamble'],
    effects: () => [add('festival', 1), mul('gamble.mult', 5)],
    desc: () => ({ s: 60, v: 5 }),
  },
  {
    id: 'santaWorkshop',
    color: 'white',
    rarity: 'legendary',
    tags: ['gift'],
    from: ['giftBox', 'wrapping'],
    effects: () => [add('draft.extraChance', 0.3)],
    desc: () => ({ v: 30 }),
  },
  {
    id: 'goldenGoose',
    color: 'gold',
    rarity: 'legendary',
    tags: ['time', 'star'],
    from: ['piggyBank', 'goldOrnament'],
    effects: () => [mul('interest.rate', 5), mul('interest.cap', 100)],
    desc: () => ({ v: 5, m: 100 }),
  },
  {
    id: 'lightHighway',
    color: 'green',
    rarity: 'legendary',
    tags: ['connect', 'time'],
    from: ['chainLight', 'longWire'],
    effects: () => [mul('cost.all', 1 / 3), mul('chain.rate', 3)],
    desc: () => ({ v: 3 }),
  },
];

export const ALL_CARDS: CardDef[] = [...CARDS, ...EVOLUTIONS];
export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries(ALL_CARDS.map((c) => [c.id, c]));
