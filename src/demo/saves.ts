import { BUILD_MS, CAPACITY, createGame, isWalkable, restoreOrders, type Game, type Order, type Station } from './simulation.ts';
import { CELL_COUNT, type Resource } from './world.ts';

const STORAGE_KEY = 'ben-rung.demo.save';
export const MAX_SAVE_BYTES = 256 * 1024;
const FORMAT = 'ben-rung-save';

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function resource(value: unknown): value is Resource {
  return value === 'wood' || value === 'stone';
}

function readOrder(value: unknown): Order | null {
  if (value === null) return null;
  if (!object(value) || !whole(value.target, 0, CELL_COUNT - 1) ||
      (value.kind !== 'move' && value.kind !== 'gather' && value.kind !== 'build')) {
    throw new Error('Tệp chứa lệnh quân không hợp lệ.');
  }
  return { kind: value.kind, target: value.target };
}

export function serializeGame(game: Game): string {
  return JSON.stringify({
    format: FORMAT,
    version: 1,
    seed: game.seed,
    stock: game.stock,
    remaining: game.world.deposits.map(item => item.amount),
    stations: game.stations,
    workers: game.workers.map(({ cell, cargo, order }) => ({ cell, cargo, order })),
  });
}

export class JavaSaveError extends Error {}

export function parseGame(text: string): Game {
  const data: unknown = JSON.parse(text);
  if (object(data) && data.format === 'bolac-rms-v1') {
    throw new JavaSaveError('Đây là bản lưu Java. Mở Bản Java rồi dùng chức năng Nhập bản lưu trong Cài đặt.');
  }
  if (!object(data) || data.format !== FORMAT || data.version !== 1 || !whole(data.seed, 0, 0xffffffff) ||
      !object(data.stock) || !whole(data.stock.wood, 0, 100000) || !whole(data.stock.stone, 0, 100000) ||
      !Array.isArray(data.remaining) || !Array.isArray(data.stations) || data.stations.length > CELL_COUNT ||
      !Array.isArray(data.workers)) {
    throw new Error('Tệp lưu Bến Rừng không hợp lệ hoặc khác phiên bản.');
  }
  const game = createGame(data.seed);
  const { remaining, stations, workers } = data;
  if (remaining.length !== game.world.deposits.length || workers.length !== game.workers.length) {
    throw new Error('Dữ liệu bản đồ hoặc quân trong tệp không hợp lệ.');
  }
  game.stock = { wood: data.stock.wood, stone: data.stock.stone };
  game.world.deposits.forEach((item, index) => {
    const amount: unknown = remaining[index];
    if (!whole(amount, 0, item.amount)) throw new Error('Số tài nguyên còn lại không hợp lệ.');
    item.amount = amount;
  });
  for (const item of stations as unknown[]) {
    if (!object(item) || !whole(item.cell, 0, CELL_COUNT - 1) || !isWalkable(game, item.cell) ||
        !whole(item.progress, 0, BUILD_MS)) throw new Error('Vị trí hoặc tiến độ xây không hợp lệ.');
    game.stations.push({ cell: item.cell, progress: item.progress } satisfies Station);
  }
  workers.forEach((item: unknown, index) => {
    if (!object(item) || !whole(item.cell, 0, CELL_COUNT - 1) || !isWalkable(game, item.cell)) {
      throw new Error('Vị trí quân trong tệp không hợp lệ.');
    }
    const unit = game.workers[index];
    unit.cell = item.cell;
    if (item.cargo !== null) {
      if (!object(item.cargo) || !resource(item.cargo.kind) || !whole(item.cargo.amount, 1, CAPACITY)) {
        throw new Error('Hàng quân đang mang không hợp lệ.');
      }
      unit.cargo = { kind: item.cargo.kind, amount: item.cargo.amount };
    }
    unit.order = readOrder(item.order);
  });
  restoreOrders(game);
  return game;
}

export function saveLocal(game: Game): void {
  localStorage.setItem(STORAGE_KEY, serializeGame(game));
}

export function loadLocal(): Game | null {
  const text = localStorage.getItem(STORAGE_KEY);
  return text ? parseGame(text) : null;
}
