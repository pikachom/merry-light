// Player-model bots for the balance tests (docs/cards.md v2 §7). A bot plays like a person: it notices a target
// only after a reaction time, catches a share of them, fixes a share of flickering bulbs, taps on the beat
// sometimes, draws wires and rests a finger when it owns those cards, vents the fuse box, breaks the piggy bank
// and opens gift boxes.

import { pick } from '../src/core/draft';
import { breakPiggy, piggyCap, piggyMult, tick } from '../src/core/economy';
import { SPARKLY, hold, screenPos, stroke, tapTarget, viewSpan, wireLength } from '../src/core/field';
import { TOTAL_LIGHTS, layerProgress } from '../src/core/network';
import { vent } from '../src/core/power';
import { rand } from '../src/core/rng';
import { CELLS, nearAwakening, openChest, stopRoulette } from '../src/core/roulette';
import type { XY } from '../src/core/signals';
import type { GameState, Target } from '../src/core/state';
import { computeStats, owns } from '../src/core/stats';
import { CARD_BY_ID, EVOLUTIONS, type CardColor } from '../src/data/cards';

export interface Player {
  /** Taps the screen at all (false = idle only: picks cards, nothing else). */
  plays: boolean;
  /** Share of sparkles (and snowflakes, stars) caught. */
  catchRate: number;
  /** Share of flickering bulbs fixed in time (also branch buttons, restore numbers, venting). */
  fixRate: number;
  /** Seconds before a new target is noticed. */
  reaction: number;
  /** Share of sparkle taps that land on the beat. */
  beatRate: number;
}

export const IDLE: Player = { plays: false, catchRate: 0, fixRate: 0, reaction: 1, beatRate: 0 };
export const CASUAL: Player = { plays: true, catchRate: 0.6, fixRate: 0.7, reaction: 0.7, beatRate: 0.4 };
export const SKILLED: Player = { plays: true, catchRate: 0.85, fixRate: 0.9, reaction: 0.45, beatRate: 0.7 };

export type Picker = (s: GameState, offer: string[]) => string;

function dice(seed: number) {
  let r = seed >>> 0;
  return () => {
    const [v, next] = rand(r);
    r = next;
    return v;
  };
}

/** Picks blindly, with its own dice so it does not disturb the game's. */
export function randomBot(seed = 1): Picker {
  const d = dice(seed);
  return (_s, offer) => offer[Math.floor(d() * offer.length)];
}

const isEvo = (id: string) => !!CARD_BY_ID[id].from;

/** Leans on one color (the one it owns most of, `first` to start): evolutions, then new cards of that color, then
 * any new card, then upgrades of that color. */
export function colorBot(first: CardColor = 'red'): Picker {
  return (s, offer) => {
    const count: Record<string, number> = {};
    for (const id of Object.keys(s.cards)) count[CARD_BY_ID[id].color] = (count[CARD_BY_ID[id].color] ?? 0) + 1;
    const best = (Object.keys(count) as CardColor[]).reduce((a, b) => (count[b] > (count[a] ?? 0) ? b : a), first);
    const score = (id: string) =>
      isEvo(id) ? 100 : (s.cards[id] ? 0 : 15) + (CARD_BY_ID[id].color === best ? (s.cards[id] ? 10 : 20) : 0);
    return [...offer].sort((a, b) => score(b) - score(a))[0];
  };
}

/** Aims at evolutions: takes any evolution, then its materials (to awaken them), then their colors. */
export function evolutionBot(targets: string[]): Picker {
  const evos = EVOLUTIONS.filter((e) => targets.includes(e.id));
  const colors = new Set(evos.flatMap((e) => e.from!).map((m) => CARD_BY_ID[m].color));
  return (s, offer) => {
    // Materials matter until their evolution is taken; then it plays like a color bot.
    const aiming = evos.filter((e) => !s.cards[e.id]).flatMap((e) => e.from!);
    const score = (id: string) =>
      isEvo(id) ? 100 : aiming.includes(id) ? 50 : (colors.has(CARD_BY_ID[id].color) ? 10 : 0) + (s.cards[id] ? 0 : 15);
    return [...offer].sort((a, b) => score(b) - score(a))[0];
  };
}

/** Nearest-neighbor path through points, cut at `max` length. */
function wirePath(points: XY[], max: number): XY[] {
  if (!points.length) return [];
  const left = [...points].sort((a, b) => a.x - b.x);
  const path = [left.shift()!];
  let len = 0;
  while (left.length) {
    const last = path[path.length - 1];
    let bi = 0;
    for (let i = 1; i < left.length; i++) {
      if (Math.hypot(left[i].x - last.x, left[i].y - last.y) < Math.hypot(left[bi].x - last.x, left[bi].y - last.y)) bi = i;
    }
    const d = Math.hypot(left[bi].x - last.x, left[bi].y - last.y);
    if (len + d > max) break;
    len += d;
    path.push(left.splice(bi, 1)[0]);
  }
  return path;
}

const RADIUS = 0.06;

