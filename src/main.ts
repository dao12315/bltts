import './styles.css';
import {
  CloudError,
  type CloudSession,
  getSession,
  getSyncState,
  hashBundle,
  login as cloudLogin,
  logout as cloudLogout,
  pullSave,
  pushSave,
  register as cloudRegister,
  setSyncState,
} from './cloud/cloudSave';
import { buildCodeLookup, loadKeyBindings } from './controls/keymap';
import { attachCanvasTouch, attachVirtualKeypad } from './controls/touchInput';
import { J2meRuntime, resolveScreenSize } from './emulator/j2meRuntime';
import { bindGameInfo } from './ui/gameInfo';
import { bindGameMenu } from './ui/gameMenu';
import {
  createProfileAndSwitch,
  ensureDefaultProfile,
  saveActiveProfileSnapshot,
  switchToProfile,
} from './emulator/profileManager';
import { exportSaveBundle, queuePendingImport } from './emulator/saveManager';
import type { J2meAction, KeyBindings, LocalProfileSummary, QualityMode, SaveFileBundle, ScreenRatioMode } from './types';
import { createKeymapModal, createSettingsModal, renderModGuideModal } from './ui/modals';

const RATIO_STORAGE_KEY = 'bolac.screenRatio.v2';
const QUALITY_STORAGE_KEY = 'bolac.quality.v1';
const SPEED_STORAGE_KEY = 'bolac.speedPct.v1';
const MUTE_STORAGE_KEY = 'bolac.muted.v1';
const OPACITY_STORAGE_KEY = 'bolac.padOpacity.v1';
const TOUCH_KEY_STORAGE_KEY = 'bolac.touchToKey.v2';
const NUMPAD_STORAGE_KEY = 'bolac.showNumpad.v1';
const DESKTOP_PADS_STORAGE_KEY = 'bolac.desktopPads.v1';

function loadScreenRatio(): ScreenRatioMode {
  const val = localStorage.getItem(RATIO_STORAGE_KEY);
  if (val === '240x320' || val === '320x240' || val === 'auto') return val;
  return 'auto';
}

function loadQualityMode(): QualityMode {
  const val = localStorage.getItem(QUALITY_STORAGE_KEY);
  return val === 'hd' ? 'hd' : 'smooth';
}

function loadSpeedPercent(): 100 | 150 | 200 {
  const val = Number(localStorage.getItem(SPEED_STORAGE_KEY));
  if (val === 150 || val === 200) return val;
  return 100;
}

function speedLabel(pct: 100 | 150 | 200): string {
  return pct === 150 ? '⚡ 1.5×' : pct === 200 ? '⚡ 2×' : '⚡ 1×';
}

function loadBool(key: string, fallback: boolean): boolean {
  const val = localStorage.getItem(key);
  if (val === null) return fallback;
  return val === 'true';
}

function loadOpacity(): number {
  const raw = Number(localStorage.getItem(OPACITY_STORAGE_KEY));
  if (!Number.isFinite(raw) || raw < 0.2 || raw > 1) return 0.88;
  return raw;
}

const appRoot = document.getElementById('app')!;
let screenRatio: ScreenRatioMode = loadScreenRatio();
let qualityMode: QualityMode = loadQualityMode();
let speedPercent: 100 | 150 | 200 = loadSpeedPercent();
let muted = loadBool(MUTE_STORAGE_KEY, false);
let touchToKey = loadBool(TOUCH_KEY_STORAGE_KEY, false);
let showNumpad = loadBool(NUMPAD_STORAGE_KEY, false);
let showDesktopPads = loadBool(DESKTOP_PADS_STORAGE_KEY, false);
let padOpacity = loadOpacity();
let keyBindings: KeyBindings = loadKeyBindings();
let codeLookup = buildCodeLookup(keyBindings);

