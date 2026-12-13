import { describe, expect, it } from 'vitest';
import { openOffer, pick, readyEvolutions } from '../src/core/draft';
import { breakPiggy, connect, tick } from '../src/core/economy';
import {
  GOLD_TAPS,
  SPARKLY,
  hitTest,
  hold,
  onLayer,
  spawn,
  stroke,
  tapAt,
  tapTarget,
  viewSpan,
} from '../src/core/field';
import { LAYER_START } from '../src/core/network';
import { blackout, endBlackout, vent } from '../src/core/power';
import { CELLS, chestOdds, openChest, rollChest, rouletteCells, stopRoulette } from '../src/core/roulette';
import { drainSignals, listenSignals } from '../src/core/signals';
import { newState, type GameState, type Target, type TargetKind } from '../src/core/state';
import { awake, baseProd, computeStats } from '../src/core/stats';
import { BRANCHES, CARDS, EVOLUTIONS } from '../src/data/cards';
import {
  DARK_SEC,
  FLICKER_LIFE,
  MAX_SPARKLES,
  SPARKLE_LIFE,
  SPARKLE_RATE,
  VENT_SEC,
} from '../src/data/tuning';
import { ko } from '../src/i18n/ko';

/** A quiet field: nothing spawns on its own, so each test places what it needs. */
function fresh(seed = 1, lit = 60): GameState {
  const s = newState(0, seed);
  s.lit = lit;
  s.field.aspect = 844 / 390;
  s.draft.target = 1e300; // no card offers (they pause the game) unless a test asks
  quiet(s);
  return s;
}
function quiet(s: GameState) {
  s.field.sparkleIn = 1e9;
  s.field.flickerIn = 1e9;
  s.fx.timers = { sleigh: 1e9, lumi: 1e9, star: 1e9, goldBulb: 1e9, snow: 1e9, selfBlackout: 1e9 };
}
const own = (s: GameState, id: string, a = 0, b = 0, c = 0) => (s.cards[id] = { a, b, c });
const put = (s: GameState, x: number, y: number, kind: TargetKind = 'sparkle', hp = 0): Target =>
  spawn(s, kind, x, y, { rel: true, life: 3, hp, cap: 100 })!;
const count = (s: GameState, kind: TargetKind) => s.field.targets.filter((t) => t.kind === kind).length;
/** Spawn `n` natural sparkles (clearing the field between), returning their kinds. */
function naturals(s: GameState, n: number): TargetKind[] {
  const out: TargetKind[] = [];
  for (let i = 0; i < n; i++) {
    s.field.targets = [];
    s.field.sparkleIn = 0;
    tick(s, 0.001);
    const t = s.field.targets.find((o) => SPARKLY.has(o.kind));
    if (t) out.push(t.kind);
  }
  return out;
}
const R = 0.06;

const SPEC = `
chain red common
bigSparkle red common
carol red rare
santaHand red legendary
wire green common
celebrate green common
crossroads green rare
fractal green legendary
goldBulb gold common
ornament gold common
star gold rare
piggy gold legendary
overload blue common
restore blue common
tesla blue rare
gamble blue legendary
firstSnow white common
snowmen white rare
sleighGuide white common
lumi white legendary`;

describe('card data (AC2)', () => {
  it('has the 20 cards of docs/cards.md v2 with their colors and rarities', () => {
    const rows = SPEC.trim().split('\n').map((l) => l.split(' '));
    expect(CARDS.map((c) => [c.id, c.color, c.rarity])).toEqual(rows);
  });

  it('has the 5 evolutions with their materials', () => {
    expect(EVOLUTIONS.map((e) => [e.id, ...e.from!])).toEqual([
      ['fireworks', 'chain', 'celebrate'],
      ['sleighRoad', 'wire', 'sleighGuide'],
      ['goose', 'piggy', 'goldBulb'],
      ['festival', 'overload', 'gamble'],
      ['blizzard', 'firstSnow', 'snowmen'],
    ]);
  });

  it('gives every card a name, a description, three branches and an awakening', () => {
    for (const c of CARDS) for (const k of ['name', 'desc', 'a', 'b', 'c', 'awake']) expect(ko[`card.${c.id}.${k}`], `${c.id}.${k}`).toBeTruthy();
    for (const e of EVOLUTIONS) for (const k of ['name', 'desc']) expect(ko[`card.${e.id}.${k}`]).toBeTruthy();
  });
});