/** One bot: decides once per target whether it will catch it, then plays a step. */
export class Bot {
  private decided = new WeakMap<Target, boolean>();
  private d: () => number;
  private ventFor = 0;
  private wireIn = 0;

  constructor(
    readonly player: Player,
    readonly picker: Picker,
    seed = 1,
  ) {
    this.d = dice(seed * 7919 + 13);
  }

  private will(t: Target, rate: number): boolean {
    let v = this.decided.get(t);
    if (v === undefined) {
      v = this.d() < rate;
      this.decided.set(t, v);
    }
    return v;
  }

  step(s: GameState, dt: number) {
    // Menus first: they pause the game.
    for (let guard = 0; guard < 20 && (s.draft.offer || s.draft.roulette); guard++) {
      if (s.draft.offer) pick(s, this.picker(s, s.draft.offer));
      if (s.draft.roulette) {
        // Aim at a cell one point from awakening when there is one, else anywhere.
        const r = s.draft.roulette;
        const near = nearAwakening(s.cards[r.card]);
        const want = r.cells.findIndex((c) => near.includes(c as never));
        stopRoulette(s, this.player.plays && want >= 0 ? want : Math.floor(this.d() * CELLS));
      }
    }
    while (s.fx.chests.length) openChest(s);

    tick(s, dt);
    if (!this.player.plays) return;

    const p = this.player;
    const span = viewSpan(s);
    const now = s.fx.time;

    // Fuse box: vent when hot (takes a second of holding).
    if (computeStats(s).power && s.fx.heat > 0.7 && this.ventFor <= 0 && this.d() < p.fixRate) this.ventFor = 1.05;
    if (this.ventFor > 0) {
      this.ventFor -= dt;
      vent(s, dt);
    }

    // Piggy bank: break near its best multiplier or before it bursts.
    if (owns(s, 'piggy') && (piggyMult(s) >= 4.5 || s.fx.piggy.stored > 0.9 * piggyCap(s, computeStats(s)))) breakPiggy(s);

    const seen = s.field.targets.filter((t) => now - t.born >= p.reaction);
    // Wire: every so often, one stroke through the sparkles it means to catch.
    if (owns(s, 'wire')) {
      this.wireIn -= dt;
      const mine = seen.filter((t) => SPARKLY.has(t.kind) && this.will(t, p.catchRate));
      if (this.wireIn <= 0 && mine.length >= 3) {
        this.wireIn = 1.2;
        stroke(s, wirePath(mine.map((t) => screenPos(t, span)), wireLength(s)), span, RADIUS);
      }
    }
    for (const t of seen) {
      if (!s.field.targets.includes(t)) continue;
      switch (t.kind) {
        case 'sparkle':
        case 'gold':
        case 'big':
          if (owns(s, 'wire') && this.wireIn > 0.4) break; // saving them for the next stroke
          if (this.will(t, p.catchRate)) for (let k = 0; k < 3 && s.field.targets.includes(t); k++) tapTarget(s, t, this.d() < p.beatRate, span);
          break;
        case 'snow':
        case 'star':
          if (this.will(t, p.catchRate * 0.9)) tapTarget(s, t, false, span);
          break;
        case 'goldBulb':
          if (this.will(t, p.catchRate)) for (let k = 0; k < Math.round(6 * dt); k++) tapTarget(s, t, false, span);
          break;
        case 'order':
          if (this.will(t, p.fixRate) && t.hp === s.fx.order) tapTarget(s, t, false, span);
          break;
        case 'sleigh':
        case 'lumi':
          if (this.will(t, Math.min(1, p.catchRate + 0.15))) tapTarget(s, t, false, span);
          break;
        default:
          if (this.will(t, p.fixRate)) tapTarget(s, t, false, span);
      }
    }
    // Santa's hand: a resting finger on a sparkle it let go.
    if (owns(s, 'santaHand')) {
      const rest = s.field.targets.find((t) => SPARKLY.has(t.kind));
      if (rest) hold(s, dt, screenPos(rest, span), span);
    }
  }
}

/** Simulate up to `seconds` of play. Returns the second each layer was first reached (one past the last = Earth lit). */
export function runBot(s: GameState, seconds: number, player: Player, picker: Picker, seed = 1, dt = 0.25): number[] {
  const bot = new Bot(player, picker, seed);
  const reached: number[] = [0];
  const steps = seconds / dt;
  for (let i = 0; i < steps; i++) {
    bot.step(s, dt);
    const sec = s.fx.time;
    const { layer } = layerProgress(s.lit);
    if (reached[layer] === undefined) reached[layer] = sec;
    if (s.lit >= TOTAL_LIGHTS) {
      reached[layer + 1] = sec;
      break;
    }
  }
  return reached;
}

/** Game seconds until every light is lit (Infinity if not within `limit`). */
export function timeToEarth(s: GameState, player: Player, picker: Picker, limit = 4 * 3600, seed = 1): number {
  const r = runBot(s, limit, player, picker, seed);
  return s.lit >= TOTAL_LIGHTS ? r[r.length - 1] : Infinity;
}
