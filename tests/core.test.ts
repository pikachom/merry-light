import { describe, expect, it } from 'vitest';
import { Camera, autoSpan } from '../src/art/camera';
import { LAYERS } from '../src/data/layers';
import { COST_GROWTH, GAUGE_START, IDLE_SHARE, OFFLINE_MAX_HOURS, OFFLINE_RATE } from '../src/data/tuning';
import { addGauge, openOffer, pick } from '../src/core/draft';
import { connect, isPaused, nextCost, offlineGain, tick } from '../src/core/economy';
import { LAYER_START, TOTAL_LIGHTS, buildNetwork, layerProgress } from '../src/core/network';
import { deserialize, migrate, serialize, REFUND_MAX } from '../src/core/save';
import { newState } from '../src/core/state';
import { baseProd, computeStats } from '../src/core/stats';
import { fmt } from '../src/ui/format';
import { CASUAL, IDLE, SKILLED, colorBot, evolutionBot, randomBot, timeToEarth } from './bot';

describe('network', () => {
  it('is the same for the same seed and has every layer filled', () => {
    const a = buildNetwork(42);
    expect(buildNetwork(42)).toBe(a);
    expect(a.length).toBe(TOTAL_LIGHTS);
    LAYERS.forEach((l, k) => expect(a.filter((n) => n.layer === k).length).toBe(l.nodes));
  });

  it('differs between seeds but always starts at the first bulb in the center', () => {
    const a = buildNetwork(1);
    const b = buildNetwork(2);
    for (const first of [a[0], b[0]]) {
      expect(first.layer).toBe(0);
      expect(first.x).toBeCloseTo(0);
      expect(first.y).toBeCloseTo(0);
    }
    expect(a.map((n) => `${n.x},${n.y}`)).not.toEqual(b.map((n) => `${n.x},${n.y}`));
  });

  it('places each layer outside the previous one', () => {
    const net = buildNetwork(7);
    for (const n of net) {
      if (n.layer === 0) continue;
      const half = LAYERS[n.layer - 1].size / 2;
      expect(Math.max(Math.abs(n.x), Math.abs(n.y))).toBeGreaterThan(half);
    }
  });

  it('reports layer progress monotonically', () => {
    let last = -1;
    for (let lit = 1; lit <= TOTAL_LIGHTS; lit++) {
      const { layer, progress } = layerProgress(lit);
      const v = layer + progress;
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
    expect(layerProgress(LAYER_START[3]).layer).toBe(3);
  });
});

describe('camera', () => {
  it('frames more of the world as lights are added, keeping every lit light in view', () => {
    const net = buildNetwork(5);
    let last = autoSpan(1, net);
    for (let lit = 2; lit <= TOTAL_LIGHTS; lit++) {
      const span = autoSpan(lit, net);
      expect(span).toBeGreaterThanOrEqual(last);
      for (let i = 0; i < lit; i++) expect(Math.max(Math.abs(net[i].x), Math.abs(net[i].y))).toBeLessThanOrEqual(span / 2);
      last = span;
    }
    expect(last).toBeGreaterThan(LAYERS[LAYERS.length - 2].size);
  });

  it('glides instead of cutting, even when the whole Earth is lit at once', () => {
    const net = buildNetwork(5);
    const cam = new Camera();
    cam.snap(autoSpan(1, net));
    const dt = 1 / 60;
    let prev = cam.span;
    let frames = 0;
    while (cam.span < autoSpan(TOTAL_LIGHTS, net) * 0.99 && frames < 60 * 60) {
      cam.update(autoSpan(TOTAL_LIGHTS, net), dt);
      expect(cam.span / prev).toBeLessThanOrEqual(Math.exp(dt) + 1e-9);
      prev = cam.span;
      frames++;
    }
    expect(frames).toBeGreaterThan(60 * 5);
    expect(frames).toBeLessThan(60 * 30);
  });

  it('lets the player look around and then drifts back', () => {
    const cam = new Camera();
    cam.snap(10);
    cam.look(-2);
    expect(cam.span).toBeCloseTo(10 * Math.exp(-2));
    for (let i = 0; i < 60 * 6; i++) cam.update(10, 1 / 60);
    expect(cam.span).toBeCloseTo(10, 1);
  });

  it('never lets the player zoom out past the auto view', () => {
    const cam = new Camera();
    cam.snap(10);
    cam.look(3);
    expect(cam.span).toBeCloseTo(10);
    cam.look(-1);
    cam.look(5);
    expect(cam.span).toBeCloseTo(10);
  });
});

describe('connecting lights', () => {
  it('connects automatically when the next light is affordable and charges for it', () => {
    const s = newState(0, 1);
    s.light = LAYERS[0].cost * 1.5;
    expect(connect(s)).toBe(1);
    expect(s.lit).toBe(2);
    // The first bulb comes lit, so the first paid light is the second of its layer.
    expect(s.light).toBeCloseTo(LAYERS[0].cost * (1.5 - COST_GROWTH));
    expect(nextCost(s)).toBeCloseTo(LAYERS[0].cost * COST_GROWTH ** 2);
  });

  it('stops at the last light', () => {
    const s = newState(0, 1);
    s.lit = TOTAL_LIGHTS;
    s.light = 1e300;
    expect(connect(s)).toBe(0);
    expect(nextCost(s)).toBe(Infinity);
  });

  it('produces by lights per layer', () => {
    const s = newState(0, 1);
    s.lit = LAYER_START[2] + 3;
    expect(baseProd(s)).toBeCloseTo(LAYERS[0].nodes * LAYERS[0].prod + LAYERS[1].nodes * LAYERS[1].prod + 3 * LAYERS[2].prod);
  });
});

describe('idle production (play-centric)', () => {
  it('is only IDLE_SHARE of base production', () => {
    const s = newState(0, 1);
    s.lit = 20;
    const before = s.runLight;
    s.field.targets = [];
    s.field.sparkleIn = 1e9; // nothing spawns, nothing is tapped
    s.field.flickerIn = 1e9;
    tick(s, 10);
    expect(s.runLight - before).toBeCloseTo(baseProd(s) * IDLE_SHARE * 10, 3);
  });

  it('offline pays OFFLINE_RATE of idle production, capped', () => {
    const s = newState(0, 1);
    s.lit = 20;
    const st = computeStats(s);
    const hour = offlineGain(s, s.lastSeen + 3600_000, st);
    expect(hour.amount).toBeCloseTo(st.idle * OFFLINE_RATE * 3600);
    const long = offlineGain(s, s.lastSeen + 100 * 3600_000, st);
    expect(long.seconds).toBe(OFFLINE_MAX_HOURS * 3600);
  });
});

describe('draft', () => {
  it('fills the gauge into pending picks and raises the target', () => {
    const s = newState(0, 1);
    addGauge(s, GAUGE_START);
    expect(s.draft.pending).toBe(1);
    expect(s.draft.target).toBeGreaterThan(GAUGE_START);
  });

  it('paces later goals by the recent earning rate', () => {
    const s = newState(0, 1);
    s.draft.picks = 10;
    s.draft.earnRate = 1000;
    addGauge(s, GAUGE_START);
    expect(s.draft.target).toBeGreaterThanOrEqual(1000 * 150);
  });

  it('offers distinct cards; a new card joins at zero points, an owned one opens the roulette', () => {
    const s = newState(0, 3);
    s.draft.pending = 2;
    openOffer(s);
    const offer = s.draft.offer!;
    expect(new Set(offer).size).toBe(offer.length);
    expect(offer.length).toBe(3);
    const id = offer[0];
    pick(s, id);
    expect(s.cards[id]).toEqual({ a: 0, b: 0, c: 0 });
    s.draft.offer = [id, ...s.draft.offer!.filter((x) => x !== id)].slice(0, 3);
    pick(s, id);
    expect(s.draft.roulette?.card).toBe(id);
    expect(isPaused(s)).toBe(true);
  });

  it('refuses a card that was not offered', () => {
    const s = newState(0, 1);
    s.draft.pending = 1;
    openOffer(s);
    expect(pick(s, 'nope')).toBe(false);
  });

  it('pauses time while an offer is open', () => {
    const s = newState(0, 1);
    s.draft.pending = 1;
    openOffer(s);
    const t = s.fx.time;
    tick(s, 5);
    expect(s.fx.time).toBe(t);
  });
});

describe('save', () => {
  it('round-trips state, without the field', () => {
    const s = newState(1000, 9);
    s.lit = 40;
    s.light = 123;
    s.cards.chain = { a: 1, b: 2, c: 0 };
    s.fx.chests = [0, 5];
    s.fx.piggy = { stored: 10, age: 20 };
    s.field.targets.push({ id: 1, kind: 'sparkle', x: 0, y: 0, rel: false, vx: 0, vy: 0, born: 0, life: 3, hp: 0, node: 0, mult: 1, pull: 0 });
    const back = deserialize(serialize(s))!;
    expect(back.lit).toBe(40);
    expect(back.cards.chain).toEqual({ a: 1, b: 2, c: 0 });
    expect(back.fx.chests).toEqual([0, 5]);
    expect(back.fx.piggy).toEqual({ stored: 10, age: 20 });
    expect(back.field.targets).toEqual([]);
  });

  it('turns a v0.3 save into v3: lights and light kept, cards refunded as picks (AC10)', () => {
    const old = {
      version: 2,
      state: {
        lit: 77,
        light: 5000,
        runLight: 9000,
        seed: 4,
        rng: 8,
        lastSeen: 1,
        cards: { sparkle: 3, goldenGoose: 1 },
        draft: { gauge: 3, target: 50, pending: 1, offer: ['x'], picks: 14 },
        fx: { time: 100, power: { heat: 2 }, combo: 4 },
      },
    };
    const s = deserialize(JSON.stringify(old))!;
    expect(s.lit).toBe(77);
    expect(s.light).toBe(5000);
    expect(s.seed).toBe(4);
    expect(s.cards).toEqual({});
    expect(s.draft.pending).toBe(REFUND_MAX);
    expect(s.draft.offer).toBeNull();
    expect(s.fx.chests).toEqual([]);
    expect(Object.keys(s.fx)).not.toContain('power');
    tick(s, 1); // still playable
  });

  it('runs migrations in order up to the target version', () => {
    const seen: number[] = [];
    const out = migrate({ version: 1, state: {} }, { 1: (x) => (seen.push(1), x), 2: (x) => (seen.push(2), x) }, 3);
    expect(seen).toEqual([1, 2]);
    expect(out.version).toBe(3);
  });

  it('rejects garbage', () => {
    expect(deserialize('nope')).toBeNull();
    expect(deserialize('{"version":"x"}')).toBeNull();
  });
});

describe('format', () => {
  it('uses short suffixes', () => {
    expect(fmt(0.5)).toBe('0.5');
    expect(fmt(1234)).toBe('1.23K');
    expect(fmt(999_999)).toBe('1.00M');
    expect(fmt(3e13)).toBe('30.0T');
  });
});


// Player-model bots (docs/cards.md v2 §7). Averages of a few seeds keep this quick; the full table comes from
// tests/balance-report.test.ts.
describe('balance (AC9, whole Earth lit)', () => {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const avg = (f: (seed: number) => number) => seeds.map(f).reduce((a, b) => a + b, 0) / seeds.length / 60;

  it('idle play alone does not light the Earth within 4 hours', () => {
    expect(timeToEarth(newState(0, 1), IDLE, randomBot(1), 4 * 3600)).toBe(Infinity);
  });

  const casual = avg((sd) => timeToEarth(newState(0, sd), CASUAL, randomBot(sd + 11), 4 * 3600, sd));
  it('casual play with random picks takes 60 to 120 minutes', () => {
    expect(casual).toBeGreaterThanOrEqual(60);
    expect(casual).toBeLessThanOrEqual(120);
  });

  it('skilled play leaning on one color is faster than casual random play', () => {
    const skilled = avg((sd) => timeToEarth(newState(0, sd), SKILLED, colorBot('white'), 4 * 3600, sd));
    expect(skilled).toBeLessThan(casual);
  });

  it('aiming at an evolution (and its set) can light the Earth in 25 to 40 minutes', () => {
    const evo = avg((sd) => timeToEarth(newState(0, sd), SKILLED, evolutionBot(['sleighRoad']), 4 * 3600, sd));
    expect(evo).toBeGreaterThanOrEqual(25);
    expect(evo).toBeLessThanOrEqual(40);
  });
});
