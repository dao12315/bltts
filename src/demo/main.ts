import './styles.css';
import { createRenderer, type Box } from './renderer.ts';
import { JavaSaveError, MAX_SAVE_BYTES, loadLocal, parseGame, saveLocal, serializeGame } from './saves.ts';
import { BUILD_MS, COST, advance, canPlace, createGame, issueOrder, placeStation, positionOf, type Game } from './simulation.ts';
import { CAMP, MAP_H, MAP_W, cellFromPoint, centerOf, type Point } from './world.ts';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = el<HTMLCanvasElement>('map');
const viewport = el('viewport');
const build = el<HTMLButtonElement>('build');
const confirm = el<HTMLButtonElement>('confirm');
const boxSelect = el<HTMLButtonElement>('box-select');
const deselect = el<HTMLButtonElement>('deselect');
const picker = el<HTMLInputElement>('import');
const wood = el('wood'), stone = el('stone'), objective = el('objective'), selection = el('selection');
const placement = el('placement'), status = el('status'), saveStatus = el('save-status');
const renderer = createRenderer(canvas);

const TICK = 50;
let game = createGame();
let camera: Point = { x: 0, y: 0 };
let selected = new Set<number>();
let mode: 'pan' | 'box' | 'build' = 'pan';
let preview: number | null = null;
let box: Box | null = null;
let touch: { id: number; start: Point; camera: Point; moved: boolean } | null = null;
let request = 0;
let lastTime: number | null = null;
let lag = 0;

function text(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value;
}

function canAfford() {
  return game.stock.wood >= COST.wood && game.stock.stone >= COST.stone;
}

function updateHud() {
  text(wood, String(game.stock.wood));
  text(stone, String(game.stock.stone));
  text(selection, selected.size ? `Đã chọn ${selected.size} quân` : 'Chưa chọn quân');
  const ready = game.stations.filter(site => site.progress >= BUILD_MS).length;
  text(objective, ready ? 'Đã dựng trạm tiếp tế.' : game.stations.length ? 'Đang dựng trạm tiếp tế…' : 'Dựng một trạm tiếp tế.');
  deselect.disabled = !selected.size;
  build.setAttribute('aria-pressed', String(mode === 'build'));
  boxSelect.setAttribute('aria-pressed', String(mode === 'box'));
  placement.hidden = mode !== 'build';
  if (mode === 'build') confirm.disabled = !selected.size || preview === null || !canAfford() || !canPlace(game, preview);
}

function invalidate() {
  if (!request && !document.hidden) request = requestAnimationFrame(frame);
}

function frame(now: number) {
  request = 0;
  lag += lastTime === null ? 0 : Math.min(150, now - lastTime);
  lastTime = now;
  while (lag >= TICK) {
    if (advance(game, TICK)) renderer.invalidateTerrain();
    lag -= TICK;
  }
  renderer.draw(game, camera, selected, box, preview === null ? null : {
    cell: preview, valid: canAfford() && canPlace(game, preview),
  }, lag);
  updateHud();
  if (game.workers.some(worker => worker.order)) invalidate();
  else lastTime = null;
}

function setCamera(next: Point) {
  camera = {
    x: Math.round(Math.max(0, Math.min(MAP_W - canvas.width, next.x))),
    y: Math.round(Math.max(0, Math.min(MAP_H - canvas.height, next.y))),
  };
}

function centerCamp() {
  const camp = centerOf(CAMP);
  setCamera({ x: camp.x - canvas.width / 2, y: camp.y - canvas.height / 2 });
  invalidate();
}

function setMode(next: typeof mode) {
  preview = null;
  box = null;
  mode = next;
  updateHud();
  invalidate();
}

function replaceGame(next: Game) {
  game = next;
  selected = new Set();
  lastTime = null;
  lag = 0;
  setMode('pan');
  text(status, '');
  renderer.invalidateTerrain();
  centerCamp();
}

function localPoint(event: PointerEvent): Point {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * canvas.width / rect.width,
    y: (event.clientY - rect.top) * canvas.height / rect.height,
  };
}