appRoot.innerHTML = `
  <header class="topbar">
    <div class="brand">
      <img id="game-icon" class="brand-icon" draggable="false" alt="Game Icon" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" />
      <div class="brand-text">
        <div id="game-title" class="brand-title">Bộ Lạc 1.0.9</div>
        <div class="status-line">
          <span id="status-dot" class="status-dot"></span>
          <span id="status-text">Đang khởi tạo...</span>
        </div>
      </div>
    </div>

    <div class="toolbar-actions">
      <button type="button" class="tb-btn pill ${speedPercent > 100 ? 'active' : ''}" id="btn-speed" title="Đổi tốc độ game (1× / 1.5× / 2×)">${speedLabel(speedPercent)}</button>
      <button type="button" class="tb-btn pill desktop-only" id="btn-mod-quick" title="Hướng dẫn phím Mod">⚡ Mod</button>
      <button type="button" class="tb-btn pill ${muted ? 'active' : ''}" id="btn-mute" aria-label="Âm thanh">
        ${muted ? '🔇' : '🔊'}
      </button>
      <button type="button" class="tb-btn pill" id="btn-fullscreen" title="Toàn màn hình xoay ngang">⛶</button>
      <button type="button" class="tb-btn pill desktop-only ${showDesktopPads ? 'active' : ''}" id="btn-toggle-pads" title="Hiện/ẩn tay cầm ảo hai bên">🕹️</button>
      <button type="button" class="tb-btn pill ${showNumpad ? 'active' : ''}" id="btn-toggle-numpad" title="Hiện/ẩn bàn phím số 0-9">
        123
      </button>
      <button type="button" class="tb-btn pill" id="btn-settings" title="Cài đặt, lưu game & phím tắt">
        ⚙️ <span class="hide-xs">Cài đặt</span>
      </button>
      <input type="file" id="import-file-input" accept=".json,.zip" hidden />
    </div>
  </header>

  <main class="stage-wrapper" id="stage-wrapper">
    <section class="handheld-shell ${showNumpad ? '' : 'compact-right'} ${showDesktopPads ? '' : 'desktop-no-pads'} ${touchToKey ? '' : 'direct-touch-ui'}" id="handheld-shell">
      <div class="pad-cluster pad-left" id="pad-left">
        <div class="softkeys-row">
          <button type="button" class="vkey vkey-soft" data-action="SOFT_LEFT">L <small>Trái</small></button>
          <button type="button" class="vkey vkey-soft mobile-only-inline" data-action="SOFT_RIGHT">R <small>Menu</small></button>
        </div>
        <div class="dpad-grid">
          <div class="vkey-spacer"></div>
          <button type="button" class="vkey" data-action="UP" aria-label="Lên">▲</button>
          <div class="vkey-spacer"></div>
          <button type="button" class="vkey" data-action="LEFT" aria-label="Trái">◀</button>
          <button type="button" class="vkey vkey-ok-center" data-action="FIRE" aria-label="OK">OK</button>
          <button type="button" class="vkey" data-action="RIGHT" aria-label="Phải">▶</button>
          <div class="vkey-spacer"></div>
          <button type="button" class="vkey" data-action="DOWN" aria-label="Xuống">▼</button>
          <div class="vkey-spacer"></div>
        </div>
      </div>

      <div class="screen-bezel" id="screen-bezel">
        <div class="canvas-holder has-menu-landscape" id="canvas-holder">
          <div class="game-display" id="game-display">
            <canvas id="j2me-display" width="240" height="320" tabindex="0"></canvas>
            <dl class="game-hud" aria-label="Tài nguyên hiện có" hidden>
              <div><dt><span aria-hidden="true">👥</span><span class="game-hud-label">Dân số</span></dt><dd data-stock="population"></dd></div>
              <div><dt><span aria-hidden="true">🍖</span><span class="game-hud-label">Thức ăn</span></dt><dd data-stock="food"></dd></div>
              <div><dt><span aria-hidden="true">🪵</span><span class="game-hud-label">Gỗ</span></dt><dd data-stock="wood"></dd></div>
              <div><dt><span aria-hidden="true">🪨</span><span class="game-hud-label">Đá</span></dt><dd data-stock="stone"></dd></div>
              <div><dt><span aria-hidden="true">🦴</span><span class="game-hud-label">Xương</span></dt><dd data-stock="bones"></dd></div>
            </dl>
          </div>
          <div class="game-info-tools" hidden>
            <button type="button" class="tad-btn" data-game-info="character" hidden>Nhân vật</button>
            <button type="button" class="tad-btn" data-game-info="warehouse">Kho</button>
          </div>
          <section class="game-menu" id="game-menu" aria-labelledby="game-menu-heading" tabindex="-1" hidden>
            <div class="game-menu-layout">
              <h2 class="game-menu-heading" id="game-menu-heading"></h2>
              <div class="game-menu-panel">
                <p class="game-menu-text" hidden></p>
                <div class="game-menu-choices" aria-label="Các mục trong menu"></div>
                <div class="game-menu-toolbar">
                  <button type="button" class="game-menu-back" hidden>← Quay lại</button>
                  <div class="game-menu-paging" hidden>
                    <button type="button" data-menu-page="up" aria-label="Mục trước">↑</button>
                    <button type="button" data-menu-page="down" aria-label="Mục sau">↓</button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
        <dialog class="game-info-dialog" id="game-info-dialog" aria-labelledby="game-info-title">
          <button type="button" class="game-info-close" autofocus>Quay lại</button>
          <div class="game-info-content">
            <h2 id="game-info-title"></h2>
            <dl class="game-stock" hidden>
              <div><dt>Thức ăn</dt><dd data-stock="food"></dd></div>
              <div><dt>Gỗ</dt><dd data-stock="wood"></dd></div>
              <div><dt>Đá</dt><dd data-stock="stone"></dd></div>
              <div><dt>Xương</dt><dd data-stock="bones"></dd></div>
              <div><dt>Dân số</dt><dd data-stock="population"></dd></div>
            </dl>
            <canvas class="game-info-panel" width="240" height="48" role="img" hidden></canvas>
            <div class="game-character-stack" hidden>
              <canvas width="120" height="48" role="img" aria-label="Tên và chỉ số nhân vật"></canvas>
              <canvas width="120" height="48" role="img" aria-label="Kỹ năng và trang bị nhân vật"></canvas>
            </div>
          </div>
        </dialog>
        <div class="touch-options-drawer hidden" id="touch-options-drawer" aria-label="Tùy chọn thao tác">
          <div class="touch-key-group touch-softkeys" aria-label="Phím mềm">
            <button type="button" class="tad-btn" data-action="SOFT_LEFT">L</button>
            <button type="button" class="tad-btn" data-action="FIRE">OK</button>
            <button type="button" class="tad-btn" data-action="SOFT_RIGHT">R</button>
          </div>
          <div class="touch-key-group touch-directions" aria-label="Điều hướng">
            <button type="button" class="tad-btn" data-action="UP" aria-label="Lên">▲</button>
            <button type="button" class="tad-btn" data-action="LEFT" aria-label="Trái">◀</button>
            <button type="button" class="tad-btn" data-action="DOWN" aria-label="Xuống">▼</button>
            <button type="button" class="tad-btn" data-action="RIGHT" aria-label="Phải">▶</button>
          </div>
          <div class="touch-key-group touch-number-keys" aria-label="Bàn phím số">
            <button type="button" class="tad-btn" data-action="NUM_1">1</button>
            <button type="button" class="tad-btn" data-action="NUM_2">2</button>
            <button type="button" class="tad-btn" data-action="NUM_3">3</button>
            <button type="button" class="tad-btn" data-action="NUM_4">4</button>
            <button type="button" class="tad-btn" data-action="NUM_5">5</button>
            <button type="button" class="tad-btn" data-action="NUM_6">6</button>
            <button type="button" class="tad-btn" data-action="NUM_7">7</button>
            <button type="button" class="tad-btn" data-action="NUM_8">8</button>
            <button type="button" class="tad-btn" data-action="NUM_9">9</button>
            <button type="button" class="tad-btn" data-action="STAR">*</button>
            <button type="button" class="tad-btn" data-action="NUM_0">0</button>
            <button type="button" class="tad-btn" data-action="POUND">#</button>
          </div>
        </div>
        <div class="touch-action-dock" id="touch-action-dock">
          <button type="button" class="tad-btn tad-primary legacy-dock-key" data-action="SOFT_LEFT">Chọn</button>
          <button type="button" class="tad-btn tad-primary touch-command" data-touch-command="1">Chọn</button>
          <div class="tad-mid">
            <button type="button" class="tad-btn tad-box touch-command" data-touch-command="2" aria-pressed="false" hidden>Khoanh quân</button>
            <button type="button" class="tad-btn touch-command" data-touch-command="4" hidden>Bỏ chọn</button>
            <button type="button" class="tad-btn" id="btn-touch-options" aria-expanded="false">Phím</button>
            <button type="button" class="tad-btn legacy-dock-key" data-action="FIRE">OK</button>
          </div>
          <button type="button" class="tad-btn tad-menu legacy-dock-key" data-action="SOFT_RIGHT">Menu</button>
          <button type="button" class="tad-btn tad-menu touch-command" data-touch-command="3">Quay lại</button>
        </div>
        <div id="gesture-badge" class="gesture-badge"></div>
        <div id="loading-overlay" class="loading-overlay">
          <div class="spinner"></div>
          <div class="loading-title" id="loading-title">Đang nạp J2ME Runtime...</div>
          <div class="loading-bar-track"><div id="loading-bar-fill" class="loading-bar-fill"></div></div>
          <div class="loading-timer" id="loading-timer">0.0s</div>
          <div class="loading-sub" id="loading-sub">Lần đầu tải JVM WebAssembly từ CheerpJ CDN; các lần sau sẽ nhanh hơn nhiều.</div>
        </div>
      </div>

      <div class="pad-cluster pad-right" id="pad-right">
        <div class="action-compact-pad">
          <div class="compact-top-row">
            <button type="button" class="vkey vkey-soft" data-action="SOFT_RIGHT">R <small>Menu</small></button>
          </div>
          <button type="button" class="vkey vkey-ok-big" data-action="FIRE" aria-label="OK / Chọn">OK</button>
          <div class="compact-sub-row">
            <button type="button" class="vkey vkey-mini" data-action="STAR">*</button>
            <button type="button" class="vkey vkey-mini" data-action="POUND">#</button>
          </div>
        </div>

        <div class="numpad-full">
          <div class="softkeys-row desktop-only-grid">
            <button type="button" class="vkey vkey-soft" data-action="SOFT_RIGHT">R <small>Menu</small></button>
            <button type="button" class="vkey vkey-soft" data-action="FIRE">OK <small>Chọn</small></button>
          </div>
          <div class="numpad-grid">
            <button type="button" class="vkey" data-action="NUM_1">1</button>
            <button type="button" class="vkey" data-action="NUM_2">2 <small>↑</small></button>
            <button type="button" class="vkey" data-action="NUM_3">3</button>
            <button type="button" class="vkey" data-action="NUM_4">4 <small>←</small></button>
            <button type="button" class="vkey" data-action="NUM_5">5 <small>OK</small></button>
            <button type="button" class="vkey" data-action="NUM_6">6 <small>→</small></button>
            <button type="button" class="vkey" data-action="NUM_7">7</button>
            <button type="button" class="vkey" data-action="NUM_8">8 <small>↓</small></button>
            <button type="button" class="vkey" data-action="NUM_9">9</button>
            <button type="button" class="vkey" data-action="STAR">*</button>
            <button type="button" class="vkey" data-action="NUM_0">0 <small>+</small></button>
            <button type="button" class="vkey" data-action="POUND">#</button>
          </div>
        </div>
      </div>
    </section>
  </main>

  <div id="settings-modal" class="modal-backdrop hidden"></div>
  <div id="keymap-modal" class="modal-backdrop hidden"></div>
  <div id="guide-modal" class="modal-backdrop hidden"></div>
  <div id="toast" class="toast"></div>
  <section class="launcher-screen" id="launcher-screen" aria-label="Menu chính">
    <div class="launcher-card">
      <div class="launcher-emblem" aria-hidden="true">🏕️</div>
      <p class="launcher-eyebrow">J2ME · PHIÊN BẢN 1.0.9</p>
      <h1>Bộ Lạc<br /><span>Thời Tiền Sử</span></h1>
      <p class="launcher-caption">Trình chơi game Java được tối ưu cho điện thoại.</p>
      <div class="launcher-actions">
        <button type="button" class="launcher-start" id="btn-start-game">▶ <span>Bắt đầu</span></button>
        <div class="launcher-secondary-actions">
          <button type="button" class="launcher-option" id="btn-launcher-sound" aria-pressed="false">🔊 Âm thanh</button>
          <button type="button" class="launcher-option" id="btn-launcher-about">ⓘ Giới thiệu</button>
          <button type="button" class="launcher-option" id="btn-launcher-settings">⚙ Cài đặt</button>
        </div>
      </div>
      <p class="launcher-hint">Chạm Bắt đầu để chơi · Hỗ trợ cảm ứng</p>
    </div>
    <div class="launcher-about hidden" id="launcher-about" role="dialog" aria-modal="true" aria-labelledby="launcher-about-title">
      <div class="launcher-about-card">
        <button type="button" class="launcher-about-close" data-close-about aria-label="Đóng">✕</button>
        <p class="launcher-eyebrow">GIỚI THIỆU</p>
        <h2 id="launcher-about-title">Bộ Lạc Thời Tiền Sử</h2>
        <p>Phiên bản 1.0.9 · Game Java/J2ME chạy trực tiếp trên trình duyệt.</p>
        <p>Bạn có thể dùng các nút cảm ứng trên màn hình hoặc mở bàn phím ảo để truy cập toàn bộ phím số.</p>
        <button type="button" class="launcher-about-done" data-close-about>Đóng</button>
      </div>
    </div>
  </section>
`;

