/** Ground-tile rules ported from WangTiles.class in bolac109.jar. */
export const GRASS = 0;
export const SAND = 1;
export const WATER = 2;

export const NORTH_WEST = 8;
export const NORTH_EAST = 4;
export const SOUTH_EAST = 2;
export const SOUTH_WEST = 1;

const sandVariants: (readonly number[] | null)[] = Array.from({ length: 16 }, () => null);
const waterVariants = [...sandVariants];
// Each corner uses two bits. An unknown tile uses -1.
const tileCorners = new Int16Array(256).fill(-1);

function pack(mask: number, material: number): number {
  const northWest = mask & NORTH_WEST ? material : GRASS;
  const northEast = mask & NORTH_EAST ? material : GRASS;
  const southEast = mask & SOUTH_EAST ? material : GRASS;
  const southWest = mask & SOUTH_WEST ? material : GRASS;
  return northWest | (northEast << 2) | (southEast << 4) | (southWest << 6);
}

sandVariants[0] = waterVariants[0] = [0];
sandVariants[15] = [3];
waterVariants[15] = [6];

const sandTransitionTiles = [
  [SOUTH_EAST, 9], [SOUTH_WEST, 10], [NORTH_EAST, 11], [NORTH_WEST, 12],
  [NORTH_WEST | NORTH_EAST | SOUTH_WEST, 13],
  [NORTH_WEST | NORTH_EAST | SOUTH_EAST, 14],
  [NORTH_WEST | SOUTH_EAST | SOUTH_WEST, 15],
  [NORTH_EAST | SOUTH_EAST | SOUTH_WEST, 16],
  [NORTH_WEST | SOUTH_WEST, 17], [NORTH_EAST | SOUTH_EAST, 18],
  [SOUTH_EAST | SOUTH_WEST, 19], [NORTH_WEST | NORTH_EAST, 20],
] as const;

for (const [mask, sandTile] of sandTransitionTiles) {
  const waterTile = sandTile + 16;
  // The straight edges have a second variant in each terrain set.
  sandVariants[mask] = sandTile >= 17 ? [sandTile, sandTile + 4] : [sandTile];
  waterVariants[mask] = sandTile >= 17 ? [waterTile, waterTile + 4] : [waterTile];
}

for (let mask = 0; mask < 16; mask++) {
  for (const tile of sandVariants[mask] ?? []) tileCorners[tile] = pack(mask, SAND);
  for (const tile of waterVariants[mask] ?? []) tileCorners[tile] = pack(mask, WATER);
}

const grassGround = pack(15, GRASS);
const sandGround = pack(15, SAND);
const waterGround = pack(15, WATER);
// End indices are exclusive. The specific sand-palm range overrides the tree range.
tileCorners.fill(grassGround, 0, 3);
tileCorners.fill(sandGround, 3, 6);
tileCorners.fill(waterGround, 6, 9);
tileCorners.fill(grassGround, 63, 115);
tileCorners.fill(sandGround, 115, 135);
tileCorners.fill(grassGround, 135, 156);
tileCorners.fill(grassGround, 173, 232);
tileCorners.fill(sandGround, 225, 230);
tileCorners.fill(waterGround, 168, 173);
tileCorners[160] = tileCorners[161] = pack(SOUTH_EAST | SOUTH_WEST, WATER);
tileCorners[162] = pack(NORTH_WEST | NORTH_EAST, WATER);

for (const variants of [...sandVariants, ...waterVariants]) {
  if (variants) Object.freeze(variants);
}

function variantsFor(variants: readonly (readonly number[] | null)[], mask: number): readonly number[] | null {
  if (!Number.isInteger(mask) || mask < 0 || mask >= variants.length) {
    throw new RangeError('A corner mask must be an integer between 0 and 15.');
  }
  return variants[mask];
}

export const sandTiles = (mask: number) => variantsFor(sandVariants, mask);
export const waterTiles = (mask: number) => variantsFor(waterVariants, mask);

/** The mask accepts signed bytes from the Java tile grid as well as unsigned tile IDs. */
export const corners = (tile: number) => tileCorners[tile & 0xff];
export const northWest = (packed: number) => packed & 3;
export const northEast = (packed: number) => (packed >> 2) & 3;
export const southEast = (packed: number) => (packed >> 4) & 3;
export const southWest = (packed: number) => (packed >> 6) & 3;

export function solid(tile: number, material: number): boolean {
  const packed = corners(tile);
  return packed >= 0 && northWest(packed) === material && northEast(packed) === material &&
    southEast(packed) === material && southWest(packed) === material;
}

export function countSeams(
  terrain: readonly ArrayLike<number>[], width: number, height: number,
): readonly [mismatchedEdges: number, unknownTiles: number] {
  if (!Number.isInteger(width) || width < 0 || !Number.isInteger(height) || height < 0 ||
      terrain.length < height || terrain.slice(0, height).some(row => row.length < width)) {
    throw new RangeError('The terrain must contain the requested number of rows and columns.');
  }

  let mismatched = 0;
  let unknown = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const current = corners(terrain[y][x]);
      if (current < 0) {
        unknown++;
        continue;
      }
      if (x + 1 < width) {
        const right = corners(terrain[y][x + 1]);
        if (right >= 0 && (northEast(current) !== northWest(right) || southEast(current) !== southWest(right))) {
          mismatched++;
        }
      }
      if (y + 1 < height) {
        const below = corners(terrain[y + 1][x]);
        if (below >= 0 && (southWest(current) !== northWest(below) || southEast(current) !== northEast(below))) {
          mismatched++;
        }
      }
    }
  }
  return [mismatched, unknown];
}