function workerPoint(id: number): Point {
  const point = positionOf(game.workers[id], lag);
  return { x: point.x + (id - 1) * 3, y: point.y - 2 };
}

function tap(point: Point) {
  const world = { x: point.x + camera.x, y: point.y + camera.y };
  const cell = cellFromPoint(world);
  if (cell === null) return;
  if (mode === 'build') {
    preview = cell;
    text(status, canPlace(game, cell) ? 'Xác nhận để dựng trạm ở ô đã chọn.' : 'Ô này không thể xây.');
    return;
  }
  const units = game.workers.map(unit => {
    const point = workerPoint(unit.id);
    return { id: unit.id, distance: Math.hypot(world.x - point.x, world.y - point.y) };
  }).sort((a, b) => a.distance - b.distance);
  if (units[0].distance <= 9) {
    selected = new Set([units[0].id]);
    text(status, '');
    return;
  }
  if (!selected.size) {
    text(status, 'Chạm vào một quân hoặc dùng Khoanh quân.');
    return;
  }
  const count = issueOrder(game, selected, cell);
  const deposit = game.deposits.get(cell);
  const construction = game.stations.some(site => site.cell === cell && site.progress < BUILD_MS);
  text(status, !count ? 'Quân không tìm được đường đến ô này.' :
    deposit?.amount ? (deposit.kind === 'wood' ? 'Đang thu gỗ.' : 'Đang thu đá.') :
      construction ? 'Quân đang tiếp tục xây.' : 'Đã ra lệnh di chuyển.');
}

canvas.addEventListener('pointerdown', event => {
  if (touch || event.button !== 0) return;
  touch = { id: event.pointerId, start: localPoint(event), camera: { ...camera }, moved: false };
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', event => {
  if (!touch || event.pointerId !== touch.id) return;
  const point = localPoint(event);
  const dx = point.x - touch.start.x, dy = point.y - touch.start.y;
  if (!touch.moved && Math.hypot(dx, dy) < 5) return;
  touch.moved = true;
  if (mode === 'box') box = { start: touch.start, end: point };
  else setCamera({ x: touch.camera.x - dx, y: touch.camera.y - dy });
  invalidate();
});

canvas.addEventListener('pointerup', event => {
  if (!touch || event.pointerId !== touch.id) return;
  if (mode === 'box' && box) {
    const { start } = box;
    const end = localPoint(event);
    selected = new Set(game.workers.filter(unit => {
      const point = workerPoint(unit.id);
      const x = point.x - camera.x, y = point.y - camera.y;
      return x >= Math.min(start.x, end.x) && x <= Math.max(start.x, end.x) &&
        y >= Math.min(start.y, end.y) && y <= Math.max(start.y, end.y);
    }).map(unit => unit.id));
    setMode('pan');
    text(status, selected.size ? '' : 'Không có quân trong khung.');
  } else if (!touch.moved && mode !== 'box') {
    tap(localPoint(event));
  }
  touch = null;
  invalidate();
});

function cancelGesture() {
  touch = null;
  box = null;
  invalidate();
}

canvas.addEventListener('pointercancel', cancelGesture);
canvas.addEventListener('lostpointercapture', cancelGesture);
canvas.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    setMode('pan');
    return;
  }
  const arrows: Record<string, Point> = {
    ArrowLeft: { x: -32, y: 0 }, ArrowRight: { x: 32, y: 0 },
    ArrowUp: { x: 0, y: -32 }, ArrowDown: { x: 0, y: 32 },
  };
  const movement = arrows[event.key];
  if (!movement) return;
  event.preventDefault();
  setCamera({ x: camera.x + movement.x, y: camera.y + movement.y });
  invalidate();
});

