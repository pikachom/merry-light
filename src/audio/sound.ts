// 8-bit sound, synthesized with WebAudio: effects plus looping public-domain carols. No audio files.
// Mobile browsers only start audio from a user gesture, so `unlock()` must be called inside a tap
// (the intro's start button). Settings (music / effects on or off) are kept apart from the game save.

import { BeatClock, TUNES, parseChords, parseMelody, type Tune } from './music';

export type Sfx =
  | 'tap'
  | 'crit'
  | 'connect'
  | 'cardOpen'
  | 'pick'
  | 'evolve'
  | 'layer'
  | 'blackout'
  | 'restore'
  | 'sleigh'
  | 'event'
  | 'beat'
  | 'chain'
  | 'fix'
  | 'miss'
  | 'zap'
  | 'tick'
  | 'stop'
  | 'jackpot'
  | 'awaken'
  | 'chest'
  | 'vent'
  | 'hit';

const SETTINGS_KEY = 'merry-light-audio';
/** Seconds of notes scheduled ahead of the audio clock. */
const LOOKAHEAD = 0.25;
const SCHEDULE_MS = 60;
/** Effects of one kind closer together than this are dropped (fast tapping would otherwise pile up). */
const MIN_GAP: Partial<Record<Sfx, number>> = { tap: 0.045, connect: 0.06, crit: 0.05, chain: 0.08, fix: 0.05, zap: 0.08, miss: 0.1, hit: 0.04 };
const VOLUME = { master: 0.8, music: 0.32, sfx: 0.55 };

interface Settings {
  music: boolean;
  sfx: boolean;
}

interface Track {
  tune: Tune;
  notes: ReturnType<typeof parseMelody>['notes'];
  length: number;
  bass: number[];
}

const TRACKS: Track[] = TUNES.map((tune) => {
  const { notes, length } = parseMelody(tune.melody);
  return { tune, notes, length, bass: parseChords(tune.chords) };
});

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

export class Sound {
  ctx: AudioContext | null = null;
  settings: Settings = { music: true, sfx: true };
  /** Effects played so far, by kind (for testing in the browser). */
  readonly played: Record<string, number> = {};
  /** Beat of the music; runs on the page clock until audio starts. */
  readonly beat = new BeatClock(TRACKS[0].tune.bpm, 0);

  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last: Partial<Record<Sfx, number>> = {};
  private timer = 0;
  private track = 0;
  /** Audio-clock time the current tune started, and the next melody/bass index to schedule. */
  private tuneStart = 0;
  private nextNote = 0;
  private nextBar = 0;

  constructor(private storage: Storage = localStorage) {
    try {
      const raw = storage.getItem(SETTINGS_KEY);
      if (raw) this.settings = { ...this.settings, ...(JSON.parse(raw) as Partial<Settings>) };
    } catch {
      /* keep defaults */
    }
  }

