// World units across each layer's background image (a square centered on the first bulb).
// Most images cover exactly their layer; the globe is framed tighter so the Earth fills its picture.
// Kept free of imports so scripts/map-refs.ts can read it with plain Node.
export const IMAGE_FRAMES: Record<string, number> = {
  bulb: 1,
  tree: 6,
  home: 36,
  alley: 216,
  town: 1296,
  seoul: 7776,
  korea: 46656,
  asia: 279936,
  earth: 700000,
};
