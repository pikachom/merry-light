import { newState, type FxState, type GameState } from './state';

export const SAVE_KEY = 'merry-light-save';
export const SAVE_VERSION = 2;

type Raw = { version: number; state: Record<string, unknown> };
export type Migration = (state: Record<string, unknown>) => Record<string, unknown>;

/**
 * Upgrades from version N to N+1, keyed by N. Add an entry whenever GameState changes shape
 * in a way that defaults cannot cover (renamed or restructured fields).
 */
export const MIGRATIONS: Record<number, Migration> = {
  // v1 (shop + regions) has nothing that maps onto v2: start a fresh run.
  1: () => ({}),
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

export function serialize(s: GameState): string {
  return JSON.stringify({ version: SAVE_VERSION, state: s });
}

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
      ...state,
      cards: { ...(state.cards as Record<string, number>) },
      draft: { ...base.draft, ...(state.draft as object) },
      fx: {
        ...base.fx,
        ...fx,
        buffs: { ...fx.buffs },
        power: { ...base.fx.power, ...fx.power },
      },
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

export function clearSave(storage: Storage = localStorage) {
  storage.removeItem(SAVE_KEY);
}
