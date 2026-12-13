// The full-screen world: geography, nested layer art, the light network, snow, and the play field on top
// (sparkles, flickering bulbs, visitors), all drawn into a low-resolution canvas that CSS scales up crisply.
// Also owns the input: a tap goes to the field, a drag draws a wire, a resting finger holds, a pinch zooms in
// (only in: the camera drifts back). Positions handed to the game are screen units (see core/field.ts).

import { SPARKLY, lifeLeft, screenPos, snowmanSpot } from '../core/field';
import { LAYER_START, TOTAL_LIGHTS, buildNetwork, layerProgress, litPerLayer } from '../core/network';
import type { Signal, XY } from '../core/signals';
import type { GameState, Target } from '../core/state';
import type { Pt } from '../data/geo';
import { IMAGE_FRAMES } from '../data/imageFrames';
import { LAYERS } from '../data/layers';
import { Camera, autoSpan } from './camera';
import { PAL, drawGeo, drawGuide, drawLayer, layerAlpha, type View } from './layerArt';
import {
  BULB_COLORS,
  BULB_H,
  BULB_W,
  branchSprite,
  bulbSprite,
  digitPixels,
  flakeSprite,
  glowSprite,
  lumiSprite,
  sleighSprite,
  snowmanSprite,
  sparkSprite,
} from './sprites';

/** Seconds a new wire takes to reach its bulb. */
const WIRE_TIME = 0.3;
/** Target width of the low-res canvas's shorter side, in art pixels. */
const ART_PIXELS = 200;

interface Flake {
  x: number;
  y: number;
  v: number;
  ph: number;
}

/** Event state the renderer shows (from the game's fx). */
export interface WorldFx {
  /** 0 = lights on, 1 = full blackout. */
  blackout: number;
  /** Grid heat 0..1: the lights flicker as it nears 1. */
  heat: number;
  snowing: boolean;
  /** 0..1 position in the music's beat (sparkles pulse with it under carol rhythm), or -1. */
  beat: number;
}

export const NO_FX: WorldFx = { blackout: 0, heat: 0, snowing: false, beat: -1 };

/** What the world asks of the game when the player touches the field. */
export interface FieldInput {
  /** A tap at a point; true when it caught something. */
  tap(p: XY): boolean;
  /** Whether a drag draws a wire (wire card), and how long it may be (screen units). */
  wire(): number;
  /** A finished wire. */
  stroke(path: XY[]): void;
}

/** Touch radius in CSS pixels (a 52px circle: comfortably over the 44px minimum). */
const HIT_CSS = 26;
/** A finger that moves less than this (CSS px) is still a tap or a hold. */
const DRAG_CSS = 10;
/** A finger resting this long becomes a hold (Santa's hand). */
const HOLD_SEC = 0.18;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  color: string;
}
interface Flash {
  kind: 'ring' | 'zap' | 'trail';
  pts: XY[];
  age: number;
  life: number;
  color: string;
}
const HARVEST_COLOR: Record<string, string> = {
  sparkle: '#bfe4ff',
  gold: '#ffd34d',
  big: '#ff8ac0',
  snow: '#ffffff',
  flicker: '#fff3a0',
  goldBulb: '#ffd34d',
  star: '#fff6d0',
  sleigh: '#ffe066',
  lumi: '#fff3b0',
  order: '#8ad8ff',
};

const colorOf = (i: number) => BULB_COLORS[(i * 7 + (i >> 3)) % BULB_COLORS.length];

