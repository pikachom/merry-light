// The play field (docs/cards.md v2 §1–2): sparkles, flickering bulbs and visitors to tap, and what each card
// adds to them. Tapping empty space does nothing; light comes from catching things.
//
// Coordinates. Bulb-bound targets (sparkles, flickers, golden bulbs, branch buttons, restore numbers) keep world
// coordinates so they stay on their bulb while the camera zooms out. Everything else (`rel`) lives in screen units:
// 0,0 is the screen center and 1 is the screen's shorter side. A view `span` (world units across the shorter side)
// converts one to the other; the core uses the automatic view, the app passes the camera's actual one.

import { LAYERS } from '../data/layers';
import {
  AWAKEN_AT,
  BURST_CAP,
  DARK_SEC,
  DEFAULT_ASPECT,
  FLICKER_EVERY,
  FLICKER_LIFE,
  FLICKER_REWARD_SEC,
  GUIDE_CHEST_CHANCE,
  MAX_SPARKLES,
  SLEIGH_CHEST_CHANCE,
  SLEIGH_EVERY,
  SLEIGH_REWARD_SEC,
  SLEIGH_SEC,
  SNOW_EVERY,
  SNOW_LIFE,
  SNOW_RATE,
  SNOW_SEC,
  SNOW_VALUE,
  SPAWN_JITTER,
} from '../data/tuning';
import { gain } from './economy';
import { openOffer } from './draft';
import { buildNetwork, layerProgress, TOTAL_LIGHTS } from './network';
import { blackout, endBlackout } from './power';
import { rand } from './rng';
import { emit, type XY } from './signals';
import type { GameState, Target, TargetKind } from './state';
import { awake, br, computeStats, owns, pts, type Stats } from './stats';
import { autoSpan } from './view';

/** Kinds that count as sparkles (spawn cap, chains, strokes, Santa's hand). */
export const SPARKLY: ReadonlySet<TargetKind> = new Set(['sparkle', 'gold', 'big']);

/** How long the visitors stay. */
const STAR_SEC = 3;
const LUMI_SEC = 6;
const LUMI_EVERY = 300;
/** Golden bulb: sparkles in its pot, and taps to empty it. */
export const GOLD_TAPS = 20;
const GOLD_POT = 8;
const WIRE_FREE_SEC = 10;
/** Timers that only count down (set by a card when it fires). */
const COOLDOWNS = ['road', 'wireFree'];
/** Spread of a burst of sparkles around a point (screen units). */
const SPREAD = 0.12;

export function roll(s: GameState): number {
  const [v, next] = rand(s.rng);
  s.rng = next;
  return v;
}

/** Half the screen in screen units: the shorter side is 1. */
export function extents(s: GameState): { hx: number; hy: number } {
  const a = s.field.aspect || DEFAULT_ASPECT;
  return { hx: 0.5 * Math.max(1, 1 / a), hy: 0.5 * Math.max(a, 1) };
}

export function viewSpan(s: GameState): number {
  return autoSpan(s.lit, buildNetwork(s.seed));
}

export function screenPos(t: Target, span: number): XY {
  return t.rel ? { x: t.x, y: t.y } : { x: t.x / span, y: t.y / span };
}

function moveTo(t: Target, p: XY, span: number) {
  t.x = t.rel ? p.x : p.x * span;
  t.y = t.rel ? p.y : p.y * span;
}

const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

function sparklyCount(s: GameState): number {
  let n = 0;
  for (const t of s.field.targets) if (SPARKLY.has(t.kind)) n++;
  return n;
}

interface SpawnOpts {
  rel?: boolean;
  vx?: number;
  vy?: number;
  life?: number;
  hp?: number;
  node?: number;
  mult?: number;
  /** Sparkle cap for this spawn (natural spawns use MAX_SPARKLES, bursts BURST_CAP). */
  cap?: number;
}