document.documentElement.style.setProperty('--pad-opacity', String(padOpacity));

const canvas = document.getElementById('j2me-display') as HTMLCanvasElement;
const canvasHolder = document.getElementById('canvas-holder') as HTMLElement;
const gameDisplay = document.getElementById('game-display') as HTMLElement;
const gameInfoDialog = document.getElementById('game-info-dialog') as HTMLDialogElement;
const gameInfo = bindGameInfo(canvasHolder, canvas, gameInfoDialog);
const stageWrapper = document.getElementById('stage-wrapper') as HTMLElement;
const handheldShell = document.getElementById('handheld-shell') as HTMLElement;
const loadingOverlay = document.getElementById('loading-overlay') as HTMLElement;
const loadingTitle = document.getElementById('loading-title') as HTMLElement;
const loadingBarFill = document.getElementById('loading-bar-fill') as HTMLElement;
const loadingTimerEl = document.getElementById('loading-timer') as HTMLElement;
const statusDot = document.getElementById('status-dot') as HTMLElement;
const statusText = document.getElementById('status-text') as HTMLElement;
const gameTitleEl = document.getElementById('game-title') as HTMLElement;
const gameIconEl = document.getElementById('game-icon') as HTMLImageElement;
const gestureBadge = document.getElementById('gesture-badge') as HTMLElement;
const touchCommands = handheldShell.querySelectorAll<HTMLButtonElement>('[data-touch-command]');
const touchOptionsBtn = document.getElementById('btn-touch-options') as HTMLButtonElement;
const touchOptionsDrawer = document.getElementById('touch-options-drawer') as HTMLElement;
const toastEl = document.getElementById('toast') as HTMLElement;
const speedBtn = document.getElementById('btn-speed') as HTMLButtonElement;
const muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
const padsBtn = document.getElementById('btn-toggle-pads') as HTMLButtonElement | null;
const numpadBtn = document.getElementById('btn-toggle-numpad') as HTMLButtonElement;
const importInput = document.getElementById('import-file-input') as HTMLInputElement;
const launcherScreen = document.getElementById('launcher-screen') as HTMLElement;
const launcherAbout = document.getElementById('launcher-about') as HTMLElement;
const launcherSoundBtn = document.getElementById('btn-launcher-sound') as HTMLButtonElement;

