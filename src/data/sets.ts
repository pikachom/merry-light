// Color sets (docs/cards.md v2 §5): owning 2 / 4 cards of one color unlocks that tier; rainbow = every color.
// Evolutions count for their color too. Text: `set.<color>.<tier>`, `set.rainbow`.

import type { CardColor } from './cards';

export const SET_TIERS = [2, 4] as const;

export interface SetBonus {
  /** Extra seconds a sparkle stays (red 2). */
  sparkleLife: number;
  /** Base of the (additive) sparkle bonus: 1, or 1.25 with the red 4 set. */
  sparkleMult: number;
  /** Cost multiplier (green 2). */
  costMult: number;
  /** A sparkle at every new light (green 4). */
  sparkleOnConnect: boolean;
  /** Multiplier on all light (gold 2 / 4, replacing; rainbow on top). */
  allMult: number;
  /** Blackout length multiplier (blue 2), flicker fix reward multiplier (blue 4). */
  blackoutMult: number;
  fixMult: number;
  /** Event frequency multiplier (white 2), extra gift box cells (white 4). */
  eventFreq: number;
  chestBonus: number;
  rainbow: boolean;
}

export function setBonus(colors: Record<CardColor, number>): SetBonus {
  const at = (c: CardColor, tier: number) => colors[c] >= SET_TIERS[tier];
  const rainbow = Object.values(colors).every((n) => n > 0);
  return {
    sparkleLife: at('red', 0) ? 1 : 0,
    sparkleMult: at('red', 1) ? 2 : 1,
    costMult: at('green', 0) ? 0.8 : 1,
    sparkleOnConnect: at('green', 1),
    allMult: (at('gold', 1) ? 2 : at('gold', 0) ? 1.25 : 1) * (rainbow ? 1.3 : 1),
    blackoutMult: at('blue', 0) ? 0.6 : 1,
    fixMult: at('blue', 1) ? 3 : 1,
    eventFreq: at('white', 1) ? 1.6 : at('white', 0) ? 1.3 : 1,
    chestBonus: at('white', 1) ? 1 : 0,
    rainbow,
  };
}
