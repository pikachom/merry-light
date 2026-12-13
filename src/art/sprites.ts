// Small pixel sprites drawn in code: the hanging bulb and the soft glow behind every light.
// Each is rendered once per color into an offscreen canvas and reused.

/** Bulb colors, in the order lights cycle through them. */
export const BULB_COLORS = ['#ff5a5a', '#ffd34d', '#5dff8f', '#5cc8ff', '#fff3d1', '#ff8ad8'];

// Hanging bulb, 7×11. m/M metal cap (light/dark), h highlight, c glass, d shaded glass, . empty.
const BULB = [
  '..mmM..',
  '..mMM..',
  '..MMM..',
  '.ccccd.',
  'chcccdd',
  'chccccd',
  'ccccccd',
  'ccccccd',
  '.ccccd.',
  '..ccd..',
  '...d...',
];

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const bulbCache = new Map<string, HTMLCanvasElement>();

/** Bulb sprite in a color; `lit = false` gives the grey, waiting socket. */
export function bulbSprite(color: string, lit = true): HTMLCanvasElement {
  const key = `${color}|${lit}`;
  const hit = bulbCache.get(key);
  if (hit) return hit;
  const c = canvas(BULB[0].length, BULB.length);
  const g = c.getContext('2d')!;
  const glass = lit ? color : '#59607e';
  const pal: Record<string, string> = {
    m: '#c9c3b8',
    M: '#7d7a86',
    h: lit ? shade(glass, 0.7) : '#8a90ad',
    c: shade(glass, 0),
    d: shade(glass, -0.35),
  };
  BULB.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      g.fillStyle = pal[ch];
      g.fillRect(x, y, 1, 1);
    }),
  );
  bulbCache.set(key, c);
  return c;
}

export const BULB_W = BULB[0].length;
export const BULB_H = BULB.length;

const glowCache = new Map<string, HTMLCanvasElement>();
const GLOW_R = 16;

/** Soft round glow, drawn with 'lighter' blending. Size it with drawImage. */
export function glowSprite(color: string): HTMLCanvasElement {
  const hit = glowCache.get(color);
  if (hit) return hit;
  const c = canvas(GLOW_R * 2, GLOW_R * 2);
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(GLOW_R, GLOW_R, 0, GLOW_R, GLOW_R, GLOW_R);
  grad.addColorStop(0, shade(color, 0.3));
  grad.addColorStop(0.25, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = 0.55;
  g.fillStyle = grad;
  g.fillRect(0, 0, GLOW_R * 2, GLOW_R * 2);
  glowCache.set(color, c);
  return c;
}

// ── Event sprites (temporary art until S4) ──

function paint(rows: string[], pal: Record<string, string>): HTMLCanvasElement {
  const c = canvas(rows[0].length, rows.length);
  const g = c.getContext('2d')!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      g.fillStyle = pal[ch];
      g.fillRect(x, y, 1, 1);
    }),
  );
  return c;
}

// Santa's sleigh pulled by a red-nosed reindeer, flying right. Two leg frames.
// r/R sleigh red (dark/light), p/P gift, g runner gold, k rein, b/h body/head, a antler, N nose, l leg, t tail.
const SLEIGH_TOP = [
  '..........................a.a',
  'rr........................aa.',
  'rRr.....pp...............hhh.',
  'rRr....pPPp..............hhhN',
  'rRrrrrrrrrrrkkkkk.bbbbbbbbh..',
  'rRRRRRRRRRRr.....tbbbbbbbb...',
  '.rRRRRRRRRr.......bbbbbbbb...',
];
const SLEIGH_LEGS = [
  ['..........g.......l.l...l.l..', '.gggggggggg.......l..l.l..l..'],
  ['..........g........l.l.l.l...', '.gggggggggg......l...l...l...'],
];
const SLEIGH_PAL: Record<string, string> = {
  r: '#8c1c2c',
  R: '#e43b44',
  p: '#63c74d',
  P: '#ffe066',
  g: '#feae34',
  k: '#c9a24a',
  b: '#8a5a3a',
  h: '#a8714a',
  a: '#e6d2a0',
  N: '#ff3b3b',
  l: '#5a3a28',
  t: '#efe4d0',
};
const sleighFrames: HTMLCanvasElement[] = [];

export function sleighSprite(frame: number): HTMLCanvasElement {
  const i = frame & 1;
  return (sleighFrames[i] ??= paint([...SLEIGH_TOP, ...SLEIGH_LEGS[i]], SLEIGH_PAL));
}

// Lumi, the little star spirit. Y gold, W glow white, e eyes, c blush.
const LUMI = [
  '....Y....',
  '...YWY...',
  'YYYWWWYYY',
  '.YWeWeWY.',
  '..WcWcW..',
  '..YWWWY..',
  '.YWY.YWY.',
  '.Y.....Y.',
];
let lumiCache: HTMLCanvasElement | null = null;

export function lumiSprite(): HTMLCanvasElement {
  return (lumiCache ??= paint(LUMI, { Y: '#ffd34d', W: '#fff6d0', e: '#3a2a50', c: '#ff8ad8' }));
}

// ── Field targets (S4 stand-in pixel art; S5 replaces them) ──

