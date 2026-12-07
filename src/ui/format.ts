import { t } from '../i18n';

const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** Short number: 0.5, 12, 1.23K, 45.6M, ... then scientific past the suffix list. */
export function fmt(n: number): string {
  if (!Number.isFinite(n)) return '∞';
  if (n < 0) return '-' + fmt(-n);
  if (n < 1000) return n < 10 && !Number.isInteger(n) ? n.toFixed(1).replace(/\.0$/, '') : String(Math.floor(n));
  let tier = Math.floor(Math.log10(n) / 3);
  if (tier >= SUFFIXES.length) return n.toExponential(2).replace('+', '');
  let v = n / Math.pow(1000, tier);
  if (v >= 999.5) {
    tier += 1;
    v /= 1000;
    if (tier >= SUFFIXES.length) return n.toExponential(2).replace('+', '');
  }
  const digits = v < 10 ? 2 : v < 100 ? 1 : 0;
  return v.toFixed(digits) + SUFFIXES[tier];
}

export function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const parts: string[] = [];
  if (h) parts.push(t('time.h', { n: h }));
  if (m) parts.push(t('time.m', { n: m }));
  if (!h && (s || !parts.length)) parts.push(t('time.s', { n: s }));
  return parts.join(' ');
}
