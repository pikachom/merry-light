// Upgrade roulette and gift box sheets (docs/cards.md v2 §3). While either is showing the game stays paused.
// Roulette: 8 cells around the card; the pointer runs until the player taps stop, then slows down one full lap
// and lands on the aimed cell or one beside it (the core decides). Gift box: a 1 / 3 / 5 reel, then the list
// of upgrades it gave.

import { CELLS, nearAwakening, openChest, stopRoulette, type ChestResult, type Upgrade } from '../core/roulette';
import type { Cell, GameState } from '../core/state';
import { BRANCHES, CARD_BY_ID, type Branch } from '../data/cards';
import { CHEST_CELLS } from '../data/tuning';
import { t } from '../i18n';
import { GLYPH } from './cards';
import { el } from './dom';
import { fmt } from './format';

/** Pointer speed while spinning (cells per second) and the time it takes to slow down. */
const SPIN_CPS = 9;
const SETTLE_SEC = 1.6;

const cellText = (c: Cell) => (c === 'double' ? t('roulette.double') : c === 'jackpot' ? t('roulette.jackpot') : t(`branch.${c}`));

export function upgradeText(u: Upgrade): string {
  const name = t(`card.${u.card}.name`);
  const parts = (Object.entries(u.gained) as [Branch, number][]).filter(([, n]) => n > 0).map(([b, n]) => `${t(`branch.${b}`)}+${n}`);
  return `${name} ${parts.join(' ') || '—'}${u.awakened ? ` · ${t('card.awake')}!` : ''}`;
}

interface Hooks {
  sound(kind: 'tick' | 'stop' | 'jackpot' | 'awaken' | 'chest'): void;
  /** The sheet closed: the game may go on (and open the next offer). */
  done(): void;
}

export class RouletteSheet {
  readonly root = el('div', 'sheet roulette');
  private box = el('div', 'sheet-box roulette-box');
  private title = el('div', 'sheet-title');
  private wheel = el('div', 'wheel');
  private hub = el('div', 'wheel-hub');
  private legend = el('div', 'roulette-legend');
  private result = el('div', 'roulette-result');
  private btn = el('button', 'btn gold roulette-btn');
  private cells: HTMLElement[] = [];
  private mode: 'idle' | 'spin' | 'settle' | 'shown' = 'idle';
  private pos = 0;
  private from = 0;
  private to = 0;
  private t0 = 0;
  private lastCell = -1;
  private outcome: { landed: number; cell: Cell; upgrade: Upgrade } | null = null;
  private card = '';

  constructor(
    private state: () => GameState,
    private hooks: Hooks,
  ) {
    this.box.append(this.title, el('div', 'muted', t('roulette.sub')), this.wheel, this.legend, this.result, this.btn);
    this.root.append(this.box);
    this.btn.addEventListener('click', () => this.press());
  }

  /** Showing (the game stays paused until it closes). */
  get busy() {
    return this.mode !== 'idle';
  }

  /** Call every frame. */
  sync(nowSec: number) {
    const s = this.state();
    if (this.mode === 'idle' && s.draft.roulette) this.open(s, nowSec);
    if (this.mode === 'spin') this.pos = this.from + (nowSec - this.t0) * SPIN_CPS;
    if (this.mode === 'settle') {
      const k = Math.min(1, (nowSec - this.t0) / SETTLE_SEC);
      const ease = 1 - Math.pow(1 - k, 3);
      this.pos = this.from + (this.to - this.from) * ease;
      if (k >= 1) this.reveal();
    }
    if (this.mode === 'spin' || this.mode === 'settle') {
      const i = ((Math.floor(this.pos + 0.5) % CELLS) + CELLS) % CELLS;
      if (i !== this.lastCell) {
        this.lastCell = i;
        this.cells.forEach((c, j) => c.classList.toggle('on', j === i));
        this.hooks.sound('tick');
      }
    }
  }

  private open(s: GameState, nowSec: number) {
    const r = s.draft.roulette!;
    this.card = r.card;
    const def = CARD_BY_ID[r.card];
    const p = s.cards[r.card];
    const near = nearAwakening(p);
    this.title.textContent = t('roulette.title', { name: t(`card.${r.card}.name`) });
    this.hub.className = `wheel-hub c-${def.color}`;
    this.hub.textContent = GLYPH[def.color];
    this.cells = r.cells.map((c, i) => {
      const a = (i / CELLS) * Math.PI * 2 - Math.PI / 2;
      const cell = el('div', `wheel-cell k-${c}${near.includes(c as Branch) ? ' near' : ''}`, cellText(c));
      cell.style.left = `${50 + Math.cos(a) * 38}%`;
      cell.style.top = `${50 + Math.sin(a) * 38}%`;
      return cell;
    });
    this.wheel.replaceChildren(this.hub, ...this.cells);
    this.legend.replaceChildren(
      ...BRANCHES.map((b) =>
        el('div', `legend-row${near.includes(b) ? ' near' : ''}`, `${t(`branch.${b}`)} ${p[b]} · ${t(`card.${r.card}.${b}`)}`),
      ),
      el('div', 'legend-row awake', `${t('card.awakeHint')} · ${t(`card.${r.card}.awake`)}`),
    );
    this.result.textContent = '';
    this.btn.textContent = t('roulette.stop');
    this.mode = 'spin';
    this.from = Math.floor(Math.random() * CELLS);
    this.t0 = nowSec;
    this.root.classList.add('open');
  }