describe('the field (AC3)', () => {
  it('tapping empty space gives nothing', () => {
    const s = fresh();
    put(s, 0.3, 0.3);
    const before = s.light;
    expect(tapAt(s, { x: -0.3, y: -0.3 }, viewSpan(s), R)).toBe(0);
    expect(s.light).toBe(before);
    expect(s.field.targets.length).toBe(1);
  });

  it('tapping a sparkle gives light and removes it; an untouched one fades after its life', () => {
    const s = fresh();
    const a = put(s, 0, 0);
    put(s, 0.3, 0.3);
    const v = tapTarget(s, a);
    expect(v).toBeCloseTo(computeStats(s).sparkleValue);
    expect(v).toBeGreaterThan(0);
    expect(s.field.targets.length).toBe(1);
    tick(s, 3.1);
    expect(count(s, 'sparkle')).toBe(0);
  });

  it('a flickering bulb fixed in time pays; missed, that bulb goes dark for DARK_SEC', () => {
    const s = fresh();
    const p0 = baseProd(s);
    const f = spawn(s, 'flicker', 0, 0, { life: FLICKER_LIFE, node: 5 })!;
    expect(tapTarget(s, f)).toBeGreaterThan(computeStats(s).sparkleValue);
    spawn(s, 'flicker', 0, 0, { life: FLICKER_LIFE, node: 5 });
    tick(s, FLICKER_LIFE + 0.1);
    expect(s.field.dark[5]).toBeGreaterThan(0);
    expect(baseProd(s)).toBeLessThan(p0);
    tick(s, DARK_SEC);
    expect(baseProd(s)).toBeCloseTo(p0);
  });
});

describe('busy curve (AC4)', () => {
  it('more sparkles come per minute as the layers go up, and at most MAX_SPARKLES at once', () => {
    const perMin = (lit: number) => {
      const s = newState(0, 2);
      s.lit = lit;
      s.draft.target = 1e300;
      s.fx.timers = { sleigh: 1e9, lumi: 1e9 };
      const first = s.field.nextId;
      let max = 0;
      for (let i = 0; i < 240; i++) {
        tick(s, 0.25);
        max = Math.max(max, s.field.targets.filter((t) => SPARKLY.has(t.kind)).length);
      }
      return { n: s.field.nextId - first, max };
    };
    const tree = perMin(LAYER_START[1] + 5);
    const town = perMin(LAYER_START[4] + 5);
    const asia = perMin(LAYER_START[7] + 5);
    expect(tree.n).toBeLessThan(town.n);
    expect(town.n).toBeLessThan(asia.n);
    for (const r of [tree, town, asia]) expect(r.max).toBeLessThanOrEqual(MAX_SPARKLES);
    expect(SPARKLE_RATE.every((v, i) => i === 0 || v >= SPARKLE_RATE[i - 1])).toBe(true);
    expect(SPARKLE_LIFE).toBeGreaterThanOrEqual(2.5);
  });
});

