import { BIOME_DESERT, BIOME_HIGHLAND, BIOME_JUNGLE, BIOME_LAKE } from './genParams.ts';

export const KIND_BOAR = 0;
export const KIND_TIGER = 1;
export const KIND_DEER = 2;

export const HAB_GRASS = 0;
export const HAB_FOREST_EDGE = 1;
export const HAB_CLEARING = 2;
export const HAB_SHORE = 3;
export const HAB_ROCK = 4;
export const HAB_OASIS = 5;
export const HAB_SAND = 6;
export const HAB_BLOCKED = 7;

export const BASE_SAFE_RADIUS = 8;
export const TIGER_SAFE_RADIUS = 18;
export const HERBIVORE_WATER_DIST = 6;
export const JUNGLE_WATER_DIST = 8;
export const MIN_WALKABLE_COMPONENT = 40;

const habitats = {
  plain: [
    [HAB_FOREST_EDGE, HAB_CLEARING, HAB_GRASS],
    [HAB_FOREST_EDGE, HAB_CLEARING],
    [HAB_GRASS, HAB_SHORE],
  ],
  desert: [
    [HAB_OASIS, HAB_FOREST_EDGE],
    [HAB_OASIS, HAB_FOREST_EDGE],
    [HAB_OASIS, HAB_SHORE],
  ],
  jungle: [
    [HAB_CLEARING, HAB_FOREST_EDGE, HAB_SHORE, HAB_GRASS],
    [HAB_CLEARING, HAB_FOREST_EDGE],
    [HAB_CLEARING, HAB_GRASS, HAB_SHORE],
  ],
  lake: [
    [HAB_FOREST_EDGE, HAB_SHORE, HAB_GRASS],
    [HAB_FOREST_EDGE, HAB_CLEARING],
    [HAB_SHORE, HAB_GRASS],
  ],
  highland: [
    [HAB_FOREST_EDGE, HAB_GRASS, HAB_CLEARING],
    [HAB_FOREST_EDGE, HAB_CLEARING],
    [HAB_GRASS, HAB_SHORE],
  ],
};

const biomeHabitats = new Map([
  [BIOME_DESERT, habitats.desert],
  [BIOME_JUNGLE, habitats.jungle],
  [BIOME_LAKE, habitats.lake],
  [BIOME_HIGHLAND, habitats.highland],
]);

export function isAllowed(biome: number, kind: number, habitat: number): boolean {
  return (biomeHabitats.get(biome) ?? habitats.plain)[kind]?.includes(habitat) ?? false;
}

export function isPredator(kind: number): boolean {
  return kind === KIND_TIGER;
}

export function isHerbivore(kind: number): boolean {
  return kind === KIND_DEER || kind === KIND_BOAR;
}

export function meatValue(kind: number): number {
  if (kind === KIND_BOAR) return 25;
  return kind === KIND_TIGER || kind === KIND_DEER ? 15 : 0;
}

export function maxWaterDistForBiome(biome: number): number {
  return biome === BIOME_JUNGLE ? JUNGLE_WATER_DIST : HERBIVORE_WATER_DIST;
}

export function targetAnimalCount(w: number, h: number, resIdx: number): number {
  const area = w * h;
  const base = area <= 2500 ? 8 : area <= 4700 ? 12 : 16;
  const adjustment = resIdx === 0 ? -2 : resIdx === 2 ? 2 : 0;
  return Math.max(4, Math.min(18, base + adjustment));
}

export function minGrazingMeadows(biome: number): number {
  return biome === BIOME_DESERT || biome === BIOME_JUNGLE ? 1 : 2;
}
