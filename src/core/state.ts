import { GAUGE_START } from '../data/tuning';

export interface DraftState {
  /** Light earned toward the next card pick. */
  gauge: number;
  target: number;
  /** Picks earned but not yet taken. */
  pending: number;
  /** Card ids currently offered; while set, game time is paused. */
  offer: string[] | null;
  /** Upcoming offers that show one extra card. */
  extraCharges: number;
  picks: number;
}

export interface GameState {
  /** Lights connected so far (the first bulb included). Positions come from the network built from `seed`. */
  lit: number;
  /** Spendable light. */
  light: number;
  /** Light earned during this run (basis for prestige later). */
  runLight: number;
  /** Card id → level. */
  cards: Record<string, number>;
  draft: DraftState;
  /** Fixed per run: shapes the light network. */
  seed: number;
  /** Running seed for card draws. */
  rng: number;
  /** Epoch ms of the last save; used for offline progress. */
  lastSeen: number;
}


export function newState(now = Date.now(), seed = (Math.random() * 2 ** 32) >>> 0): GameState {
  return {
    lit: 1,
    light: 0,
    runLight: 0,
    cards: {},
    draft: { gauge: 0, target: GAUGE_START, pending: 0, offer: null, extraCharges: 0, picks: 0 },
    seed,
    rng: seed ^ 0x9e3779b9,
    lastSeen: now,
  };
}