describe('every card adds its own verb (AC5)', () => {
  it('chain: a tapped sparkle sets off its neighbors', () => {
    for (const has of [false, true]) {
      const s = fresh();
      if (has) own(s, 'chain');
      const a = put(s, 0, 0);
      put(s, 0.05, 0);
      tapTarget(s, a);
      expect(count(s, 'sparkle')).toBe(has ? 0 : 1);
    }
  });

  it('big sparkle: some sparkles are big, need several taps and pay more', () => {
    const s = fresh();
    expect(naturals(s, 200)).not.toContain('big');
    own(s, 'bigSparkle');
    expect(naturals(s, 200)).toContain('big');
    s.field.targets = [];
    const b = put(s, 0, 0, 'big', 3);
    expect(tapTarget(s, b)).toBe(0);
    expect(tapTarget(s, b)).toBe(0);
    expect(tapTarget(s, b)).toBeGreaterThan(2 * computeStats(s).sparkleValue);
  });

  it('carol rhythm: a tap on the beat is critical', () => {
    const s = fresh();
    const plain = tapTarget(s, put(s, 0, 0), true);
    own(s, 'carol');
    expect(tapTarget(s, put(s, 0, 0), true)).toBeCloseTo(plain * 2);
    expect(tapTarget(s, put(s, 0, 0), false)).toBeCloseTo(plain);
  });

  it("santa's hand: a resting finger pulls sparkles in", () => {
    for (const has of [false, true]) {
      const s = fresh();
      if (has) own(s, 'santaHand');
      put(s, 0.1, 0);
      for (let i = 0; i < 20; i++) hold(s, 0.05, { x: 0, y: 0 }, viewSpan(s));
      expect(count(s, 'sparkle')).toBe(has ? 0 : 1);
    }
  });

  it('wire: a stroke catches every sparkle it crosses, more at once = more each', () => {
    const s = fresh();
    for (const x of [-0.2, 0, 0.2]) put(s, x, 0);
    const path = [{ x: -0.3, y: 0 }, { x: 0.3, y: 0 }];
    expect(stroke(s, path, viewSpan(s), R)).toBe(0);
    own(s, 'wire');
    const v = stroke(s, path, viewSpan(s), R);
    expect(count(s, 'sparkle')).toBe(0);
    expect(v).toBeGreaterThan(3 * computeStats(s).sparkleValue);
  });

  it('celebrate: a new light bursts into sparkles', () => {
    for (const has of [false, true]) {
      const s = fresh(1, 5);
      if (has) own(s, 'celebrate');
      s.light = 1e6;
      connect(s);
      expect(count(s, 'sparkle') > 0).toBe(has);
    }
  });

  it('crossroads: new lights sometimes offer a branch button that lays a free light', () => {
    const s = fresh(1, 5);
    own(s, 'crossroads', 5);
    s.light = 1e7;
    connect(s);
    const b = s.field.targets.find((t) => t.kind === 'branch')!;
    expect(b).toBeTruthy();
    const lit = s.lit;
    tapTarget(s, b);
    expect(s.lit).toBe(lit + 1);
  });

  it('fractal tree: every 10th light rings the screen with sparkles and a frenzy', () => {
    const s = fresh(1, 5);
    own(s, 'fractal');
    s.light = 1e7;
    s.lit = 5;
    connect(s);
    expect(s.lit - 5).toBeGreaterThanOrEqual(10);
    expect(count(s, 'sparkle')).toBeGreaterThanOrEqual(12);
    expect(s.fx.buffs.frenzy).toBeGreaterThan(0);
  });

  it('golden bulb: comes up on its own; each tap pays more, and it empties after GOLD_TAPS', () => {
    const s = fresh();
    own(s, 'goldBulb');
    s.fx.timers.goldBulb = 0.1;
    tick(s, 0.2);
    const g = s.field.targets.find((t) => t.kind === 'goldBulb')!;
    expect(g).toBeTruthy();
    const v1 = tapTarget(s, g);
    const v2 = tapTarget(s, g);
    expect(v2).toBeGreaterThan(v1);
    for (let i = 2; i < GOLD_TAPS; i++) tapTarget(s, g);
    expect(count(s, 'goldBulb')).toBe(0);
  });

  it('gold ornament: some sparkles are gold and worth more', () => {
    const s = fresh();
    expect(naturals(s, 200)).not.toContain('gold');
    own(s, 'ornament');
    expect(naturals(s, 200)).toContain('gold');
    s.field.targets = [];
    expect(tapTarget(s, put(s, 0, 0, 'gold'))).toBeCloseTo(5 * computeStats(s).sparkleValue);
  });

  it('shooting star: catching it brightens every light for a while', () => {
    const s = fresh();
    own(s, 'star');
    s.fx.timers.star = 0.1;
    tick(s, 0.2);
    const star = s.field.targets.find((t) => t.kind === 'star')!;
    expect(star).toBeTruthy();
    const before = computeStats(s).allMult;
    tapTarget(s, star);
    expect(computeStats(s).allMult).toBeGreaterThan(before);
  });

  it('piggy bank: idle light goes into the bank and pays more the longer it sits', () => {
    const s = fresh();
    own(s, 'piggy');
    const light = s.light;
    tick(s, 60);
    expect(s.light).toBe(light);
    const stored = s.fx.piggy.stored;
    expect(stored).toBeGreaterThan(0);
    expect(breakPiggy(s)).toBeGreaterThan(stored * 2);
    expect(s.fx.piggy.stored).toBe(0);
  });

  it('overload: sparkles pay more, heat builds into a blackout, holding the fuse box cools it', () => {
    const s = fresh();
    const plain = computeStats(s).sparkleValue;
    own(s, 'overload');
    expect(computeStats(s).sparkleValue).toBeGreaterThan(plain);
    tick(s, 20);
    expect(s.fx.heat).toBeGreaterThan(0.3);
    for (let t = 0; t < VENT_SEC; t += 0.25) vent(s, 0.26);
    expect(s.fx.heat).toBe(0);
    tick(s, 60);
    expect(s.fx.out).toBeGreaterThan(0);
  });

  it('restore: a blackout numbers bulbs; tapping them in order restores with a burst', () => {
    const s = fresh();
    own(s, 'restore');
    blackout(s, computeStats(s));
    const order = s.field.targets.filter((t) => t.kind === 'order').sort((a, b) => a.hp - b.hp);
    expect(order.length).toBe(4);
    tapTarget(s, order[1]); // out of order: nothing
    expect(count(s, 'order')).toBe(4);
    for (const t of order) tapTarget(s, t);
    expect(s.fx.out).toBe(0);
    expect(s.fx.buffs.burst).toBeGreaterThan(0);
  });

  it('tesla coil: fixing a flicker throws lightning to nearby sparkles', () => {
    for (const has of [false, true]) {
      const s = fresh();
      if (has) own(s, 'tesla');
      const f = spawn(s, 'flicker', 0, 0, { life: 3, node: 3 })!;
      put(s, 0.1, 0);
      tapTarget(s, f);
      expect(count(s, 'sparkle')).toBe(has ? 0 : 1);
    }
  });

  it('blackout gamble: when the lights return a festival starts', () => {
    const s = fresh();
    own(s, 'gamble');
    blackout(s, computeStats(s));
    for (let i = 0; i < 40; i++) tick(s, 0.25);
    expect(s.fx.out).toBe(0);
    expect(s.fx.buffs.festival).toBeGreaterThan(0);
    expect(computeStats(s).rate).toBeGreaterThan(SPARKLE_RATE[2]);
  });

  it('first snow: snowflakes fall and can be caught', () => {
    const s = fresh();
    own(s, 'firstSnow');
    s.fx.timers.snow = 0.1;
    tick(s, 5);
    const flake = s.field.targets.find((t) => t.kind === 'snow')!;
    expect(flake).toBeTruthy();
    expect(tapTarget(s, flake)).toBeGreaterThan(0);
  });

  it('snowmen: 15 flakes build a snowman that spits sparkles', () => {
    const s = fresh();
    own(s, 'snowmen');
    for (let i = 0; i < 15; i++) tapTarget(s, put(s, 0, 0, 'snow'));
    expect(s.fx.snowmen).toBe(1);
    s.fx.snowing = 0;
    s.fx.timers.snow = 1e9;
    tick(s, 6);
    expect(count(s, 'sparkle') + count(s, 'gold')).toBeGreaterThan(0);
  });

  it('sleigh guide: sleighs come more often', () => {
    const sleighs = (has: boolean) => {
      const s = fresh();
      if (has) own(s, 'sleighGuide');
      delete s.fx.timers.sleigh;
      listenSignals(true);
      for (let i = 0; i < 1200; i++) tick(s, 0.5);
      const n = drainSignals().filter((g) => g.type === 'event' && g.kind === 'sleigh').length;
      listenSignals(false);
      return n;
    };
    expect(sleighs(true)).toBeGreaterThan(sleighs(false));
  });

  it("Lumi's blessing: while Lumi is here every tap pays more; catching her opens a pick", () => {
    const s = fresh();
    own(s, 'lumi');
    const plain = computeStats(s).sparkleValue;
    const l = put(s, 0.2, 0.2, 'lumi');
    expect(computeStats(s).sparkleValue).toBeGreaterThan(plain);
    tapTarget(s, l);
    expect(s.draft.offer).not.toBeNull();
  });
});