function syncLauncherSoundButton(): void {
  launcherSoundBtn.textContent = muted ? '🔇 Âm thanh tắt' : '🔊 Âm thanh bật';
  launcherSoundBtn.setAttribute('aria-pressed', String(!muted));
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 2500);
}

/**
 * Present the auto-sized LCD edge to edge, allowing for size changes from
 * the touch dock or rounding the initial J2ME viewport to whole pixels.
 */
function fitCanvasToBezel(): void {
  const cw = canvas.width || 240;
  const ch = canvas.height || 320;
  const bounds = canvasHolder.getBoundingClientRect();
  if (bounds.width <= 0 || bounds.height <= 0) return;

  const dpr = window.devicePixelRatio || 1;
  const fitX = bounds.width / cw;
  const fitY = bounds.height / ch;
  const fit = Math.min(fitX, fitY);
  const integerScale = Math.floor(fit * dpr) / dpr;
  // The running MIDlet keeps its original LCD size. Keep it readable if the
  // viewport changes orientation mid-match, and preserve explicit retro modes.
  const fill = screenRatio === 'auto' && Math.max(fitX, fitY) <= fit * 1.25;
  const scale = screenRatio !== 'auto' && integerScale >= fit * 0.85 ? integerScale : fit;
  const width = fill ? bounds.width : cw * scale;
  const height = fill ? bounds.height : ch * scale;
  const left = bounds.left + (bounds.width - width) / 2;
  const top = bounds.top + (bounds.height - height) / 2;
  // A centered canvas can start on a half device pixel even at an integer scale.
  const snapOffset = (position: number) => Math.round(position * dpr) / dpr - position;
  gameDisplay.style.width = `${width}px`;
  gameDisplay.style.height = `${height}px`;
  gameDisplay.style.left = `${fill ? 0 : snapOffset(left)}px`;
  gameDisplay.style.top = `${fill ? 0 : snapOffset(top)}px`;
  gameDisplay.style.setProperty('--display-scale-x', String(width / cw));
  gameDisplay.style.setProperty('--display-scale-y', String(height / ch));
  canvasHolder.style.setProperty('--menu-landscape-size', `${840 * scale}px ${472 * scale}px`);
}

const initialCanvasSize = resolveScreenSize(screenRatio, canvasHolder.clientWidth, canvasHolder.clientHeight, qualityMode);
canvas.width = initialCanvasSize.width;
canvas.height = initialCanvasSize.height;
fitCanvasToBezel();

let fitRafId = 0;
const scheduleFitCanvas = () => {
  if (fitRafId) return;
  fitRafId = requestAnimationFrame(() => {
    fitRafId = 0;
    fitCanvasToBezel();
  });
};

