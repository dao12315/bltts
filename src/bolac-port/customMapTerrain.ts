import type { GenParams } from './genParams.ts';
import type { GeneratedMap } from './generatedMap.ts';
import { generateMap } from './mapGenerator.ts';

export interface CustomMapSettings {
  biome: number;
  factions: number;
  resIdx: number;
  diff: number;
  seed: number;
}

export function customMapParams(
  settings: CustomMapSettings, width: number, height: number,
  player: readonly [x: number, y: number], enemies: readonly (readonly [x: number, y: number])[],
): GenParams {
  const seed = settings.seed === 0 ? 918273 : settings.seed;
  return {
    ...settings, width, height, seed,
    layout: ((seed >>> 4) & 0x7ffffff) % 6,
    baseX: [player[0], ...enemies.map(enemy => enemy[0])],
    baseY: [player[1], ...enemies.map(enemy => enemy[1])],
  };
}

type CollisionRows = readonly ArrayLike<number>[];

/** Compare the ground obstacles that a saved match can still identify. */
export function matchesSavedMap(map: GeneratedMap, saved: CollisionRows | null): boolean {
  if (!saved) return true;
  if (saved.length !== map.h || saved.some(row => row.length !== map.w)) return false;
  let same = 0;
  let total = 0;
  for (let y = 1; y < map.h - 1; y++) {
    for (let x = 1; x < map.w - 1; x++) {
      const previous = (saved[y][x] << 24) >> 24;
      const current = map.overlay[y][x];
      if (previous !== 0 && previous !== -124 && previous !== -125) continue;
      const tile = map.tileAt(x, y);
      if (previous === 0 && (current === 0 || (tile >= 175 && tile <= 179))) continue;
      total++;
      if (previous === current) same++;
    }
  }
  return total < 20 || same * 100 >= total * 90;
}

export type PreparedTerrain =
  | { kind: 'legacy-terrain-required' }
  | { kind: 'generated'; map: GeneratedMap; collision: Int8Array[] };

/** Prepare the arrays consumed by the mod bridge, without mutating a JVM canvas or save. */
export function prepareCustomTerrain(params: GenParams, savedCollision: CollisionRows | null = null): PreparedTerrain {
  const map = generateMap(params);
  if (!matchesSavedMap(map, savedCollision)) return { kind: 'legacy-terrain-required' };
  const collision = map.overlay.map(row => row.slice());
  for (const [, x, y] of map.deposits) collision[y][x] = 0;
  return { kind: 'generated', map, collision };
}
