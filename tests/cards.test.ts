import { describe, expect, it } from 'vitest';
import { available, offerWeight, openOffer, pick, readyEvolutions } from '../src/core/draft';
import { settleFx, tap, tick } from '../src/core/economy';
import { catchEvent, startEvent, stepEvents } from '../src/core/events';
import { blackout } from '../src/core/power';
import { deserialize, serialize } from '../src/core/save';
import { newState, type GameState } from '../src/core/state';
import { cardCtx, computeStats, registerEffectSource } from '../src/core/stats';
import { CARD_BY_ID, CARDS, EVOLUTIONS, type CardColor } from '../src/data/cards';
import { setEffects } from '../src/data/sets';
import { CHOIR_MULT, SNOW_SEC } from '../src/data/tuning';
import { ko } from '../src/i18n/ko';
import { t } from '../src/i18n';

// docs/cards.md §3–4: id color rarity tags
const SPEC = `
sparkle red common tap
doubleTap red common tap
carolRhythm red rare tap,carol
fireFinger red rare tap
combo red rare tap,time
redNose red common tap,star
handWarmer red common tap
frostbite red curse tap
branching green rare connect
fractal green legendary connect
longWire green common connect
celebrate green common connect
chainLight green rare connect,time
pinecone green common connect
giantBulb green rare connect
tangled green curse connect
goldOrnament gold common star
topStar gold rare star
goldenRibbon gold common gift
piggyBank gold rare time
glitter gold common -
shootingStar gold legendary star
goldenXmas gold rare star
luxury gold curse -
overload blue curse power
generator blue common power
blackoutGamble blue legendary blackout
battery blue rare power
fuseMaster blue common blackout
blueLed blue common power
tesla blue rare power,tap
firstSnow white common snow
snowmen white rare snow
prism white legendary snow
sleighLights white common gift
choir white common carol
giftBox white rare gift
wrapping white rare gift
lumiBlessing white legendary star,carol
`;

const EVOS: Record<string, [string, string]> = {
  infiniteFractal: ['branching', 'fractal'],
  santaHand: ['sparkle', 'carolRhythm'],
  blizzardKingdom: ['firstSnow', 'prism'],
  blackoutFestival: ['overload', 'blackoutGamble'],
  santaWorkshop: ['giftBox', 'wrapping'],
  goldenGoose: ['piggyBank', 'goldOrnament'],
  lightHighway: ['chainLight', 'longWire'],
};

/** A state that never opens a card offer by itself. */
function quiet(seed = 1): GameState {
  const s = newState(0, seed);
  s.draft.target = 1e300;
  s.fx.eventIn = 1e9;
  return s;
}