  private press() {
    if (this.mode === 'spin') {
      const aimed = ((Math.floor(this.pos + 0.5) % CELLS) + CELLS) % CELLS;
      this.outcome = stopRoulette(this.state(), aimed);
      if (!this.outcome) return this.close();
      this.hooks.sound('stop');
      // Slow down over one more lap and land on the outcome.
      this.from = this.pos;
      let to = Math.floor(this.pos) + CELLS;
      while (((to % CELLS) + CELLS) % CELLS !== this.outcome.landed) to++;
      this.to = to;
      this.t0 = performance.now() / 1000;
      this.mode = 'settle';
      this.btn.disabled = true;
    } else if (this.mode === 'shown') this.close();
  }

  private reveal() {
    const o = this.outcome!;
    this.mode = 'shown';
    this.btn.disabled = false;
    this.btn.textContent = t('roulette.ok');
    this.cells[o.landed]?.classList.add('won');
    const text =
      o.cell === 'jackpot'
        ? t('roulette.resultJackpot')
        : upgradeText(o.upgrade);
    this.result.textContent = o.upgrade.awakened ? `${text}\n${t('roulette.awakened', { name: t(`card.${this.card}.name`) })}` : text;
    this.result.classList.toggle('awake', o.upgrade.awakened);
    this.hooks.sound(o.upgrade.awakened ? 'awaken' : o.cell === 'jackpot' ? 'jackpot' : 'stop');
  }

  private close() {
    this.mode = 'idle';
    this.outcome = null;
    this.root.classList.remove('open');
    this.hooks.done();
  }
}

export class ChestSheet {
  readonly root = el('div', 'sheet chest');
  private box = el('div', 'sheet-box chest-box');
  private reel = el('div', 'chest-reel');
  private list = el('div', 'chest-list');
  private btn = el('button', 'btn gold');
  private slots = CHEST_CELLS.map((n) => el('div', 'chest-slot', t('chest.cells', { n })));
  private mode: 'idle' | 'spin' | 'shown' = 'idle';
  private t0 = 0;
  private res: ChestResult | null = null;
  private last = -1;

  constructor(
    private state: () => GameState,
    private hooks: Hooks,
  ) {
    this.reel.append(...this.slots);
    this.box.append(el('div', 'sheet-title', t('chest.title')), this.reel, this.list, this.btn);
    this.root.append(this.box);
    this.btn.addEventListener('click', () => this.mode === 'shown' && this.close());
  }

  get busy() {
    return this.mode !== 'idle';
  }

  /** Open the oldest box now. */
  open(nowSec: number) {
    if (this.busy) return;
    this.res = openChest(this.state());
    if (!this.res) return;
    this.hooks.sound('chest');
    this.mode = 'spin';
    this.t0 = nowSec;
    this.list.replaceChildren();
    this.btn.textContent = t('chest.ok');
    this.btn.disabled = true;
    this.slots.forEach((s) => s.classList.remove('on', 'won'));
    this.root.classList.add('open');
  }

  sync(nowSec: number) {
    if (this.mode !== 'spin' || !this.res) return;
    const k = Math.min(1, (nowSec - this.t0) / 1.4);
    // Step through the slots, slowing down, and stop on the result.
    const found = CHEST_CELLS.indexOf(this.res.rolled);
    const target = found >= 0 ? found : CHEST_CELLS.length - 1;
    const steps = 9 + target;
    const i = Math.floor((1 - Math.pow(1 - k, 2)) * steps) % CHEST_CELLS.length;
    if (i !== this.last) {
      this.last = i;
      this.slots.forEach((s, j) => s.classList.toggle('on', j === i));
      this.hooks.sound('tick');
    }
    if (k >= 1) {
      this.mode = 'shown';
      this.slots.forEach((s, j) => s.classList.toggle('won', j === target));
      const rows = this.res.upgrades.map((u) => el('div', `chest-row${u.awakened ? ' awake' : ''}`, upgradeText(u)));
      if (this.res.light > 0) rows.push(el('div', 'chest-row', t('chest.light', { v: fmt(this.res.light) })));
      this.list.replaceChildren(...rows);
      this.btn.disabled = false;
      if (this.res.upgrades.some((u) => u.awakened)) this.hooks.sound('awaken');
      else if (this.res.cells >= 5) this.hooks.sound('jackpot');
    }
  }

  private close() {
    this.mode = 'idle';
    this.root.classList.remove('open');
    this.hooks.done();
  }
}