describe('awakening (AC5)', () => {
  it('chain A: the radius covers half the screen', () => {
    const s = fresh();
    own(s, 'chain', 3);
    const a = put(s, 0, 0);
    put(s, 0.4, 0);
    tapTarget(s, a);
    expect(count(s, 'sparkle')).toBe(0);
  });

  it('big sparkle: bursts into five small ones', () => {
    const s = fresh();
    own(s, 'bigSparkle', 3);
    tapTarget(s, put(s, 0, 0, 'big', 1));
    expect(count(s, 'sparkle')).toBe(5);
  });

  it('carol: four beats in a row catch the whole field', () => {
    const s = fresh();
    own(s, 'carol', 3);
    for (let i = 0; i < 6; i++) put(s, 0.3, 0.1 * i);
    for (let i = 0; i < 4; i++) tapTarget(s, put(s, -0.3, 0), true);
    expect(count(s, 'sparkle')).toBe(0);
  });

  it("santa's hand: a resting finger fixes flickers", () => {
    const s = fresh();
    own(s, 'santaHand', 3);
    spawn(s, 'flicker', 0, 0, { life: 3, node: 2 });
    hold(s, 0.05, { x: 0, y: 0 }, viewSpan(s));
    expect(count(s, 'flicker')).toBe(0);
  });

  it('wire: eight in one stroke lay a free light', () => {
    const s = fresh();
    own(s, 'wire', 3);
    for (let i = 0; i < 8; i++) put(s, -0.35 + 0.1 * i, 0);
    const lit = s.lit;
    stroke(s, [{ x: -0.4, y: 0 }, { x: 0.4, y: 0 }], viewSpan(s), R);
    expect(s.lit).toBe(lit + 1);
  });

  it('celebrate: a finished layer explodes into sparkles', () => {
    const s = fresh();
    own(s, 'celebrate', 3);
    onLayer(s);
    expect(count(s, 'sparkle')).toBeGreaterThan(30);
    expect(s.fx.chests.length).toBe(1);
  });

  it('crossroads: a branch may branch again', () => {
    const s = fresh(1, 5);
    own(s, 'crossroads', 5, 3);
    let again = false;
    for (let i = 0; i < 20 && !again; i++) {
      s.field.targets = [];
      spawn(s, 'branch', 0, 0, { life: 3, node: 3 });
      tapTarget(s, s.field.targets[0]);
      again = count(s, 'branch') > 0;
    }
    expect(again).toBe(true);
  });

  it('fractal: the ring comes again when the frenzy ends', () => {
    const s = fresh(1, 5);
    own(s, 'fractal', 0, 3);
    s.fx.connects = 9;
    s.light = 100;
    connect(s);
    s.field.targets = [];
    tick(s, 5.1);
    expect(count(s, 'sparkle')).toBeGreaterThan(12);
  });

  it('golden bulb: emptied, it rains gold sparkles', () => {
    const s = fresh();
    own(s, 'goldBulb', 3);
    const g = spawn(s, 'goldBulb', 0, 0, { life: 10, node: 3 })!;
    for (let i = 0; i < GOLD_TAPS; i++) tapTarget(s, g);
    expect(count(s, 'gold')).toBeGreaterThan(5);
  });

  it('ornament: a gold sparkle gilds its neighbors', () => {
    const s = fresh();
    own(s, 'ornament', 3);
    tapTarget(s, put(s, 0, 0, 'gold'));
    put(s, 0.05, 0); // placed after: only neighbors present at the tap turn gold
    const s2 = fresh();
    own(s2, 'ornament', 3);
    put(s2, 0.05, 0);
    tapTarget(s2, put(s2, 0, 0, 'gold'));
    expect(count(s2, 'gold')).toBe(1);
  });

  it('shooting star: catching one during the buff extends it', () => {
    const s = fresh();
    own(s, 'star', 3);
    tapTarget(s, put(s, 0, 0, 'star'));
    const first = s.fx.buffs.star;
    tapTarget(s, put(s, 0, 0, 'star'));
    expect(s.fx.buffs.star).toBeGreaterThan(first);
  });

  it('piggy bank: half its age (and so its multiplier) survives a break', () => {
    const s = fresh();
    own(s, 'piggy', 3);
    tick(s, 60);
    breakPiggy(s);
    expect(s.fx.piggy.age).toBeCloseTo(30, 0);
  });

  it('overload: a hot grid pays even more', () => {
    const s = fresh();
    own(s, 'overload', 3);
    const cool = computeStats(s).sparkleValue;
    s.fx.heat = 0.9;
    expect(computeStats(s).sparkleValue).toBeGreaterThan(cool);
  });

  it('restore: the moment it is restored, the whole field is caught', () => {
    const s = fresh();
    own(s, 'restore', 3);
    blackout(s, computeStats(s));
    put(s, 0.3, 0.3);
    endBlackout(s, true);
    expect(count(s, 'sparkle')).toBe(0);
  });

  it('tesla: every jump leaves a new sparkle', () => {
    const s = fresh();
    own(s, 'tesla', 3);
    const f = spawn(s, 'flicker', 0, 0, { life: 3, node: 3 })!;
    put(s, 0.1, 0);
    tapTarget(s, f);
    expect(count(s, 'sparkle')).toBe(1);
  });

  it('gamble: pulls the plug by itself', () => {
    const s = fresh();
    own(s, 'gamble', 3);
    delete s.fx.timers.selfBlackout;
    let out = false;
    for (let i = 0; i < 200 && !out; i++) {
      tick(s, 0.5);
      s.fx.heat = 0;
      out = s.fx.out > 0;
    }
    expect(out).toBe(true);
  });

  it('first snow: it never stops snowing', () => {
    const s = fresh();
    own(s, 'firstSnow', 3);
    tick(s, 10);
    expect(count(s, 'snow')).toBeGreaterThan(0);
  });

  it('snowmen: sometimes spit gold', () => {
    const s = fresh();
    own(s, 'snowmen', 3, 3);
    s.fx.snowmen = 3;
    for (let i = 0; i < 40; i++) tick(s, 1);
    expect(s.field.nextId).toBeGreaterThan(1);
    let gold = false;
    for (let i = 0; i < 200 && !gold; i++) {
      tick(s, 0.5);
      gold = count(s, 'gold') > 0;
    }
    expect(gold).toBe(true);
  });

  it('sleigh guide: a caught sleigh sweeps the field', () => {
    const s = fresh();
    own(s, 'sleighGuide', 3);
    put(s, 0.3, 0.3);
    tapTarget(s, put(s, 0, 0, 'sleigh'));
    expect(count(s, 'sparkle')).toBe(0);
  });

  it('Lumi: catching her also brings a 5-cell gift box', () => {
    const s = fresh();
    own(s, 'lumi', 3);
    tapTarget(s, put(s, 0, 0, 'lumi'));
    expect(s.fx.chests).toEqual([5]);
  });
});

