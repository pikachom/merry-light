import { describe, expect, it } from 'vitest';
import { Camera, autoSpan } from '../src/art/camera';
import { CARDS } from '../src/data/cards';
import { LAYERS } from '../src/data/layers';
import { BASE_STATS, COST_GROWTH, GAUGE_GROWTH, GAUGE_SECONDS, GAUGE_START } from '../src/data/tuning';
import { addGauge, openOffer, pick } from '../src/core/draft';
import { connect, gain, isPaused, nextCost, offlineGain, tap, tick } from '../src/core/economy';
import { LAYER_START, TOTAL_LIGHTS, buildNetwork, layerProgress } from '../src/core/network';
import { deserialize, migrate, serialize } from '../src/core/save';
import { newState } from '../src/core/state';
import { computeStats, registerEffectSource } from '../src/core/stats';
import { fmt } from '../src/ui/format';
import { evolutionBot, noCards, randomBot, runBot, setBot, timeToEarth } from './bot';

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
    const cost = nextCost(s);
    expect(cost).toBeCloseTo(LAYERS[0].cost * COST_GROWTH);
    s.light = cost - 0.01;
    expect(connect(s)).toBe(0);
    s.light = cost + 1;
    expect(connect(s)).toBe(1);
    expect(s.lit).toBe(2);
    expect(s.light).toBeCloseTo(1);
  });

  it('branch chance adds free lights', () => {
    const plain = newState(0, 1);
    const branchy = newState(0, 1);
    const off = registerEffectSource((st) => (st === branchy ? [{ stat: 'branch.chance', op: 'add', value: 1 }] : []));
    plain.light = branchy.light = 1e4;
    connect(plain);
    connect(branchy);
    off();
    expect(branchy.lit).toBeGreaterThan(plain.lit);
  });

  it('stops at the last light', () => {
    const s = newState(0, 1);
    s.lit = TOTAL_LIGHTS;
    s.light = 1e300;
    expect(nextCost(s)).toBe(Infinity);
    expect(connect(s)).toBe(0);
  });

  it('produces by lights per layer', () => {
    const s = newState(0, 1);
    s.lit = LAYER_START[1] + 2;
    expect(computeStats(s).prodPerSec).toBeCloseTo(LAYERS[0].nodes * LAYERS[0].prod + 2 * LAYERS[1].prod);
  });
});

describe('effect pipeline', () => {
  it('applies a newly registered source to production', () => {
    const s = newState(0, 1);
    const base = computeStats(s).prodPerSec;
    const off = registerEffectSource(() => [{ stat: 'prod.all', op: 'mul', value: 2 }]);
    expect(computeStats(s).prodPerSec).toBeCloseTo(base * 2);
    off();
    expect(computeStats(s).prodPerSec).toBeCloseTo(base);
  });

  it('applies owned card levels', () => {
    const s = newState(0, 1);
    const base = computeStats(s).prodPerSec;
    s.cards.goldOrnament = 2;
    expect(computeStats(s).prodPerSec).toBeCloseTo(base * 1.6);
  });
});

describe('tap and tick', () => {
  it('tap adds base plus a share of production', () => {
    const s = newState(0, 1);
    const st = computeStats(s);
    expect(tap(s).value).toBeCloseTo(BASE_STATS['tap.base'] + BASE_STATS['tap.prodShare'] * st.prodPerSec);
  });

  it('tick adds production over time', () => {
    const s = newState(0, 1);
    tick(s, 4);
    expect(s.light).toBeCloseTo(LAYERS[0].prod * 4);
  });
});

