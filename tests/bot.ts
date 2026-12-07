// No-tap players used by the balance tests.
import { pick } from '../src/core/draft';
import { tick } from '../src/core/economy';
import { layerProgress } from '../src/core/network';
import type { GameState } from '../src/core/state';

export type Picker = (s: GameState, offer: string[]) => string;

/** Takes a card but throws its effect away: a run without cards. */
export const noCards: Picker = (_s, offer) => offer[0];

/** Prefers cards in this order. */
export const greedy: Picker = (_s, offer) => {
  const order = ['goldOrnament', 'firstSnow', 'branching', 'longWire', 'goldenRibbon', 'celebrate', 'giftBox', 'doubleTap'];
  return [...offer].sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
};

/** Simulate `seconds` of play. Returns the second each layer was first reached. */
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
  }
  return reached;
}
