import {
  CAMP, CELL_COUNT, DEFAULT_SEED, START_CELLS, centerOf, generateWorld, neighbors,
  type Deposit, type Point, type Resource, type World,
} from './world.ts';

export const COST = { wood: 6, stone: 4 };
export const BUILD_MS = 1200;
export const CAPACITY = 4;
const WALK_MS = 175;
const GATHER_MS = 420;

export type Order = { kind: 'move' | 'gather' | 'build'; target: number };
export interface Worker {
  id: number;
  cell: number;
  cargo: { kind: Resource; amount: number } | null;
  order: Order | null;
  route: number[];
  elapsed: number;
  work: number;
}
export interface Station { cell: number; progress: number }
export interface Game {
  seed: number;
  world: World;
  stock: Record<Resource, number>;
  workers: Worker[];
  stations: Station[];
  deposits: Map<number, Deposit>;
}

export function createGame(seed = DEFAULT_SEED): Game {
  const world = generateWorld(seed);
  return {
    seed, world,
    stock: { wood: 2, stone: 0 },
    workers: START_CELLS.map((cell, id) => ({ id, cell, cargo: null, order: null, route: [], elapsed: 0, work: 0 })),
    stations: [],
    deposits: new Map(world.deposits.map(item => [item.cell, item])),
  };
}

export function isWalkable(game: Game, cell: number): boolean {
  return Number.isInteger(cell) && cell >= 0 && cell < CELL_COUNT &&
    game.world.ground[cell] !== 'water' && cell !== CAMP &&
    !game.deposits.get(cell)?.amount && !game.stations.some(site => site.cell === cell);
}

function findRoute(game: Game, from: number, targets: number[]): number[] | null {
  if (!targets.length) return null;
  const goals = new Set(targets);
  if (goals.has(from)) return [];
  const previous = new Int32Array(CELL_COUNT).fill(-1);
  const queue = [from];
  previous[from] = from;
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    for (const next of neighbors(cell)) {
      if (previous[next] !== -1 || !isWalkable(game, next)) continue;
      previous[next] = cell;
      if (goals.has(next)) {
        const route: number[] = [];
        for (let step = next; step !== from; step = previous[step]) route.push(step);
        return route.reverse();
      }
      queue.push(next);
    }
  }
  return null;
}

function needsDropOff(worker: Worker, deposit: Deposit | undefined): boolean {
  return !!worker.cargo && (worker.cargo.amount >= CAPACITY || !deposit?.amount || worker.cargo.kind !== deposit.kind);
}

function destinations(game: Game, worker: Worker, order: Order): number[] {
  if (order.kind === 'move') return isWalkable(game, order.target) ? [order.target] : [];
  if (order.kind === 'build') {
    return game.stations.some(site => site.cell === order.target && site.progress < BUILD_MS) ? neighbors(order.target) : [];
  }
  const deposit = game.deposits.get(order.target);
  if (needsDropOff(worker, deposit)) return neighbors(CAMP);
  return deposit?.amount ? neighbors(order.target) : [];
}

function routeFor(game: Game, worker: Worker, order: Order): number[] | null {
  return findRoute(game, worker.cell, destinations(game, worker, order));
}

function setOrder(worker: Worker, order: Order | null, route: number[] = []): void {
  worker.order = order;
  worker.route = route;
  worker.elapsed = 0;
  worker.work = 0;
}

export function issueOrder(game: Game, ids: ReadonlySet<number>, target: number): number {
  const site = game.stations.find(item => item.cell === target && item.progress < BUILD_MS);
  const kind = site ? 'build' : game.deposits.get(target)?.amount ? 'gather' : 'move';
  const order = { kind, target } satisfies Order;
  let assigned = 0;
  for (const worker of game.workers) {
    if (!ids.has(worker.id)) continue;
    const route = routeFor(game, worker, order);
    if (route === null) continue;
    setOrder(worker, order, route);
    assigned++;
  }
  return assigned;
}

export function canPlace(game: Game, cell: number): boolean {
  return isWalkable(game, cell) && !game.workers.some(unit => unit.cell === cell || unit.route[0] === cell);
}

export function placeStation(game: Game, ids: ReadonlySet<number>, cell: number): boolean {
  if (!canPlace(game, cell) || game.stock.wood < COST.wood || game.stock.stone < COST.stone) return false;
  // Check the route with the new footprint in place before charging resources.
  game.stations.push({ cell, progress: 0 });
  if (!issueOrder(game, ids, cell)) {
    game.stations.pop();
    return false;
  }
  game.stock.wood -= COST.wood;
  game.stock.stone -= COST.stone;
  return true;
}

export function restoreOrders(game: Game): void {
  for (const unit of game.workers) {
    const route = unit.order && routeFor(game, unit, unit.order);
    setOrder(unit, route === null ? null : unit.order, route ?? []);
  }
}

export function positionOf(worker: Worker, offsetMs = 0): Point {
  const from = centerOf(worker.cell);
  if (!worker.route.length) return from;
  const to = centerOf(worker.route[0]);
  const t = Math.min(1, (worker.elapsed + offsetMs) / WALK_MS);
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

/** Advances only game rules. Rendering and storage are independent of these ticks. */
export function advance(game: Game, ms: number): boolean {
  let mapChanged = false;
  for (const worker of game.workers) {
    const order = worker.order;
    if (!order) continue;
    if (worker.route.length) {
      if (!isWalkable(game, worker.route[0])) {
        const route = routeFor(game, worker, order);
        setOrder(worker, route === null ? null : order, route ?? []);
        continue;
      }
      worker.elapsed += ms;
      if (worker.elapsed >= WALK_MS) {
        worker.cell = worker.route.shift()!;
        worker.elapsed -= WALK_MS;
      }
      continue;
    }
    if (order.kind === 'move') {
      setOrder(worker, null);
    } else if (order.kind === 'build') {
      const site = game.stations.find(item => item.cell === order.target);
      if (!site || site.progress >= BUILD_MS) {
        setOrder(worker, null);
        continue;
      }
      site.progress = Math.min(BUILD_MS, site.progress + ms);
      if (site.progress === BUILD_MS) {
        mapChanged = true;
        setOrder(worker, null);
      }
    } else {
      const deposit = game.deposits.get(order.target);
      const drop = needsDropOff(worker, deposit);
      const destinations = drop ? neighbors(CAMP) : deposit?.amount ? neighbors(order.target) : [];
      if (!destinations.includes(worker.cell)) {
        const route = routeFor(game, worker, order);
        setOrder(worker, route === null ? null : order, route ?? []);
        continue;
      }
      if (drop && worker.cargo) {
        game.stock[worker.cargo.kind] += worker.cargo.amount;
        worker.cargo = null;
      } else if (deposit?.amount) {
        worker.work += ms;
        if (worker.work < GATHER_MS) continue;
        worker.work -= GATHER_MS;
        deposit.amount--;
        worker.cargo = { kind: deposit.kind, amount: (worker.cargo?.amount ?? 0) + 1 };
        if (!deposit.amount) mapChanged = true;
      }
      if (drop || needsDropOff(worker, deposit)) {
        const route = routeFor(game, worker, order);
        setOrder(worker, route === null ? null : order, route ?? []);
      }
    }
  }
  return mapChanged;
}