  /** Create and wake the audio context. Call from inside a user gesture. */
  unlock() {
    const nav = navigator as AudioSessionNavigator;
    // iOS: play through the ring/silent switch like a game, not like a notification sound.
    if (nav.audioSession) nav.audioSession.type = 'playback';
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = VOLUME.master;
      this.master.connect(ctx.destination);
      this.musicBus = ctx.createGain();
      this.musicBus.connect(this.master);
      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(this.master);
      this.applySettings();
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // A silent buffer started inside the gesture is what older iOS needs to unmute the context.
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, 22050);
      src.connect(ctx.destination);
      src.start(0);
      this.startTune(0, ctx.currentTime + 0.3);
      this.timer = window.setInterval(() => this.schedule(), SCHEDULE_MS);
    }
    void this.ctx.resume();
  }

  /** Pause everything while the page is hidden; `resume()` (no gesture needed once unlocked) brings it back. */
  suspend() {
    void this.ctx?.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
  }

  get running() {
    return this.ctx?.state === 'running';
  }

  /** Current time on the beat clock (the audio clock once audio runs, else the page clock). */
  now(): number {
    return this.ctx ? this.ctx.currentTime - this.outputDelay() : performance.now() / 1000;
  }

  setMusic(on: boolean) {
    this.settings.music = on;
    this.saveSettings();
  }

  setSfx(on: boolean) {
    this.settings.sfx = on;
    this.saveSettings();
  }

  /** Play an effect. `pitch` (0..1) shifts notes for effects that climb, like connecting lights. */
  play(kind: Sfx, pitch = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || !this.settings.sfx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const gap = MIN_GAP[kind];
    if (gap && t - (this.last[kind] ?? -1) < gap) return;
    this.last[kind] = t;
    this.played[kind] = (this.played[kind] ?? 0) + 1;
    const out = this.sfxBus;
    const pent = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const step = (n: number) => Math.pow(2, n / 12);
    switch (kind) {
      case 'tap': {
        const f = 1046.5 * step(pent[Math.floor(Math.random() * 5)]);
        this.tone(out, 'triangle', f, t, 0.07, 0.35);
        break;
      }
      case 'crit':
        this.tone(out, 'square', 1567.98, t, 0.06, 0.22);
        this.tone(out, 'square', 2093, t + 0.05, 0.12, 0.22);
        this.hiss(out, t, 0.12, 0.12, 6000);
        break;
      case 'connect': {
        const f = 523.25 * step(pent[Math.min(pent.length - 1, Math.floor(pitch * pent.length))]);
        this.bell(out, f, t, 0.5, 0.3);
        break;
      }
      case 'cardOpen':
        [0, 4, 7, 12].forEach((n, i) => this.tone(out, 'square', 523.25 * step(n), t + i * 0.06, 0.1, 0.18));
        break;
      case 'pick':
        this.tone(out, 'square', 783.99, t, 0.07, 0.22);
        this.tone(out, 'square', 1046.5, t + 0.07, 0.14, 0.22);
        break;
      case 'evolve':
      case 'layer':
        [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => this.bell(out, 392 * step(n), t + i * 0.07, 0.6, 0.22));
        if (kind === 'evolve') this.hiss(out, t, 0.6, 0.08, 8000);
        break;
      case 'blackout': {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(440, t);
        o.frequency.exponentialRampToValueAtTime(40, t + 0.7);
        g.gain.setValueAtTime(0.25, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.8);
        break;
      }
      case 'restore':
        [0, 7, 12].forEach((n, i) => this.tone(out, 'square', 392 * step(n), t + i * 0.05, 0.08, 0.2));
        break;
      case 'sleigh':
        for (let i = 0; i < 6; i++) this.hiss(out, t + i * 0.09, 0.07, 0.18, 9000);
        break;
      case 'event':
        this.bell(out, 1318.5, t, 0.6, 0.25);
        this.bell(out, 1975.5, t + 0.12, 0.6, 0.2);
        break;
      case 'beat':
        this.tone(out, 'triangle', 2093, t, 0.03, 0.12);
        break;
      case 'chain':
        // A quick run up the scale, longer for longer chains.
        for (let i = 0; i < Math.min(6, 2 + Math.floor(pitch * 6)); i++) this.tone(out, 'triangle', 1046.5 * step(pent[i]), t + i * 0.03, 0.06, 0.22);
        break;
      case 'fix':
        this.tone(out, 'square', 659.25, t, 0.05, 0.2);
        this.tone(out, 'square', 1318.5, t + 0.05, 0.1, 0.2);
        break;
      case 'miss': {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'square';
        o.frequency.setValueAtTime(220, t);
        o.frequency.exponentialRampToValueAtTime(90, t + 0.2);
        g.gain.setValueAtTime(0.12, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.25);
        break;
      }
      case 'zap':
        this.hiss(out, t, 0.12, 0.2, 3000);
        this.tone(out, 'sawtooth', 1760, t, 0.06, 0.08);
        break;
      case 'tick':
        this.tone(out, 'square', 1567.98, t, 0.02, 0.1);
        break;
      case 'stop':
        this.tone(out, 'square', 523.25, t, 0.08, 0.22);
        break;
      case 'jackpot':
        [0, 4, 7, 12, 16, 19, 24, 28].forEach((n, i) => this.tone(out, 'square', 523.25 * step(n), t + i * 0.05, 0.12, 0.2));
        this.hiss(out, t, 0.5, 0.1, 8000);
        break;
      case 'awaken':
        [0, 7, 12, 19, 24].forEach((n, i) => this.bell(out, 523.25 * step(n), t + i * 0.09, 0.9, 0.25));
        this.hiss(out, t + 0.3, 0.6, 0.1, 9000);
        break;
      case 'chest':
        [0, 4, 7].forEach((n, i) => this.bell(out, 783.99 * step(n), t + i * 0.08, 0.5, 0.22));
        break;
      case 'vent':
        this.hiss(out, t, 0.35, 0.18, 2000);
        break;
      case 'hit':
        this.tone(out, 'triangle', 880, t, 0.04, 0.2);
        break;
    }
  }

  // ── synthesis helpers ──

  private tone(out: AudioNode, type: OscillatorType, freq: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** A soft bell: a sine with a quieter octave partial, long decay. */
  private bell(out: AudioNode, freq: number, t: number, dur: number, vol: number) {
    this.tone(out, 'sine', freq, t, dur, vol);
    this.tone(out, 'triangle', freq * 2, t, dur * 0.5, vol * 0.25);
  }

  /** A burst of high noise (sleigh bells, sparkle, hi-hat). */
  private hiss(out: AudioNode, t: number, dur: number, vol: number, cutoff: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(hp).connect(g).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  // ── music ──

  private outputDelay() {
    const ctx = this.ctx;
    return ctx ? (ctx.outputLatency || 0) + (ctx.baseLatency || 0) : 0;
  }

  private startTune(index: number, at: number) {
    this.track = index % TRACKS.length;
    this.tuneStart = at;
    this.nextNote = 0;
    this.nextBar = 0;
    this.beat.bpm = TRACKS[this.track].tune.bpm;
    this.beat.start = at;
  }

  /** Queue the notes that fall inside the lookahead window; move on to the next carol at the end. */
  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || ctx.state !== 'running') return;
    const tr = TRACKS[this.track];
    const spb = 60 / tr.tune.bpm;
    const horizon = ctx.currentTime + LOOKAHEAD;
    // If the context slept (tab hidden), skip ahead instead of firing a backlog.
    if (this.tuneStart + tr.length * spb < ctx.currentTime - 1) {
      this.startTune(this.track + 1, ctx.currentTime + 0.2);
      return;
    }
    while (this.nextNote < tr.notes.length && this.tuneStart + tr.notes[this.nextNote].at * spb < horizon) {
      const n = tr.notes[this.nextNote++];
      const t = this.tuneStart + n.at * spb;
      if (t < ctx.currentTime) continue;
      if (this.settings.music) {
        this.tone(this.musicBus, 'square', n.freq, t, Math.max(0.08, n.beats * spb * 0.9), 0.16);
        this.tone(this.musicBus, 'triangle', n.freq * 2, t, Math.max(0.05, n.beats * spb * 0.4), 0.05);
      }
    }
    const barLen = tr.tune.beatsPerBar * spb;
    while (this.nextBar < tr.bass.length && this.tuneStart + this.nextBar * barLen < horizon) {
      const bar = this.nextBar++;
      const t0 = this.tuneStart + bar * barLen;
      if (t0 < ctx.currentTime || !this.settings.music) continue;
      const root = tr.bass[bar];
      for (let b = 0; b < tr.tune.beatsPerBar; b++) {
        const t = t0 + b * spb;
        // Root on strong beats, fifth on the others: a simple oom-pah.
        this.tone(this.musicBus, 'triangle', b % 2 === 0 ? root : root * 1.5, t, spb * 0.8, 0.22);
        if (this.noise) this.hiss(this.musicBus, t + spb / 2, 0.05, 0.05, 7000);
      }
    }
    const end = this.tuneStart + tr.length * spb;
    if (this.nextNote >= tr.notes.length && ctx.currentTime > end) this.startTune(this.track + 1, end + spb * 2);
  }

  private applySettings() {
    if (this.musicBus) this.musicBus.gain.value = this.settings.music ? VOLUME.music : 0;
    if (this.sfxBus) this.sfxBus.gain.value = VOLUME.sfx;
  }

  private saveSettings() {
    this.applySettings();
    try {
      this.storage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      /* private mode: settings last for this visit only */
    }
  }

  dispose() {
    clearInterval(this.timer);
    void this.ctx?.close();
  }
}
