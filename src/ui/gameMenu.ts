import type { GameMenu, J2meRuntime } from '../emulator/j2meRuntime';

const dialogs = {
  sound: { heading: 'Âm nhạc', text: 'Bạn muốn bật nhạc trong game?', confirm: 'Bật nhạc', cancel: 'Tắt nhạc' },
  exit: { heading: 'Thoát trò chơi', text: 'Bạn muốn thoát khỏi trò chơi?', confirm: 'Thoát', cancel: 'Ở lại' },
  unlock: { heading: 'Mở khóa màn chơi', text: 'Bạn muốn mở khóa các màn chơi?', confirm: 'Mở khóa', cancel: 'Để sau' },
  'unlock-confirm': { heading: 'Xác nhận mở khóa', text: 'Bạn muốn mở khóa các màn chơi ngay?', confirm: 'Mở khóa', cancel: 'Hủy' },
  population: { heading: 'Giới hạn dân số', text: 'Bạn muốn nâng giới hạn lên 100 dân? Cảnh đông có thể chạy chậm hơn.', confirm: 'Nâng giới hạn', cancel: 'Hủy' },
};

const menuTitles: Record<number, string> = {
  2: 'Bắt đầu trò chơi',
  3: 'Chọn độ khó',
  8: 'Chiến dịch',
  9: 'Chọn bản đồ',
  10: 'Tạm dừng',
  11: 'Tạm dừng',
  12: 'Tùy chọn',
};

const customTitles: Record<number, string> = {
  1: 'Tạo bản đồ',
  2: 'Bản đồ mới',
  3: 'Bản đồ đã lưu',
  4: 'Tùy chọn bản đồ',
};

function capitalize(label: string) {
  const text = label.trim();
  return text.charAt(0).toLocaleUpperCase('vi') + text.slice(1);
}