describe('card data (AC2)', () => {
  it('has the 39 cards of docs/cards.md with their colors, rarities and tags', () => {
    const rows = SPEC.trim().split('\n').map((l) => l.split(' '));
    expect(CARDS.length).toBe(39);
    expect(CARDS.map((c) => c.id)).toEqual(rows.map((r) => r[0]));
    for (const [id, color, rarity, tags] of rows) {
      const c = CARD_BY_ID[id];
      expect([id, c.color, c.rarity, c.tags.join(',') || '-']).toEqual([id, color, rarity, tags]);
    }
  });

  it('has the 7 evolutions with their materials', () => {
    expect(EVOLUTIONS.length).toBe(7);
    for (const e of EVOLUTIONS) expect(e.from).toEqual(EVOS[e.id]);
  });

  it('gives every card a name and a fully filled description at every level', () => {
    for (const c of [...CARDS, ...EVOLUTIONS]) {
      expect(ko[`card.${c.id}.name`], c.id).toBeTruthy();
      expect(ko[`card.${c.id}.desc`], c.id).toBeTruthy();
      for (let lv = 1; lv <= 5; lv++) expect(t(`card.${c.id}.desc`, c.desc(lv))).not.toMatch(/\{/);
    }
  });
});

describe('combos (AC3)', () => {
  const colors = (o: Partial<Record<CardColor, number>>) => ({ red: 0, green: 0, gold: 0, blue: 0, white: 0, ...o });
  const prodMul = (fx: ReturnType<typeof setEffects>) =>
    fx.filter((e) => e.stat === 'prod.all' && e.op === 'mul').reduce((m, e) => m * e.value, 1);

  it('color sets unlock at 2 / 4 / 6 cards (gold tiers replace each other)', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => prodMul(setEffects(colors({ gold: n }))))).toEqual(
      [1, 1.5, 1.5, 2, 2, 4].map((v) => expect.closeTo(v, 9)),
    );
    expect(setEffects(colors({ red: 1 }))).toEqual([]);
    expect(setEffects(colors({ red: 2 })).length).toBe(1);
  });

  it('the hidden rainbow set needs one card of every color', () => {
    expect(prodMul(setEffects(colors({ red: 1, green: 1, gold: 1, blue: 1, white: 1 })))).toBe(3);
    expect(prodMul(setEffects(colors({ red: 1, green: 1, gold: 1, blue: 1 })))).toBe(1);
  });

  it('tag scalers multiply with each card of their tag', () => {
    const at = (snow: number) => {
      const s = quiet();
      s.cards.snowmen = 1;
      if (snow > 1) s.cards.firstSnow = 1;
      if (snow > 2) s.cards.prism = 1;
      return computeStats(s).mods.get('prod.all', 1);
    };
    expect(at(1)).toBeCloseTo(1.25);
    expect(at(2)).toBeCloseTo(1.25 ** 2);
    expect(at(3)).toBeCloseTo(1.25 ** 3);
  });

  it('two materials at Lv3 put their evolution in the next offer; after it the materials are gone but still count', () => {
    const s = quiet(4);
    s.cards.firstSnow = 3;
    s.cards.prism = 2;
    expect(readyEvolutions(s)).toEqual([]);
    s.cards.prism = 3;
    s.draft.pending = 1;
    openOffer(s);
    expect(s.draft.offer![0]).toBe('blizzardKingdom');
    pick(s, 'blizzardKingdom');
    expect(s.cards.blizzardKingdom).toBe(1);
    const ids = available(s).map((c) => c.id);
    expect(ids).not.toContain('firstSnow');
    expect(ids).not.toContain('prism');
    expect(cardCtx(s).colors.white).toBe(3);
    expect(readyEvolutions(s)).toEqual([]);
  });

  it('never offers more than one curse at a time', () => {
    let curses = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = quiet(seed);
      s.draft.extraCharges = 1; // four cards: more room for curses
      s.draft.pending = 1;
      openOffer(s);
      const n = s.draft.offer!.filter((id) => CARD_BY_ID[id].rarity === 'curse').length;
      expect(n).toBeLessThanOrEqual(1);
      curses += n;
    }
    expect(curses).toBeGreaterThan(0);
  });

  it('weighs cards sharing a color or tag (and aimed evolution halves) higher', () => {
    const s = quiet();
    s.cards.goldOrnament = 1;
    expect(offerWeight(s, CARD_BY_ID.topStar)).toBeCloseTo(28 * 1.5);
    expect(offerWeight(s, CARD_BY_ID.generator)).toBeCloseTo(60);
    expect(offerWeight(s, CARD_BY_ID.piggyBank)).toBeCloseTo(28 * 1.5 * 4);
    // Statistically, too: owning gold makes gold show up more often.
    const share = (own: boolean) => {
      let gold = 0;
      let all = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const st = quiet(seed);
        if (own) st.cards.glitter = 1;
        st.draft.pending = 1;
        openOffer(st);
        gold += st.draft.offer!.filter((id) => CARD_BY_ID[id].color === 'gold').length;
        all += st.draft.offer!.length;
      }
      return gold / all;
    };
    expect(share(true)).toBeGreaterThan(share(false));
  });
});

describe('tapping (AC3)', () => {
  it('a critical tap multiplies the light', () => {
    const s = quiet();
    const off = registerEffectSource((st) => (st === s ? [{ stat: 'tap.critChance', op: 'add', value: 1 }] : []));
    const st = computeStats(s);
    const r = tap(s);
    off();
    expect(r.crit).toBe(true);
    expect(r.value).toBeCloseTo(st.tapValue * st.critMult);
  });

  it('quick taps build a combo, a pause resets it', () => {
    const s = quiet();
    s.cards.combo = 5;
    const a = tap(s).value;
    const b = tap(s).value;
    expect(b / a).toBeCloseTo(1.1);
    s.fx.time += 5;
    expect(tap(s).value).toBeCloseTo(a);
  });

  it('taps on the beat are critical more often with carol rhythm', () => {
    const rate = (onBeat: boolean) => {
      const s = quiet(9);
      s.cards.sparkle = 1;
      s.cards.carolRhythm = 1;
      let n = 0;
      for (let i = 0; i < 4000; i++) if (tap(s, onBeat).crit) n++;
      return n / 4000;
    };
    expect(rate(false)).toBeCloseTo(0.08, 1);
    expect(rate(true)).toBeCloseTo(0.26, 1);
  });
});