export function spawn(s: GameState, kind: TargetKind, x: number, y: number, o: SpawnOpts = {}): Target | null {
  const f = s.field;
  if (SPARKLY.has(kind) && sparklyCount(s) >= (o.cap ?? MAX_SPARKLES)) return null;
  const t: Target = {
    id: f.nextId++,
    kind,
    x,
    y,
    rel: o.rel ?? false,
    vx: o.vx ?? 0,
    vy: o.vy ?? 0,
    born: s.fx.time,
    life: o.life ?? 3,
    hp: o.hp ?? 0,
    node: o.node ?? -1,
    mult: o.mult ?? 1,
    pull: 0,
  };
  f.targets.push(t);
  return t;
}

export function removeTarget(s: GameState, t: Target) {
  const i = s.field.targets.indexOf(t);
  if (i >= 0) s.field.targets.splice(i, 1);
}

/** A random lit, working bulb near the growing edge of the network (the last 60 lights). */
function pickBulb(s: GameState, free = false): number {
  const lo = Math.max(0, s.lit - 60);
  for (let tries = 0; tries < 8; tries++) {
    const i = lo + Math.floor(roll(s) * (s.lit - lo));
    if (s.field.dark[i]) continue;
    if (free && s.field.targets.some((t) => t.node === i && !SPARKLY.has(t.kind))) continue;
    return i;
  }
  return -1;
}

/** A random spot on screen, clear of the HUD at the top and the card tray at the bottom. */
function randomSpot(s: GameState): XY {
  const { hx, hy } = extents(s);
  return { x: (roll(s) * 2 - 1) * (hx - 0.08), y: -hy + 0.16 + roll(s) * (2 * hy - 0.32) };
}

/** A sparkle kind as the cards make it: some are gold (ornament), some big (big sparkle). */
function sparkleKind(s: GameState): { kind: TargetKind; hp: number } {
  const ornament = s.cards.ornament;
  if (ornament && roll(s) < 0.05 + 0.015 * ornament.a) return { kind: 'gold', hp: 0 };
  const big = s.cards.bigSparkle;
  if (big && roll(s) < 0.08 + 0.03 * big.a) return { kind: 'big', hp: Math.max(1, 3 - big.c) };
  return { kind: 'sparkle', hp: 0 };
}

/** A natural sparkle on a bulb. */
function spawnSparkle(s: GameState, st: Stats, span: number) {
  const i = pickBulb(s);
  if (i < 0) return;
  const n = buildNetwork(s.seed)[i];
  const j = SPAWN_JITTER * span;
  const { kind, hp } = sparkleKind(s);
  spawn(s, kind, n.x + (roll(s) * 2 - 1) * j, n.y + (roll(s) * 2 - 1) * j, { life: st.life, hp, node: i });
}

/** `n` sparkles scattered around a screen point (bursts from cards). */
export function burst(
  s: GameState,
  at: XY,
  n: number,
  o: { kind?: TargetKind; mult?: number; life?: number; spread?: number; cap?: number } = {},
) {
  const st = computeStats(s);
  const { hx, hy } = extents(s);
  const spread = o.spread ?? SPREAD;
  for (let k = 0; k < n; k++) {
    const a = roll(s) * Math.PI * 2;
    const r = spread * (0.3 + 0.7 * roll(s));
    const x = Math.max(-hx + 0.05, Math.min(hx - 0.05, at.x + Math.cos(a) * r));
    const y = Math.max(-hy + 0.12, Math.min(hy - 0.1, at.y + Math.sin(a) * r));
    const kind = o.kind ?? 'sparkle';
    spawn(s, kind, x, y, {
      rel: true,
      life: o.life ?? st.life,
      mult: o.mult,
      hp: kind === 'big' ? Math.max(1, 3 - br(s, 'bigSparkle', 'c')) : 0,
      cap: o.cap ?? BURST_CAP,
    });
  }
}

/** Sparkles in a ring around the center: the fractal tree's frenzy. */
export function ring(s: GameState) {
  const p = pts(s, 'fractal');
  const n = 12 + 6 * (p?.b ?? 0);
  const st = computeStats(s);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    spawn(s, 'sparkle', Math.cos(a) * 0.3, Math.sin(a) * 0.3, { rel: true, life: st.life + 2, cap: BURST_CAP + n });
  }
  s.fx.buffs.frenzy = 5;
  s.fx.ringAgain = awake(s, 'fractal');
  emit({ type: 'ring' });
}

