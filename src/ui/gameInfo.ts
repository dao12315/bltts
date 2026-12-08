import type { GameInfo } from '../emulator/j2meRuntime';

export function bindGameInfo(holder: HTMLElement, gameCanvas: HTMLCanvasElement, dialog: HTMLDialogElement) {
  const toolbar = holder.querySelector<HTMLElement>('.game-info-tools')!;
  const characterButton = toolbar.querySelector<HTMLButtonElement>('[data-game-info="character"]')!;
  const warehouseButton = toolbar.querySelector<HTMLButtonElement>('[data-game-info="warehouse"]')!;
  const title = dialog.querySelector<HTMLElement>('h2')!;
  const stock = dialog.querySelector<HTMLElement>('.game-stock')!;
  const counts = stock.querySelectorAll<HTMLElement>('dd');
  const panel = dialog.querySelector<HTMLCanvasElement>('.game-info-panel')!;
  const context = panel.getContext('2d');
  const characterStack = dialog.querySelector<HTMLElement>('.game-character-stack')!;
  const characterParts = Array.from(characterStack.querySelectorAll('canvas'), canvas => canvas.getContext('2d'));
  const portrait = window.matchMedia('(orientation: portrait)');
  let info: GameInfo | null = null;
  let showing: 'character' | 'warehouse' = 'warehouse';

  function drawCrop(target: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
    if (target.canvas.width !== width) target.canvas.width = width;
    if (target.canvas.height !== height) target.canvas.height = height;
    target.drawImage(gameCanvas, x, y, width, height, 0, 0, width, height);
  }

  function updatePanelLayout() {
    const stack = showing === 'character' && portrait.matches;
    characterStack.hidden = !stack;
    panel.hidden = stack || (showing === 'warehouse' && !info?.inventoryTop);
  }

  function drawPanel() {
    if (!dialog.open || !info) return;
    const width = Math.min(240, gameCanvas.width);
    const y = showing === 'character' ? 0 : info.inventoryTop;
    const height = showing === 'character' ? info.portraitHeight : gameCanvas.height - y - 22;
    if (height <= 0 || y + height > gameCanvas.height) return;
    if (!characterStack.hidden) {
      const half = width / 2;
      characterParts.forEach((part, index) => {
        if (part) drawCrop(part, index * half, 0, half, height);
      });
      return;
    }
    const x = showing === 'character' ? 0 : Math.floor((gameCanvas.width - width) / 2);
    if (!panel.hidden && context) drawCrop(context, x, y, width, height);
  }

  function show(mode: typeof showing) {
    if (!info || (mode === 'character' && info.portraitHeight <= 0)) return;
    showing = mode;
    title.textContent = mode === 'character' ? 'Thông tin nhân vật' : 'Kho tài nguyên';
    stock.hidden = mode === 'character';
    updatePanelLayout();
    panel.setAttribute('aria-label', mode === 'character' ? 'Chỉ số và trang bị nhân vật' : 'Vật phẩm trong kho đang chọn');
    dialog.showModal();
    drawPanel();
  }

  characterButton.addEventListener('click', () => show('character'));
  warehouseButton.addEventListener('click', () => show('warehouse'));
  dialog.querySelector<HTMLButtonElement>('.game-info-close')!.addEventListener('click', () => dialog.close());
  portrait.addEventListener('change', () => {
    updatePanelLayout();
    drawPanel();
  });

  return {
    update(next: GameInfo | null) {
      info = next;
      holder.classList.toggle('has-menu-landscape', next === null);
      toolbar.hidden = next === null;
      characterButton.hidden = !next?.portraitHeight;
      if (!next || (showing === 'character' && !next.portraitHeight)) {
        if (dialog.open) dialog.close();
      }
      if (!next) return;
      counts[0].textContent = String(next.food);
      counts[1].textContent = String(next.wood);
      counts[2].textContent = String(next.stone);
      counts[3].textContent = `${next.population} / ${next.capacity}`;
      updatePanelLayout();
    },
    drawPanel,
  };
}
