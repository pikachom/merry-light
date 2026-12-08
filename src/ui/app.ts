// Full-screen app shell: the world canvas fills the screen; the HUD, card sheets and menus float on top.
// Started from the title screen, inside the start tap (that gesture unlocks audio on phones).

import { World, type WorldFx } from '../art/world';
import type { Sound } from '../audio/sound';
import { addGauge, gaugeGoal, openOffer, pick } from '../core/draft';
import { connect, gain, isPaused, nextCost, offlineGain, settleFx, tap, tick } from '../core/economy';
import { catchEvent, isSnowing, startEvent, type EventKind } from '../core/events';
import { LAYER_START, TOTAL_LIGHTS, layerProgress } from '../core/network';
import { blackout, powerLoad } from '../core/power';
import { clearSave, loadGame, saveGame } from '../core/save';
import { drainSignals, listenSignals, type Signal } from '../core/signals';
import { newState, type GameState } from '../core/state';
import { computeStats, type Stats } from '../core/stats';
import { CARD_BY_ID } from '../data/cards';
import { LAYERS } from '../data/layers';
import { t } from '../i18n';
import { CardPopup } from './cards';
import { DeckSheet } from './deck';
import { el, setText } from './dom';
import { fmt, fmtTime } from './format';

const AUTOSAVE_MS = 10_000;
const HUD_REFRESH_MS = 100;
/** Shorter absences are not worth a popup (and keep their timed effects). */
const OFFLINE_MIN_SEC = 60;
const MAX_FLOATS = 14;
const TOAST_MS = 2200;

