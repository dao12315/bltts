export const COLS = 60;
export const ROWS = 43;
export const TILE = 16;
export const MAP_W = COLS * TILE;
export const MAP_H = ROWS * TILE;
export const CELL_COUNT = COLS * ROWS;
export const DEFAULT_SEED = 17421;

export type Ground = 'grass' | 'sand' | 'water';
export type Resource = 'wood' | 'stone';
export interface Point { x: number; y: number }
export interface Deposit { cell: number; kind: Resource; amount: number }
export interface World { ground: Ground[]; deposits: Deposit[] }

export const cellAt = (x: number, y: number) => y * COLS + x;
export const colOf = (cell: number) => cell % COLS;
export const rowOf = (cell: number) => Math.floor(cell / COLS);
export const CAMP = cellAt(29, 22);
export const START_CELLS = [cellAt(27, 24), cellAt(29, 25), cellAt(31, 24)] as const;

export function centerOf(cell: number): Point {
  return { x: (colOf(cell) + 0.5) * TILE, y: (rowOf(cell) + 0.5) * TILE };
}

export function cellFromPoint(point: Point): number | null {
  if (point.x < 0 || point.y < 0 || point.x >= MAP_W || point.y >= MAP_H) return null;
  return cellAt(Math.floor(point.x / TILE), Math.floor(point.y / TILE));
}

export function neighbors(cell: number): number[] {
  const x = colOf(cell), y = rowOf(cell);
  const list: number[] = [];
  if (x > 0) list.push(cell - 1);
  if (x < COLS - 1) list.push(cell + 1);
  if (y > 0) list.push(cell - COLS);
  if (y < ROWS - 1) list.push(cell + COLS);
  return list;
}

export function noise(seed: number, x: number, y: number): number {
  let n = seed ^ Math.imul(x, 0x85ebca6b) ^ Math.imul(y, 0xc2b2ae35);
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  return ((n ^ (n >>> 15)) >>> 0) / 0x100000000;
}

export function generateWorld(seed: number): World {
  const ground: Ground[] = [];
  const deposits: Deposit[] = [];
  const bend = noise(seed, 0, 0) * 3;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const shore = 8 + Math.sin(y / 6) * 4 + Math.sin(y / 3) + bend;
      const inlet = 1 - Math.hypot((x - 11) / 11, (y - 35) / 7);
      const distance = Math.min(x - shore, -inlet * 10);
      const cell = cellAt(x, y);
      ground.push(distance < 0 ? 'water' : distance < 2 ? 'sand' : 'grass');
      if (distance < 2 || Math.hypot(x - 29, y - 23) < 10) continue;
      const canopy = Math.sin(x * 0.32 + bend) * Math.cos(y * 0.28) + Math.sin(y * 0.43);
      const chance = noise(seed, x, y);
      if (canopy > 0.45 && chance > 0.33) deposits.push({ cell, kind: 'wood', amount: 10 });
      else if (canopy < -0.7 && chance > 0.92) deposits.push({ cell, kind: 'stone', amount: 8 });
    }
  }
  // A clearing guarantees a reachable camp and starting deposits for every seed.
  for (const [x, y] of [[23, 20], [24, 19], [22, 20], [23, 19], [22, 21], [24, 18], [25, 19]]) {
    deposits.push({ cell: cellAt(x, y), kind: 'wood', amount: 12 });
  }
  for (const [x, y] of [[35, 21], [36, 21], [35, 20], [36, 22]]) {
    deposits.push({ cell: cellAt(x, y), kind: 'stone', amount: 8 });
  }
  return { ground, deposits };
}
