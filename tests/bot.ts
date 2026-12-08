// No-tap players used by the balance tests (docs/cards.md §8).
import { pick } from '../src/core/draft';
import { tick } from '../src/core/economy';
import { TOTAL_LIGHTS, layerProgress } from '../src/core/network';
import { rand } from '../src/core/rng';
import type { GameState } from '../src/core/state';
import { cardCtx } from '../src/core/stats';
import { CARD_BY_ID, EVOLUTIONS, type CardColor, type Tag } from '../src/data/cards';

export type Picker = (s: GameState, offer: string[]) => string;

/** Takes a card but throws its effect away: a run without cards. */
export const noCards: Picker = (_s, offer) => offer[0];

/** Picks blindly, with its own dice so it does not disturb the game's. */
export function randomBot(seed = 1): Picker {
  let r = seed;
  return (_s, offer) => {
    const [v, next] = rand(r);
    r = next;
    return offer[Math.floor(v * offer.length)];
  };
}

/** Prefers cards in this order (anything unlisted comes last, in offer order). */
export function prefer(order: string[]): Picker {
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return (_s, offer) => [...offer].sort((a, b) => rank(a) - rank(b))[0];
}

const isCurse = (id: string) => CARD_BY_ID[id].rarity === 'curse';
const isEvo = (id: string) => !!CARD_BY_ID[id].from;

/**
 * Collects one color for its set bonus: the color it owns most of (gold to start), curses avoided.
 * Never red: red is the tapping color and these bots do not tap.
 */
export function setBot(first: CardColor = 'gold'): Picker {
  return (s, offer) => {
    const colors = cardCtx(s).colors;
    const best = (Object.keys(colors) as CardColor[])
      .filter((c) => c !== 'red')
      .reduce((a, b) => (colors[b] > colors[a] ? b : a), first);
    const score = (id: string) => (isCurse(id) ? -1 : (CARD_BY_ID[id].color === best ? 10 : 0) + (s.cards[id] ? 0 : 1));
    return [...offer].sort((a, b) => score(b) - score(a))[0];
  };
}

/**
 * Aims at evolutions: takes any evolution, then their materials, then fills the materials' colors.
 * `tag` also stacks cards of one tag (for tag scalers such as the shooting star).
 */
export function evolutionBot(targets: string[], tag?: Tag): Picker {
  const evos = EVOLUTIONS.filter((e) => targets.includes(e.id));
  const materials = evos.flatMap((e) => e.from!);
  const colors = new Set(evos.map((e) => e.color).concat(materials.map((m) => CARD_BY_ID[m].color)));
  return (_s, offer) => {
    const score = (id: string) => {
      if (isEvo(id)) return 100;
      if (materials.includes(id)) return 50;
      if (isCurse(id)) return -1;
      return (tag && CARD_BY_ID[id].tags.includes(tag) ? 30 : 0) + (colors.has(CARD_BY_ID[id].color) ? 10 : 0);
    };
    return [...offer].sort((a, b) => score(b) - score(a))[0];
  };
}

/** Simulate `seconds` of play (one tick a second). Returns the second each layer was first reached. */
export function runBot(s: GameState, seconds: number, picker: Picker): number[] {
  const reached: number[] = [0];
  for (let sec = 0; sec < seconds; sec++) {
    while (s.draft.offer) {
      pick(s, picker(s, s.draft.offer));
      if (picker === noCards) {
        s.cards = {};
        s.draft.extraCharges = 0;
      }
    }
    tick(s, 1);
    const { layer } = layerProgress(s.lit);
    if (reached[layer] === undefined) reached[layer] = sec;
    if (s.lit >= TOTAL_LIGHTS) {
      reached[layer + 1] = sec; // the whole Earth: one past the last layer
      break;
    }
  }
  return reached;
}

/** Seconds until every light is lit (Infinity if not within `limit`). */
export function timeToEarth(s: GameState, picker: Picker, limit = 4 * 3600): number {
  const r = runBot(s, limit, picker);
  return s.lit >= TOTAL_LIGHTS ? r[r.length - 1] : Infinity;
}
