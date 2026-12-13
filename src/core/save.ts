import { newField, newState, type FxState, type GameState } from './state';

export const SAVE_KEY = 'merry-light-save';
export const SAVE_VERSION = 3;

/** Most card picks handed back when v1 cards are cleared (save v2 → v3). */
export const REFUND_MAX = 10;

type Raw = { version: number; state: Record<string, unknown> };
export type Migration = (state: Record<string, unknown>) => Record<string, unknown>;

/**
 * Upgrades from version N to N+1, keyed by N. Add an entry whenever GameState changes shape
 * in a way that defaults cannot cover (renamed or restructured fields).
 */
export const MIGRATIONS: Record<number, Migration> = {
  // v1 (shop + regions) has nothing that maps onto v2: start a fresh run.
  1: () => ({}),
  // v2 cards (levels) do not map onto v3 (branch points): keep the lights and light, clear the cards and timed
  // effects, and hand back one pick per card taken (up to REFUND_MAX).
  2: (st) => {
    const draft = (st.draft ?? {}) as Record<string, unknown>;
    const picks = typeof draft.picks === 'number' ? draft.picks : 0;
    const pending = typeof draft.pending === 'number' ? draft.pending : 0;
    return {
      lit: st.lit,
      light: st.light,
      runLight: st.runLight,
      seed: st.seed,
      rng: st.rng,
      lastSeen: st.lastSeen,
      hintDone: true,
      draft: {
        gauge: draft.gauge,
        target: draft.target,
        pending: Math.min(REFUND_MAX, picks + pending),
        picks: 0,
      },
    };
  },
};

export function migrate(raw: Raw, migrations: Record<number, Migration> = MIGRATIONS, target = SAVE_VERSION): Raw {
  let { version, state } = raw;
  while (version < target) {
    const m = migrations[version];
    if (m) state = m(state);
    version += 1;
  }
  return { version, state };
}

/** The field is not saved: it refills within seconds. */
export function serialize(s: GameState): string {
  const { field: _field, ...rest } = s;
  return JSON.stringify({ version: SAVE_VERSION, state: rest });
}

const defined = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Parse a save; fields missing from older saves fall back to new-game defaults. */
export function deserialize(json: string, now = Date.now()): GameState | null {
  try {
    const raw = JSON.parse(json) as Raw;
    if (!raw || typeof raw.version !== 'number' || typeof raw.state !== 'object') return null;
    const { state } = migrate(raw);
    const base = newState(now);
    const fx = (state.fx ?? {}) as Partial<FxState>;
    return {
      ...base,
      ...defined(state),
      cards: { ...(state.cards as GameState['cards']) },
      // lastRun = runLight: light earned before this load (or in an older save without it) is not a burst of earning.
      draft: {
        ...base.draft,
        ...defined((state.draft ?? {}) as object),
        offer: null,
        roulette: null,
        lastRun: typeof state.runLight === 'number' ? state.runLight : 0,
      },
      fx: {
        ...base.fx,
        ...fx,
        buffs: { ...fx.buffs },
        timers: { ...fx.timers },
        piggy: { ...base.fx.piggy, ...fx.piggy },
        chests: [...(fx.chests ?? [])],
      },
      field: newField(),
    } as GameState;
  } catch {
    return null;
  }
}

export function saveGame(s: GameState, storage: Storage = localStorage, now = Date.now()) {
  s.lastSeen = now;
  storage.setItem(SAVE_KEY, serialize(s));
}

export function loadGame(storage: Storage = localStorage): GameState | null {
  const json = storage.getItem(SAVE_KEY);
  return json ? deserialize(json) : null;
}

/** Version of the stored save (0 when there is none), read before loading so the app can explain a migration. */
export function savedVersion(storage: Storage = localStorage): number {
  try {
    const raw = JSON.parse(storage.getItem(SAVE_KEY) ?? 'null') as { version?: unknown } | null;
    return typeof raw?.version === 'number' ? raw.version : 0;
  } catch {
    return 0;
  }
}

export function clearSave(storage: Storage = localStorage) {
  storage.removeItem(SAVE_KEY);
}