export function startApp(root: HTMLElement, sound: Sound, saved: GameState | null = loadGame()) {
  let state: GameState = saved ?? newState();
  let saving = true;
  const save = () => {
    if (saving) saveGame(state);
  };
  listenSignals(true);

  // ── world ──
  const canvas = el('canvas', 'world px');
  const floats = el('div', 'floats');
  const beat = el('div', 'beat');
  root.replaceChildren(canvas, beat, floats);
  const world = new World(canvas, (x, y) => {
    sound.unlock(); // inside the gesture: wakes audio again if the phone suspended it
    const stats = computeStats(state);
    const caught = isPaused(state) ? null : world.hit(x, y);
    if (caught) {
      const v = catchEvent(state, caught, stats);
      floatText(x, y, caught === 'sleigh' ? t('caught.sleigh', { v: fmt(v) }) : t('caught.lumi'), 'catch');
      return;
    }
    const onBeat = stats.rhythm.on && sound.beat.onBeat(sound.now(), stats.rhythm.window);
    const r = tap(state, onBeat, stats);
    if (r.value <= 0) return;
    if (!r.crit) sound.play('tap');
    floatText(x, y, `+${fmt(r.value)}`, r.crit ? 'crit' : onBeat ? 'onbeat' : '');
  });

  function floatText(clientX: number, clientY: number, text: string, cls = '') {
    if (floats.childElementCount >= MAX_FLOATS) floats.firstElementChild?.remove();
    const r = root.getBoundingClientRect();
    const f = el('div', `float ${cls}`, text);
    f.style.left = `${clientX - r.left}px`;
    f.style.top = `${clientY - r.top}px`;
    floats.append(f);
    setTimeout(() => f.remove(), 900);
  }

  // ── HUD ──
  const hud = el('header', 'hud');
  const lightVal = el('div', 'hud-light');
  const rateVal = el('div', 'hud-rate');
  const main = el('div', 'hud-main');
  main.append(lightVal, rateVal);
  const buttons = el('div', 'hud-buttons');
  const deckBtn = el('button', 'hud-btn hud-deck', t('hud.deck'));
  const gear = el('button', 'hud-btn hud-gear', '⚙');
  buttons.append(deckBtn, gear);
  const gauge = el('div', 'gauge');
  const gaugeFill = el('div', 'gauge-fill');
  const gaugeLabel = el('span', 'gauge-label', t('hud.gauge'));
  const gaugePending = el('span', 'gauge-pending');
  gauge.append(gaugeFill, gaugeLabel, gaugePending);
  const chips = el('div', 'chips');
  const power = el('div', 'power');
  const powerFill = el('div', 'power-fill');
  const powerLabel = el('span', 'power-label');
  power.append(powerFill, powerLabel);
  const toast = el('div', 'toast');
  hud.append(main, buttons, gauge, power, chips, toast);

  const foot = el('div', 'foot');
  const layerName = el('div', 'foot-layer');
  const nextVal = el('div', 'foot-next');
  foot.append(layerName, nextVal);

  // ── cards ──
  const cards = new CardPopup((id) => {
    pick(state, id);
    refreshHud();
  });
  const deck = new DeckSheet();
  deckBtn.addEventListener('click', () => deck.open(state));

  // ── settings sheet ──
  const settings = el('div', 'sheet');
  const sheetBox = el('div', 'sheet-box');
  const musicBtn = el('button', 'btn toggle');
  const sfxBtn = el('button', 'btn toggle');
  const resetBtn = el('button', 'btn danger', t('settings.reset'));
  const closeBtn = el('button', 'btn', t('settings.close'));
  sheetBox.append(
    el('div', 'sheet-title', t('settings.title')),
    el('div', 'muted', t('settings.version', { v: __APP_VERSION__ })),
    musicBtn,
    sfxBtn,
    resetBtn,
    closeBtn,
  );
  settings.append(sheetBox);
  const syncToggles = () => {
    musicBtn.textContent = `${t('settings.music')} · ${t(sound.settings.music ? 'settings.on' : 'settings.off')}`;
    sfxBtn.textContent = `${t('settings.sfx')} · ${t(sound.settings.sfx ? 'settings.on' : 'settings.off')}`;
    musicBtn.classList.toggle('off', !sound.settings.music);
    sfxBtn.classList.toggle('off', !sound.settings.sfx);
  };
  syncToggles();
  musicBtn.addEventListener('click', () => {
    sound.setMusic(!sound.settings.music);
    syncToggles();
  });
  sfxBtn.addEventListener('click', () => {
    sound.setSfx(!sound.settings.sfx);
    syncToggles();
  });
  let armed = false;
  const closeSettings = () => {
    settings.classList.remove('open');
    armed = false;
    resetBtn.textContent = t('settings.reset');
  };
  gear.addEventListener('click', () => settings.classList.add('open'));
  closeBtn.addEventListener('click', closeSettings);
  settings.addEventListener('click', (e) => {
    if (e.target === settings) closeSettings();
  });
  resetBtn.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      resetBtn.textContent = t('settings.resetConfirm');
      return;
    }
    hardReset();
  });

  // ── modal ──
  const modal = el('div', 'modal');
  const modalBox = el('div', 'modal-box');
  modal.append(modalBox);
  function showModal(title: string, lines: string[], ok: string) {
    const btn = el('button', 'btn gold', ok);
    modalBox.replaceChildren(el('div', 'modal-title', title), ...lines.map((l) => el('p', '', l)), btn);
    modal.classList.add('open');
    btn.addEventListener('click', () => modal.classList.remove('open'));
  }

  root.append(hud, foot, cards.root, deck.root, settings, modal);

  let toastTimer = 0;
  function showToast(text: string) {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), TOAST_MS);
  }

  // ── offline ──
  function settleAway() {
    const away = offlineGain(state, Date.now());
    state.lastSeen = Date.now();
    if (away.seconds < OFFLINE_MIN_SEC) return;
    settleFx(state);
    if (away.amount <= 0) return;
    gain(state, away.amount);
    connect(state);
    const lines = [t('offline.body', { time: fmtTime(away.seconds), v: fmt(away.amount) })];
    if (state.draft.pending > 0) lines.push(t('offline.picks', { n: state.draft.pending }));
    showModal(t('offline.title'), lines, t('offline.ok'));
    save();
  }

  function hardReset() {
    saving = false;
    clearSave();
    location.reload();
  }

  // ── signals: sound and toasts ──
  function onSignal(sig: Signal) {
    switch (sig.type) {
      case 'connect':
        sound.play('connect', sig.progress);
        break;
      case 'layer':
        sound.play('layer');
        break;
      case 'crit':
        sound.play('crit');
        break;
      case 'offer':
        sound.play('cardOpen');
        break;
      case 'pick':
        sound.play(sig.evolution ? 'evolve' : 'pick');
        break;
      case 'blackout':
        sound.play('blackout');
        showToast(t('event.blackout'));
        break;
      case 'restore':
        sound.play('restore');
        showToast(sig.paid > 0 ? `${t('event.restore')} · ${t('event.paid', { v: fmt(sig.paid) })}` : t('event.restore'));
        break;
      case 'event':
        sound.play(sig.kind === 'sleigh' ? 'sleigh' : 'event');
        showToast(t(`event.${sig.kind}`));
        break;
      case 'caught':
        sound.play(sig.kind === 'sleigh' ? 'crit' : 'evolve');
        break;
      case 'rudolph':
        sound.play('event');
        showToast(t('event.rudolph'));
        break;
    }
  }

  // ── HUD refresh ──
  const chipText = (stats: Stats): string[] => {
    const b = state.fx.buffs;
    const s = (id: string) => Math.ceil(b[id] ?? 0);
    const out: string[] = [];
    if (b.rudolph > 0) out.push(t('buff.rudolph', { s: s('rudolph') }));
    if (b.choir > 0) out.push(t('buff.choir', { s: s('choir') }));
    if (stats.events.snowAlways) out.push(t('buff.snowAlways'));
    else if (b.snow > 0) out.push(t('buff.snow', { s: s('snow') }));
    if (b.gamble > 0 && stats.power.gambleMult > 1) out.push(t('buff.gamble', { v: fmt(stats.power.gambleMult), s: s('gamble') }));
    return out;
  };
  let chipKey = '';

  function refreshHud() {
    const stats = computeStats(state);
    setText(lightVal, `✦ ${fmt(state.light)}`);
    setText(rateVal, t('hud.perSec', { v: fmt(stats.prodPerSec) }));
    const d = state.draft;
    gaugeFill.style.width = `${Math.min(100, (d.gauge / gaugeGoal(state, stats)) * 100).toFixed(1)}%`;
    setText(gaugePending, d.pending > 0 ? t('hud.pending', { n: d.pending }) : '');
    const { layer } = layerProgress(state.lit);
    const inLayer = Math.min(LAYERS[layer].nodes, state.lit - LAYER_START[layer]);
    setText(layerName, t('hud.layer', { name: t(`layer.${LAYERS[layer].id}.name`), n: inLayer, max: LAYERS[layer].nodes }));
    const cost = nextCost(state, stats);
    setText(nextVal, state.lit >= TOTAL_LIGHTS ? t('hud.done') : t('hud.next', { v: fmt(Math.max(0, cost - state.light)) }));
    root.classList.toggle('paused', isPaused(state));

    // Power: only once a blue card is owned.
    power.classList.toggle('on', stats.power.active);
    if (stats.power.active) {
      const p = state.fx.power;
      const out = p.out > 0;
      power.classList.toggle('out', out);
      const load = powerLoad(stats);
      powerFill.style.width = `${(out ? 100 : Math.min(100, p.heat * 100)).toFixed(0)}%`;
      setText(powerLabel, out ? t('hud.blackout', { s: Math.ceil(p.out) }) : t('hud.power', { v: Math.round(load * 100) }));
      power.classList.toggle('hot', !out && load > 1);
    }
    const list = chipText(stats);
    const key = list.join('|');
    if (key !== chipKey) {
      chipKey = key;
      chips.replaceChildren(...list.map((c) => el('span', 'chip', c)));
    }
  }

  function worldFx(stats: Stats): WorldFx {
    const fx = state.fx;
    return {
      blackout: stats.power.active && fx.power.out > 0 ? 1 - stats.power.keep * 0.5 : 0,
      heat: stats.power.active ? fx.power.heat : 0,
      snowing: isSnowing(state, stats),
      prism: stats.mods.get('prism.rate') > 0,
      sleigh: fx.buffs.sleigh ?? 0,
      lumi: fx.buffs.lumi ?? 0,
    };
  }

  // ── loop ──
  let last = performance.now();
  let lastHud = 0;
  let lastBeat = -1;
  function frame(nowMs: number) {
    const dt = Math.min(0.25, Math.max(0, (nowMs - last) / 1000));
    last = nowMs;
    tick(state, dt);
    for (const sig of drainSignals()) onSignal(sig);
    const stats = computeStats(state);
    const cost = nextCost(state, stats);
    world.render(state, Number.isFinite(cost) ? state.light / cost : 0, nowMs / 1000, dt, worldFx(stats));
    cards.sync(state);
    // Carol rhythm: the screen edge pulses on the music's beat.
    if (stats.rhythm.on) {
      const ph = sound.beat.phase(sound.now());
      beat.style.opacity = (Math.pow(1 - ph, 3) * 0.9).toFixed(2);
      const n = Math.floor((sound.now() - sound.beat.start) / sound.beat.period);
      if (n !== lastBeat && !sound.settings.music) sound.play('beat');
      lastBeat = n;
    } else beat.style.opacity = '0';
    if (nowMs - lastHud >= HUD_REFRESH_MS) {
      lastHud = nowMs;
      refreshHud();
    }
    requestAnimationFrame(frame);
  }

  settleAway();
  refreshHud();
  requestAnimationFrame(frame);

  setInterval(save, AUTOSAVE_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      save();
      sound.suspend();
    } else {
      sound.resume();
      settleAway();
    }
  });
  // iOS only counts touchend/click as user activation (not pointerdown): re-wake audio there too,
  // e.g. after a phone call or a return from the background left the context suspended.
  for (const ev of ['touchend', 'pointerup', 'click']) root.addEventListener(ev, () => sound.unlock(), { passive: true });
  window.addEventListener('pagehide', save);
  window.addEventListener('pageshow', () => sound.resume());
  window.addEventListener('resize', () => world.resize());

  // Debug hooks for testing in the browser console.
  (window as unknown as { __ml: unknown }).__ml = {
    get s() {
      return state;
    },
    stats: () => computeStats(state),
    view: () => world.debug(),
    /** Audio state: context state, effects played by kind, settings. */
    audio: () => ({ state: sound.ctx?.state ?? 'none', played: { ...sound.played }, settings: { ...sound.settings } }),
    /** Add light without filling the card gauge, and connect what it buys. */
    give(n: number) {
      gain(state, n, false);
      connect(state);
    },
    /** Fill the card gauge now. */
    fill() {
      addGauge(state, gaugeGoal(state) - state.draft.gauge);
      openOffer(state);
    },
    /** Own a card at a level (0 removes it). */
    card(id: string, lv = 1) {
      if (!CARD_BY_ID[id]) return `unknown card ${id}`;
      if (lv > 0) state.cards[id] = lv;
      else delete state.cards[id];
      return { ...state.cards };
    },
    /** Start an event now: snow, choir, sleigh, lumi. */
    event(kind: EventKind) {
      startEvent(state, kind, computeStats(state));
    },
    /** Blow the fuse now (needs a blue card). */
    blackout() {
      blackout(state, computeStats(state));
    },
    /** Pretend the player left `sec` seconds ago. */
    away(sec: number) {
      state.lastSeen = Date.now() - sec * 1000;
      settleAway();
    },
    reset: hardReset,
  };
}