// ── value ──

/** Light for catching a target, before tap-specific multipliers (crit, chains, strokes). */
export function baseValue(s: GameState, t: Target, st: Stats): number {
  switch (t.kind) {
    case 'sparkle':
      return st.sparkleValue * t.mult;
    case 'gold':
      return st.sparkleValue * t.mult * (5 + br(s, 'ornament', 'b'));
    case 'big':
      return st.sparkleValue * t.mult * (3 + br(s, 'bigSparkle', 'b'));
    case 'snow':
      return st.sparkleValue * SNOW_VALUE * (1 + 0.4 * br(s, 'firstSnow', 'b'));
    case 'flicker':
      return st.P * FLICKER_REWARD_SEC * st.allMult * st.set.fixMult * st.tapMult;
    default:
      return 0;
  }
}

function caught(s: GameState) {
  s.hintDone = true;
}

/** Catch a sparkle-type target: light, plus what the red and gold cards do on every pop. */
function pop(s: GameState, t: Target, st: Stats, span: number, mult = 1, crit = false): number {
  if (!s.field.targets.includes(t)) return 0;
  removeTarget(s, t);
  const at = screenPos(t, span);
  const value = baseValue(s, t, st) * mult;
  gain(s, value);
  caught(s);
  emit({ type: 'harvest', kind: t.kind, value, at, crit });
  // Big sparkle awakened: a big one bursts into five small ones.
  if (t.kind === 'big' && awake(s, 'bigSparkle')) burst(s, at, 5);
  // Ornament awakened: a gold sparkle gilds its neighbors.
  if (t.kind === 'gold' && awake(s, 'ornament')) {
    for (const o of s.field.targets) if (o.kind === 'sparkle' && dist(screenPos(o, span), at) < 0.2) o.kind = 'gold';
  }
  return value;
}

/** Catch every sparkle on the field. */
export function harvestAll(s: GameState, mult = 1, span = viewSpan(s)): number {
  const st = computeStats(s);
  let total = 0;
  for (const t of s.field.targets.filter((o) => SPARKLY.has(o.kind))) total += pop(s, t, st, span, mult);
  return total;
}

/** Chain firecracker: sparkles near a popped one pop too, ring by ring. */
function chainFrom(s: GameState, at: XY, st: Stats, span: number): number {
  const p = pts(s, 'chain');
  if (!p) return 0;
  const radius = p.a >= AWAKEN_AT ? 0.5 : 0.12 * (1 + 0.25 * p.a);
  const depth = 1 + p.b;
  let front = [at];
  const hit: Target[] = [];
  for (let d = 0; d < depth && front.length; d++) {
    const next: XY[] = [];
    for (const t of s.field.targets) {
      if (!SPARKLY.has(t.kind) || hit.includes(t)) continue;
      const q = screenPos(t, span);
      if (front.some((f) => dist(f, q) <= radius)) {
        hit.push(t);
        next.push(q);
      }
    }
    front = next;
  }
  if (!hit.length) return 0;
  const mult = (1 + 0.15 * p.c) * (p.c >= AWAKEN_AT && hit.length >= 5 ? 2 : 1);
  let total = 0;
  for (const t of hit) total += pop(s, t, st, span, mult);
  emit({ type: 'chain', n: hit.length, at });
  // Awakened depth: every chained pop leaves a new sparkle behind.
  if (p.b >= AWAKEN_AT) for (let k = 0; k < hit.length; k++) spawnSparkle(s, st, span);
  return total;
}

