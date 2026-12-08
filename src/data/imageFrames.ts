// World units across each layer's background image (a square centered on the first bulb).
// An image is framed so the things it draws match the scale of the image inside it: the town and Seoul art
// draw houses and buildings larger than a strict 6x step would, so they are framed tighter than their layers.
// Town: houses about 31 units apart, like the alley. Seoul: between the town and the Korea map (2000 would match
// building sizes, but leaves the map magnified into blocks around it for most of the Seoul layer).
// The globe is framed so the Earth fills its picture.
// Kept free of imports so scripts/map-refs.ts can read it with plain Node.
export const IMAGE_FRAMES: Record<string, number> = {
  bulb: 1,
  tree: 6,
  home: 36,
  alley: 216,
  town: 535,
  seoul: 5000,
  korea: 46656,
  asia: 279936,
  earth: 700000,
};
