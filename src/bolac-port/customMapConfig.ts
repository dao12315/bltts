import type { CustomMapSettings } from './customMapTerrain.ts';

export interface CustomMapConfig extends CustomMapSettings {
  sizeIdx: number;
}

export function packCustomMap(config: CustomMapConfig): number {
  return (config.biome & 7) | ((config.sizeIdx & 3) << 3) | ((config.factions & 3) << 5) |
    ((config.resIdx & 3) << 7) | ((config.diff & 1) << 9);
}

export function unpackCustomMap(bits: number, seed: number): CustomMapConfig {
  return {
    biome: Math.min(4, bits & 7),
    sizeIdx: Math.min(2, (bits >> 3) & 3),
    factions: Math.min(2, (bits >> 5) & 3),
    resIdx: Math.min(2, (bits >> 7) & 3),
    diff: (bits >> 9) & 1,
    seed: seed === 0 ? 1337 : seed,
  };
}

export function customMapSize(sizeIdx: number): number {
  return sizeIdx === 0 ? 48 : sizeIdx === 2 ? 96 : 64;
}

export function displayMapCode(seed: number): number {
  return 1000 + (seed & 0x7fffffff) % 9000;
}
