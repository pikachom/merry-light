// Card offer sheet: slides up from the bottom while a pick is open (the game is paused meanwhile).
// Shows whatever `state.draft.offer` holds; picking calls back into the game.
// Curses get a red frame and show their cost first; evolutions show a badge and the two cards they merge.

import { CARD_BY_ID, type CardColor } from '../data/cards';
import type { GameState } from '../core/state';
import { t } from '../i18n';
import { el } from './dom';

/** Stand-in art until the card illustrations arrive (S4). */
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
    this.row.replaceChildren(...offer.map((id) => this.card(id, s.cards[id] ?? 0)));
    this.row.dataset.count = String(offer.length);
    this.root.classList.add('open');
  }

  private card(id: string, level: number) {
    const def = CARD_BY_ID[id];
    const next = level + 1;
    const evolution = !!def.from;
    const b = el('button', `card c-${def.color} r-${def.rarity}${evolution ? ' evo' : ''}`);
    b.dataset.id = id;
    const top = el('div', 'card-top');
    const lv = evolution ? t('card.evolve') : level ? t('card.lv', { a: level, b: next }) : t('card.new');
    top.append(el('span', 'card-rarity', t(`rarity.${def.rarity}`)), el('span', 'card-lv', lv));
    const art = el('div', 'card-art');
    art.append(el('span', 'card-glyph', GLYPH[def.color]));
    if (evolution) art.append(el('span', 'card-badge', t('card.evolve')));
    const tags = el('div', 'card-tags');
    for (const tag of def.tags) tags.append(el('span', 'card-tag', `#${t(`tag.${tag}`)}`));
    const desc = el('div', 'card-desc');
    if (def.rarity === 'curse') desc.append(el('span', 'card-cost', `${t('card.cost')} `));
    desc.append(t(`card.${id}.desc`, def.desc(evolution ? 1 : next)));
    const parts: HTMLElement[] = [top, art, el('div', 'card-name', t(`card.${id}.name`))];
    if (def.from) parts.push(el('div', 'card-from', t('card.from', { a: t(`card.${def.from[0]}.name`), b: t(`card.${def.from[1]}.name`) })));
    b.append(...parts, tags, desc);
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
