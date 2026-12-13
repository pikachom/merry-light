// Full-screen app shell: the world canvas fills the screen; the HUD, card sheets and menus float on top.
// Started from the title screen, inside the start tap (that gesture unlocks audio on phones).
// The field (sparkles, crackling bulbs, visitors) is played on the canvas; the fuse box, piggy bank and gift
// boxes are buttons along the bottom.

import { World, type WorldFx } from '../art/world';
import type { Sfx, Sound } from '../audio/sound';
import { addGauge, openOffer, pick } from '../core/draft';
import { breakPiggy, connect, gain, isPaused, nextCost, offlineGain, piggyMult, settleFx, tick } from '../core/economy';
import { addChest, beatWindow, hitTest, hold, launchSleigh, spawnGoldBulb, stroke, tapTarget, wireLength } from '../core/field';
import { LAYER_START, TOTAL_LIGHTS, layerProgress } from '../core/network';
import { blackout, releaseVent, vent } from '../core/power';
import { clearSave, loadGame, saveGame, savedVersion } from '../core/save';
import { drainSignals, listenSignals, type Signal, type XY } from '../core/signals';
import { newState, type GameState } from '../core/state';
import { computeStats, owns } from '../core/stats';
import { CARD_BY_ID } from '../data/cards';
import { LAYERS } from '../data/layers';
import { VENT_SEC } from '../data/tuning';
import { t } from '../i18n';
import { CardPopup } from './cards';
import { DeckSheet } from './deck';
import { el, setText } from './dom';
import { fmt, fmtTime } from './format';
import { ChestSheet, RouletteSheet } from './roulette';

const AUTOSAVE_MS = 10_000;
const HUD_REFRESH_MS = 100;
/** Shorter absences are not worth a popup (and keep their timed effects). */
const OFFLINE_MIN_SEC = 60;
const MAX_FLOATS = 14;
const TOAST_MS = 2200;
/** Buffs shown as chips under the gauge. */
const BUFF_CHIPS = ['star', 'burst', 'festival', 'frenzy'];

