// Card offer sheet: slides up from the bottom while a pick is open (the game is paused meanwhile).
// Shows whatever `state.draft.offer` holds; picking calls back into the game.
// A new card shows what it does; an owned one shows its branch points (picking it spins the upgrade roulette);
// evolutions show a badge and the two cards they merge.

import { BRANCHES, CARD_BY_ID, type CardColor } from '../data/cards';
import { AWAKEN_AT } from '../data/tuning';
import type { GameState } from '../core/state';
import { t } from '../i18n';
import { el } from './dom';

/** Stand-in art until the card illustrations arrive (S5). */
export const GLYPH: Record<CardColor, string> = { red: '♦', green: '✚', gold: '★', blue: '⚡', white: '❄' };

const PICK_ANIM_MS = 260;

export class CardPopup {
  readonly root = el('div', 'cards');
  private title = el('div', 'cards-title', t('draft.title'));
  private sub = el('div', 'cards-sub');
  private row = el('div', 'cards-row');
  private key = '';
  private busy = false;

  constructor(private onPick: (id: string) => void) {
    const head = el('div', 'cards-head');
    head.append(this.title, this.sub);
    this.root.append(head, this.row);
  }

  /** Call every frame; rebuilds only when the offer changes. */
  sync(s: GameState) {
    const offer = s.draft.offer;
    const key = offer ? `${s.draft.picks}:${offer.join(',')}` : '';
    if (key === this.key || this.busy) return;
    this.key = key;
    if (!offer) {
      this.root.classList.remove('open');
      return;
    }
    const evo = offer.some((id) => CARD_BY_ID[id]?.from);
    this.title.textContent = evo ? t('draft.evolution') : t('draft.title');
    this.sub.textContent = s.draft.pending > 1 ? `${t('draft.sub')} · ${t('draft.more', { n: s.draft.pending })}` : t('draft.sub');
    this.row.replaceChildren(...offer.map((id) => this.card(id, s)));
    this.row.dataset.count = String(offer.length);
    this.root.classList.add('open');
  }

  private card(id: string, s: GameState) {
    const def = CARD_BY_ID[id];
    const owned = s.cards[id];
    const evolution = !!def.from;
    const b = el('button', `card c-${def.color} r-${def.rarity}${evolution ? ' evo' : ''}${owned ? ' up' : ''}`);
    b.dataset.id = id;
    const top = el('div', 'card-top');
    const tag = evolution ? t('card.evolve') : owned ? t('card.up') : t('card.new');
    top.append(el('span', 'card-rarity', t(`rarity.${def.rarity}`)), el('span', 'card-lv', tag));
    const art = el('div', 'card-art');
    art.append(el('span', 'card-glyph', GLYPH[def.color]));
    if (evolution) art.append(el('span', 'card-badge', t('card.evolve')));
    const parts: HTMLElement[] = [top, art, el('div', 'card-name', t(`card.${id}.name`))];
    if (def.from) parts.push(el('div', 'card-from', t('card.from', { a: t(`card.${def.from[0]}.name`), b: t(`card.${def.from[1]}.name`) })));
    if (owned) {
      // An owned card: its branches (the roulette will raise one of them).
      const pts = el('div', 'card-points');
      for (const br of BRANCHES) pts.append(el('span', `card-pt${owned[br] >= AWAKEN_AT ? ' awake' : ''}`, `${t(`branch.${br}`)}${owned[br]}`));
      parts.push(pts, el('div', 'card-desc', t('roulette.sub')));
    } else parts.push(el('div', 'card-desc', t(`card.${id}.desc`)));
    b.append(...parts);
    b.addEventListener('click', () => this.choose(b, id));
    return b;
  }

  private choose(b: HTMLElement, id: string) {
    if (this.busy) return;
    this.busy = true;
    for (const c of this.row.children) c.classList.add(c === b ? 'picked' : 'dropped');
    setTimeout(() => {
      this.busy = false;
      this.onPick(id);
    }, PICK_ANIM_MS);
  }
}
