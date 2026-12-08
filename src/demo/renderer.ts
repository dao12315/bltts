import { BUILD_MS, positionOf, type Game } from './simulation.ts';
import { CAMP, COLS, MAP_H, MAP_W, TILE, centerOf, colOf, noise, rowOf, type Point } from './world.ts';

export interface Box { start: Point; end: Point }

const palettes = {
  water: ['#31575a', '#345c5f', '#375f63', '#3b6667'],
  sand: ['#ad9569', '#b29b70', '#b8a276', '#ae986e'],
  grass: ['#52694b', '#546b4c', '#566d4e', '#586e4f'],
};

function fill(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function tree(ctx: CanvasRenderingContext2D, x: number, y: number, variant: number) {
  fill(ctx, '#344637', x + 1, y + 11, 12, 3);
  fill(ctx, '#6b4a33', x + 7, y + 8, 3, 5);
  fill(ctx, '#293d32', x + 3, y + 4, 11, 6);
  fill(ctx, '#355943', x + 4, y + 2, 8, 8);
  fill(ctx, '#46724e', x + 5, y + 1, 6, 6);
  fill(ctx, variant > 0.5 ? '#79a36c' : '#638b5b', x + 5, y + 2, 3, 2);
  fill(ctx, '#6d945f', x + 8, y + 5, 4, 1);
}

function stone(ctx: CanvasRenderingContext2D, x: number, y: number) {
  fill(ctx, '#414b40', x + 2, y + 11, 12, 2);
  fill(ctx, '#7c8274', x + 3, y + 6, 10, 5);
  fill(ctx, '#a8b09a', x + 5, y + 4, 6, 4);
  fill(ctx, '#d0ceb0', x + 5, y + 5, 3, 1);
  fill(ctx, '#9b9d83', x + 10, y + 9, 4, 2);
}

function shelter(ctx: CanvasRenderingContext2D, center: Point, camp: boolean, complete: boolean) {
  const x = Math.round(center.x) - 8, y = Math.round(center.y) - 8;
  fill(ctx, '#344337', x - 1, y + 12, 18, 4);
  fill(ctx, '#78543c', x + 2, y + 7, 12, 7);
  fill(ctx, '#ad8156', x + 4, y + 7, 8, 6);
  fill(ctx, '#45352e', x + 7, y + 9, 3, 5);
  if (!complete) {
    fill(ctx, '#dbc187', x + 3, y + 4, 2, 9);
    fill(ctx, '#dbc187', x + 11, y + 4, 2, 9);
    fill(ctx, '#b3925e', x + 4, y + 5, 8, 2);
    return;
  }
  fill(ctx, camp ? '#6d4939' : '#526a54', x, y + 6, 16, 3);
  fill(ctx, camp ? '#bf7c54' : '#92a57a', x + 2, y + 3, 12, 4);
  fill(ctx, camp ? '#e5aa72' : '#c3ba80', x + 5, y + 1, 6, 3);
  fill(ctx, '#e5ba76', x + 11, y + 10, 2, 2);
  if (camp) fill(ctx, '#f0ce78', x + 16, y + 13, 2, 2);
}

function drawTerrain(ctx: CanvasRenderingContext2D, game: Game) {
  for (let cell = 0; cell < game.world.ground.length; cell++) {
    const col = colOf(cell), row = rowOf(cell);
    const x = col * TILE, y = row * TILE;
    const ground = game.world.ground[cell];
    const detail = noise(game.seed, col, row);
    const shade = palettes[ground];
    const patch = ground === 'grass' ? noise(game.seed, Math.floor(col / 2), Math.floor(row / 2)) : detail;
    fill(ctx, shade[Math.floor(patch * shade.length)], x, y, TILE, TILE);
    if (ground === 'water') {
      fill(ctx, '#4c7775', x + 2 + Math.floor(detail * 5), y + 4 + (row % 3) * 3, 4, 1);
      if (game.world.ground[cell + 1] === 'sand' && col < COLS - 1) {
        fill(ctx, '#79938a', x + 14, y + 3, 2, 8);
      }
    } else {
      fill(ctx, ground === 'grass' ? '#71805a' : '#cfb98c', x + 2 + Math.floor(detail * 9), y + 10, 2, 1);
      if (ground === 'grass' && detail > 0.92) fill(ctx, '#a9a66e', x + 7, y + 5, 1, 1);
    }
  }
  for (const item of game.world.deposits) {
    if (!item.amount) continue;
    const x = colOf(item.cell) * TILE, y = rowOf(item.cell) * TILE;
    if (item.kind === 'wood') tree(ctx, x, y, noise(game.seed, y, x));
    else stone(ctx, x, y);
  }
  shelter(ctx, centerOf(CAMP), true, true);
  for (const site of game.stations) shelter(ctx, centerOf(site.cell), false, site.progress >= BUILD_MS);
}

export function createRenderer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false })!;
  // Rebuild terrain art only when a deposit or structure changes. Panning blits this cached image.
  const terrain = document.createElement('canvas');
  terrain.width = MAP_W;
  terrain.height = MAP_H;
  const terrainCtx = terrain.getContext('2d', { alpha: false })!;
  let dirty = true;

  return {
    invalidateTerrain() { dirty = true; },
    draw(game: Game, camera: Point, selected: ReadonlySet<number>, box: Box | null,
         preview: { cell: number; valid: boolean } | null, offsetMs: number) {
      if (dirty) {
        drawTerrain(terrainCtx, game);
        dirty = false;
      }
      ctx.imageSmoothingEnabled = false;
      fill(ctx, '#273631', 0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(-camera.x, -camera.y);
      ctx.drawImage(terrain, 0, 0);
      const workers = game.workers.map(worker => ({ worker, position: positionOf(worker, offsetMs) }));
      workers.sort((a, b) => a.position.y - b.position.y);
      for (const { worker, position } of workers) {
        const x = Math.round(position.x) + (worker.id - 1) * 3, y = Math.round(position.y);
        if (selected.has(worker.id)) {
          ctx.strokeStyle = '#f2d483';
          ctx.lineWidth = 1;
          ctx.strokeRect(x - 5.5, y - 8.5, 11, 13);
        }
        fill(ctx, '#303e31', x - 4, y + 3, 8, 2);
        fill(ctx, '#25322b', x - 4, y - 4, 8, 7);
        fill(ctx, ['#e99563', '#8dc4b3', '#e7ba65'][worker.id], x - 3, y - 3, 6, 5);
        fill(ctx, '#ffe0a0', x - 2, y - 6, 4, 4);
        fill(ctx, '#e5e0ad', x - 3, y - 7, 6, 1);
        fill(ctx, '#26332a', x - 2, y + 2, 1, 2);
        fill(ctx, '#26332a', x + 1, y + 2, 1, 2);
        if (worker.cargo) fill(ctx, worker.cargo.kind === 'wood' ? '#ce9a6c' : '#c7cfbb', x + 3, y, 3, 3);
      }
      for (const site of game.stations) {
        if (site.progress >= BUILD_MS) continue;
        const { x, y } = centerOf(site.cell);
        fill(ctx, '#35382c', x - 7, y - 11, 14, 2);
        fill(ctx, '#f1cc82', x - 7, y - 11, Math.floor(14 * site.progress / BUILD_MS), 2);
      }
      if (preview) {
        const x = colOf(preview.cell) * TILE, y = rowOf(preview.cell) * TILE;
        fill(ctx, preview.valid ? '#e4bd716b' : '#d7725b91', x, y, TILE, TILE);
        ctx.strokeStyle = preview.valid ? '#f9d588' : '#ff9672';
        ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
      }
      ctx.restore();
      if (box) {
        const { start, end } = box;
        const x = Math.min(start.x, end.x), y = Math.min(start.y, end.y);
        const w = Math.abs(end.x - start.x), h = Math.abs(end.y - start.y);
        fill(ctx, '#f2d48350', x, y, w, h);
        ctx.strokeStyle = '#f2d483';
        ctx.strokeRect(x + 0.5, y + 0.5, w, h);
      }
    },
  };
}