describe('upgrade roulette (AC6)', () => {
  it('re-picking an owned card spins 8 cells; stopping raises one branch', () => {
    const s = fresh();
    own(s, 'chain');
    s.draft.pending = 1;
    s.draft.offer = ['chain', 'wire', 'star'];
    s.draft.pending = 1;
    pick(s, 'chain');
    const r = s.draft.roulette!;
    expect(r.cells.length).toBe(CELLS);
    expect(r.cells.filter((c) => c === 'double').length).toBe(1);
    expect(r.cells.filter((c) => c === 'jackpot').length).toBe(1);
    const res = stopRoulette(s, 0)!;
    expect(Math.abs(((res.landed - 0 + CELLS + 1) % CELLS) - 1)).toBeLessThanOrEqual(1);
    const total = BRANCHES.reduce((t, b) => t + s.cards.chain[b], 0);
    expect(total).toBeGreaterThanOrEqual(1);
    expect(s.draft.roulette).toBeNull();
  });

  it('the double adds 2 to one branch, the jackpot 1 to every branch', () => {
    const s = fresh();
    own(s, 'chain');
    s.draft.roulette = { card: 'chain', cells: ['double', 'double', 'double', 'double', 'double', 'double', 'double', 'double'] };
    stopRoulette(s, 0);
    expect(Math.max(...BRANCHES.map((b) => s.cards.chain[b]))).toBe(2);
    own(s, 'wire');
    s.draft.roulette = { card: 'wire', cells: Array(8).fill('jackpot') };
    stopRoulette(s, 0);
    expect(s.cards.wire).toEqual({ a: 1, b: 1, c: 1 });
  });

  it('a branch at 3 awakens the card; a full branch gives its cells to another', () => {
    const s = fresh();
    own(s, 'star', 2);
    listenSignals(true);
    s.draft.roulette = { card: 'star', cells: Array(8).fill('a') };
    stopRoulette(s, 0);
    expect(awake(s, 'star')).toBe(true);
    expect(drainSignals().some((g) => g.type === 'awaken' && g.id === 'star')).toBe(true);
    listenSignals(false);
    expect(rouletteCells({ a: 5, b: 1, c: 2 })).not.toContain('a');
  });
});

