export const BIOME_PLAIN = 0;
export const BIOME_DESERT = 1;
export const BIOME_LAKE = 2;
export const BIOME_JUNGLE = 3;
export const BIOME_HIGHLAND = 4;

export const LAYOUT_CONTINENT = 0;
export const LAYOUT_ARCHIPELAGO = 1;
export const LAYOUT_CENTRAL_LAKE = 2;
export const LAYOUT_SPLIT_RIVER = 3;
export const LAYOUT_VALLEY = 4;
export const LAYOUT_PENINSULA = 5;

export const SHAPE_48X48 = 0;
export const SHAPE_64X64 = 1;
export const SHAPE_96X96 = 2;
export const SHAPE_96X64 = 3;
export const SHAPE_96X48 = 4;
export const SHAPE_64X96 = 5;
export const SHAPE_48X96 = 6;

export interface GenParams {
  width: number;
  height: number;
  biome: number;
  layout: number;
  factions: number;
  resIdx: number;
  diff: number;
  seed: number;
  /** Optional fixed base positions, with the player first. */
  baseX?: readonly number[] | null;
  baseY?: readonly number[] | null;
}

export function shapeDimensions(shape: number): readonly [width: number, height: number] {
  switch (shape) {
    case SHAPE_48X48: return [48, 48];
    case SHAPE_96X96: return [96, 96];
    case SHAPE_96X64: return [96, 64];
    case SHAPE_96X48: return [96, 48];
    case SHAPE_64X96: return [64, 96];
    case SHAPE_48X96: return [48, 96];
    default: return [64, 64];
  }
}

export function fromShape(
  shape = SHAPE_64X64, biome = BIOME_PLAIN, layout = LAYOUT_CONTINENT,
  factions = 0, resIdx = 1, diff = 0, seed = 1337,
): GenParams {
  const [width, height] = shapeDimensions(shape);
  return { width, height, biome, layout, factions, resIdx, diff, seed: seed === 0 ? 1337 : seed };
}