const resizeObserver = new ResizeObserver(scheduleFitCanvas);
resizeObserver.observe(canvasHolder);
window.addEventListener('resize', scheduleFitCanvas);
window.addEventListener('orientationchange', () => setTimeout(scheduleFitCanvas, 90));
window.visualViewport?.addEventListener('resize', scheduleFitCanvas);
document.addEventListener('fullscreenchange', () => setTimeout(scheduleFitCanvas, 60));

function reloadSoon(delayMs = 300): void {
  setTimeout(() => location.reload(), delayMs);
}

const allowTextSelect = (target: EventTarget | null): boolean =>
  target instanceof Element && Boolean(target.closest('.modal-body, input, textarea, select'));

document.addEventListener('contextmenu', (e) => {
  if (!allowTextSelect(e.target)) e.preventDefault();
});
document.addEventListener('selectstart', (e) => {
  if (!allowTextSelect(e.target)) e.preventDefault();
});
document.addEventListener('dragstart', (e) => e.preventDefault());

const actionButtonsByAction = new Map<J2meAction, HTMLElement[]>();
for (const btn of handheldShell.querySelectorAll<HTMLElement>('[data-action]')) {
  const act = btn.dataset.action as J2meAction;
  const list = actionButtonsByAction.get(act);
  if (list) list.push(btn);
  else actionButtonsByAction.set(act, [btn]);
}
const prevActiveActions = new Set<J2meAction>();

function highlightActiveKeys(active: Set<J2meAction>): void {
  for (const act of prevActiveActions) {
    if (!active.has(act)) {
      const list = actionButtonsByAction.get(act);
      if (list) for (const btn of list) btn.classList.remove('active');
    }
  }
  for (const act of active) {
    if (!prevActiveActions.has(act)) {
      const list = actionButtonsByAction.get(act);
      if (list) for (const btn of list) btn.classList.add('active');
    }
  }
  prevActiveActions.clear();
  for (const act of active) prevActiveActions.add(act);
}

let bootTimer: ReturnType<typeof setInterval> | null = null;
function startBootTimer(): void {
  if (bootTimer) clearInterval(bootTimer);
  const bootStart = performance.now();
  bootTimer = setInterval(() => {
    loadingTimerEl.textContent = `${((performance.now() - bootStart) / 1000).toFixed(1)}s`;
  }, 100);
}
function stopBootTimer(): void {
  if (bootTimer) {
    clearInterval(bootTimer);
    bootTimer = null;
  }
}

function updateTouchControls(state: number): void {
  // Flags from ModTouch.updateWebControls describe the currently available J2ME actions.
  const canSelectBox = Boolean(state & 1);
  const hasSelection = Boolean(state & 2);
  const boxArmed = Boolean(state & 4);
  const isMap = Boolean(state & 8);
  const isQuickbar = Boolean(state & 16);
  const isPlacing = Boolean(state & 32);
  const hasPreview = Boolean(state & 64);
  const isConstruction = Boolean(state & 128);
  const isConfirmation = Boolean(state & 256);
  const isSoundPrompt = Boolean(state & 512);
  const isMapMessage = Boolean(state & 1024);
  const [choose, box, deselect, back] = touchCommands;

  let leftLabel = 'Chọn';
  let rightLabel = 'Quay lại';
  if (isSoundPrompt) {
    leftLabel = 'Bật âm nhạc';
    rightLabel = 'Tắt âm nhạc';
  } else if (isMapMessage) {
    rightLabel = 'Đóng';
  } else if (isPlacing) {
    leftLabel = isConstruction ? 'Xây' : 'Đặt';
    rightLabel = 'Hủy';
  } else if (isConfirmation) {
    leftLabel = 'Xác nhận';
    rightLabel = 'Hủy';
  } else if (isMap && !isQuickbar) {
    leftLabel = 'Lệnh';
    if (!hasSelection) rightLabel = 'Menu';
  }

  choose.textContent = leftLabel;
  choose.disabled = isPlacing && !hasPreview;
  choose.hidden = isMapMessage;
  box.hidden = !canSelectBox;
  box.textContent = boxArmed ? 'Hủy khoanh' : 'Khoanh quân';
  box.classList.toggle('active', boxArmed);
  box.setAttribute('aria-pressed', String(boxArmed));
  deselect.hidden = !hasSelection;
  back.textContent = rightLabel;
}

const runtime = new J2meRuntime({
  canvas,
  screenRatio,
  qualityMode,
  muted,
  getViewportSize: () => ({
    width: canvasHolder.clientWidth,
    height: canvasHolder.clientHeight,
  }),
  onStatus: (st) => {
    statusDot.className = `status-dot ${st.phase === 'running' ? 'running' : st.phase === 'error' ? 'error' : ''}`;
    const rmsNote = st.rmsFiles && st.rmsFiles.length > 0 ? ` • IDB(${st.rmsFiles.length})` : '';
    statusText.textContent = `${st.message}${rmsNote}`;
    loadingTitle.textContent = st.message;
    if (typeof st.progress === 'number') {
      loadingBarFill.style.width = `${st.progress}%`;
    }
    if (st.phase === 'running') {
      stopBootTimer();
      loadingOverlay.classList.add('hidden');
      fitCanvasToBezel();
      if (touchToKey) runtime.queuePointer('pointerpressed', -103, 0);
      if (speedPercent > 100) {
        runtime.queuePointer('pointerpressed', -102, speedPercent);
      }
      void checkServerSaveOnStartup();
    } else if (st.phase === 'error') {
      stopBootTimer();
      loadingOverlay.classList.remove('hidden');
    }
  },
  onCanvasSize: () => {
    stopBootTimer();
    loadingOverlay.classList.add('hidden');
    fitCanvasToBezel();
  },
  onTitle: (title) => {
    gameTitleEl.textContent = `${title}`;
  },
  onIcon: (url) => {
    gameIconEl.src = url;
  },
  onActiveActionsChange: highlightActiveKeys,
  onTouchControls: updateTouchControls,
  onGameInfo: gameInfo.update,
  onGameMenu: (menu) => updateGameMenu(menu),
  onFrame: gameInfo.drawPanel,
});

