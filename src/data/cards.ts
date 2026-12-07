// Card pool. Adding a card = adding an entry here plus `card.<id>.name` / `card.<id>.desc` in i18n.
// `effects(level)` feeds the effect pipeline (core/stats.ts); `onPick` runs once each time the card is taken.
// `desc(level)` supplies the numbers for the description at that level.
// S2 ships 8 sample cards; the full list is in docs/cards.md.

import type { Effect } from '../core/stats';
import type { GameState } from '../core/state';

export type CardColor = 'red' | 'green' | 'gold' | 'blue' | 'white';
export type Rarity = 'common' | 'rare' | 'legendary' | 'curse';
export type Tag = 'connect' | 'tap' | 'snow' | 'power' | 'blackout' | 'carol' | 'gift' | 'star' | 'time';

export interface CardDef {
  id: string;
  color: CardColor;
  rarity: Rarity;
  tags: Tag[];
  effects?: (level: number) => Effect[];
  onPick?: (s: GameState, level: number) => void;
  desc: (level: number) => Record<string, number>;
}

export const RARITY_WEIGHT: Record<Rarity, number> = { common: 60, rare: 28, legendary: 7, curse: 5 };

const pct = (v: number) => Math.round(v * 100);

export const CARDS: CardDef[] = [
  {
    id: 'goldOrnament',
    color: 'gold',
    rarity: 'common',
    tags: ['star'],
    effects: (lv) => [{ stat: 'prod.all', op: 'add', value: 0.25 * lv }],
    desc: (lv) => ({ v: pct(0.25 * lv) }),
  },
  {
    id: 'goldenRibbon',
    color: 'gold',
    rarity: 'common',
    tags: ['gift'],
    effects: (lv) => [{ stat: 'draft.bonusSec', op: 'add', value: 15 * lv }],
    desc: (lv) => ({ v: 15 * lv }),
  },
  {
    id: 'doubleTap',
    color: 'red',
    rarity: 'common',
    tags: ['tap'],
    effects: (lv) => [{ stat: 'tap.mult', op: 'add', value: 1 * lv }],
    desc: (lv) => ({ v: pct(1 * lv) }),
  },
  {
    id: 'longWire',
    color: 'green',
    rarity: 'common',
    tags: ['connect'],
    effects: (lv) => [{ stat: 'cost.all', op: 'mul', value: Math.pow(0.92, lv) }],
    desc: (lv) => ({ v: pct(1 - Math.pow(0.92, lv)) }),
  },
  {
    id: 'branching',
    color: 'green',
    rarity: 'rare',
    tags: ['connect'],
    effects: (lv) => [{ stat: 'branch.chance', op: 'add', value: 0.15 * lv }],
    desc: (lv) => ({ v: pct(0.15 * lv) }),
  },
  {
    id: 'celebrate',
    color: 'green',
    rarity: 'common',
    tags: ['connect'],
    effects: (lv) => [{ stat: 'connect.bonusSec', op: 'add', value: 10 * lv }],
    desc: (lv) => ({ v: 10 * lv }),
  },
  {
    id: 'firstSnow',
    color: 'white',
    rarity: 'common',
    tags: ['snow'],
    effects: (lv) => [{ stat: 'prod.all', op: 'add', value: 0.2 * lv }],
    desc: (lv) => ({ v: pct(0.2 * lv) }),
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
];

export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries(CARDS.map((c) => [c.id, c]));
