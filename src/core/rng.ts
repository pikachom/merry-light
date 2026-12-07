/** mulberry32 step: returns [value in 0..1, next seed]. Pure so state can carry the seed. */
export function rand(seed: number): [number, number] {
  const next = (seed + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

/** Stateful generator for one-off sequences (e.g. building the light network from a seed). */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    const [v, n] = rand(s);
    s = n;
    return v;
  };
}
