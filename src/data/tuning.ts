// Global base values. Every BASE_STATS key is also a stat that card effects can modify (see core/stats.ts).
export const BASE_STATS = {
  /** Light per tap before the production share. */
  'tap.base': 1,
  /** Share of light/sec added to every tap. */
  'tap.prodShare': 0.05,
  /** Chance that a tap is critical, and what a critical tap multiplies. */
  'tap.critChance': 0,
  'tap.critMult': 10,
  /** Carol rhythm: taps within this many seconds of a beat count as on the beat. */
  'rhythm.window': 0.08,
  /** Chance that connecting a light also lights one more for free. */
  'branch.chance': 0,
  /** Fraction of production earned while away. */
  'offline.rate': 0.5,
  /** Longest absence that still pays, in hours. */
  'offline.maxHours': 8,
  /** Cards offered per pick. */
  'draft.choices': 3,
  /** Snow: production multiplier while it snows. */
  'snow.prod': 1.2,
  /** Sleigh: seconds of production for catching it. */
  'sleigh.reward': 30,
  /** Event weights (relative chance of each kind when an event comes up). */
  'snow.freq': 1,
  'sleigh.freq': 1,
  'choir.freq': 1,
  /** Rudolph dash (red nose card): production multiplier. */
  'rudolph.mult': 3,
  /** Blackout length in seconds. */
  'blackout.duration': 8,
} as const;

/** Cost multiplier from one light to the next inside a layer. */
export const COST_GROWTH = 1.1;

/**
 * Excitement gauge: light earned to fill the first one; each next target is at least GAUGE_GROWTH × the last
 * and at least GAUGE_SECONDS of current production, so picks come at a steady pace at every scale.
 */
export const GAUGE_START = 20;
export const GAUGE_GROWTH = 1.6;
export const GAUGE_SECONDS = 180;
/** Cards can shrink the gauge target, but not below this share. */
export const GAUGE_MIN_MULT = 0.3;

/** Highest card level, and the level both materials need before their evolution is offered. */
export const MAX_CARD_LEVEL = 5;
export const EVOLVE_LEVEL = 3;
/** Curses wait for the star tree (S5); until then they are in the pool. */
export const CURSES_LOCKED = false;
/** Cards sharing a color or tag with an owned card are this much more likely to be offered. */
export const SYNERGY_WEIGHT = 1.5;
/** Evolution materials weigh this much more once either half of the pair is owned, so an evolution can be aimed at. */
export const EVOLVE_WEIGHT = 4;

/** Combo: taps closer together than this keep the combo going. Bonus per combo step is capped. */
export const COMBO_GAP = 1;
export const COMBO_MAX = 1;
/** Carol rhythm adds this crit chance on the beat, then doubles the chance. */
export const RHYTHM_CRIT_ADD = 0.05;
export const RHYTHM_CRIT_MULT = 2;
/** Red nose: Rudolph dash length. */
export const RUDOLPH_SEC = 20;

/** Random events: average seconds between them (before event.freq), and how long each lasts or stays catchable. */
export const EVENT_INTERVAL = 50;
export const SNOW_SEC = 25;
export const CHOIR_SEC = 15;
export const CHOIR_MULT = 2;
export const SLEIGH_SEC = 7;
export const LUMI_SEC = 8;

/** Power: capacity per lit light (before cards); overload heat fills in HEAT_SEC at double load, cools in COOL_SEC. */
export const POWER_HEADROOM = 1.25;
export const HEAT_SEC = 20;
export const COOL_SEC = 30;
/** After a blackout: the gamble burst length. Blackout festival: a planned blackout this often. */
export const GAMBLE_SEC = 30;
export const FESTIVAL_EVERY = 60;
