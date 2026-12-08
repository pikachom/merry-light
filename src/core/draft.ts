// Excitement gauge and card picks. Earned light fills the gauge; each full gauge is one pending pick.
// While an offer is open the game is paused (see economy.isPaused).
// Offers (docs/cards.md §6): weighted by rarity, cards sharing a color or tag with an owned card weigh more,
// at most one curse per offer, and once both materials of an evolution reach EVOLVE_LEVEL one slot is that evolution.

import { CARDS, CARD_BY_ID, EVOLUTIONS, RARITY_WEIGHT, type CardDef } from '../data/cards';
import { CURSES_LOCKED, EVOLVE_LEVEL, EVOLVE_WEIGHT, GAUGE_GROWTH, GAUGE_MIN_MULT, GAUGE_SECONDS, MAX_CARD_LEVEL, SYNERGY_WEIGHT } from '../data/tuning';
import { gain } from './economy';
import { rand } from './rng';
import { emit } from './signals';
import type { GameState } from './state';
import { computeStats, type Stats } from './stats';

/** Light needed to fill the gauge now: the base target scaled by cards (never below GAUGE_MIN_MULT). */
export function gaugeGoal(s: GameState, stats: Stats = computeStats(s)): number {
  return s.draft.target * Math.max(GAUGE_MIN_MULT, stats.gaugeMult);
}

export function addGauge(s: GameState, amount: number) {
  const d = s.draft;
  d.gauge += amount;
  // Cheap check first: the goal can never be below this.
  if (d.gauge < d.target * GAUGE_MIN_MULT) return;
  let stats = computeStats(s);
  let goal = gaugeGoal(s, stats);
  while (d.gauge >= goal) {
    d.gauge -= goal;
    d.target = Math.max(d.target * GAUGE_GROWTH, stats.prodPerSec * GAUGE_SECONDS);
    d.pending += 1;
    goal = gaugeGoal(s, stats);
  }
}

/** Evolutions taken: their materials can no longer level up. */
function merged(s: GameState): Set<string> {
  const out = new Set<string>();
  for (const e of EVOLUTIONS) if ((s.cards[e.id] ?? 0) > 0) e.from!.forEach((id) => out.add(id));
  return out;
}

/** Cards that can still be offered in the normal slots (not maxed, not merged into an evolution). */
export function available(s: GameState): CardDef[] {
  const gone = merged(s);
  return CARDS.filter(
    (c) => !(CURSES_LOCKED && c.rarity === 'curse') && !gone.has(c.id) && (s.cards[c.id] ?? 0) < MAX_CARD_LEVEL,
  );
}

/** Evolutions whose two materials are both at EVOLVE_LEVEL or higher and that are not taken yet. */
export function readyEvolutions(s: GameState): CardDef[] {
  return EVOLUTIONS.filter((e) => !(s.cards[e.id] > 0) && e.from!.every((id) => (s.cards[id] ?? 0) >= EVOLVE_LEVEL));
}

function draw(s: GameState): number {
  const [v, next] = rand(s.rng);
  s.rng = next;
  return v;
}

/**
 * Offer weight: rarity, times SYNERGY_WEIGHT when it shares a color or tag with an owned card,
 * times EVOLVE_WEIGHT when it is half of an evolution not taken yet and either half is owned.
 */
export function offerWeight(s: GameState, c: CardDef): number {
  const owned = Object.keys(s.cards)
    .filter((id) => s.cards[id] > 0)
    .map((id) => CARD_BY_ID[id])
    .filter(Boolean);
  const synergy = owned.some((o) => o.id !== c.id && (o.color === c.color || o.tags.some((t) => c.tags.includes(t))));
  const aimed = EVOLUTIONS.some(
    (e) => !(s.cards[e.id] > 0) && e.from!.includes(c.id) && e.from!.some((id) => (s.cards[id] ?? 0) > 0),
  );
  return RARITY_WEIGHT[c.rarity] * (synergy ? SYNERGY_WEIGHT : 1) * (aimed ? EVOLVE_WEIGHT : 1);
}

/** Open the next offer if a pick is pending. */
export function openOffer(s: GameState) {
  const d = s.draft;
  if (d.offer || d.pending <= 0) return;
  let count = computeStats(s).draftChoices;
  if (d.extraCharges > 0) {
    d.extraCharges -= 1;
    count += 1;
  }
  const offer: string[] = [];
  const evo = readyEvolutions(s)[0];
  if (evo) offer.push(evo.id);
  let pool = available(s);
  while (offer.length < count && pool.length) {
    const weights = pool.map((c) => offerWeight(s, c));
    const total = weights.reduce((t, w) => t + w, 0);
    let r = draw(s) * total;
    let i = 0;
    while (r >= weights[i] && i < pool.length - 1) r -= weights[i++];
    const card = pool[i];
    offer.push(card.id);
    pool.splice(i, 1);
    if (card.rarity === 'curse') pool = pool.filter((c) => c.rarity !== 'curse');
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
  const level = evolution ? 1 : (s.cards[id] ?? 0) + 1;
  s.cards[id] = level;
  def.onPick?.(s, level);
  d.offer = null;
  d.pending -= 1;
  d.picks += 1;
  emit({ type: 'pick', id, evolution });
  const stats = computeStats(s);
  if (stats.draftBonusSec > 0) gain(s, stats.steadyProd * stats.draftBonusSec, false);
  // Santa's workshop: sometimes one more pick right away.
  if (stats.draftExtraChance > 0 && draw(s) < stats.draftExtraChance) d.pending += 1;
  openOffer(s);
  return true;
}
