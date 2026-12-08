import { GAUGE_START } from '../data/tuning';

export interface DraftState {
  /** Light earned toward the next card pick. */
  gauge: number;
  /** Base target; cards scale it (see draft.gaugeGoal). */
  target: number;
  /** Picks earned but not yet taken. */
  pending: number;
  /** Card ids currently offered; while set, game time is paused. */
  offer: string[] | null;
  /** Upcoming offers that show one extra card. */
  extraCharges: number;
  picks: number;
}

/** Power grid (only in play once a blue card is owned). */
export interface PowerState {
  /** Overload meter 0..1; a full meter blows the fuse. */
  heat: number;
  /** Seconds of blackout left (0 = lights on). */
  out: number;
  /** Light saved by the battery during the blackout, paid back on restore. */
  stored: number;
  /** Seconds since the last planned blackout (blackout festival). */
  cycle: number;
}

/** Short-lived run state: timed buffs, events on screen, tapping rhythm, power. */
export interface FxState {
  /** Seconds played this run (game time; stops while cards are offered). */
  time: number;
  /** Timed effects by id → seconds left: rudolph, choir, snow, gamble, sleigh (catchable), lumi (catchable). */
  buffs: Record<string, number>;
  /** Seconds until the next random event. */
  eventIn: number;
  /** Combo count and the game time of the last tap. */
  combo: number;
  lastTap: number;
  /** Santa's hand: crit chance carried over from critical taps in a row. */
  critChain: number;
  power: PowerState;
}

export interface GameState {
  /** Lights connected so far (the first bulb included). Positions come from the network built from `seed`. */
  lit: number;
  /** Spendable light. */
  light: number;
  /** Light earned during this run (basis for prestige later). */
  runLight: number;
  /** Card id → level (evolutions: 1). */
  cards: Record<string, number>;
  draft: DraftState;
  fx: FxState;
  /** Fixed per run: shapes the light network. */
  seed: number;
  /** Running seed for card draws and events. */
  rng: number;
  /** Epoch ms of the last save; used for offline progress. */
  lastSeen: number;
}

export function newFx(): FxState {
  return {
    time: 0,
    buffs: {},
    eventIn: 30,
    combo: 0,
    lastTap: -1e9,
    critChain: 0,
    power: { heat: 0, out: 0, stored: 0, cycle: 0 },
  };
}

export function newState(now = Date.now(), seed = (Math.random() * 2 ** 32) >>> 0): GameState {
  return {
    lit: 1,
    light: 0,
    runLight: 0,
    cards: {},
    draft: { gauge: 0, target: GAUGE_START, pending: 0, offer: null, extraCharges: 0, picks: 0 },
    fx: newFx(),
    seed,
    rng: seed ^ 0x9e3779b9,
    lastSeen: now,
  };
}
