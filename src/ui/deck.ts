// "My cards" sheet: owned cards by color with their branch points, color-set progress (2/4 and rainbow), and evolutions.

import { readyEvolutions } from '../core/draft';
import type { GameState } from '../core/state';
import { awake, colorCounts } from '../core/stats';
import { BRANCHES, CARDS, COLORS, EVOLUTIONS } from '../data/cards';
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
    const colors = colorCounts(s);
    const owned = (id: string) => !!s.cards[id];
    const out: HTMLElement[] = [];

    out.push(el('div', 'deck-head', t('deck.sets')));
    for (const color of COLORS) {
      const n = colors[color];
      const row = el('div', `deck-set c-${color}`);
      row.append(el('span', 'deck-glyph', GLYPH[color]), el('span', 'deck-color', `${t(`color.${color}`)} ${n}`));
      const tiers = el('div', 'deck-tiers');
      SET_TIERS.forEach((need, i) => tiers.append(el('span', `deck-tier${n >= need ? ' on' : ''}`, `${need} ${t(`set.${color}.${i}`)}`)));
      row.append(tiers);
      const cards = el('div', 'deck-cards');
      for (const c of CARDS) {
        if (c.color !== color || !owned(c.id)) continue;
        const p = s.cards[c.id];
        const pts = BRANCHES.map((b) => `${t(`branch.${b}`)}${p[b]}`).join(' ');
        cards.append(el('span', `deck-card r-${c.rarity}${awake(s, c.id) ? ' awake' : ''}`, `${t(`card.${c.id}.name`)} ${pts}`));
      }
      row.append(cards);
      out.push(row);
    }
    const rainbow = COLORS.every((c) => colors[c] > 0);
    out.push(el('div', `deck-tier rainbow${rainbow ? ' on' : ''}`, t('set.rainbow')));

    out.push(el('div', 'deck-head', t('deck.evolutions')));
    const ready = new Set(readyEvolutions(s).map((e) => e.id));
    for (const e of EVOLUTIONS) {
      const [a, b] = e.from!;
      const state = owned(e.id) ? 'owned' : ready.has(e.id) ? 'ready' : '';
      const row = el('div', `deck-evo c-${e.color} ${state}`);
      const lv = (id: string) => `${t(`card.${id}.name`)} ${awake(s, id) ? t('card.awake') : owned(id) ? '…' : '—'}`;
      row.append(
        el('span', 'deck-evo-name', t(`card.${e.id}.name`)),
        el('span', 'deck-evo-from', state === 'owned' ? t('deck.owned') : state === 'ready' ? t('deck.ready') : `${lv(a)} + ${lv(b)}`),
      );
      out.push(row);
    }
    if (!Object.keys(s.cards).length) out.unshift(el('div', 'muted', t('deck.empty')));
    this.body.replaceChildren(...out);
  }
}