const updateGameMenu = bindGameMenu(document.getElementById('game-menu')!, runtime);

attachVirtualKeypad({ root: handheldShell, runtime });

let touchOptionsOpen = false;

const setTouchOptionsOpen = (open: boolean) => {
  touchOptionsOpen = open;
  touchOptionsDrawer.classList.toggle('hidden', !open);
  touchOptionsBtn.classList.toggle('active', open);
  touchOptionsBtn.setAttribute('aria-expanded', String(open));
};

for (const btn of touchCommands) {
  btn.addEventListener('click', () => {
    runtime.queuePointer('pointerpressed', -105, Number(btn.dataset.touchCommand));
  });
}
touchOptionsBtn.addEventListener('click', () => setTouchOptionsOpen(!touchOptionsOpen));
canvas.addEventListener('pointerdown', () => {
  if (touchOptionsOpen) setTouchOptionsOpen(false);
});

let gestureTimer: ReturnType<typeof setTimeout> | null = null;
attachCanvasTouch({
  canvas,
  runtime,
  isTouchToKeyEnabled: () => touchToKey,
  onGestureFeedback: (label) => {
    if (gestureTimer) clearTimeout(gestureTimer);
    if (!label) {
      gestureBadge.classList.remove('visible');
      return;
    }
    gestureBadge.textContent = label;
    gestureBadge.classList.add('visible');
    gestureTimer = setTimeout(() => gestureBadge.classList.remove('visible'), 900);
  },
});

const keymapModal = createKeymapModal(
  document.getElementById('keymap-modal')!,
  () => keyBindings,
  (next) => {
    keyBindings = next;
    codeLookup = buildCodeLookup(next);
    showToast('Đã lưu keymap mới!');
  }
);

const guideModal = renderModGuideModal(document.getElementById('guide-modal')!);

const toggleMute = () => {
  muted = !muted;
  localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
  runtime.setMuted(muted);
  muteBtn.classList.toggle('active', muted);
  muteBtn.textContent = muted ? '🔇' : '🔊';
  syncLauncherSoundButton();
};

syncLauncherSoundButton();

let activeProfileId = 'default';
let localProfiles: LocalProfileSummary[] = [{ id: 'default', name: 'Mặc định', updatedAt: '', recordCount: 0 }];

const doExportSave = async () => {
  const appId = runtime.getAppId();
  if (!appId) {
    showToast('Game chưa khởi động xong.');
    return;
  }
  await saveActiveProfileSnapshot(appId);
  const bundle = await exportSaveBundle(appId);
  const count = Object.keys(bundle.records).length;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bolac109-save-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(count > 0 ? `Đã xuất ${count} bản ghi save & map từ IndexedDB!` : 'Đã xuất file save (chưa có dữ liệu chơi).');
};

const CLOUD_AUTOSAVE_MS = 2 * 60 * 1000;
let cloudBusy = false;
let startupCheckDone = false;

async function withCloudBusy(task: () => Promise<void>): Promise<void> {
  if (cloudBusy) return;
  cloudBusy = true;
  settingsModal.refresh();
  try {
    await task();
  } catch (err) {
    showToast(err instanceof CloudError ? err.message : 'Lỗi lưu trữ online.');
  } finally {
    cloudBusy = false;
    settingsModal.refresh();
  }
}

/** Uploads the current save unless it matches what this device last synced. Returns false when nothing was sent. */
async function uploadIfChanged(force: boolean): Promise<boolean> {
  const appId = runtime.getAppId();
  if (!getSession() || !appId) return false;
  const bundle = await exportSaveBundle(appId);
  if (!force && getSyncState()?.hash === (await hashBundle(bundle))) return false;
  await pushSave(bundle);
  return true;
}

/** Replaces the local game data with the server copy and restarts the game to load it. */
async function applyServerSave(bundle: SaveFileBundle, updatedAt: string | null): Promise<void> {
  const session = getSession();
  if (!session) return;
  setSyncState({ user: session.user, hash: await hashBundle(bundle), updatedAt: updatedAt ?? new Date().toISOString() });
  await queuePendingImport({ kind: 'json', bundle, replaceAll: true });
  showToast('Đang nạp save từ server...');
  reloadSoon(400);
}

/** Offers the server save when another device stored something newer than what this device last synced. */
async function checkServerSaveOnStartup(): Promise<void> {
  if (startupCheckDone || !getSession()) return;
  startupCheckDone = true;
  try {
    const remote = await pullSave();
    const synced = getSyncState();
    if (!remote.bundle || !remote.updatedAt || (synced && Date.parse(remote.updatedAt) <= Date.parse(synced.updatedAt))) return;
    const when = new Date(remote.updatedAt).toLocaleString('vi-VN');
    if (window.confirm(`Server có bản lưu mới hơn (lúc ${when}). Tải về và chơi tiếp từ bản đó?`)) {
      await applyServerSave(remote.bundle, remote.updatedAt);
    }
  } catch (err) {
    console.warn('[cloud] startup check failed:', err);
  }
}

