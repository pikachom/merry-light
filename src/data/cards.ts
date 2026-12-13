// Card pool v2 (docs/cards.md): 20 cards, four per color, plus 5 evolutions.
// A card adds a verb to the play field (rules in core/verbs.ts). Picking it again spins the upgrade roulette,
// which raises one of its three branches a/b/c; a branch at AWAKEN_AT awakens the card.
// Text: `card.<id>.name`, `card.<id>.desc`, `card.<id>.a|b|c` (branch), `card.<id>.awake` in i18n.

export type CardColor = 'red' | 'green' | 'gold' | 'blue' | 'white';
export type Rarity = 'common' | 'rare' | 'legendary';
export type Branch = 'a' | 'b' | 'c';

export const COLORS: CardColor[] = ['red', 'green', 'gold', 'blue', 'white'];
export const BRANCHES: Branch[] = ['a', 'b', 'c'];

export interface CardDef {
  id: string;
  color: CardColor;
  rarity: Rarity;
  /** Evolutions only: the two cards that must both be awakened. */
  from?: [string, string];
}

export const RARITY_WEIGHT: Record<Rarity, number> = { common: 60, rare: 28, legendary: 9 };

const c = (id: string, color: CardColor, rarity: Rarity): CardDef => ({ id, color, rarity });

export const CARDS: CardDef[] = [
  c('chain', 'red', 'common'),
  c('bigSparkle', 'red', 'common'),
  c('carol', 'red', 'rare'),
  c('santaHand', 'red', 'legendary'),

  c('wire', 'green', 'common'),
  c('celebrate', 'green', 'common'),
  c('crossroads', 'green', 'rare'),
  c('fractal', 'green', 'legendary'),

  c('goldBulb', 'gold', 'common'),
  c('ornament', 'gold', 'common'),
  c('star', 'gold', 'rare'),
  c('piggy', 'gold', 'legendary'),

  c('overload', 'blue', 'common'),
  c('restore', 'blue', 'common'),
  c('tesla', 'blue', 'rare'),
  c('gamble', 'blue', 'legendary'),

  c('firstSnow', 'white', 'common'),
  c('snowmen', 'white', 'rare'),
  c('sleighGuide', 'white', 'common'),
  c('lumi', 'white', 'legendary'),
];

export const EVOLUTIONS: CardDef[] = [
  { id: 'fireworks', color: 'red', rarity: 'legendary', from: ['chain', 'celebrate'] },
  { id: 'sleighRoad', color: 'green', rarity: 'legendary', from: ['wire', 'sleighGuide'] },
  { id: 'goose', color: 'gold', rarity: 'legendary', from: ['piggy', 'goldBulb'] },
  { id: 'festival', color: 'blue', rarity: 'legendary', from: ['overload', 'gamble'] },
  { id: 'blizzard', color: 'white', rarity: 'legendary', from: ['firstSnow', 'snowmen'] },
];

export const ALL_CARDS: CardDef[] = [...CARDS, ...EVOLUTIONS];
export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries(ALL_CARDS.map((d) => [d.id, d]));