/** Fix a flickering bulb: light, and Tesla's lightning to the nearest targets. */
function fix(s: GameState, t: Target, st: Stats, span: number, zap = true): number {
  if (!s.field.targets.includes(t)) return 0;
  removeTarget(s, t);
  const at = screenPos(t, span);
  const value = baseValue(s, t, st);
  gain(s, value);
  caught(s);
  emit({ type: 'fix', value, at });
  const tesla = pts(s, 'tesla');
  if (!zap || !tesla) return value;
  const reach = 0.25 * (1 + 0.3 * tesla.b);
  const near = s.field.targets
    .filter((o) => SPARKLY.has(o.kind) || o.kind === 'flicker')
    .map((o) => ({ o, d: dist(screenPos(o, span), at) }))
    .filter((e) => e.d <= reach)
    .sort((x, y) => x.d - y.d)
    .slice(0, 2 + tesla.a);
  if (!near.length) return value;
  emit({ type: 'zap', from: at, to: near.map((e) => screenPos(e.o, span)) });
  let total = value;
  for (const { o } of near) {
    total += o.kind === 'flicker' ? fix(s, o, st, span, false) : pop(s, o, st, span, 1 + 0.4 * tesla.c);
    if (awake(s, 'tesla')) spawnSparkle(s, st, span);
  }
  return total;
}

/** A free light (branch button, long wire stroke). */
export function freeLight(s: GameState, at: XY) {
  if (s.lit >= TOTAL_LIGHTS) return;
  s.lit += 1;
  const now = layerProgress(s.lit);
  emit({ type: 'free', at });
  emit({ type: 'connect', n: 1, layer: now.layer, progress: now.progress });
  onLight(s, s.lit - 1, true);
}

// ── tapping ──