setInterval(() => {
  if (!getSession() || cloudBusy) return;
  void uploadIfChanged(false).catch((err) => console.warn('[cloud] autosave failed:', err));
}, CLOUD_AUTOSAVE_MS);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && getSession() && !cloudBusy) {
    void uploadIfChanged(false).catch(() => {});
  }
});
const settingsModal = createSettingsModal(document.getElementById('settings-modal')!, {
  getRatio: () => screenRatio,
  getQuality: () => qualityMode,
  getTouchToKey: () => touchToKey,
  getOpacity: () => padOpacity,
  getMuted: () => muted,
  getProfiles: () => localProfiles,
  getActiveProfileId: () => activeProfileId,
  onRatioChange: (nextRatio) => {
    if (nextRatio === screenRatio) return;
    localStorage.setItem(RATIO_STORAGE_KEY, nextRatio);
    showToast(`Đang chuyển màn hình sang ${nextRatio}...`);
    reloadSoon(250);
  },
  onQualityChange: (nextQuality) => {
    if (nextQuality === qualityMode) return;
    localStorage.setItem(QUALITY_STORAGE_KEY, nextQuality);
    showToast(nextQuality === 'smooth' ? 'Đang chuyển sang chế độ Ưu tiên mượt...' : 'Đang chuyển sang chế độ Góc nhìn rộng (HD)...');
    reloadSoon(250);
  },
  onFullscreen: async () => {
    try {
      if (!document.fullscreenElement) {
        await stageWrapper.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.warn('Fullscreen failed:', err);
    }
  },
  onToggleTouchToKey: () => {
    touchToKey = !touchToKey;
    localStorage.setItem(TOUCH_KEY_STORAGE_KEY, String(touchToKey));
    handheldShell.classList.toggle('direct-touch-ui', !touchToKey);
    runtime.queuePointer('pointerpressed', -103, touchToKey ? 0 : 1);
    setTimeout(fitCanvasToBezel, 40);
    showToast(touchToKey ? 'Touch-to-Key: Vuốt để di chuyển, chạm để OK' : 'Chạm trực tiếp: Kéo bản đồ & nhấn nút trên màn hình');
  },
  onToggleMute: toggleMute,
  onOpacityChange: (val) => {
    padOpacity = val;
    document.documentElement.style.setProperty('--pad-opacity', String(padOpacity));
    localStorage.setItem(OPACITY_STORAGE_KEY, String(padOpacity));
  },
  onOpenModGuide: () => guideModal.open(),
  onOpenKeymap: () => keymapModal.open(),
  onExportSave: () => void doExportSave(),
  onImportSave: () => {
    importInput.value = '';
    importInput.click();
  },
  onSwitchProfile: (targetId) => {
    void (async () => {
      try {
        await switchToProfile(targetId, runtime.getAppId());
        showToast('Đang chuyển tài khoản & nạp save...');
        reloadSoon(300);
      } catch (err: any) {
        showToast(err?.message || 'Lỗi chuyển tài khoản.');
      }
    })();
  },
  onCreateProfile: (name) => {
    void (async () => {
      try {
        await createProfileAndSwitch(name, runtime.getAppId());
        showToast(`Đã tạo tài khoản "${name}", đang tải...`);
        reloadSoon(300);
      } catch (err: any) {
        showToast(err?.message || 'Không tạo được tài khoản.');
      }
    })();
  },
  getCloud: () => ({ user: getSession()?.user ?? null, lastSync: getSyncState()?.updatedAt ?? null, busy: cloudBusy }),
  onCloudLogin: (user, pass) => void withCloudBusy(async () => afterSignIn(await cloudLogin(user, pass))),
  onCloudRegister: (user, pass) =>
    void withCloudBusy(async () => {
      let session: CloudSession;
      try {
        session = await cloudRegister(user, pass);
      } catch (err) {
        if (!(err instanceof CloudError && err.needInvite)) throw err;
        const invite = window.prompt('Server yêu cầu mã mời để đăng ký. Nhập mã mời:');
        if (!invite) return;
        session = await cloudRegister(user, pass, invite);
      }
      showToast(`Đã tạo tài khoản "${session.user}".`);
      await afterSignIn(session);
    }),
  onCloudSave: () =>
    void withCloudBusy(async () => {
      const uploaded = await uploadIfChanged(true);
      showToast(uploaded ? 'Đã lưu save & bản đồ lên server!' : 'Game chưa khởi động xong.');
    }),
  onCloudLoad: () =>
    void withCloudBusy(async () => {
      const remote = await pullSave();
      if (!remote.bundle) {
        showToast('Server chưa có bản lưu cho tài khoản này.');
        return;
      }
      const when = remote.updatedAt ? new Date(remote.updatedAt).toLocaleString('vi-VN') : '';
      if (window.confirm(`Thay dữ liệu chơi trên máy này bằng bản trên server (${when})?`)) {
        await applyServerSave(remote.bundle, remote.updatedAt);
      }
    }),
  onCloudLogout: () =>
    void withCloudBusy(async () => {
      if (!window.confirm('Đăng xuất tài khoản online? Tiến trình sẽ được lưu lên server trước khi đăng xuất.')) return;
      try {
        await uploadIfChanged(false);
      } catch (err) {
        if (!window.confirm('Không lưu được lên server. Vẫn đăng xuất?')) throw err;
      }
      cloudLogout();
      showToast('Đã đăng xuất.');
    }),
});

/** After login or sign-up: load the account's server save, or seed it from this device / a fresh start. */
async function afterSignIn(session: CloudSession): Promise<void> {
  startupCheckDone = true;
  const remote = await pullSave();
  if (remote.bundle) {
    const when = remote.updatedAt ? new Date(remote.updatedAt).toLocaleString('vi-VN') : '';
    if (window.confirm(`Tải tiến trình của "${session.user}" đã lưu trên server (${when})? Dữ liệu chơi trên máy này sẽ được thay thế.`)) {
      await applyServerSave(remote.bundle, remote.updatedAt);
      return;
    }
    showToast(`Đã đăng nhập "${session.user}". Lần lưu tới sẽ ghi đè bản trên server.`);
    return;
  }
  const appId = runtime.getAppId();
  const keepLocal = window.confirm(
    `Tài khoản "${session.user}" chưa có dữ liệu trên server.\nOK: dùng tiến trình đang có trên máy này.\nHủy: bắt đầu mới từ đầu.`
  );
  if (!keepLocal && appId) {
    const fresh: SaveFileBundle = { format: 'bolac-rms-v1', exportedAt: new Date().toISOString(), appId, records: {} };
    await pushSave(fresh);
    await applyServerSave(fresh, getSyncState()?.updatedAt ?? null);
    return;
  }
  const uploaded = await uploadIfChanged(true);
  showToast(uploaded ? `Đã đăng nhập "${session.user}" và lưu tiến trình hiện tại lên server.` : `Đã đăng nhập "${session.user}".`);
}

void ensureDefaultProfile().then((res) => {
  activeProfileId = res.activeId;
  localProfiles = res.profiles;
  settingsModal.refresh();
});

// PC Keyboard listener
window.addEventListener('keydown', (e) => {
  if (keymapModal.isOpen() || gameInfoDialog.open) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  const action = codeLookup.get(e.code);
  if (!action) return;
  e.preventDefault();
  if (!e.repeat) {
    runtime.pressAction(action, `kbd:${e.code}`);
  }
});

window.addEventListener('keyup', (e) => {
  if (keymapModal.isOpen()) return;
  const action = codeLookup.get(e.code);
  if (!action) return;
  e.preventDefault();
  runtime.releaseAction(action, `kbd:${e.code}`);
});

window.addEventListener('blur', () => {
  runtime.releaseAllForSourcePrefix('kbd:');
});

// Topbar quick controls
speedBtn.addEventListener('click', () => {
  speedPercent = speedPercent === 100 ? 150 : speedPercent === 150 ? 200 : 100;
  localStorage.setItem(SPEED_STORAGE_KEY, String(speedPercent));
  speedBtn.textContent = speedLabel(speedPercent);
  speedBtn.classList.toggle('active', speedPercent > 100);
  runtime.queuePointer('pointerpressed', -102, speedPercent);
  showToast(`Tốc độ game: ${speedPercent === 100 ? '1× (Chuẩn)' : speedPercent === 150 ? '1.5× (Nhanh mượt)' : '2× (Siêu tốc)'}`);
});

muteBtn.addEventListener('click', () => {
  toggleMute();
  settingsModal.refresh();
});

padsBtn?.addEventListener('click', () => {
  showDesktopPads = !showDesktopPads;
  localStorage.setItem(DESKTOP_PADS_STORAGE_KEY, String(showDesktopPads));
  padsBtn.classList.toggle('active', showDesktopPads);
  handheldShell.classList.toggle('desktop-no-pads', !showDesktopPads);
  setTimeout(fitCanvasToBezel, 40);
});

numpadBtn.addEventListener('click', () => {
  showNumpad = !showNumpad;
  localStorage.setItem(NUMPAD_STORAGE_KEY, String(showNumpad));
  numpadBtn.classList.toggle('active', showNumpad);
  handheldShell.classList.toggle('compact-right', !showNumpad);
  if (showNumpad && !showDesktopPads && window.innerWidth > 920) {
    showDesktopPads = true;
    localStorage.setItem(DESKTOP_PADS_STORAGE_KEY, 'true');
    padsBtn?.classList.add('active');
    handheldShell.classList.remove('desktop-no-pads');
  }
  setTimeout(fitCanvasToBezel, 40);
});

document.getElementById('btn-settings')!.addEventListener('click', () => settingsModal.open());
document.getElementById('btn-mod-quick')?.addEventListener('click', () => guideModal.open());

document.getElementById('btn-launcher-settings')?.addEventListener('click', () => settingsModal.open());
launcherSoundBtn.addEventListener('click', toggleMute);
document.getElementById('btn-launcher-about')?.addEventListener('click', () => launcherAbout.classList.remove('hidden'));
launcherAbout.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  if (target === launcherAbout || target.closest('[data-close-about]')) launcherAbout.classList.add('hidden');
});

