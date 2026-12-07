// Excitement gauge and card picks. Earned light fills the gauge; each full gauge is one pending pick.
// While an offer is open the game is paused (see economy.isPaused).

import { CARDS, CARD_BY_ID, RARITY_WEIGHT, type CardDef } from '../data/cards';
import { GAUGE_GROWTH, GAUGE_SECONDS, MAX_CARD_LEVEL } from '../data/tuning';
import { gain } from './economy';
import { rand } from './rng';
import type { GameState } from './state';
import { computeStats } from './stats';

export function addGauge(s: GameState, amount: number) {
  const d = s.draft;
  d.gauge += amount;
  while (d.gauge >= d.target) {
    d.gauge -= d.target;
    d.target = Math.max(d.target * GAUGE_GROWTH, computeStats(s).prodPerSec * GAUGE_SECONDS);
    d.pending += 1;
  }
}

/** Cards that can still be offered (not at max level). Curses wait for the star tree (S5). */
export function available(s: GameState): CardDef[] {
  return CARDS.filter((c) => c.rarity !== 'curse' && (s.cards[c.id] ?? 0) < MAX_CARD_LEVEL);
}

function draw(s: GameState): number {
  const [v, next] = rand(s.rng);
  s.rng = next;
  return v;
}

/** Open the next offer if a pick is pending. Distinct cards, weighted by rarity. */
export function openOffer(s: GameState) {
  const d = s.draft;
  if (d.offer || d.pending <= 0) return;
  let count = computeStats(s).draftChoices;
  if (d.extraCharges > 0) {
    d.extraCharges -= 1;
    count += 1;
  }
  const pool = available(s);
  const offer: string[] = [];
  while (offer.length < count && pool.length) {
    const total = pool.reduce((t, c) => t + RARITY_WEIGHT[c.rarity], 0);
    let r = draw(s) * total;
    let i = 0;
    while (r >= RARITY_WEIGHT[pool[i].rarity] && i < pool.length - 1) r -= RARITY_WEIGHT[pool[i++].rarity];
    offer.push(pool[i].id);
    pool.splice(i, 1);
  }
  if (offer.length) d.offer = offer;
  else d.pending = 0; // nothing left to offer
}

/** Take one card from the open offer. Returns false if it was not offered. */
export function pick(s: GameState, id: string): boolean {
  const d = s.draft;
  if (!d.offer?.includes(id)) return false;
  const level = (s.cards[id] ?? 0) + 1;
  s.cards[id] = level;
  CARD_BY_ID[id].onPick?.(s, level);
  d.offer = null;
  d.pending -= 1;
  d.picks += 1;
  const stats = computeStats(s);
  if (stats.draftBonusSec > 0) gain(s, stats.prodPerSec * stats.draftBonusSec, false);
  openOffer(s);
  return true;
}
