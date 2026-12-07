// Full-screen app shell: the world canvas fills the screen; the HUD, card sheet and menus float on top.

import { World } from '../art/world';
import { addGauge, openOffer, pick } from '../core/draft';
import { connect, gain, isPaused, nextCost, offlineGain, tap, tick } from '../core/economy';
import { LAYER_START, TOTAL_LIGHTS, layerProgress } from '../core/network';
import { clearSave, loadGame, saveGame } from '../core/save';
import { newState, type GameState } from '../core/state';
import { computeStats } from '../core/stats';
import { LAYERS } from '../data/layers';
import { t } from '../i18n';
import { CardPopup } from './cards';
import { el, setText } from './dom';
import { fmt, fmtTime } from './format';

const AUTOSAVE_MS = 10_000;
const HUD_REFRESH_MS = 100;
/** Shorter absences are not worth a popup. */
const OFFLINE_MIN_SEC = 60;
const MAX_FLOATS = 14;

export function startApp(root: HTMLElement) {
  let state: GameState = loadGame() ?? newState();
  let saving = true;
  const save = () => {
    if (saving) saveGame(state);
  };

  // ── world ──
  const canvas = el('canvas', 'world px');
  const floats = el('div', 'floats');
  root.replaceChildren(canvas, floats);
  const world = new World(canvas, (x, y) => {
    const v = tap(state);
    if (v > 0) floatText(x, y, `+${fmt(v)}`);
  });

  function floatText(clientX: number, clientY: number, text: string) {
    if (floats.childElementCount >= MAX_FLOATS) floats.firstElementChild?.remove();
    const r = root.getBoundingClientRect();
    const f = el('div', 'float', text);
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
  const gear = el('button', 'hud-gear', '⚙');
  const gauge = el('div', 'gauge');
  const gaugeFill = el('div', 'gauge-fill');
  const gaugeLabel = el('span', 'gauge-label', t('hud.gauge'));
  const gaugePending = el('span', 'gauge-pending');
  gauge.append(gaugeFill, gaugeLabel, gaugePending);
  hud.append(main, gear, gauge);

  const foot = el('div', 'foot');
  const layerName = el('div', 'foot-layer');
  const nextVal = el('div', 'foot-next');
  foot.append(layerName, nextVal);

  // ── cards ──
  const cards = new CardPopup((id) => {
    pick(state, id);
    refreshHud();
  });

  // ── settings sheet ──
  const settings = el('div', 'sheet');
  const sheetBox = el('div', 'sheet-box');
  const resetBtn = el('button', 'btn danger', t('settings.reset'));
  const closeBtn = el('button', 'btn', t('settings.close'));
  sheetBox.append(el('div', 'sheet-title', t('settings.title')), el('div', 'muted', t('settings.version', { v: __APP_VERSION__ })), resetBtn, closeBtn);
  settings.append(sheetBox);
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

  root.append(hud, foot, cards.root, settings, modal);

  // ── offline ──
  function settleAway() {
    const away = offlineGain(state, Date.now());
    state.lastSeen = Date.now();
    if (away.seconds < OFFLINE_MIN_SEC || away.amount <= 0) return;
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

  // ── HUD refresh ──
  function refreshHud() {
    const stats = computeStats(state);
    setText(lightVal, `✦ ${fmt(state.light)}`);
    setText(rateVal, t('hud.perSec', { v: fmt(stats.prodPerSec) }));
    const d = state.draft;
    gaugeFill.style.width = `${Math.min(100, (d.gauge / d.target) * 100).toFixed(1)}%`;
    setText(gaugePending, d.pending > 0 ? t('hud.pending', { n: d.pending }) : '');
    const { layer } = layerProgress(state.lit);
    const inLayer = Math.min(LAYERS[layer].nodes, state.lit - LAYER_START[layer]);
    setText(layerName, t('hud.layer', { name: t(`layer.${LAYERS[layer].id}.name`), n: inLayer, max: LAYERS[layer].nodes }));
    const cost = nextCost(state, stats);
    setText(nextVal, state.lit >= TOTAL_LIGHTS ? t('hud.done') : t('hud.next', { v: fmt(Math.max(0, cost - state.light)) }));
    root.classList.toggle('paused', isPaused(state));
  }

  // ── loop ──
  let last = performance.now();
  let lastHud = 0;
  function frame(nowMs: number) {
    const dt = Math.min(0.25, Math.max(0, (nowMs - last) / 1000));
    last = nowMs;
    tick(state, dt);
    const cost = nextCost(state);
    world.render(state, Number.isFinite(cost) ? state.light / cost : 0, nowMs / 1000, dt);
    cards.sync(state);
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
    if (document.visibilityState === 'hidden') save();
    else settleAway();
  });
  window.addEventListener('pagehide', save);
  window.addEventListener('resize', () => world.resize());

  // Debug hooks for testing in the browser console.
  (window as unknown as { __ml: unknown }).__ml = {
    get s() {
      return state;
    },
    stats: () => computeStats(state),
    view: () => world.debug(),
    /** Add light without filling the card gauge, and connect what it buys. */
    give(n: number) {
      gain(state, n, false);
      connect(state);
    },
    /** Fill the card gauge now. */
    fill() {
      addGauge(state, state.draft.target - state.draft.gauge);
      openOffer(state);
    },
    /** Pretend the player left `sec` seconds ago. */
    away(sec: number) {
      state.lastSeen = Date.now() - sec * 1000;
      settleAway();
    },
    reset: hardReset,
  };
}
