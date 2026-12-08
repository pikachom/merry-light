import { it } from 'vitest';
import { newState } from '../src/core/state';
import { evolutionBot, noCards, randomBot, setBot, timeToEarth, runBot } from './bot';

// Balance table for docs/progress.md. Opt-in (slow): BALANCE_REPORT=1 npx vitest run tests/balance-report.test.ts
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
it.skipIf(!env.BALANCE_REPORT)('report', () => {
  const seeds = Array.from({ length: 20 }, (_, i) => i + 1);
  const bots: Record<string, (i: number) => any> = {
    none: () => noCards,
    random: (i) => randomBot(i + 11),
    set: () => setBot('gold'),
    evo: () => evolutionBot(['goldenGoose']),
    evoHw: () => evolutionBot(['lightHighway']),
    combo: () => evolutionBot(['goldenGoose', 'infiniteFractal'], 'star'),
    comboGL: () => evolutionBot(['goldenGoose', 'lightHighway'], 'star'),
  };
  for (const [name, mk] of Object.entries(bots)) {
    const ts: number[] = [];
    let layers = '';
    seeds.forEach((seed, i) => {
      const s = newState(0, seed);
      const t = timeToEarth(s, mk(i), 5 * 3600);
      ts.push(t);
      if (i === 0) {
        const s2 = newState(0, seed);
        layers = runBot(s2, 5 * 3600, mk(i)).map((x) => (x / 60).toFixed(0)).join(',');
        layers += ' cards=' + JSON.stringify(s2.cards);
      }
    });
    const avg = ts.reduce((a, b) => a + b, 0) / ts.length;
    console.log(name, 'avg min', (avg / 60).toFixed(1), ts.map((t) => (t / 60).toFixed(0)).join(' '), '| layers', layers);
  }
}, 600000);