describe('power and blackouts (AC3)', () => {
  it('no blue card, no power grid', () => {
    const s = quiet();
    s.lit = 40;
    for (let i = 0; i < 200; i++) tick(s, 1);
    expect(s.fx.power.out).toBe(0);
    expect(computeStats(s).power.active).toBe(false);
  });

  it('overload heats the grid into a blackout; the lights return with the gamble burst', () => {
    const s = quiet();
    s.lit = 40;
    s.cards.overload = 1;
    s.cards.blackoutGamble = 1;
    let sec = 0;
    while (s.fx.power.out <= 0 && sec < 120) {
      tick(s, 1);
      sec++;
    }
    expect(s.fx.power.out).toBeGreaterThan(0);
    const dark = computeStats(s); // two blue cards: the blue set keeps half the production running
    expect(dark.power.keep).toBe(0.5);
    expect(dark.prodPerSec).toBeCloseTo(dark.steadyProd * 0.5);
    while (s.fx.power.out > 0 && sec < 200) {
      tick(s, 1);
      sec++;
    }
    expect(s.fx.power.out).toBe(0);
    expect(s.fx.buffs.gamble).toBeGreaterThan(0);
    const st = computeStats(s);
    expect(st.prodPerSec).toBeCloseTo(st.steadyProd * st.power.gambleMult);
  });

  it('the battery pays back part of what a blackout cost', () => {
    const s = quiet();
    s.lit = 40;
    s.cards.generator = 1;
    s.cards.battery = 1;
    blackout(s, computeStats(s));
    const before = s.light;
    while (s.fx.power.out > 0) tick(s, 1);
    expect(s.light).toBeGreaterThan(before);
  });

  it('fuse master: one tap brings the lights back, and that tap is critical', () => {
    const s = quiet();
    s.lit = 40;
    s.cards.fuseMaster = 1;
    blackout(s, computeStats(s));
    const r = tap(s);
    expect(r.repaired).toBe(true);
    expect(r.crit).toBe(true);
    expect(s.fx.power.out).toBe(0);
  });
});

describe('events (AC3)', () => {
  it('an event comes up when its timer runs out and its buff expires', () => {
    const s = quiet();
    s.fx.eventIn = 0;
    stepEvents(s, 0.1, computeStats(s));
    expect(Object.keys(s.fx.buffs).length).toBe(1);
    expect(s.fx.eventIn).toBeGreaterThan(0);
    s.fx.buffs = {};
    startEvent(s, 'snow', computeStats(s));
    expect(computeStats(s).prodMult).toBeGreaterThan(0);
    stepEvents(s, SNOW_SEC + 1, computeStats(s));
    expect(s.fx.buffs.snow).toBeUndefined();
  });

  it('the choir doubles production while it sings', () => {
    const s = quiet();
    const base = computeStats(s).prodPerSec;
    startEvent(s, 'choir', computeStats(s));
    expect(computeStats(s).prodPerSec).toBeCloseTo(base * CHOIR_MULT);
  });

  it('catching the sleigh pays; catching Lumi opens a card pick', () => {
    const s = quiet();
    s.lit = 20;
    const st = computeStats(s);
    startEvent(s, 'sleigh', st);
    const v = catchEvent(s, 'sleigh', st);
    expect(v).toBeCloseTo(st.steadyProd * 30);
    expect(catchEvent(s, 'sleigh', st)).toBe(0); // gone
    startEvent(s, 'lumi', st);
    catchEvent(s, 'lumi', st);
    expect(s.draft.offer).not.toBeNull();
  });
});

describe('save with run effects (AC3)', () => {
  it('round-trips buffs and the power grid; older saves get defaults', () => {
    const s = quiet();
    s.cards = { overload: 2, firstSnow: 1 };
    s.fx.buffs = { snow: 5, gamble: 3 };
    s.fx.power.heat = 0.5;
    s.fx.combo = 3;
    expect(deserialize(serialize(s))).toEqual(s);
    const old = JSON.stringify({ version: 2, state: { lit: 5, light: 10, cards: {}, draft: {} } });
    const o = deserialize(old)!;
    expect(o.fx.power).toEqual({ heat: 0, out: 0, stored: 0, cycle: 0 });
    expect(o.fx.buffs).toEqual({});
  });

  it('a long absence clears timed effects', () => {
    const s = quiet();
    s.fx.buffs = { snow: 5 };
    s.fx.power.out = 3;
    settleFx(s);
    expect(s.fx.buffs).toEqual({});
    expect(s.fx.power.out).toBe(0);
  });
});
