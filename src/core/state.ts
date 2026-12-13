import type { Branch } from '../data/cards';
import { GAUGE_START } from '../data/tuning';

/** Branch points of an owned card (a new card is all zero). */
export type CardPoints = Record<Branch, number>;

/** Upgrade roulette cell: a branch, a double (+2 to one branch) or the jackpot (+1 to every branch). */
export type Cell = Branch | 'double' | 'jackpot';

export interface RouletteState {
  card: string;
  cells: Cell[];
}

export interface DraftState {
  /** Light earned toward the next card pick. */
  gauge: number;
  target: number;
  /** Picks earned but not yet taken. */
  pending: number;
  /** Card ids currently offered; while set (or a roulette spins) game time is paused. */
  offer: string[] | null;
  roulette: RouletteState | null;
  picks: number;
  /** Light earned per second, averaged over about 20 seconds (paces the gauge). */
  earnRate: number;
  /** runLight when the rate was last measured. */
  lastRun: number;
}

/** Run state that is saved: timers, buffs, the power grid and the slow-growing card objects. */
export interface FxState {
  /** Seconds played this run (game time; stops while cards are offered). */
  time: number;
  /** Timed effects by id → seconds left: star, festival, burst, frenzy. */
  buffs: Record<string, number>;
  /** Seconds until the next event of each kind: sleigh, snow, lumi, star, goldBulb, selfBlackout. */
  timers: Record<string, number>;
  /** Seconds of snowfall left. */
  snowing: number;
  /** Power grid: heat 0..1, seconds of blackout left, fuse held for, next restore number. */
  heat: number;
  out: number;
  vent: number;
  order: number;
  /** Carol rhythm: on-beat taps in a row. */
  beatStreak: number;
  /** Fractal: connections since the last ring; ring once more when the frenzy ends (awakened). */
  connects: number;
  ringAgain: boolean;
  /** Crossroads: free lights taken from branch buttons. */
  branches: number;
  /** Piggy bank: light stored and how long it has been filling. */
  piggy: { stored: number; age: number };
  /** Snowmen: flakes caught toward the next one, snowmen standing. */
  flakes: number;
  snowmen: number;
  /** Gift boxes waiting to be opened: 0 = roll the roulette, n = a box fixed at n upgrades. */
  chests: number[];
}

export type TargetKind =
  | 'sparkle'
  | 'big'
  | 'gold'
  | 'flicker'
  | 'goldBulb'
  | 'star'
  | 'snow'
  | 'branch'
  | 'order'
  | 'sleigh'
  | 'lumi';

/**
 * Something on the field to tap. Bulb-bound targets use world coordinates; `rel` ones (sleigh, star, snow, Lumi,
 * rings, snowmen's sparkles) use fractions of the view (x across the short side, y down) and move with the screen.
 */
export interface Target {
  id: number;
  kind: TargetKind;
  x: number;
  y: number;
  rel: boolean;
  vx: number;
  vy: number;
  born: number;
  life: number;
  /** Taps left (big sparkle), taps so far (gold bulb), restore number (order). */
  hp: number;
  /** Bulb index for bulb-bound kinds, -1 otherwise. */
  node: number;
  /** Extra value multiplier set at spawn (fountains, rings). */
  mult: number;
  /** Santa's hand: pull progress 0..1. */
  pull: number;
}

/** The live play field. Not saved: it refills within seconds. */
export interface FieldState {
  targets: Target[];
  nextId: number;
  sparkleIn: number;
  flickerIn: number;
  snowIn: number;
  /** Seconds until each snowman spits its next sparkle. */
  spit: number[];
  /** Bulb index → seconds it stays dark after a missed flicker. */
  dark: Record<number, number>;
  /** View height ÷ width, for placing targets (set by the app). */
  aspect: number;
}

export interface GameState {
  /** Lights connected so far (the first bulb included). */
  lit: number;
  light: number;
  runLight: number;
  /** Owned cards → branch points (evolutions too, always zero). */
  cards: Record<string, CardPoints>;
  draft: DraftState;
  fx: FxState;
  field: FieldState;
  seed: number;
  rng: number;
  lastSeen: number;
  /** The first-sparkle hint has been shown and done. */
  hintDone: boolean;
}

export function newFx(): FxState {
  return {
    time: 0,
    buffs: {},
    timers: {},
    snowing: 0,
    heat: 0,
    out: 0,
    vent: 0,
    order: 1,
    beatStreak: 0,
    connects: 0,
    ringAgain: false,
    branches: 0,
    piggy: { stored: 0, age: 0 },
    flakes: 0,
    snowmen: 0,
    chests: [],
  };
}

export function newField(aspect?: number): FieldState {
  return { targets: [], nextId: 1, sparkleIn: 1.5, flickerIn: 8, snowIn: 0, spit: [], dark: {}, aspect: aspect ?? 0 };
}

export function newState(now = Date.now(), seed = (Math.random() * 2 ** 32) >>> 0): GameState {
  return {
    lit: 1,
    light: 0,
    runLight: 0,
    cards: {},
    draft: { gauge: 0, target: GAUGE_START, pending: 0, offer: null, roulette: null, picks: 0, earnRate: 0, lastRun: 0 },
    fx: newFx(),
    field: newField(),
    seed,
    rng: seed ^ 0x9e3779b9,
    lastSeen: now,
    hintDone: false,
  };
}
