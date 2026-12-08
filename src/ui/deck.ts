// "My cards" sheet: owned cards by color, color-set progress (2/4/6 and rainbow), and evolutions.

import { readyEvolutions } from '../core/draft';
import type { GameState } from '../core/state';
import { cardCtx } from '../core/stats';
import { CARDS, COLORS, EVOLUTIONS } from '../data/cards';
import { SET_TIERS } from '../data/sets';
import { t } from '../i18n';
import { GLYPH } from './cards';
import { el } from './dom';

export class DeckSheet {
  readonly root = el('div', 'sheet deck');
  private box = el('div', 'sheet-box deck-box');
  private body = el('div', 'deck-body');

  constructor() {
    const close = el('button', 'btn', t('deck.close'));
    this.box.append(el('div', 'sheet-title', t('deck.title')), this.body, close);
    this.root.append(this.box);
    close.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
  }

  open(s: GameState) {
    this.render(s);
    this.root.classList.add('open');
  }

  close() {
    this.root.classList.remove('open');
  }

  private render(s: GameState) {
    const ctx = cardCtx(s);
    const owned = (id: string) => (s.cards[id] ?? 0) > 0;
    const out: HTMLElement[] = [];

    out.push(el('div', 'deck-head', t('deck.sets')));
    for (const color of COLORS) {
      const n = ctx.colors[color];
      const row = el('div', `deck-set c-${color}`);
      row.append(el('span', 'deck-glyph', GLYPH[color]), el('span', 'deck-color', `${t(`color.${color}`)} ${n}`));
      const tiers = el('div', 'deck-tiers');
      SET_TIERS.forEach((need, i) => tiers.append(el('span', `deck-tier${n >= need ? ' on' : ''}`, `${need} ${t(`set.${color}.${i}`)}`)));
      row.append(tiers);
      const cards = el('div', 'deck-cards');
      for (const c of CARDS) {
        if (c.color !== color || !owned(c.id)) continue;
        cards.append(el('span', `deck-card r-${c.rarity}`, `${t(`card.${c.id}.name`)} Lv${s.cards[c.id]}`));
      }
      row.append(cards);
      out.push(row);
    }
    const rainbow = COLORS.every((c) => ctx.colors[c] > 0);
    out.push(el('div', `deck-tier rainbow${rainbow ? ' on' : ''}`, t('set.rainbow')));

    out.push(el('div', 'deck-head', t('deck.evolutions')));
    const ready = new Set(readyEvolutions(s).map((e) => e.id));
    for (const e of EVOLUTIONS) {
      const [a, b] = e.from!;
      const state = owned(e.id) ? 'owned' : ready.has(e.id) ? 'ready' : '';
      const row = el('div', `deck-evo c-${e.color} ${state}`);
      const lv = (id: string) => `${t(`card.${id}.name`)} Lv${s.cards[id] ?? 0}/3`;
      row.append(
        el('span', 'deck-evo-name', t(`card.${e.id}.name`)),
        el('span', 'deck-evo-from', state === 'owned' ? t('deck.owned') : state === 'ready' ? t('deck.ready') : `${lv(a)} + ${lv(b)}`),
      );
      out.push(row);
    }
    if (!Object.values(s.cards).some((lv) => lv > 0)) out.unshift(el('div', 'muted', t('deck.empty')));
    this.body.replaceChildren(...out);
  }
}
