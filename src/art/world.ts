// The full-screen world: geography, nested layer art, the light network, snow.
// Draws into a low-resolution canvas that CSS scales up with crisp pixels.
// Also owns the view input: tap (forwarded to the game), pinch (zoom in only; the camera drifts back).
// Event effects on top: blackouts, heavy snow (prism glints), the sleigh and Lumi (both catchable by tapping).

import { LAYER_START, TOTAL_LIGHTS, buildNetwork, layerProgress, litPerLayer } from '../core/network';
import type { GameState } from '../core/state';
import type { Pt } from '../data/geo';
import { IMAGE_FRAMES } from '../data/imageFrames';
import { LAYERS } from '../data/layers';
import { Camera, autoSpan } from './camera';
import { PAL, drawGeo, drawGuide, drawLayer, layerAlpha, type View } from './layerArt';
import { LUMI_SEC, SLEIGH_SEC } from '../data/tuning';
import { BULB_COLORS, BULB_H, BULB_W, bulbSprite, glowSprite, lumiSprite, sleighSprite } from './sprites';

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
  /** Grid overload 0..1: the lights flicker as it nears 1. */
  heat: number;
  snowing: boolean;
  prism: boolean;
  /** Seconds left on screen (0 = not there). */
  sleigh: number;
  lumi: number;
}

export const NO_FX: WorldFx = { blackout: 0, heat: 0, snowing: false, prism: false, sleigh: 0, lumi: 0 };

type Catchable = 'sleigh' | 'lumi';
/** Extra art pixels around a catchable sprite that still count as a hit (fingers are big). */
const HIT_PAD = 10;
const PRISM_COLORS = ['#ff8a8a', '#ffd34d', '#8aff9e', '#8ad8ff', '#d58aff'];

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
  /** Where catchable sprites were drawn last frame (art pixels). */
  private targets: { kind: Catchable; x: number; y: number; w: number; h: number }[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private onTap: (clientX: number, clientY: number) => void,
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

    this.drawNetwork(v, s.lit, nextFrac, net);
    this.drawPower(v, fx);
    this.drawSnow(v, dt, fx);
    this.targets = [];
    if (fx.sleigh > 0) this.drawSleigh(v, fx.sleigh);
    if (fx.lumi > 0) this.drawLumi(v, fx.lumi);
  }

  /** Which catchable event (if any) is under a tap at client coordinates. */
  hit(clientX: number, clientY: number): Catchable | null {
    const r = this.canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / Math.max(1, r.width)) * this.w;
    const y = ((clientY - r.top) / Math.max(1, r.height)) * this.h;
    for (const tg of this.targets) {
      if (x >= tg.x - HIT_PAD && x <= tg.x + tg.w + HIT_PAD && y >= tg.y - HIT_PAD && y <= tg.y + tg.h + HIT_PAD) return tg.kind;
    }
    return null;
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

  private drawSleigh(v: View, left: number) {
    const { g, t } = v;
    const spr = sleighSprite(Math.floor(t * 8));
    const p = 1 - left / SLEIGH_SEC;
    const x = Math.round(-spr.width - 4 + (this.w + spr.width + 8) * p);
    const y = Math.round(this.h * 0.2 + Math.sin(p * 9) * 5);
    // Sparkle trail behind it.
    g.globalCompositeOperation = 'lighter';
    for (let i = 1; i <= 6; i++) {
      g.globalAlpha = 0.5 - i * 0.07;
      g.drawImage(glowSprite('#ffe066'), x - i * 5 - 3, y + 6 + Math.sin(t * 6 + i) * 2 - 3, 6, 6);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.drawImage(spr, x, y);
    this.targets.push({ kind: 'sleigh', x, y, w: spr.width, h: spr.height });
  }

  private drawLumi(v: View, left: number) {
    const { g, t } = v;
    const spr = lumiSprite();
    const age = LUMI_SEC - left;
    const fade = Math.min(1, age / 0.6, left / 0.6);
    const x = Math.round(this.w / 2 + Math.sin(t * 0.9) * this.w * 0.3 - spr.width / 2);
    const y = Math.round(this.h * 0.34 + Math.sin(t * 1.7) * this.h * 0.07 - spr.height / 2);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = fade * (0.7 + 0.3 * Math.sin(t * 5));
    g.drawImage(glowSprite('#fff3b0'), x - 10, y - 10, spr.width + 20, spr.height + 20);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = fade;
    g.drawImage(spr, x, y + Math.round(Math.sin(t * 4)));
    g.globalAlpha = 1;
    this.targets.push({ kind: 'lumi', x, y, w: spr.width, h: spr.height });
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

  private drawNetwork(v: View, lit: number, nextFrac: number, net: ReturnType<typeof buildNetwork>) {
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
      if (age < 0 || layerPx[n.layer] < 3) continue;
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
    for (let i = 0; i < count; i++) if (ageOf(i) >= WIRE_TIME) drawCore(i, true);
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
      g.fillStyle = fx.prism && i % 5 === 0 && Math.sin(v.t * 3 + f.ph) > 0.3 ? PRISM_COLORS[i % PRISM_COLORS.length] : '#e8eeff';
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
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.cam.hold();
      if (this.pointers.size === 1) this.onTap(e.clientX, e.clientY);
      if (this.pointers.size === 2) this.pinch = { d: dist(), base: this.cam.userLog };
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch && this.pointers.size >= 2) this.cam.setUser(this.pinch.base - Math.log(dist() / this.pinch.d));
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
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
