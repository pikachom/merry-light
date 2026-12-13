// Roulettes (docs/cards.md v2 §3).
// Upgrade roulette: picking an owned card again spins 8 cells (each branch twice, a double, a jackpot).
// The player taps stop while the pointer is on a cell; it lands there or one cell either side.
// Gift box: 1 / 3 / 5 random branch upgrades on owned cards, branches one short of awakening twice as likely.

import { BRANCHES, CARDS, type Branch } from '../data/cards';
import { AWAKEN_AT, CHEST_CELLS, CHEST_ODDS, MAX_BRANCH, MAX_POINTS } from '../data/tuning';
import { gain } from './economy';
import { roll } from './field';
import { emit } from './signals';
import type { CardPoints, Cell, GameState } from './state';
import { awake, computeStats, pts } from './stats';

const LAYOUT: Cell[] = ['a', 'b', 'c', 'double', 'a', 'b', 'c', 'jackpot'];
export const CELLS = LAYOUT.length;

export function total(p: CardPoints): number {
  return p.a + p.b + p.c;
}

/** A card can still be upgraded. */
export function canUpgrade(p: CardPoints): boolean {
  return total(p) < MAX_POINTS && BRANCHES.some((b) => p[b] < MAX_BRANCH);
}

/** The branch with the fewest points that can still grow (stands in for a full branch's cells). */
function weakest(p: CardPoints): Branch {
  return BRANCHES.filter((b) => p[b] < MAX_BRANCH).sort((x, y) => p[x] - p[y])[0] ?? 'a';
}

/** Branch the double lands on: the one closest to awakening, else the strongest that can grow. */
function doubleTarget(p: CardPoints): Branch {
  const open = BRANCHES.filter((b) => p[b] < MAX_BRANCH);
  const near = open.filter((b) => p[b] < AWAKEN_AT).sort((x, y) => p[y] - p[x]);
  return near[0] ?? open.sort((x, y) => p[y] - p[x])[0] ?? 'a';
}

/** The 8 cells for a card: cells of a full branch go to the weakest branch instead. */
export function rouletteCells(p: CardPoints): Cell[] {
  return LAYOUT.map((c) => (c === 'a' || c === 'b' || c === 'c') && p[c] >= MAX_BRANCH ? weakest(p) : c);
}

/** Cells to highlight: one point from awakening. */
export function nearAwakening(p: CardPoints): Branch[] {
  return awakeAny(p) ? [] : BRANCHES.filter((b) => p[b] === AWAKEN_AT - 1);
}

const awakeAny = (p: CardPoints) => BRANCHES.some((b) => p[b] >= AWAKEN_AT);

/** Add points to a branch within the caps. Returns how many were added. */
function raise(p: CardPoints, b: Branch, n: number): number {
  const room = Math.min(MAX_BRANCH - p[b], MAX_POINTS - total(p));
  const add = Math.max(0, Math.min(n, room));
  p[b] += add;
  return add;
}

export interface Upgrade {
  card: string;
  /** Points added per branch. */
  gained: Partial<Record<Branch, number>>;
  /** The card awakened with this upgrade. */
  awakened: boolean;
}

/** Apply one cell to a card. */
export function applyCell(s: GameState, id: string, cell: Cell): Upgrade {
  const p = pts(s, id)!;
  const before = awake(s, id);
  const gained: Partial<Record<Branch, number>> = {};
  if (cell === 'jackpot') for (const b of BRANCHES) gained[b] = raise(p, b, 1);
  else if (cell === 'double') {
    const b = doubleTarget(p);
    gained[b] = raise(p, b, 2);
  } else gained[cell] = raise(p, cell, 1);
  const awakened = !before && awake(s, id);
  if (awakened) emit({ type: 'awaken', id });
  return { card: id, gained, awakened };
}

/** Stop the open roulette with the pointer on `aimed`: it lands on aimed ±1 (50% exact). */
export function stopRoulette(s: GameState, aimed: number): { landed: number; cell: Cell; upgrade: Upgrade } | null {
  const r = s.draft.roulette;
  if (!r) return null;
  const v = roll(s);
  const wobble = v < 0.25 ? -1 : v < 0.75 ? 0 : 1;
  const landed = (((aimed + wobble) % CELLS) + CELLS) % CELLS;
  const cell = r.cells[landed];
  const upgrade = applyCell(s, r.card, cell);
  s.draft.roulette = null;
  return { landed, cell, upgrade };
}

/** Odds of a gift box giving 1 / 3 / 5 upgrades: the sleigh guide's B branch moves chance from 1 to 5. */
export function chestOdds(s: GameState): number[] {
  const shift = Math.min(CHEST_ODDS[0], 0.05 * (pts(s, 'sleighGuide')?.b ?? 0));
  return [CHEST_ODDS[0] - shift, CHEST_ODDS[1], CHEST_ODDS[2] + shift];
}

export function rollChest(s: GameState): number {
  const odds = chestOdds(s);
  let v = roll(s);
  for (let i = 0; i < odds.length; i++) {
    if (v < odds[i]) return CHEST_CELLS[i];
    v -= odds[i];
  }
  return CHEST_CELLS[0];
}

export interface ChestResult {
  /** What the 1 / 3 / 5 roulette gave, and the upgrades in all (set bonus included). */
  rolled: number;
  cells: number;
  upgrades: Upgrade[];
  /** Light paid instead when no card could take an upgrade. */
  light: number;
}

/** Open the oldest gift box. */
export function openChest(s: GameState): ChestResult | null {
  if (!s.fx.chests.length) return null;
  const fixed = s.fx.chests.shift()!;
  const st = computeStats(s);
  const rolled = fixed || rollChest(s);
  const cells = rolled + st.set.chestBonus;
  const upgrades: Upgrade[] = [];
  let light = 0;
  for (let k = 0; k < cells; k++) {
    const options: { id: string; b: Branch; w: number }[] = [];
    for (const c of CARDS) {
      const p = pts(s, c.id);
      if (!p || !canUpgrade(p)) continue;
      for (const b of BRANCHES) if (p[b] < MAX_BRANCH) options.push({ id: c.id, b, w: !awakeAny(p) && p[b] === AWAKEN_AT - 1 ? 2 : 1 });
    }
    if (!options.length) {
      const v = st.P * 30 * st.allMult;
      gain(s, v, false);
      light += v;
      continue;
    }
    let v = roll(s) * options.reduce((t, o) => t + o.w, 0);
    let pick = options[0];
    for (const o of options) {
      if (v < o.w) {
        pick = o;
        break;
      }
      v -= o.w;
    }
    upgrades.push(applyCell(s, pick.id, pick.b));
  }
  return { rolled, cells, upgrades, light };
}