export function startApp(root: HTMLElement, sound: Sound, saved: GameState | null = loadGame()) {
  const migrated = saved !== null && savedVersion() === 2;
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
  const hint = el('div', 'hint', t('hint.tap'));
  root.replaceChildren(canvas, beat, floats, hint);
  const busy = () => isPaused(state) || roulette.busy || chest.busy;
  const world = new World(canvas, {
    tap(p: XY) {
      sound.unlock(); // inside the gesture: wakes audio again if the phone suspended it
      if (busy()) return false;
      const target = hitTest(state, p, world.span, world.hitRadius());
      if (!target) return false;
      const onBeat = owns(state, 'carol') && sound.beat.onBeat(sound.now(), beatWindow(state));
      const kind = target.kind;
      const v = tapTarget(state, target, onBeat, world.span);
      const at = world.toClient(p);
      if (v > 0) floatText(at.x, at.y, `+${fmt(v)}`, onBeat ? 'onbeat' : kind === 'gold' || kind === 'goldBulb' ? 'gold' : '');
      else if (kind === 'lumi') floatText(at.x, at.y, t('caught.lumi'), 'catch');
      return true;
    },
    wire: () => (owns(state, 'wire') && !busy() ? wireLength(state) : 0),
    stroke(path: XY[]) {
      if (busy()) return;
      const v = stroke(state, path, world.span, world.hitRadius());
      if (v > 0) {
        const at = world.toClient(path[path.length - 1]);
        floatText(at.x, at.y, `+${fmt(v)}`, 'crit');
      }
    },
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
  const toast = el('div', 'toast');
  hud.append(main, buttons, gauge, chips, toast);

  const foot = el('div', 'foot');
  const layerName = el('div', 'foot-layer');
  const nextVal = el('div', 'foot-next');
  foot.append(layerName, nextVal);

  // ── field buttons: fuse box (hold), piggy bank, gift boxes ──
  const tools = el('div', 'tools');
  const fuse = el('button', 'tool fuse');
  const fuseFill = el('div', 'fuse-fill');
  const fuseHold = el('div', 'fuse-hold');
  const fuseLabel = el('span', 'tool-label');
  fuse.append(fuseFill, fuseHold, el('span', 'tool-icon', '⚡'), fuseLabel);
  const piggy = el('button', 'tool piggy');
  const piggyLabel = el('span', 'tool-label');
  piggy.append(el('span', 'tool-icon', '🐷'), piggyLabel);
  const gift = el('button', 'tool gift');
  const giftLabel = el('span', 'tool-label');
  gift.append(el('span', 'tool-icon', '🎁'), giftLabel);
  tools.append(fuse, piggy, gift);

  let venting = false;
  const stopVent = () => {
    venting = false;
    releaseVent(state);
  };
  fuse.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    venting = true;
    try {
      fuse.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic event */
    }
  });
  fuse.addEventListener('pointerup', stopVent);
  fuse.addEventListener('pointercancel', stopVent);
  fuse.addEventListener('contextmenu', (e) => e.preventDefault());
  piggy.addEventListener('click', () => {
    if (busy()) return;
    const r = piggy.getBoundingClientRect();
    const v = breakPiggy(state);
    // Centered: the button sits at the screen edge, where the text would be cut off.
    if (v > 0) floatText(root.getBoundingClientRect().width / 2, r.top, t('caught.piggy', { v: fmt(v) }), 'gold catch');
  });
  gift.addEventListener('click', () => {
    if (isPaused(state) || roulette.busy) return;
    chest.open(performance.now() / 1000);
  });

  // ── cards, roulette, gift boxes ──
  const cards = new CardPopup((id) => {
    pick(state, id);
    refreshHud();
  });
  const deck = new DeckSheet();
  deckBtn.addEventListener('click', () => deck.open(state));
  const sheetHooks = {
    sound: (kind: Sfx) => sound.play(kind),
    done: () => {
      openOffer(state);
      refreshHud();
    },
  };
  const roulette = new RouletteSheet(() => state, sheetHooks);
  const chest = new ChestSheet(() => state, sheetHooks);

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

  root.append(hud, foot, tools, cards.root, roulette.root, chest.root, deck.root, settings, modal);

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
    state.draft.lastRun = state.runLight; // offline light must not count as a burst in the earning rate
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

  // ── signals: effects, sound and toasts ──
  function onSignal(sig: Signal) {
    world.effect(sig);
    switch (sig.type) {
      case 'connect':
        sound.play('connect', sig.progress);
        break;
      case 'layer':
        sound.play('layer');
        break;
      case 'harvest':
        if (!state.hintDone) state.hintDone = true;
        sound.play(sig.crit ? 'crit' : 'tap');
        break;
      case 'hit':
        sound.play('hit');
        break;
      case 'chain':
        sound.play('chain', Math.min(1, sig.n / 10));
        break;
      case 'zap':
        sound.play('zap');
        break;
      case 'fix':
        sound.play('fix');
        break;
      case 'miss':
        sound.play('miss');
        break;
      case 'free':
        showToast(t('event.free'));
        break;
      case 'offer':
        sound.play('cardOpen');
        break;
      case 'pick':
        sound.play(sig.evolution ? 'evolve' : 'pick');
        break;
      case 'awaken':
        showToast(t('event.awaken', { name: t(`card.${sig.id}.name`) }));
        break;
      case 'chest':
        sound.play('chest');
        showToast(t('event.chest'));
        break;
      case 'blackout':
        sound.play('blackout');
        showToast(t('event.blackout'));
        break;
      case 'restore':
        sound.play('restore');
        showToast(t('event.restore'));
        break;
      case 'vent':
        sound.play('vent');
        showToast(t('event.vent'));
        break;
      case 'event':
        sound.play(sig.kind === 'sleigh' ? 'sleigh' : 'event');
        showToast(t(`event.${sig.kind}`));
        break;
      case 'snowman':
        sound.play('event');
        showToast(t('event.snowman'));
        break;
      case 'piggy':
        sound.play('crit');
        break;
    }
  }

  // ── HUD refresh ──
  let chipKey = '';
  function refreshHud() {
    const stats = computeStats(state);
    const fx = state.fx;
    setText(lightVal, `✦ ${fmt(state.light)}`);
    setText(rateVal, t('hud.perSec', { v: fmt(Math.max(stats.idle, state.draft.earnRate)) }));
    const d = state.draft;
    gaugeFill.style.width = `${Math.min(100, (d.gauge / Math.max(1e-9, d.target)) * 100).toFixed(1)}%`;
    setText(gaugePending, d.pending > 0 ? t('hud.pending', { n: d.pending }) : '');
    const { layer } = layerProgress(state.lit);
    const inLayer = Math.min(LAYERS[layer].nodes, state.lit - LAYER_START[layer]);
    setText(layerName, t('hud.layer', { name: t(`layer.${LAYERS[layer].id}.name`), n: inLayer, max: LAYERS[layer].nodes }));
    const cost = nextCost(state, stats);
    setText(nextVal, state.lit >= TOTAL_LIGHTS ? t('hud.done') : t('hud.next', { v: fmt(Math.max(0, cost - state.light)) }));
    root.classList.toggle('paused', busy());
    hint.classList.toggle('show', !state.hintDone);

    // Fuse box: only once a blue card is owned.
    fuse.classList.toggle('on', stats.power);
    if (stats.power) {
      const out = fx.out > 0;
      fuse.classList.toggle('out', out);
      fuse.classList.toggle('hot', !out && fx.heat > 0.75);
      fuseFill.style.height = `${(out ? 100 : Math.min(100, fx.heat * 100)).toFixed(0)}%`;
      setText(fuseLabel, out ? t('hud.blackout', { s: Math.ceil(fx.out) }) : t('hud.heat', { v: Math.round(fx.heat * 100) }));
    }
    piggy.classList.toggle('on', owns(state, 'piggy'));
    if (owns(state, 'piggy')) setText(piggyLabel, t('hud.piggy', { v: piggyMult(state).toFixed(1) }));
    gift.classList.toggle('on', fx.chests.length > 0);
    setText(giftLabel, fx.chests.length > 1 ? `×${fx.chests.length}` : '');

    const list = BUFF_CHIPS.filter((id) => fx.buffs[id] > 0).map((id) => t(`buff.${id}`, { s: Math.ceil(fx.buffs[id]) }));
    if (fx.snowing > 0) list.push(t('buff.snow', { s: Math.ceil(fx.snowing) }));
    const key = list.join('|');
    if (key !== chipKey) {
      chipKey = key;
      chips.replaceChildren(...list.map((c) => el('span', 'chip', c)));
    }
  }

  function worldFx(): WorldFx {
    const fx = state.fx;
    const st = computeStats(state);
    let beatPh = -1;
    if (owns(state, 'carol')) beatPh = sound.beat.phase(sound.now());
    return {
      blackout: st.power && fx.out > 0 ? 1 : 0,
      heat: st.power ? fx.heat : 0,
      snowing: fx.snowing > 0,
      beat: beatPh,
    };
  }

  // ── loop ──
  let last = performance.now();
  let lastHud = 0;
  let lastBeat = -1;
  function frame(nowMs: number) {
    const dt = Math.min(0.25, Math.max(0, (nowMs - last) / 1000));
    last = nowMs;
    const now = nowMs / 1000;
    state.field.aspect = world.aspect();
    if (!busy()) {
      tick(state, dt);
      if (venting) vent(state, dt);
      const hp = world.holdPoint();
      if (hp && owns(state, 'santaHand')) hold(state, dt, hp, world.span);
    }
    for (const sig of drainSignals()) onSignal(sig);
    const stats = computeStats(state);
    const cost = nextCost(state, stats);
    const wfx = worldFx();
    world.render(state, Number.isFinite(cost) ? state.light / cost : 0, now, dt, wfx);
    fuseHold.style.width = `${Math.min(100, (state.fx.vent / VENT_SEC) * 100).toFixed(0)}%`;
    cards.sync(state);
    roulette.sync(now);
    chest.sync(now);
    // Carol rhythm: the screen edge pulses on the music's beat.
    if (wfx.beat >= 0) {
      beat.style.opacity = (Math.pow(1 - wfx.beat, 3) * 0.9).toFixed(2);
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
  if (migrated) showModal(t('offline.title'), [t('offline.migrated')], t('offline.ok'));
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
      addGauge(state, state.draft.target - state.draft.gauge);
      openOffer(state);
    },
    /** Own a card with branch points (a = -1 removes it). */
    card(id: string, a = 0, b = 0, c = 0) {
      if (!CARD_BY_ID[id]) return `unknown card ${id}`;
      if (a >= 0) state.cards[id] = { a, b, c };
      else delete state.cards[id];
      return JSON.stringify(state.cards);
    },
    /** Start an event now: sleigh, goldBulb, lumi, star, snow. */
    event(kind: string) {
      if (kind === 'sleigh') launchSleigh(state);
      else if (kind === 'goldBulb') spawnGoldBulb(state);
      else state.fx.timers[kind] = 0.001;
    },
    /** A gift box (0 = rolled, or 1 / 3 / 5 cells). */
    chest(cells = 0) {
      addChest(state, 'debug', cells);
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
