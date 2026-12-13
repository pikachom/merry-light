// Global numbers for the play loop (docs/cards.md v2 §1). Card numbers live next to their rules in core/verbs.ts.

/** Cost multiplier from one light to the next inside a layer. */
export const COST_GROWTH = 1.12;

// ── income ──
/** Automatic production as a share of the base production P (the rest comes from tapping things). */
export const IDLE_SHARE = 0.2;
/** Collecting every plain sparkle earns this many P per second, whatever the spawn rate (so busier = more, smaller sparkles). */
export const SPARKLE_YIELD = 1;
/** Offline: share of the idle production, and the longest absence that pays. */
export const OFFLINE_RATE = 0.5;
export const OFFLINE_MAX_HOURS = 8;

// ── things to tap ──
/** Sparkles per second by layer (bulb → earth): the game gets busier as it zooms out. */
export const SPARKLE_RATE = [0.3, 0.4, 0.6, 0.8, 1.2, 1.5, 1.9, 2.3, 2.5];
/** Seconds a sparkle stays before it fades. */
export const SPARKLE_LIFE = 3;
/** Most sparkle-like targets on screen at once (bursts from cards may go up to BURST_CAP). */
export const MAX_SPARKLES = 12;
export const BURST_CAP = 30;
/** Seconds between flickering bulbs, by layer. */
export const FLICKER_EVERY = [12, 11, 10, 9, 8, 7, 6, 5, 4];
/** Seconds to fix a flickering bulb, its reward in seconds of P, and how long a missed one stays dark. */
export const FLICKER_LIFE = 3;
export const FLICKER_REWARD_SEC = 6;
export const DARK_SEC = 15;
/** Targets spawn this far (share of the view) around their bulb. */
export const SPAWN_JITTER = 0.05;
/** View height ÷ width used to place targets when the app has not told the core (bots, tests). */
export const DEFAULT_ASPECT = 1.5;

// ── events ──
export const SLEIGH_EVERY = 90;
export const SLEIGH_SEC = 7;
/** Catching the sleigh pays this many seconds of P; chance it also drops a gift box. */
export const SLEIGH_REWARD_SEC = 20;
export const SLEIGH_CHEST_CHANCE = 0.25;
/** With the sleigh guide. */
export const GUIDE_CHEST_CHANCE = 0.5;
export const SNOW_EVERY = 120;
export const SNOW_SEC = 12;
/** Snowflakes per second while it snows, how long one falls, and its value in plain sparkles. */
export const SNOW_RATE = 0.5;
export const SNOW_LIFE = 6;
export const SNOW_VALUE = 2;

// ── power (only once a blue card is owned) ──
/** Seconds for the heat meter to fill on its own (overload makes it faster). */
export const HEAT_FILL_SEC = 60;
/** Holding the fuse box this long cools the grid. */
export const VENT_SEC = 1;
export const BLACKOUT_SEC = 8;

// ── gift boxes ──
/** Box roulette: 1, 3 or 5 upgrades, with these chances. */
export const CHEST_CELLS = [1, 3, 5];
export const CHEST_ODDS = [0.75, 0.2, 0.05];

// ── cards ──
/**
 * Excitement gauge: light earned for the first pick. Each next goal is at least ×GAUGE_GROWTH, and at least the
 * light earned (at the recent rate) in GAUGE_FIRST_SEC + GAUGE_STEP_SEC × picks, up to GAUGE_MAX_SEC.
 */
export const GAUGE_START = 15;
export const GAUGE_GROWTH = 1.5;
export const GAUGE_FIRST_SEC = 40;
export const GAUGE_STEP_SEC = 15;
export const GAUGE_MAX_SEC = 150;
export const DRAFT_CHOICES = 3;
/** A branch at this many points awakens its card; branches and cards top out here. */
export const AWAKEN_AT = 3;
export const MAX_BRANCH = 5;
export const MAX_POINTS = 9;
/** Offer weights: rarity, then ×SAME_COLOR for an owned color, ×EVO_PARTNER when the evolution partner is owned. */
export const SAME_COLOR = 2.5;
export const EVO_PARTNER = 3;