export function bindGameMenu(root: HTMLElement, runtime: J2meRuntime) {
  const bezel = root.closest('.screen-bezel')!;
  const canvas = bezel.querySelector<HTMLCanvasElement>('#j2me-display')!;
  const heading = root.querySelector<HTMLElement>('.game-menu-heading')!;
  const introduction = root.querySelector<HTMLElement>('.game-menu-text')!;
  const list = root.querySelector<HTMLElement>('.game-menu-choices')!;
  const back = root.querySelector<HTMLButtonElement>('.game-menu-back')!;
  const paging = root.querySelector<HTMLElement>('.game-menu-paging')!;
  const up = paging.querySelector<HTMLButtonElement>('[data-menu-page="up"]')!;
  const down = paging.querySelector<HTMLButtonElement>('[data-menu-page="down"]')!;
  let menu: GameMenu | null = null;
  let pending = 0;
  let swipeStart: number | null = null;
  let lastWheel = -Infinity;
  let lastSwipe = -Infinity;

  function send(command: number, value: number) {
    if (!menu) return;
    runtime.queuePointer('pointerpressed', command, menu.revision * 256 + value);
  }

  function move(delta: number) {
    if (!menu || 'dialog' in menu || menu.count <= menu.rows.length) return;
    send(-108, 128 + delta);
  }

  function choose(value: number, command: number) {
    const now = performance.now();
    if (now - lastSwipe < 250 || now < pending) return;
    pending = now + 220;
    if (command === -109 && value === 1 && menu && 'dialog' in menu && menu.dialog === 'sound') {
      runtime.prepareMusic();
    }
    send(command, value);
  }

  function makeChoice(label: string, value: number, enabled = true) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'game-menu-choice';
    button.textContent = capitalize(label);
    button.dataset.menuChoice = String(value);
    button.disabled = !enabled;
    return button;
  }

  list.addEventListener('click', event => {
    const choice = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-menu-choice]');
    if (choice && !choice.disabled && menu) {
      choose(Number(choice.dataset.menuChoice), 'dialog' in menu ? -109 : -107);
    }
  });
  up.addEventListener('click', () => move(-1));
  down.addEventListener('click', () => move(1));
  back.addEventListener('click', () => choose(0, -109));
  list.addEventListener('wheel', event => {
    if (!menu || 'dialog' in menu || menu.count <= menu.rows.length || !event.deltaY) return;
    event.preventDefault();
    if (performance.now() - lastWheel < 100) return;
    lastWheel = performance.now();
    move(Math.sign(event.deltaY));
  }, { passive: false });
  list.addEventListener('pointerdown', event => {
    swipeStart = event.isPrimary && event.pointerType === 'touch' ? event.clientY : null;
  });
  list.addEventListener('pointerup', event => {
    if (swipeStart === null) return;
    const delta = swipeStart - event.clientY;
    swipeStart = null;
    if (Math.abs(delta) < 24) return;
    lastSwipe = performance.now();
    move(Math.sign(delta) * Math.min(3, Math.max(1, Math.round(Math.abs(delta) / 52))));
  });
  list.addEventListener('pointercancel', () => { swipeStart = null; });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu && (!back.hidden || 'dialog' in menu)) {
      event.preventDefault();
      event.stopPropagation();
      const closeOnly = 'dialog' in menu && (menu.dialog === 'notice' || menu.dialog === 'native-notice');
      choose(closeOnly ? 1 : 0, -109);
    } else if (event.target instanceof HTMLButtonElement && ['Enter', ' '].includes(event.key)) {
      event.stopPropagation();
    }
  });

  return (next: GameMenu | null) => {
    const wasOpen = !root.hidden;
    const focused = (document.activeElement as HTMLElement | null)?.dataset.menuChoice;
    const focusWasInMenu = root.contains(document.activeElement);
    menu = next;
    root.hidden = next === null;
    bezel.classList.toggle('has-modern-menu', next !== null);
    canvas.inert = next !== null;
    if (!next) {
      if (wasOpen && focusWasInMenu) canvas.focus({ preventScroll: true });
      return;
    }

    const isDialog = 'dialog' in next;
    const isHome = !isDialog && next.state === 0;
    root.classList.toggle('is-home', isHome);
    root.classList.toggle('is-confirmation', isDialog);
    root.classList.toggle('is-pause', !isDialog && (next.state === 10 || next.state === 11));
    root.classList.toggle('is-settings', !isDialog && next.state === 12);
    introduction.hidden = !isDialog;
    back.hidden = isDialog || isHome;
    list.replaceChildren();
    if (isDialog) {
      const dialog = 'message' in next ? {
        heading: next.dialog === 'question' ? 'Xác nhận' : 'Thông báo',
        text: next.message,
        confirm: next.dialog === 'question' ? 'Xác nhận' : 'Đóng',
        cancel: next.dialog === 'question' ? 'Hủy' : null,
      } : dialogs[next.dialog];
      heading.textContent = dialog.heading;
      introduction.textContent = dialog.text;
      const confirm = makeChoice(dialog.confirm, 1);
      confirm.classList.add('is-primary');
      list.append(confirm);
      if (dialog.cancel) list.append(makeChoice(dialog.cancel, 0));
      paging.hidden = true;
    } else {
      heading.textContent = isHome ? 'Bộ Lạc\nThời Tiền Sử' :
        customTitles[next.custom] ?? menuTitles[next.state] ?? 'Bộ Lạc Thời Tiền Sử';
      next.rows.forEach((row, offset) => {
        const index = next.first + offset;
        const button = makeChoice(row.label, index, row.enabled);
        if (index === next.selected) {
          button.classList.add('is-selected');
          button.setAttribute('aria-current', 'true');
        }
        if (index === 0 && isHome) button.classList.add('is-primary');
        list.append(button);
      });
      paging.hidden = next.count <= next.rows.length;
      up.disabled = next.first <= 0 && next.selected <= 0;
      down.disabled = next.first + next.rows.length >= next.count && next.selected >= next.count - 1;
    }
    if (!wasOpen) {
      root.focus({ preventScroll: true });
    } else if (focusWasInMenu && focused !== undefined) {
      const buttons = Array.from(list.querySelectorAll('button'));
      const match = buttons.find(button => button.dataset.menuChoice === focused && !button.disabled);
      (match ?? buttons.find(button => !button.disabled))?.focus({ preventScroll: true });
    }
  };
}
