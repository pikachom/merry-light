import { it } from 'vitest';
import { newState } from '../src/core/state';
import { LAYERS } from '../src/data/layers';
import { CASUAL, IDLE, SKILLED, colorBot, evolutionBot, randomBot, runBot, type Picker, type Player } from './bot';

// Balance table for docs/progress.md. Opt-in (slow):
// BALANCE_REPORT=1 npx vitest run tests/balance-report.test.ts --silent=false --reporter=verbose
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
it.skipIf(!env.BALANCE_REPORT)('report', () => {
  // Try-out knob: BALANCE_COSTS=1,1,1,2,3,... multiplies each layer's cost for this run.
  env.BALANCE_COSTS?.split(',').forEach((m, k) => (LAYERS[k].cost *= Number(m)));
  const n = Number(env.BALANCE_SEEDS ?? 12);
  const seeds = Array.from({ length: n }, (_, i) => i + 1);
  const bots: Record<string, [Player, (i: number) => Picker]> = {
    idle: [IDLE, (i) => randomBot(i + 11)],
    casual: [CASUAL, (i) => randomBot(i + 11)],
    skilledRandom: [SKILLED, (i) => randomBot(i + 11)],
    skilledColor: [SKILLED, () => colorBot('red')],
    skilledGold: [SKILLED, () => colorBot('gold')],
    skilledWhite: [SKILLED, () => colorBot('white')],
    skilledBlue: [SKILLED, () => colorBot('blue')],
    skilledGreen: [SKILLED, () => colorBot('green')],
    skilledEvoFw: [SKILLED, () => evolutionBot(['fireworks'])],
    skilledEvoGoose: [SKILLED, () => evolutionBot(['goose'])],
    skilledEvoBliz: [SKILLED, () => evolutionBot(['blizzard'])],
    skilledEvoFest: [SKILLED, () => evolutionBot(['festival'])],
    skilledEvoRoad: [SKILLED, () => evolutionBot(['sleighRoad'])],
    casualEvoFw: [CASUAL, () => evolutionBot(['fireworks'])],
    casualEvoGoose: [CASUAL, () => evolutionBot(['goose'])],
    casualEvoBliz: [CASUAL, () => evolutionBot(['blizzard'])],
    casualEvoFest: [CASUAL, () => evolutionBot(['festival'])],
    casualEvoRoad: [CASUAL, () => evolutionBot(['sleighRoad'])],
  };
  const only = env.BALANCE_ONLY?.split(',');
  for (const [name, [player, mk]] of Object.entries(bots)) {
    if (only && !only.includes(name)) continue;
    const ts: number[] = [];
    let detail = '';
    seeds.forEach((seed, i) => {
      const s = newState(0, seed);
      const r = runBot(s, 4 * 3600, player, mk(i), seed);
      ts.push(s.lit >= 342 ? r[r.length - 1] : Infinity);
      if (i === 0) {
        const evo = Object.keys(s.cards).filter((id) => ['fireworks', 'goose', 'blizzard', 'festival', 'sleighRoad'].includes(id));
        detail = r.map((x) => (x / 60).toFixed(0)).join(',') + ` picks=${s.draft.picks} cards=${Object.keys(s.cards).length} evo=${evo}`;
      }
    });
    const fin = ts.filter(Number.isFinite);
    const avg = fin.reduce((a, b) => a + b, 0) / Math.max(1, fin.length);
    console.log(
      name.padEnd(15),
      'avg min',
      fin.length ? (avg / 60).toFixed(1) : '-',
      `done ${fin.length}/${ts.length} |`,
      ts.map((t) => (Number.isFinite(t) ? (t / 60).toFixed(0) : 'x')).join(' '),
      '| seed1 layers',
      detail,
    );
  }
}, 1_800_000);