el('center').addEventListener('click', centerCamp);
boxSelect.addEventListener('click', () => {
  setMode(mode === 'box' ? 'pan' : 'box');
  text(status, mode === 'box' ? 'Kéo một khung quanh nhóm quân.' : '');
});
deselect.addEventListener('click', () => {
  selected.clear();
  setMode('pan');
});
build.addEventListener('click', () => {
  if (mode === 'build') {
    setMode('pan');
    text(status, '');
    return;
  }
  if (!selected.size || !canAfford()) {
    text(status, !selected.size ? 'Chọn ít nhất một quân để xây.' : 'Cần đủ 6 gỗ và 4 đá để xây.');
    return;
  }
  setMode('build');
  text(status, 'Chạm một ô đất trống để xem vị trí trạm.');
});
el('cancel').addEventListener('click', () => {
  setMode('pan');
  text(status, '');
});
confirm.addEventListener('click', () => {
  if (preview === null || !placeStation(game, selected, preview)) {
    text(status, 'Chưa thể xây tại vị trí này. Chọn một ô đất khác.');
    return;
  }
  renderer.invalidateTerrain();
  setMode('pan');
  text(status, 'Đã giao lệnh dựng trạm.');
});

function restoreLocal() {
  try {
    const saved = loadLocal();
    if (saved) replaceGame(saved);
    text(saveStatus, saved ? 'Đã tải bản lưu trên thiết bị.' : 'Chưa có bản lưu trên thiết bị.');
  } catch {
    text(saveStatus, 'Không đọc được bản lưu trên thiết bị.');
  }
}

el('save').addEventListener('click', () => {
  try {
    saveLocal(game);
    text(saveStatus, 'Đã lưu trận trên thiết bị.');
  } catch {
    text(saveStatus, 'Trình duyệt không ghi được bản lưu. Hãy dùng Xuất tệp.');
  }
});
el('load').addEventListener('click', restoreLocal);
el('new-game').addEventListener('click', () => {
  if (!window.confirm('Bắt đầu trận mới? Tiến độ chưa lưu sẽ mất.')) return;
  replaceGame(createGame(crypto.getRandomValues(new Uint32Array(1))[0]));
  text(saveStatus, 'Đã mở trận mới.');
});
el('export').addEventListener('click', () => {
  const file = new Blob([serializeGame(game)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const download = document.createElement('a');
  download.href = url;
  download.download = 'ben-rung-save.json';
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
picker.addEventListener('change', async () => {
  const file = picker.files?.[0];
  picker.value = '';
  if (!file) return;
  if (file.size > MAX_SAVE_BYTES) {
    text(saveStatus, 'Tệp vượt kích thước 256 KB của bản demo.');
    return;
  }
  let imported: Game;
  try {
    imported = parseGame(await file.text());
  } catch (error) {
    if (error instanceof JavaSaveError) {
      const instruction = document.querySelector('.legacy') ? ' Mở Bản Java rồi chọn Nhập bản lưu trong Cài đặt.' : '';
      text(saveStatus, error.message + instruction);
    } else {
      text(saveStatus, 'Không nhập được tệp lưu Bến Rừng.');
    }
    return;
  }
  replaceGame(imported);
  text(saveStatus, 'Đã nhập trận. Bấm Lưu trận để ghi vào thiết bị.');
});

new ResizeObserver(() => {
  const { width, height } = viewport.getBoundingClientRect();
  if (!width || !height) return;
  const center = canvas.width ? { x: camera.x + canvas.width / 2, y: camera.y + canvas.height / 2 } : centerOf(CAMP);
  const initial = canvas.dataset.sized !== 'true';
  const zoom = width < 520 ? 1.55 : 2.2;
  canvas.width = Math.min(MAP_W, Math.max(1, Math.round(width / zoom)));
  canvas.height = Math.min(MAP_H, Math.max(1, Math.round(height / zoom)));
  canvas.dataset.sized = 'true';
  if (initial) centerCamp();
  else setCamera({ x: center.x - canvas.width / 2, y: center.y - canvas.height / 2 });
  invalidate();
}).observe(viewport);
document.addEventListener('visibilitychange', () => {
  lastTime = null;
  if (document.hidden) {
    cancelAnimationFrame(request);
    request = 0;
    cancelGesture();
  } else {
    invalidate();
  }
});

restoreLocal();