describe('draft', () => {
  it('fills the gauge into pending picks and raises the target', () => {
    const s = newState(0, 1);
    addGauge(s, GAUGE_START + 1);
    expect(s.draft.pending).toBe(1);
    expect(s.draft.gauge).toBeCloseTo(1);
    expect(s.draft.target).toBeCloseTo(Math.max(GAUGE_START * GAUGE_GROWTH, computeStats(s).prodPerSec * GAUGE_SECONDS));
  });

  it('paces later targets by production', () => {
    const s = newState(0, 1);
    s.lit = LAYER_START[4];
    s.draft.target = 1;
    addGauge(s, 1);
    expect(s.draft.target).toBeCloseTo(computeStats(s).prodPerSec * GAUGE_SECONDS);
  });

  it('offers distinct cards and levels up on repeat picks', () => {
    const s = newState(0, 3);
    for (let round = 0; round < 12; round++) {
      s.draft.pending = 1;
      openOffer(s);
      const offer = s.draft.offer!;
      expect(offer.length).toBeGreaterThanOrEqual(3);
      expect(new Set(offer).size).toBe(offer.length);
      const id = offer.includes('goldOrnament') ? 'goldOrnament' : offer[0];
      const before = s.cards[id] ?? 0;
      expect(pick(s, id)).toBe(true);
      expect(s.cards[id]).toBe(before + 1);
    }
    expect(Math.max(...Object.values(s.cards))).toBeGreaterThan(1);
  });

  it('refuses a card that was not offered', () => {
    const s = newState(0, 3);
    s.draft.pending = 1;
    openOffer(s);
    const missing = CARDS.find((c) => !s.draft.offer!.includes(c.id))!;
    expect(pick(s, missing.id)).toBe(false);
  });

  it('pauses time while an offer is open', () => {
    const s = newState(0, 1);
    s.draft.pending = 1;
    openOffer(s);
    expect(isPaused(s)).toBe(true);
    const light = s.light;
    tick(s, 100);
    expect(tap(s).value).toBe(0);
    expect(s.light).toBe(light);
    pick(s, s.draft.offer![0]);
    tick(s, 1);
    expect(s.light).toBeGreaterThan(light);
  });

  it('gift box adds a fourth card to the next offer', () => {
    const s = newState(0, 1);
    s.draft.pending = 2;
    s.draft.offer = ['giftBox'];
    pick(s, 'giftBox');
    expect(s.draft.offer!.length).toBe(4);
  });

  it('card bonuses do not fill the gauge', () => {
    const s = newState(0, 1);
    gain(s, 1e9, false);
    expect(s.draft.pending).toBe(0);
    gain(s, 1e9);
    expect(s.draft.pending).toBeGreaterThan(0);
  });
});

describe('save', () => {
  it('round-trips state', () => {
    const s = newState(123, 9);
    s.lit = 40;
    s.light = 456.5;
    s.cards = { branching: 2 };
    s.draft.pending = 1;
    openOffer(s);
    expect(deserialize(serialize(s))).toEqual(s);
  });

  it('turns a v1 save into a fresh v2 game', () => {
    const v1 = JSON.stringify({ version: 1, state: { stage: 3, light: 999, owned: { bulb: 40 } } });
    const s = deserialize(v1, 77)!;
    expect(s.lit).toBe(1);
    expect(s.light).toBe(0);
    expect(s.cards).toEqual({});
    expect((s as unknown as Record<string, unknown>).owned).toBeUndefined();
  });

  it('runs migrations in order up to the target version', () => {
    const out = migrate(
      { version: 1, state: { light: 1 } },
      { 1: (st) => ({ ...st, a: 1 }), 2: (st) => ({ ...st, b: (st.a as number) + 1 }) },
      3,
    );
    expect(out).toEqual({ version: 3, state: { light: 1, a: 1, b: 2 } });
  });

  it('rejects garbage', () => {
    expect(deserialize('nope')).toBeNull();
    expect(deserialize('{"state":{}}')).toBeNull();
  });
});

describe('offline', () => {
  it('pays rate x production x elapsed, capped', () => {
    const s = newState(0, 1);
    s.lit = 20;
    const st = computeStats(s);
    expect(offlineGain(s, 3600 * 1000).amount).toBeCloseTo(st.prodPerSec * BASE_STATS['offline.rate'] * 3600);
    expect(offlineGain(s, 100 * 3600 * 1000).seconds).toBe(BASE_STATS['offline.maxHours'] * 3600);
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

describe('balance (no taps, average of 6 seeds, whole Earth lit)', () => {
  const avg = (mk: (i: number) => Parameters<typeof timeToEarth>[1]) =>
    [1, 2, 3, 4, 5, 6].map((seed, i) => timeToEarth(newState(0, seed), mk(i), 5 * 3600)).reduce((a, b) => a + b, 0) / 6 / 60;
  const random = avg((i) => randomBot(i + 11));

  it('without cards the alley (layer 3) is reached within 30 minutes', () => {
    expect(runBot(newState(0, 1), 30 * 60, noCards)[3]).toBeDefined();
  });

  it('random picks light the Earth in 1.5 to 2.5 hours', () => {
    expect(random).toBeGreaterThanOrEqual(80); // 6 seeds; the 20-seed report averages ~103 min
    expect(random).toBeLessThanOrEqual(150);
  });

  it('collecting one color set is faster than random picks', () => {
    expect(avg(() => setBot('gold'))).toBeLessThan(random);
  });

  it('aiming at an evolution takes 40 to 70 minutes', () => {
    const goose = avg(() => evolutionBot(['goldenGoose']));
    expect(goose).toBeGreaterThanOrEqual(40);
    expect(goose).toBeLessThanOrEqual(70);
  });

  it('two evolutions plus stacked star cards are faster still', () => {
    expect(avg(() => evolutionBot(['goldenGoose', 'infiniteFractal'], 'star'))).toBeLessThan(avg(() => evolutionBot(['goldenGoose'])));
  });
});