/** The target under a point (screen units), within `radius`; the nearest wins. */
export function hitTest(s: GameState, p: XY, span: number, radius: number): Target | null {
  let best: Target | null = null;
  let bestD = radius;
  for (const t of s.field.targets) {
    const d = dist(screenPos(t, span), p);
    if (d <= bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

/** Tap a target. `onBeat`: the tap landed on the music's beat (carol rhythm). Returns the light gained. */
export function tapTarget(s: GameState, t: Target, onBeat = false, span = viewSpan(s)): number {
  const st = computeStats(s);
  const fx = s.fx;
  const at = screenPos(t, span);
  switch (t.kind) {
    case 'sparkle':
    case 'gold':
    case 'big': {
      if (t.kind === 'big' && t.hp > 1) {
        t.hp -= 1;
        emit({ type: 'hit', at });
        return 0;
      }
      let mult = 1;
      let crit = false;
      const carol = pts(s, 'carol');
      if (carol) {
        fx.beatStreak = onBeat ? fx.beatStreak + 1 : 0;
        if (onBeat) {
          crit = true;
          mult *= 2 + 0.25 * carol.b;
          mult *= 1 + Math.min(0.5, 0.05 * carol.c * fx.beatStreak);
        }
      }
      let total = pop(s, t, st, span, mult, crit);
      total += chainFrom(s, at, st, span);
      if (carol && onBeat && awake(s, 'carol') && fx.beatStreak % 4 === 0) total += harvestAll(s, 1, span);
      return total;
    }
    case 'flicker':
      return fix(s, t, st, span);
    case 'goldBulb': {
      // A pot of GOLD_POT (+B) sparkles paid over GOLD_TAPS taps, each tap more than the last; empty, it goes out.
      t.hp += 1;
      const pot = st.sparkleValue * t.mult * (GOLD_POT + 4 * br(s, 'goldBulb', 'b'));
      const value = (pot * t.hp) / ((GOLD_TAPS * (GOLD_TAPS + 1)) / 2);
      gain(s, value);
      caught(s);
      emit({ type: 'harvest', kind: t.kind, value, at, crit: false });
      if (t.hp >= GOLD_TAPS) {
        removeTarget(s, t);
        if (awake(s, 'goldBulb')) for (let k = 0; k < 10; k++) burst(s, randomSpot(s), 1, { kind: 'gold' });
      }
      return value;
    }
    case 'star': {
      removeTarget(s, t);
      const dur = 10 + 4 * br(s, 'star', 'c');
      fx.buffs.star = fx.buffs.star > 0 && awake(s, 'star') ? fx.buffs.star + 5 : Math.max(fx.buffs.star ?? 0, dur);
      emit({ type: 'buff', id: 'star' });
      emit({ type: 'harvest', kind: 'star', value: 0, at, crit: false });
      caught(s);
      return 0;
    }
    case 'snow': {
      removeTarget(s, t);
      const value = baseValue(s, t, st);
      gain(s, value);
      caught(s);
      emit({ type: 'harvest', kind: 'snow', value, at, crit: false });
      const sm = pts(s, 'snowmen');
      if (sm) {
        fx.flakes += 1;
        if (fx.flakes >= Math.max(6, 15 - 3 * sm.a)) {
          fx.flakes = 0;
          if (fx.snowmen < maxSnowmen(s)) {
            fx.snowmen += 1;
            emit({ type: 'snowman' });
          }
        }
      }
      return value;
    }
    case 'branch': {
      removeTarget(s, t);
      fx.branches += 1;
      freeLight(s, at);
      if (awake(s, 'crossroads') && roll(s) < 0.5) spawnBranch(s, s.lit - 1);
      return 0;
    }
    case 'order': {
      if (t.hp !== fx.order) {
        emit({ type: 'hit', at });
        return 0;
      }
      removeTarget(s, t);
      fx.order += 1;
      emit({ type: 'harvest', kind: 'order', value: 0, at, crit: false });
      if (!s.field.targets.some((o) => o.kind === 'order')) endBlackout(s, true);
      return 0;
    }
    case 'sleigh': {
      removeTarget(s, t);
      const value = st.P * SLEIGH_REWARD_SEC * st.allMult * st.tapMult * (1 + 0.3 * br(s, 'sleighGuide', 'c'));
      gain(s, value);
      caught(s);
      emit({ type: 'harvest', kind: 'sleigh', value, at, crit: false });
      if (roll(s) < (owns(s, 'sleighGuide') ? GUIDE_CHEST_CHANCE : SLEIGH_CHEST_CHANCE)) addChest(s, 'sleigh');
      if (awake(s, 'sleighGuide')) harvestAll(s, 1, span);
      return value;
    }
    case 'lumi': {
      removeTarget(s, t);
      s.draft.pending += 1;
      if (awake(s, 'lumi')) addChest(s, 'lumi', 5);
      emit({ type: 'harvest', kind: 'lumi', value: 0, at, crit: false });
      caught(s);
      openOffer(s);
      return 0;
    }
  }
}

export function addChest(s: GameState, from: string, cells = 0) {
  s.fx.chests.push(cells);
  emit({ type: 'chest', from });
}

/** Carol rhythm: how far from the beat (seconds, either side) a tap still counts as on it. */
export function beatWindow(s: GameState): number {
  return 0.1 + 0.02 * br(s, 'carol', 'a');
}

/** Tap at a screen point: the target under it, or nothing at all. */
export function tapAt(s: GameState, p: XY, span: number, radius: number, onBeat = false): number {
  const t = hitTest(s, p, span, radius);
  return t ? tapTarget(s, t, onBeat, span) : 0;
}

/** Wire stroke: the longest line a finger may draw (screen units). */
export function wireLength(s: GameState): number {
  return 0.6 * (1 + 0.3 * br(s, 'wire', 'b'));
}

const segDist = (p: XY, a: XY, b: XY) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const k = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
};

/** Draw a wire through the field (wire card): every sparkle it crosses is caught, more at once = more each. */
export function stroke(s: GameState, path: XY[], span: number, radius: number): number {
  const p = pts(s, 'wire');
  if (!p || path.length < 2) return 0;
  const near = (t: Target) => {
    const q = screenPos(t, span);
    for (let i = 1; i < path.length; i++) if (segDist(q, path[i - 1], path[i]) <= radius) return true;
    return false;
  };
  const st = computeStats(s);
  const caughtNow = s.field.targets.filter((t) => SPARKLY.has(t.kind) && near(t));
  const flickers = p.c > 0 ? s.field.targets.filter((t) => t.kind === 'flicker' && near(t)) : [];
  const n = caughtNow.length;
  const bonus = 1 + (0.05 + 0.025 * p.a) * Math.max(0, n - 1);
  let total = 0;
  for (const t of caughtNow) total += pop(s, t, st, span, bonus);
  for (const t of flickers) total += fix(s, t, st, span);
  if (n >= 2) emit({ type: 'chain', n, at: path[path.length - 1] });
  // Awakened wire: a long catch lays a free light (once every WIRE_FREE_SEC, or bursts would feed it forever).
  if (n >= 8 && awake(s, 'wire') && !(s.fx.timers.wireFree > 0)) {
    s.fx.timers.wireFree = WIRE_FREE_SEC;
    freeLight(s, path[path.length - 1]);
  }
  // Sleigh road: a long stroke sends a sleigh along it (one every 20 seconds at most).
  if (n >= 5 && owns(s, 'sleighRoad') && !(s.fx.timers.road > 0)) {
    s.fx.timers.road = 20;
    launchSleigh(s);
  }
  return total;
}

/** Santa's hand: while a finger rests, nearby sparkles drift in and are caught. */
export function hold(s: GameState, dt: number, at: XY, span: number): number {
  const p = pts(s, 'santaHand');
  if (!p) return 0;
  const radius = 0.15 * (1 + 0.3 * p.a);
  const speed = (1 / 0.6) * (1 + 0.4 * p.b);
  const st = computeStats(s);
  let total = 0;
  for (const t of [...s.field.targets]) {
    const q = screenPos(t, span);
    if (dist(q, at) > radius) continue;
    if (t.kind === 'flicker' && awake(s, 'santaHand')) {
      total += fix(s, t, st, span);
      continue;
    }
    if (!SPARKLY.has(t.kind)) continue;
    t.pull += dt * speed;
    const k = Math.min(1, dt * 6);
    moveTo(t, { x: q.x + (at.x - q.x) * k, y: q.y + (at.y - q.y) * k }, span);
    if (t.pull >= 1) total += pop(s, t, st, span, 1 + 0.25 * p.c);
  }
  return total;
}

// ── growth hooks ──

function spawnBranch(s: GameState, i: number) {
  const n = buildNetwork(s.seed)[i];
  if (!n) return;
  spawn(s, 'branch', n.x, n.y, { life: 2 + br(s, 'crossroads', 'b'), node: i });
}

/** A new light joined. Free lights (branch buttons, wire strokes) do not roll for another branch button. */
export function onLight(s: GameState, i: number, free = false) {
  const n = buildNetwork(s.seed)[i];
  if (!n) return;
  const span = viewSpan(s);
  const at = { x: n.x / span, y: n.y / span };
  const st = computeStats(s);
  const cel = pts(s, 'celebrate');
  if (cel) burst(s, at, 3 + cel.a, { mult: 1 + 0.4 * cel.b, life: st.life + cel.c, spread: 0.08 });
  if (st.set.sparkleOnConnect) burst(s, at, 3, { spread: 0.06 });
  const cr = pts(s, 'crossroads');
  if (cr && !free && roll(s) < 0.15 + 0.07 * cr.a) spawnBranch(s, i);
  // Christmas fireworks: every new light goes off, catching the whole field and scattering bright sparkles.
  if (owns(s, 'fireworks')) {
    harvestAll(s, 5, span);
    burst(s, at, 8, { spread: 0.25, mult: 5 });
    emit({ type: 'ring' });
  }
  const fr = pts(s, 'fractal');
  if (fr) {
    s.fx.connects += 1;
    if (s.fx.connects >= Math.max(5, 10 - fr.a)) {
      s.fx.connects = 0;
      ring(s);
    }
  }
}


/** A layer was completed. */
export function onLayer(s: GameState) {
  addChest(s, 'layer');
  if (awake(s, 'celebrate')) burst(s, { x: 0, y: 0 }, 100, { spread: 0.45, cap: 100 + BURST_CAP });
}

// ── time ──

function maxSnowmen(s: GameState): number {
  return 3 + br(s, 'snowmen', 'c') + (owns(s, 'blizzard') ? 2 : 0);
}

/** Count an event timer down; true when it fires (then it restarts at `every`, ±20%). */
function timer(s: GameState, key: string, dt: number, every: number, first = every): boolean {
  const tm = s.fx.timers;
  tm[key] = (tm[key] ?? first) - dt;
  if (tm[key] > 0) return false;
  tm[key] = every * (0.8 + 0.4 * roll(s));
  return true;
}

/** Spawn, move and expire everything on the field. */
export function stepField(s: GameState, dt: number, st: Stats) {
  const f = s.field;
  const fx = s.fx;
  const span = viewSpan(s);
  const out = fx.out > 0;
  const { hx, hy } = extents(s);

  for (const k of Object.keys(fx.buffs)) {
    fx.buffs[k] -= dt;
    if (fx.buffs[k] <= 0) {
      delete fx.buffs[k];
      if (k === 'frenzy' && fx.ringAgain) {
        fx.ringAgain = false;
        ring(s);
        fx.ringAgain = false;
      }
    }
  }
  for (const k of COOLDOWNS) if (fx.timers[k] > 0) fx.timers[k] -= dt;
  for (const k of Object.keys(f.dark)) {
    f.dark[+k] -= dt;
    if (f.dark[+k] <= 0) delete f.dark[+k];
  }

  // Move and expire.
  for (let i = f.targets.length - 1; i >= 0; i--) {
    const t = f.targets[i];
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    if (fx.time - t.born < t.life) continue;
    f.targets.splice(i, 1);
    if (t.kind === 'flicker' && t.node >= 0) {
      f.dark[t.node] = DARK_SEC;
      emit({ type: 'miss', at: screenPos(t, span) });
    }
  }

  // Sparkles (a blackout stops them, unless the blackout festival evolution turns it into a party).
  if (!out || owns(s, 'festival')) {
    f.sparkleIn -= dt * st.rate;
    while (f.sparkleIn <= 0) {
      f.sparkleIn += 0.5 + roll(s);
      if (sparklyCount(s) < MAX_SPARKLES) spawnSparkle(s, st, span);
    }
  }

  const layer = layerProgress(s.lit).layer;
  if (!out) {
    f.flickerIn -= dt;
    if (f.flickerIn <= 0) {
      f.flickerIn = FLICKER_EVERY[layer] * (0.7 + 0.6 * roll(s));
      const i = pickBulb(s, true);
      const n = buildNetwork(s.seed)[i];
      if (n) spawn(s, 'flicker', n.x, n.y, { life: FLICKER_LIFE, node: i });
    }
  }

  // Visitors.
  const freq = st.set.eventFreq;
  const guide = pts(s, 'sleighGuide');
  const sleighEvery = SLEIGH_EVERY / (freq * (guide ? 1.5 + 0.2 * guide.a : 1));
  if (timer(s, 'sleigh', dt, sleighEvery, 40)) launchSleigh(s);
  const lumi = pts(s, 'lumi');
  const lumiEvery = LUMI_EVERY / (freq * (lumi ? 1.3 + 0.1 * lumi.c : 1));
  if (timer(s, 'lumi', dt, lumiEvery, 150) && !f.targets.some((t) => t.kind === 'lumi')) {
    const p = randomSpot(s);
    spawn(s, 'lumi', p.x, p.y, { rel: true, life: lumi ? 8 + 3 * lumi.a : LUMI_SEC });
    emit({ type: 'event', kind: 'lumi' });
  }
  const star = pts(s, 'star');
  if (star) {
    const every = awake(s, 'star') && fx.buffs.star > 0 ? 8 : 60 / (1 + 0.3 * star.a);
    if (timer(s, 'star', dt, every, 20)) {
      const fromLeft = roll(s) < 0.5;
      const y0 = -hy + 0.15 + roll(s) * hy * 0.5;
      spawn(s, 'star', fromLeft ? -hx : hx, y0, {
        rel: true,
        vx: ((fromLeft ? 1 : -1) * 2 * hx) / STAR_SEC,
        vy: (hy * 0.6) / STAR_SEC,
        life: STAR_SEC,
      });
      emit({ type: 'event', kind: 'star' });
    }
  }
  const gb = pts(s, 'goldBulb');
  if (gb && !out && timer(s, 'goldBulb', dt, 40 / (1 + 0.3 * gb.a), 10)) spawnGoldBulb(s);

  // Snow (first snow / snowmen), and snowmen spitting sparkles.
  const fs = pts(s, 'firstSnow');
  if (fs || owns(s, 'snowmen')) {
    const always = owns(s, 'blizzard') || awake(s, 'firstSnow');
    if (!always && fx.snowing <= 0 && timer(s, 'snow', dt, SNOW_EVERY / freq, 15)) {
      fx.snowing = fs ? SNOW_SEC + 5 * fs.a : 12;
      emit({ type: 'event', kind: 'snow' });
    }
    if (always || fx.snowing > 0) {
      fx.snowing = Math.max(0, fx.snowing - dt);
      f.snowIn -= dt * SNOW_RATE * (1 + 0.3 * (fs?.c ?? 0));
      while (f.snowIn <= 0) {
        f.snowIn += 0.5 + roll(s);
        spawn(s, 'snow', (roll(s) * 2 - 1) * (hx - 0.06), -hy + 0.05, { rel: true, vy: (2 * hy - 0.2) / SNOW_LIFE, life: SNOW_LIFE });
      }
    }
  }
  const sm = pts(s, 'snowmen');
  if (sm) {
    const every = Math.max(2, 5 - 0.6 * sm.b);
    while (f.spit.length < fx.snowmen) f.spit.push(every);
    for (let k = 0; k < f.spit.length; k++) {
      f.spit[k] -= dt;
      if (f.spit[k] > 0) continue;
      f.spit[k] = every;
      const kind: TargetKind = owns(s, 'blizzard') ? 'big' : awake(s, 'snowmen') && roll(s) < 0.2 ? 'gold' : 'sparkle';
      burst(s, snowmanSpot(s, k), 1, { kind, spread: 0.08 });
    }
  }

  // The blackout gamble, awakened: it pulls the plug itself to feed the festival.
  if (st.power && !out && awake(s, 'gamble') && timer(s, 'selfBlackout', dt, 60)) blackout(s, st);
}

/** A sleigh flies across the upper screen (one at a time). */
export function launchSleigh(s: GameState) {
  if (s.field.targets.some((t) => t.kind === 'sleigh')) return;
  const { hx, hy } = extents(s);
  const y = -hy + 0.2 + roll(s) * (hy * 0.6);
  spawn(s, 'sleigh', -hx - 0.1, y, { rel: true, vx: (2 * hx + 0.2) / SLEIGH_SEC, life: SLEIGH_SEC });
  emit({ type: 'event', kind: 'sleigh' });
}

/** Where snowman `k` stands (screen units), spread along the bottom. */
export function snowmanSpot(s: GameState, k: number): XY {
  const { hx, hy } = extents(s);
  const n = Math.max(1, s.fx.snowmen);
  return { x: -hx + ((k + 1) * 2 * hx) / (n + 1), y: hy - 0.22 };
}

export function spawnGoldBulb(s: GameState) {
  const i = pickBulb(s, true);
  const n = buildNetwork(s.seed)[i];
  if (!n) return;
  spawn(s, 'goldBulb', n.x, n.y, { life: 5 + 1.5 * br(s, 'goldBulb', 'c'), node: i, mult: owns(s, 'goose') ? 3 : 1 });
  emit({ type: 'event', kind: 'goldBulb' });
}

/** Numbered bulbs to tap in order during a blackout (restore card). */
export function spawnOrder(s: GameState, count: number) {
  const net = buildNetwork(s.seed);
  const used = new Set<number>();
  for (let k = 1; k <= count; k++) {
    let i = -1;
    for (let tries = 0; tries < 20 && (i < 0 || used.has(i)); tries++) i = Math.floor(roll(s) * s.lit);
    if (i < 0) break;
    used.add(i);
    const span = viewSpan(s);
    // Spread the numbers out a little so they can be told apart even when the bulbs sit close together.
    const a = (k / count) * Math.PI * 2;
    spawn(s, 'order', net[i].x + Math.cos(a) * 0.12 * span, net[i].y + Math.sin(a) * 0.12 * span, {
      life: s.fx.out + 1,
      hp: k,
      node: i,
    });
  }
}

/** Remaining time of a target, 0..1 (for the countdown ring). */
export function lifeLeft(s: GameState, t: Target): number {
  return Math.max(0, 1 - (s.fx.time - t.born) / t.life);
}

/** Layer production of the bulb under a target (used to size flicker losses in the UI). */
export function bulbProd(s: GameState, node: number): number {
  return LAYERS[buildNetwork(s.seed)[node]?.layer ?? 0].prod;
}