async function enterMobileFullscreen(): Promise<void> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
  } catch {
    // Fullscreen is optional; the game remains playable in the browser viewport.
  }
  try {
    await (screen.orientation as { lock?: (orientation: string) => Promise<void> })?.lock?.('landscape');
  } catch {
    // Orientation lock requires browser support and is commonly limited to fullscreen.
  }
}

let gameStarted = false;
document.getElementById('btn-start-game')?.addEventListener('click', () => {
  if (gameStarted) return;
  gameStarted = true;
  launcherScreen.classList.add('hidden');
  startBootTimer();
  void (async () => {
    await enterMobileFullscreen();
    void runtime.boot();
  })();
});

document.getElementById('btn-fullscreen')?.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      await (screen.orientation as { lock?: (o: string) => Promise<void> })?.lock?.('landscape')?.catch(() => {});
    } else {
      await document.exitFullscreen();
    }
  } catch {
    showToast('Trình duyệt không hỗ trợ khóa toàn màn hình.');
  }
});

importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0];
  if (!file) return;
  try {
    if (file.name.toLowerCase().endsWith('.zip')) {
      const bytes = await file.arrayBuffer();
      await queuePendingImport({ kind: 'zip', bytes });
    } else {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed?.format !== 'bolac-rms-v1' || !parsed?.appId || typeof parsed?.records !== 'object') {
        throw new Error('File save không đúng định dạng bolac-rms-v1.');
      }
      await queuePendingImport({ kind: 'json', bundle: parsed });
    }
    showToast('Đã nạp file save, đang khởi động lại game...');
    reloadSoon(450);
  } catch (err: any) {
    showToast(err?.message || 'Lỗi đọc file save!');
  }
});
