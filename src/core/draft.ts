// Excitement gauge and card picks (docs/cards.md v2 §6). Earned light fills the gauge; each full gauge is one
// pending pick. While an offer or an upgrade roulette is open the game is paused (see economy.isPaused).
// A new card joins with zero branch points; an owned card picked again opens its upgrade roulette.

import { CARDS, CARD_BY_ID, EVOLUTIONS, RARITY_WEIGHT, type CardDef } from '../data/cards';
import { DRAFT_CHOICES, EVO_PARTNER, GAUGE_FIRST_SEC, GAUGE_GROWTH, GAUGE_MAX_SEC, GAUGE_STEP_SEC, SAME_COLOR } from '../data/tuning';
import { roll } from './field';
import { canUpgrade, rouletteCells } from './roulette';
import { emit } from './signals';
import type { GameState } from './state';
import { awake, baseProd } from './stats';

/** Seconds of recent earnings the next gauge asks for. */
export function gaugeSeconds(picks: number): number {
  return Math.min(GAUGE_MAX_SEC, GAUGE_FIRST_SEC + GAUGE_STEP_SEC * picks);
}

export function addGauge(s: GameState, amount: number) {
  const d = s.draft;
  d.gauge += amount;
  if (d.gauge < d.target) return;
  // The recent earning rate, never taken below base production (the average starts at zero).
  const rate = Math.max(d.earnRate, baseProd(s));
  while (d.gauge >= d.target) {
    d.gauge -= d.target;
    d.pending += 1;
    d.target = Math.max(d.target * GAUGE_GROWTH, rate * gaugeSeconds(d.picks + d.pending));
  }
}

/** Track the recent earning rate (called every tick with the tick's length). */
export function measureEarnings(s: GameState, dt: number) {
  const d = s.draft;
  if (dt <= 0) return;
  const earned = s.runLight - d.lastRun;
  d.lastRun = s.runLight;
  d.earnRate += (earned / dt - d.earnRate) * Math.min(1, dt / 20);
}

/** Cards that can be offered: not owned, or owned and still upgradable. */
export function available(s: GameState): CardDef[] {
  return CARDS.filter((c) => !s.cards[c.id] || canUpgrade(s.cards[c.id]));
}

/** Evolutions whose two materials are both awakened and that are not taken yet. */
export function readyEvolutions(s: GameState): CardDef[] {
  return EVOLUTIONS.filter((e) => !s.cards[e.id] && e.from!.every((id) => awake(s, id)));
}

/**
 * Offer weight: rarity, ×SAME_COLOR when a card of its color is owned (not counting itself),
 * ×EVO_PARTNER when it is half of an evolution not taken yet whose other half is owned.
 */
export function offerWeight(s: GameState, c: CardDef): number {
  const owned = Object.keys(s.cards).filter((id) => id !== c.id);
  const color = owned.some((id) => CARD_BY_ID[id]?.color === c.color);
  const partner = EVOLUTIONS.some((e) => !s.cards[e.id] && e.from!.includes(c.id) && e.from!.some((id) => id !== c.id && s.cards[id]));
  return RARITY_WEIGHT[c.rarity] * (color ? SAME_COLOR : 1) * (partner ? EVO_PARTNER : 1);
}

/** Open the next offer if a pick is pending (and nothing else is open). */
export function openOffer(s: GameState) {
  const d = s.draft;
  if (d.offer || d.roulette || d.pending <= 0) return;
  const offer: string[] = [];
  const evo = readyEvolutions(s)[0];
  if (evo) offer.push(evo.id);
  const pool = available(s);
  while (offer.length < DRAFT_CHOICES && pool.length) {
    const weights = pool.map((c) => offerWeight(s, c));
    let r = roll(s) * weights.reduce((t, w) => t + w, 0);
    let i = 0;
    while (r >= weights[i] && i < pool.length - 1) r -= weights[i++];
    offer.push(pool[i].id);
    pool.splice(i, 1);
  }
  if (offer.length) {
    d.offer = offer;
    emit({ type: 'offer', evolution: !!evo });
  } else d.pending = 0; // nothing left to offer
}

/** Take one card from the open offer. Returns false if it was not offered. */
export function pick(s: GameState, id: string): boolean {
  const d = s.draft;
  if (!d.offer?.includes(id)) return false;
  const def = CARD_BY_ID[id];
  const evolution = !!def.from;
  d.offer = null;
  d.pending -= 1;
  d.picks += 1;
  const owned = s.cards[id];
  if (owned && !evolution) {
    d.roulette = { card: id, cells: rouletteCells(owned) };
    emit({ type: 'roulette', id });
  } else {
    s.cards[id] = { a: 0, b: 0, c: 0 };
    emit({ type: 'pick', id, evolution });
    openOffer(s);
  }
  return true;
}