describe('gift boxes (AC7)', () => {
  it('come from finished layers and caught sleighs (sometimes)', () => {
    const s = fresh(1, LAYER_START[1] - 1);
    s.light = LAYERS_FIRST_LIGHT_COST;
    connect(s);
    expect(s.fx.chests.length).toBeGreaterThanOrEqual(1);
    let got = 0;
    for (let i = 0; i < 100; i++) {
      const t = fresh(i);
      tapTarget(t, put(t, 0, 0, 'sleigh'));
      got += t.fx.chests.length;
    }
    expect(got).toBeGreaterThan(10);
    expect(got).toBeLessThan(45);
  });

  it('roll 1 / 3 / 5 upgrades at about 75 / 20 / 5 %', () => {
    const s = fresh();
    const n: Record<number, number> = { 1: 0, 3: 0, 5: 0 };
    for (let i = 0; i < 4000; i++) n[rollChest(s)]++;
    const odds = chestOdds(s);
    expect(n[1] / 4000).toBeCloseTo(odds[0], 1);
    expect(n[3] / 4000).toBeCloseTo(odds[1], 1);
    expect(n[5] / 4000).toBeCloseTo(odds[2], 1);
  });

  it('opening one raises that many branches of owned cards', () => {
    const s = fresh();
    own(s, 'chain');
    own(s, 'wire');
    s.fx.chests = [3];
    const r = openChest(s)!;
    expect(r.cells).toBe(3);
    const total = ['chain', 'wire'].reduce((t, id) => t + BRANCHES.reduce((u, b) => u + s.cards[id][b], 0), 0);
    expect(total).toBe(3);
    expect(s.fx.chests).toEqual([]);
  });
});