// Four-point sparkle: a dim rim, b mid, c bright, d core, e white heart.
const SPARK = [
  '....a....',
  '....b....',
  '...aca...',
  '..abdba..',
  'abcdedcba',
  '..abdba..',
  '...aca...',
  '....b....',
  '....a....',
];
const BIG_SPARK = [
  '......a......',
  '......b......',
  '.....aba.....',
  '.....bcb.....',
  '..a.acdca.a..',
  '...bcdddcb...',
  'abcddeeeddcba',
  '...bcdddcb...',
  '..a.acdca.a..',
  '.....bcb.....',
  '.....aba.....',
  '......b......',
  '......a......',
];
const SPARK_PAL: Record<string, Record<string, string>> = {
  sparkle: { a: '#7a5cff', b: '#9fd0ff', c: '#d6f0ff', d: '#ffffff', e: '#ffffff' },
  gold: { a: '#a0522d', b: '#feae34', c: '#ffd34d', d: '#fff0a0', e: '#ffffff' },
  big: { a: '#c0306a', b: '#ff6fa8', c: '#ffc0dc', d: '#fff0f6', e: '#ffffff' },
};
const sparkCache = new Map<string, HTMLCanvasElement>();

export function sparkSprite(kind: 'sparkle' | 'gold' | 'big'): HTMLCanvasElement {
  let c = sparkCache.get(kind);
  if (!c) {
    c = paint(kind === 'big' ? BIG_SPARK : SPARK, SPARK_PAL[kind]);
    sparkCache.set(kind, c);
  }
  return c;
}

// Snowflake. w white, b ice blue.
const FLAKE = ['..b.b..', 'b..w..b', '.b.w.b.', '..www..', '.b.w.b.', 'b..w..b', '..b.b..'];
let flakeCache: HTMLCanvasElement | null = null;
export function flakeSprite(): HTMLCanvasElement {
  return (flakeCache ??= paint(FLAKE, { w: '#ffffff', b: '#9fd0ff' }));
}

// Snowman with a red scarf. w snow, s shade, k coal, o carrot, r scarf, h hat.
const SNOWMAN = [
  '...hhhhh...',
  '...hhhhh...',
  '..hhhhhhh..',
  '...wwwww...',
  '..wwkwkww..',
  '..wwwwoow..',
  '...wwwww...',
  '..rrrrrrr..',
  '.wwwrrwwww.',
  'wwwwwkwwwws',
  'wwwwwwwwwws',
  'wwwwwkwwwws',
  '.wwwwwwwss.',
  '..sssssss..',
];
let snowmanCache: HTMLCanvasElement | null = null;
export function snowmanSprite(): HTMLCanvasElement {
  return (snowmanCache ??= paint(SNOWMAN, { w: '#f4f8ff', s: '#b8c6e0', k: '#2a2a3a', o: '#ff8a3a', r: '#e43b44', h: '#2a2438' }));
}

// Branch button: a green plus in a ring. g green, G light, w white.
const BRANCH = ['..ggggg..', '.gGGGGGg.', 'gGGGwGGGg', 'gGGGwGGGg', 'gGwwwwwGg', 'gGGGwGGGg', 'gGGGwGGGg', '.gGGGGGg.', '..ggggg..'];
let branchCache: HTMLCanvasElement | null = null;
export function branchSprite(): HTMLCanvasElement {
  return (branchCache ??= paint(BRANCH, { g: '#2a7a3a', G: '#63c74d', w: '#ffffff' }));
}

// Piggy bank (gold). p pink, P light, k eye, c coin slot gold.
const PIGGY = [
  '....cc......',
  '..pppppppp..',
  '.pPPPPPPPPp.',
  'pPPkPPPPPPpp',
  'pPPPPPPPPPpP',
  'pPPPPPPPPPpp',
  '.pPPPPPPPPp.',
  '..pp....pp..',
];
let piggyCache: HTMLCanvasElement | null = null;
export function piggySprite(): HTMLCanvasElement {
  return (piggyCache ??= paint(PIGGY, { p: '#c0507a', P: '#ff9ac0', k: '#3a2030', c: '#ffd34d' }));
}

// Fuse box. g gray, G light, y lightning, r red light.
const FUSE = ['gggggggg', 'gGGGGGGg', 'gGGyyGGg', 'gGyyGGGg', 'gGGyyGGg', 'gGGGyGGg', 'gGGGGGrg', 'gggggggg'];
let fuseCache: HTMLCanvasElement | null = null;
export function fuseSprite(): HTMLCanvasElement {
  return (fuseCache ??= paint(FUSE, { g: '#3a4060', G: '#6a7090', y: '#ffe066', r: '#ff3b3b' }));
}

// Gift box. r red, R light, y ribbon, Y light ribbon.
const GIFT = ['..y..y..', '...yy...', 'rrrYYrrr', 'rRRYYRRr', 'yyyYYyyy', 'rRRYYRRr', 'rRRYYRRr', 'rrrYYrrr'];
let giftCache: HTMLCanvasElement | null = null;
export function giftSprite(): HTMLCanvasElement {
  return (giftCache ??= paint(GIFT, { r: '#8c1c2c', R: '#e43b44', y: '#feae34', Y: '#ffe066' }));
}

// 3×5 pixel digits for the restore numbers.
const DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001'];
export function digitPixels(n: number): boolean[] {
  return [...(DIGITS[n] ?? DIGITS[0])].map((c) => c === '1');
}