export class World {
  readonly cam = new Camera();
  private g: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  /** CSS pixels per art pixel. */
  private scale = 2;
  /** Lights already known to the renderer, and when each one appeared (for the wire animation). */
  private shown = -1;
  private litAt: number[] = [];
  private needSnap = false;
  private flakes: Flake[] = [];
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; base: number } | null = null;
  private guideCache = new Map<number, Pt[][]>();
  private parts: Particle[] = [];
  private flashes: Flash[] = [];
  /** The finger on the field: where it went down, the wire it is drawing, or where it rests. */
  private touch: { id: number; x: number; y: number; at: number; path: XY[] | null; len: number; moved: boolean } | null = null;
  private clock = 0;
  /** Center of the view in art pixels and the shorter side (set each frame). */
  private cx = 0;
  private cy = 0;
  private short = 1;

  constructor(
    private canvas: HTMLCanvasElement,
    private input: FieldInput,
  ) {
    this.g = canvas.getContext('2d')!;
    this.bindInput();
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, r.width);
    const cssH = Math.max(1, r.height);
    this.scale = Math.max(2, Math.round(Math.min(cssW, cssH) / ART_PIXELS));
    this.w = Math.ceil(cssW / this.scale);
    this.h = Math.ceil(cssH / this.scale);
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.g.imageSmoothingEnabled = false;
    // Three times the usual snow is kept ready for snowfall events.
    this.flakes = Array.from({ length: Math.round((this.w * this.h) / 600) }, () => ({
      x: Math.random() * this.w,
      y: Math.random() * this.h,
      v: 4 + Math.random() * 9,
      ph: Math.random() * 6.28,
    }));
  }

  /** Forget animation state (after a reset). */
  reset() {
    this.shown = -1;
  }

  render(s: GameState, nextFrac: number, now: number, dt: number, fx: WorldFx = NO_FX) {
    this.clock = now;
    const net = buildNetwork(s.seed);
    this.track(s.lit, now);
    const target = autoSpan(s.lit, net);
    if (this.needSnap) {
      this.cam.snap(target);
      this.needSnap = false;
    }
    if (this.pointers.size >= 2) this.cam.hold(); // a held pinch keeps its zoom until the fingers lift
    this.cam.update(target, dt);

    const span = this.cam.span;
    const short = Math.min(this.w, this.h);
    const v: View = { g: this.g, w: this.w, h: this.h, cx: Math.round(this.w / 2), cy: Math.round(this.h * 0.46), k: short / span, t: now };
    this.cx = v.cx;
    this.cy = v.cy;
    this.short = short;
    const g = this.g;

    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = PAL.ground;
    g.fillRect(0, 0, this.w, this.h);
    drawGeo(v, span);

    const fills = litPerLayer(s.lit).map((n, k) => n / LAYERS[k].nodes);
    // Fade by the size the art is drawn at (an image can be framed tighter than its layer).
    for (let k = LAYERS.length - 1; k >= 0; k--) {
      const L = LAYERS[k];
      drawLayer(v, L, layerAlpha(IMAGE_FRAMES[L.id] ?? L.size, span, short), fills[k]);
    }

    const cur = layerProgress(s.lit).layer;
    const curPx = LAYERS[cur].size * v.k;
    if (s.lit < TOTAL_LIGHTS && curPx > 24) drawGuide(v, this.guide(cur), 0.22);

    this.drawNetwork(v, s.lit, nextFrac, net, s.field.dark);
    this.drawPower(v, fx);
    this.drawSnow(v, dt, fx);
    this.drawSnowmen(v, s);
    this.drawTargets(v, s, fx);
    this.drawEffects(v, dt);
    this.drawTouch(v);
  }

  // ── screen units ──

  /** Art pixels → screen units (0,0 = view center, 1 = shorter side). */
  private units(ax: number, ay: number): XY {
    return { x: (ax - this.cx) / this.short, y: (ay - this.cy) / this.short };
  }

  private art(p: XY): XY {
    return { x: this.cx + p.x * this.short, y: this.cy + p.y * this.short };
  }

  /** Client (CSS) coordinates → screen units. */
  toUnits(clientX: number, clientY: number): XY {
    const r = this.canvas.getBoundingClientRect();
    return this.units(((clientX - r.left) / Math.max(1, r.width)) * this.w, ((clientY - r.top) / Math.max(1, r.height)) * this.h);
  }

  /** Screen units → client (CSS) coordinates. */
  toClient(p: XY): XY {
    const r = this.canvas.getBoundingClientRect();
    const a = this.art(p);
    return { x: r.left + (a.x / this.w) * r.width, y: r.top + (a.y / this.h) * r.height };
  }

  /** Touch radius in screen units. */
  hitRadius(): number {
    return HIT_CSS / this.scale / Math.max(1, this.short);
  }

  /** View height ÷ width, for placing targets. */
  aspect(): number {
    return this.h / Math.max(1, this.w);
  }

  get span() {
    return this.cam.span;
  }

  /** Where a finger has been resting (for Santa's hand), or null. */
  holdPoint(): XY | null {
    const t = this.touch;
    if (!t || t.path || this.pointers.size !== 1 || this.clock - t.at < HOLD_SEC) return null;
    return this.toUnits(t.x, t.y);
  }

  // ── effects ──

  /** Show what just happened (from the game's signals). */
  effect(sig: Signal) {
    switch (sig.type) {
      case 'harvest':
      case 'fix':
        this.burstAt(sig.type === 'fix' ? sig.at : sig.at, HARVEST_COLOR[sig.type === 'fix' ? 'flicker' : sig.kind] ?? '#ffffff', sig.type === 'harvest' && sig.crit ? 14 : 7);
        break;
      case 'miss':
        this.burstAt(sig.at, '#59607e', 5, 0.5);
        break;
      case 'chain':
        this.flash('ring', [sig.at], 0.35, '#ffe0a0');
        break;
      case 'zap':
        for (const to of sig.to) this.flash('zap', [sig.from, to], 0.25, '#bfe8ff');
        break;
      case 'ring':
        this.flash('ring', [{ x: 0, y: 0 }], 0.6, '#d0ffd8');
        break;
      case 'free':
        this.burstAt(sig.at, '#63c74d', 10);
        break;
    }
  }

  private burstAt(p: XY, color: string, n: number, speed = 1) {
    const a = this.art(p);
    for (let i = 0; i < n && this.parts.length < 300; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (20 + Math.random() * 40) * speed;
      this.parts.push({ x: a.x, y: a.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 10, life: 0.4 + Math.random() * 0.3, age: 0, color });
    }
  }

  private flash(kind: Flash['kind'], pts: XY[], life: number, color: string) {
    if (this.flashes.length < 40) this.flashes.push({ kind, pts, age: 0, life, color });
  }

  private drawEffects(v: View, dt: number) {
    const g = v.g;
    g.globalCompositeOperation = 'lighter';
    this.parts = this.parts.filter((p) => (p.age += dt) < p.life);
    for (const p of this.parts) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 60 * dt;
      g.globalAlpha = 1 - p.age / p.life;
      g.fillStyle = p.color;
      g.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    this.flashes = this.flashes.filter((f) => (f.age += dt) < f.life);
    for (const f of this.flashes) {
      const k = f.age / f.life;
      g.globalAlpha = 1 - k;
      g.strokeStyle = f.color;
      g.lineWidth = 1;
      g.beginPath();
      if (f.kind === 'ring') {
        const a = this.art(f.pts[0]);
        g.arc(a.x, a.y, 4 + k * this.short * 0.25, 0, Math.PI * 2);
      } else if (f.kind === 'trail') {
        f.pts.forEach((p, i) => {
          const a = this.art(p);
          if (i === 0) g.moveTo(a.x, a.y);
          else g.lineTo(a.x, a.y);
        });
      } else {
        // Lightning: a jagged line.
        const a = this.art(f.pts[0]);
        const b = this.art(f.pts[1]);
        g.moveTo(a.x, a.y);
        for (let i = 1; i < 6; i++) {
          const q = i / 6;
          g.lineTo(a.x + (b.x - a.x) * q + (Math.random() - 0.5) * 6, a.y + (b.y - a.y) * q + (Math.random() - 0.5) * 6);
        }
        g.lineTo(b.x, b.y);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  /** The wire being drawn, and the resting finger. */
  private drawTouch(v: View) {
    const t = this.touch;
    if (!t) return;
    const g = v.g;
    if (t.path && t.path.length > 1) {
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = '#9dff8a';
      g.lineWidth = 2;
      g.globalAlpha = 0.85;
      g.beginPath();
      t.path.forEach((p, i) => {
        const a = this.art(p);
        if (i === 0) g.moveTo(a.x, a.y);
        else g.lineTo(a.x, a.y);
      });
      g.stroke();
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      return;
    }
    const hp = this.holdPoint();
    if (hp) {
      const a = this.art(hp);
      g.globalAlpha = 0.5 + 0.3 * Math.sin(v.t * 10);
      g.strokeStyle = '#ffb0b0';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(a.x, a.y, this.short * 0.15, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  // ── the field ──

  private drawSnowmen(v: View, s: GameState) {
    const spr = snowmanSprite();
    for (let k = 0; k < s.fx.snowmen; k++) {
      const a = this.art(snowmanSpot(s, k));
      v.g.drawImage(spr, Math.round(a.x - spr.width / 2), Math.round(a.y - spr.height / 2));
    }
  }

  /** Dots around a target showing the time it has left. */
  private countdown(g: CanvasRenderingContext2D, x: number, y: number, r: number, left: number, color: string) {
    const n = 12;
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      if (i / n >= left) break;
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      g.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 1, 1);
    }
  }

  private drawTargets(v: View, s: GameState, fx: WorldFx) {
    const g = v.g;
    const span = this.cam.span;
    // Draw order: bulb-bound first, visitors on top.
    const list = [...s.field.targets].sort((a, b) => Number(a.rel) - Number(b.rel));
    for (const tg of list) {
      const a = this.art(screenPos(tg, span));
      const x = Math.round(a.x);
      const y = Math.round(a.y);
      const left = lifeLeft(s, tg);
      const fade = Math.min(1, left * tg.life * 3); // fade out in the last third of a second
      g.globalAlpha = fade;
      this.drawTarget(v, tg, x, y, left, fx);
      g.globalAlpha = 1;
    }
  }

  private drawTarget(v: View, tg: Target, x: number, y: number, left: number, fx: WorldFx) {
    const g = v.g;
    const t = v.t;
    const glow = (color: string, r: number, alpha = 0.8) => {
      g.globalCompositeOperation = 'lighter';
      const keep = g.globalAlpha;
      g.globalAlpha = keep * alpha;
      g.drawImage(glowSprite(color), x - r, y - r, r * 2, r * 2);
      g.globalAlpha = keep;
      g.globalCompositeOperation = 'source-over';
    };
    const center = (spr: HTMLCanvasElement, scale = 1) => {
      const w = spr.width * scale;
      const h = spr.height * scale;
      g.drawImage(spr, Math.round(x - w / 2), Math.round(y - h / 2), w, h);
    };
    if (SPARKLY.has(tg.kind)) {
      const kind = tg.kind as 'sparkle' | 'gold' | 'big';
      // Twinkle; under carol rhythm they swell on the beat.
      const pulse = fx.beat >= 0 ? 1 + 0.35 * Math.pow(1 - fx.beat, 3) : 1 + 0.12 * Math.sin(t * 8 + tg.id);
      glow(kind === 'gold' ? '#ffd34d' : kind === 'big' ? '#ff8ac0' : '#9fd0ff', (kind === 'big' ? 14 : 9) * pulse, 0.7);
      center(sparkSprite(kind), pulse > 1.2 ? 2 : 1);
      if (kind === 'big') for (let i = 0; i < tg.hp; i++) g.fillRect(x - tg.hp + i * 2, y + 9, 1, 1);
      this.countdown(g, x, y, kind === 'big' ? 10 : 7, left, '#cfe6ff');
      return;
    }
    switch (tg.kind) {
      case 'flicker': {
        // A bulb crackling: it blinks, with a red countdown ring.
        const on = Math.sin(t * 40 + tg.id) > 0;
        glow(on ? '#fff3a0' : '#ff5a5a', on ? 10 : 6, 0.9);
        g.fillStyle = on ? '#fff6d0' : '#ff5a5a';
        g.fillRect(x - 1, y - 1, 3, 3);
        g.fillStyle = '#ffe066';
        if (on) g.fillRect(x + 3, y - 4, 1, 2), g.fillRect(x - 4, y + 2, 2, 1);
        this.countdown(g, x, y, 8, left, '#ff6a6a');
        return;
      }
      case 'goldBulb': {
        glow('#ffd34d', 14 + Math.sin(t * 12) * 2, 1);
        g.fillStyle = '#fff0a0';
        g.fillRect(x - 2, y - 2, 5, 5);
        g.fillStyle = '#feae34';
        for (let i = 0; i < tg.hp; i++) g.fillRect(x - 10 + i, y + 11, 1, 1);
        this.countdown(g, x, y, 12, left, '#ffd34d');
        return;
      }
      case 'star': {
        // Shooting star: a bright head and a fading tail behind it.
        g.globalCompositeOperation = 'lighter';
        const keep = g.globalAlpha;
        for (let i = 1; i <= 8; i++) {
          g.globalAlpha = keep * (0.6 - i * 0.07);
          const dx = -Math.sign(tg.vx || 1) * i * 3;
          g.drawImage(glowSprite('#fff6d0'), x + dx - 3, y - i * 1.2 - 3, 6, 6);
        }
        g.globalAlpha = keep;
        g.globalCompositeOperation = 'source-over';
        center(sparkSprite('gold'));
        return;
      }
      case 'snow':
        glow('#d6f0ff', 6, 0.5);
        center(flakeSprite());
        return;
      case 'branch':
        glow('#63c74d', 9, 0.6);
        center(branchSprite());
        this.countdown(g, x, y, 8, left, '#9dff8a');
        return;
      case 'order': {
        glow('#8ad8ff', 9, 0.9);
        g.fillStyle = '#0b1530';
        g.fillRect(x - 4, y - 5, 9, 11);
        g.fillStyle = '#bfe8ff';
        digitPixels(tg.hp).forEach((on, i) => on && g.fillRect(x - 1 + (i % 3), y - 2 + Math.floor(i / 3), 1, 1));
        return;
      }
      case 'sleigh': {
        const spr = sleighSprite(Math.floor(t * 8));
        g.globalCompositeOperation = 'lighter';
        const keep = g.globalAlpha;
        for (let i = 1; i <= 6; i++) {
          g.globalAlpha = keep * (0.5 - i * 0.07);
          g.drawImage(glowSprite('#ffe066'), x - spr.width / 2 - i * 5 - 3, y + 2 + Math.sin(t * 6 + i) * 2 - 3, 6, 6);
        }
        g.globalAlpha = keep;
        g.globalCompositeOperation = 'source-over';
        center(spr);
        return;
      }
      case 'lumi': {
        glow('#fff3b0', 12 + Math.sin(t * 5) * 2, 0.8);
        g.drawImage(lumiSprite(), Math.round(x - 4), Math.round(y - 4 + Math.sin(t * 4)));
        return;
      }
    }
  }

  /** Blackout: the town goes dark. Overload: the lights flicker before the fuse blows. */
  private drawPower(v: View, fx: WorldFx) {
    const { g, t } = v;
    let dark = fx.blackout * 0.72;
    if (fx.blackout > 0 && Math.sin(t * 31) > 0.93) dark *= 0.6; // a dying flicker
    if (fx.heat > 0.6 && Math.sin(t * 23 + Math.sin(t * 7) * 3) > 1.6 - fx.heat) dark = Math.max(dark, 0.35 * fx.heat);
    if (dark <= 0) return;
    g.globalAlpha = dark;
    g.fillStyle = '#02030a';
    g.fillRect(0, 0, this.w, this.h);
    g.globalAlpha = 1;
  }

  /** Current view numbers, for debugging and tests in the browser. */
  debug() {
    return { span: this.cam.span, userLog: this.cam.userLog, w: this.w, h: this.h, scale: this.scale };
  }

  private guide(k: number) {
    let p = this.guideCache.get(k);
    if (!p) {
      p = LAYERS[k].paths();
      this.guideCache.set(k, p);
    }
    return p;
  }

  private track(lit: number, now: number) {
    if (this.shown < 0 || lit < this.shown) {
      // First frame or a reset: everything already lit appears at once.
      this.litAt = [];
      this.shown = lit;
      this.needSnap = true;
      return;
    }
    if (lit > this.shown) {
      const n = lit - this.shown;
      const step = Math.min(0.12, 2.5 / n);
      for (let j = 0; j < n; j++) this.litAt[this.shown + j] = now + j * step;
      this.shown = lit;
    }
  }

  private drawNetwork(v: View, lit: number, nextFrac: number, net: ReturnType<typeof buildNetwork>, dark: Record<number, number>) {
    const { g, k, t } = v;
    const sx = (x: number) => v.cx + x * k;
    const sy = (y: number) => v.cy + y * k;
    const layerPx = LAYERS.map((l) => l.size * k);
    const heroScale = layerPx[0] >= 45 ? Math.max(1, Math.min(3, Math.round(layerPx[0] / 190))) : 0;
    const count = Math.min(lit, net.length);
    const ageOf = (i: number) => (this.litAt[i] === undefined ? Infinity : t - this.litAt[i]);
    const visible = (x: number, y: number, m: number) => x > -m && y > -m && x < v.w + m && y < v.h + m;

    // Wires (plus the dim one to the next socket).
    g.lineWidth = 1;
    g.lineCap = 'butt';
    for (let i = 1; i <= Math.min(count, net.length - 1); i++) {
      const n = net[i];
      const ax = sx(n.px);
      const ay = sy(n.py);
      const bx = sx(n.x);
      const by = sy(n.y);
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1.5 || layerPx[n.layer] < 3) continue;
      if (!visible(ax, ay, 0) && !visible(bx, by, 0) && len < Math.max(v.w, v.h)) continue;
      const next = i === count;
      const age = next ? Infinity : ageOf(i);
      if (age < 0) continue;
      const f = Math.min(1, age / WIRE_TIME);
      g.globalAlpha = next ? 0.3 : 0.85;
      g.strokeStyle = next ? '#8a93b8' : '#6f7b63';
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(ax + (bx - ax) * f, ay + (by - ay) * f);
      g.stroke();
      if (f < 1) {
        // A spark runs along the new wire.
        g.globalAlpha = 1;
        g.fillStyle = '#fff6d0';
        g.fillRect(Math.round(ax + (bx - ax) * f) - 1, Math.round(ay + (by - ay) * f) - 1, 2, 2);
      }
    }

    // Tiny layers: one soft blob instead of many overlapping lights.
    g.globalCompositeOperation = 'lighter';
    for (let L = 0; L < LAYERS.length; L++) {
      if (layerPx[L] >= 3 || lit <= LAYER_START[L]) continue;
      const fill = Math.min(1, (lit - LAYER_START[L]) / LAYERS[L].nodes);
      const d = Math.max(4, layerPx[L] * 4);
      g.globalAlpha = 0.35 + 0.4 * fill;
      g.drawImage(glowSprite(PAL.warm[0]), v.cx - d / 2, v.cy - d / 2, d, d);
    }

    // Glows.
    for (let i = 0; i < count; i++) {
      const n = net[i];
      const age = ageOf(i) - WIRE_TIME;
      if (age < 0 || layerPx[n.layer] < 3 || dark[i]) continue;
      const x = sx(n.x);
      const y = sy(n.y);
      if (!visible(x, y, 16)) continue;
      const tw = 0.7 + 0.3 * Math.sin(t * 2.2 + i * 1.93);
      const pop = age < 0.35 ? 1 + ((0.35 - age) / 0.35) * 1.6 : 1;
      const r = (n.layer === 0 && heroScale ? 9 * heroScale : Math.max(3, Math.min(12, layerPx[n.layer] * 0.07))) * tw * pop;
      g.globalAlpha = 1;
      g.drawImage(glowSprite(colorOf(i)), x - r, y + (n.layer === 0 && heroScale ? 6 * heroScale : 0) - r, r * 2, r * 2);
    }
    if (count < TOTAL_LIGHTS && nextFrac > 0) {
      const n = net[count];
      const r = 6 * (0.6 + 0.4 * Math.sin(t * 5));
      if (layerPx[n.layer] >= 3) {
        g.globalAlpha = Math.min(1, nextFrac) * 0.7;
        g.drawImage(glowSprite('#fff3d1'), sx(n.x) - r, sy(n.y) - r, r * 2, r * 2);
      }
    }
    g.globalCompositeOperation = 'source-over';

    // Bulb cores (sprites when the first layer is big enough to see them hang).
    const drawCore = (i: number, lit: boolean) => {
      const n = net[i];
      if (layerPx[n.layer] < 3) return;
      const x = sx(n.x);
      const y = sy(n.y);
      if (!visible(x, y, 24)) return;
      if (n.layer === 0 && heroScale) {
        const spr = bulbSprite(colorOf(i), lit);
        g.globalAlpha = 1;
        g.drawImage(spr, Math.round(x - (BULB_W * heroScale) / 2), Math.round(y - heroScale), BULB_W * heroScale, BULB_H * heroScale);
        return;
      }
      const c = layerPx[n.layer] > 200 ? 2 : 1;
      g.globalAlpha = lit ? 1 : 0.55;
      g.fillStyle = lit ? colorOf(i) : '#59607e';
      g.fillRect(Math.round(x - c / 2), Math.round(y - c / 2), c, c);
    };
    for (let i = 0; i < count; i++) if (ageOf(i) >= WIRE_TIME) drawCore(i, !dark[i]);
    if (count < TOTAL_LIGHTS) drawCore(count, false);
    g.globalAlpha = 1;
  }

  private drawSnow(v: View, dt: number, fx: WorldFx) {
    const { g } = v;
    const n = fx.snowing ? this.flakes.length : Math.ceil(this.flakes.length / 3);
    for (let i = 0; i < n; i++) {
      const f = this.flakes[i];
      f.y += f.v * dt;
      f.x += Math.sin(v.t * 0.8 + f.ph) * 0.12;
      if (f.y > this.h) {
        f.y = -1;
        f.x = Math.random() * this.w;
      }
      g.globalAlpha = 0.35 + 0.3 * (f.v / 13);
      // Prism: every few flakes glints in a rainbow color.
      g.fillStyle = '#e8eeff';
      g.fillRect(Math.round(f.x), Math.round(f.y), 1, 1);
    }
    g.globalAlpha = 1;
  }

  private bindInput() {
    const c = this.canvas;
    const dist = () => {
      const [a, b] = [...this.pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y) || 1;
    };
    c.addEventListener('pointerdown', (e) => {
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* not capturable (synthetic events): pinch still works while fingers stay on the canvas */
      }
      // A primary pointer means no other finger is down: forget any whose lift was lost (or every touch would pinch).
      if (e.isPrimary) this.pointers.clear();
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.cam.hold();
      if (this.pointers.size === 1) {
        this.touch = { id: e.pointerId, x: e.clientX, y: e.clientY, at: this.clock, path: null, len: 0, moved: false };
        this.input.tap(this.toUnits(e.clientX, e.clientY));
      }
      if (this.pointers.size === 2) {
        this.pinch = { d: dist(), base: this.cam.userLog };
        this.touch = null; // two fingers: a pinch, not a wire or a hold
      }
    });
    c.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch && this.pointers.size >= 2) {
        this.cam.setUser(this.pinch.base - Math.log(dist() / this.pinch.d));
        return;
      }
      const t = this.touch;
      if (!t || t.id !== e.pointerId) return;
      const max = this.input.wire();
      if (!t.path && Math.hypot(e.clientX - t.x, e.clientY - t.y) > DRAG_CSS) {
        t.moved = true;
        if (max > 0) t.path = [this.toUnits(t.x, t.y)];
      }
      if (t.path) {
        const p = this.toUnits(e.clientX, e.clientY);
        const last = t.path[t.path.length - 1];
        const d = Math.hypot(p.x - last.x, p.y - last.y);
        if (t.len + d <= max) {
          t.path.push(p);
          t.len += d;
        } else if (t.len < max) {
          const k = (max - t.len) / d;
          t.path.push({ x: last.x + (p.x - last.x) * k, y: last.y + (p.y - last.y) * k });
          t.len = max;
        }
      } else {
        // Without a wire a moving finger keeps holding where it is.
        t.x = e.clientX;
        t.y = e.clientY;
      }
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      const t = this.touch;
      if (t && t.id === e.pointerId) {
        if (t.path && t.path.length > 1) {
          this.input.stroke(t.path);
          this.flash('trail', t.path, 0.3, '#9dff8a');
        }
        this.touch = null;
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.cam.look(e.deltaY * 0.0015);
      },
      { passive: false },
    );
  }
}