describe('evolutions (AC8)', () => {
  it('both materials awakened put the evolution in the next offer; picking it adds the new verb', () => {
    const s = fresh();
    own(s, 'chain', 3);
    own(s, 'celebrate');
    expect(readyEvolutions(s).map((e) => e.id)).toEqual([]);
    s.cards.celebrate.b = 3;
    expect(readyEvolutions(s).map((e) => e.id)).toEqual(['fireworks']);
    s.draft.pending = 1;
    openOffer(s);
    expect(s.draft.offer![0]).toBe('fireworks');
    pick(s, 'fireworks');
    expect(s.cards.fireworks).toBeTruthy();
    expect(s.cards.chain).toBeTruthy();
    // Fireworks: a new light catches the whole field.
    put(s, 0.3, 0.3);
    s.light = 1e9;
    connect(s);
    expect(s.field.targets.filter((t) => t.kind === 'sparkle' && t.mult === 1).length).toBe(0);
  });

  it('hit test picks the nearest target within the radius', () => {
    const s = fresh();
    const a = put(s, 0, 0);
    put(s, 0.05, 0);
    expect(hitTest(s, { x: 0.01, y: 0 }, viewSpan(s), R)).toBe(a);
    expect(hitTest(s, { x: 0.3, y: 0.3 }, viewSpan(s), R)).toBeNull();
  });
});

const LAYERS_FIRST_LIGHT_COST = 1e6;
