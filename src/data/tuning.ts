// Global base values. Every BASE_STATS key is also a stat that card effects can modify (see core/stats.ts).
export const BASE_STATS = {
  /** Light per tap before the production share. */
  'tap.base': 1,
  /** Share of light/sec added to every tap. */
  'tap.prodShare': 0.05,
  /** Chance that connecting a light also lights one more for free. */
  'branch.chance': 0,
  /** Fraction of production earned while away. */
  'offline.rate': 0.5,
  /** Longest absence that still pays, in hours. */
  'offline.maxHours': 8,
  /** Cards offered per pick. */
  'draft.choices': 3,
} as const;

/** Cost multiplier from one light to the next inside a layer. */
export const COST_GROWTH = 1.1;

/**
 * Excitement gauge: light earned to fill the first one; each next target is at least GAUGE_GROWTH × the last
 * and at least GAUGE_SECONDS of current production, so picks come at a steady pace at every scale.
 */
export const GAUGE_START = 20;
export const GAUGE_GROWTH = 1.25;
export const GAUGE_SECONDS = 45;

/** Highest card level. */
export const MAX_CARD_LEVEL = 5;
