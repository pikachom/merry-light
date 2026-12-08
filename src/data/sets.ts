// Color sets: owning 2 / 4 / 6 cards of one color (any levels) unlocks that tier's bonus.
// Tiers stack, except gold whose tiers replace each other (x1.5 → x2 → x4).
// The hidden rainbow set: at least one card of every color.
// Text: `set.<color>.<tier>` in i18n.

import type { Effect } from '../core/stats';
import type { CardColor } from './cards';

export const SET_TIERS = [2, 4, 6] as const;

const add = (stat: string, value: number): Effect => ({ stat, op: 'add', value });
const mul = (stat: string, value: number): Effect => ({ stat, op: 'mul', value });

export const SET_BONUS: Record<CardColor, Effect[][]> = {
  red: [[add('tap.mult', 0.5)], [add('tap.critChance', 0.1)], [mul('tap.critMult', 3)]],
  green: [[mul('cost.all', 0.9)], [add('branch.chance', 0.1)], [add('connect.bonusSec', 20), mul('connect.bonusSec', 3)]],
  gold: [[mul('prod.all', 1.5)], [mul('prod.all', 2 / 1.5)], [mul('prod.all', 4 / 2)]],
  blue: [[add('blackout.keep', 0.5)], [mul('power.demand', 0.5)], [mul('gamble.mult', 2)]],
  white: [[mul('event.freq', 1.3)], [mul('event.good', 2)], [mul('event.freq', 1.5)]],
};

export const RAINBOW: Effect[] = [mul('prod.all', 3)];

/** Bonuses for owned counts per color. */
export function setEffects(colors: Record<CardColor, number>): Effect[] {
  const out: Effect[] = [];
  for (const [color, tiers] of Object.entries(SET_BONUS) as [CardColor, Effect[][]][]) {
    SET_TIERS.forEach((need, i) => {
      if (colors[color] >= need) out.push(...tiers[i]);
    });
  }
  if (Object.values(colors).every((n) => n > 0)) out.push(...RAINBOW);
  return out;
}
