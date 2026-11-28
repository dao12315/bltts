import './styles.css';
import { buildCodeLookup, loadKeyBindings } from './controls/keymap';
import { attachCanvasTouch, attachVirtualKeypad } from './controls/touchInput';
import { J2meRuntime } from './emulator/j2meRuntime';
import { exportSaveBundle, queuePendingImport } from './emulator/saveManager';
import type { J2meAction, KeyBindings, ScreenRatioMode } from './types';
import { createKeymapModal, renderModGuideModal } from './ui/modals';

const RATIO_STORAGE_KEY = 'bolac.screenRatio.v1';
const MUTE_STORAGE_KEY = 'bolac.muted.v1';
const OPACITY_STORAGE_KEY = 'bolac.padOpacity.v1';
const TOUCH_KEY_STORAGE_KEY = 'bolac.touchToKey.v1';

function loadScreenRatio(): ScreenRatioMode {
  const val = localStorage.getItem(RATIO_STORAGE_KEY);
  return val === '320x240' ? '320x240' : '240x320';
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
let muted = loadBool(MUTE_STORAGE_KEY, false);
let touchToKey = loadBool(TOUCH_KEY_STORAGE_KEY, true);
let padOpacity = loadOpacity();
let keyBindings: KeyBindings = loadKeyBindings();
let codeLookup = buildCodeLookup(keyBindings);
let hideNumpadMobile = false;
let compactPadDesktop = false;

appRoot.innerHTML = `
  <header class="topbar">
    <div class="brand">
      <img id="game-icon" class="brand-icon" alt="Game Icon" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=" />
      <div class="brand-text">
        <div id="game-title" class="brand-title">Bộ Lạc Thời Tiền Sử (v1.0.9)</div>
        <div class="status-line">
          <span id="status-dot" class="status-dot"></span>
          <span id="status-text">Đang khởi tạo...</span>
        </div>
      </div>
    </div>

    <div class="toolbar-actions">
      <div class="tool-group" title="Tỷ lệ & Màn hình">
        <button type="button" class="tb-btn ${screenRatio === '240x320' ? 'active' : ''}" data-ratio="240x320">240×320</button>
        <button type="button" class="tb-btn ${screenRatio === '320x240' ? 'active' : ''}" data-ratio="320x240">320×240</button>
        <button type="button" class="tb-btn" id="btn-fullscreen" title="Toàn màn hình">⛶ Full</button>
      </div>

      <button type="button" class="tb-btn pill ${touchToKey ? 'active' : ''}" id="btn-touch-key" title="Vuốt màn hình = 4 hướng, Chạm = OK">
        👆 Touch-to-Key: ${touchToKey ? 'Bật' : 'Tắt'}
      </button>

      <button type="button" class="tb-btn pill ${muted ? 'active' : ''}" id="btn-mute">
        ${muted ? '🔇 Đã tắt tiếng' : '🔊 Âm thanh'}
      </button>

      <button type="button" class="tb-btn pill" id="btn-toggle-numpad" title="Ẩn/hiện bàn phím số">⌨️ Phím số</button>
      <button type="button" class="tb-btn pill" id="btn-keymap">🎮 Đổi phím</button>
      <button type="button" class="tb-btn pill" id="btn-mod-guide">⚡ Phím Mod</button>

      <div class="tool-group">
        <button type="button" class="tb-btn" id="btn-export-save" title="Xuất file save từ IndexedDB">💾 Export</button>
        <button type="button" class="tb-btn" id="btn-import-save" title="Nhập file save (.json hoặc .zip)">📂 Import</button>
        <input type="file" id="import-file-input" accept=".json,.zip" hidden />
      </div>

      <label class="opacity-control" title="Độ mờ nút ảo">
        <span>Mờ nút</span>
        <input type="range" id="pad-opacity-slider" min="20" max="100" value="${Math.round(padOpacity * 100)}" />
      </label>
    </div>
  </header>

  <main class="stage-wrapper" id="stage-wrapper">
    <section class="handheld-shell" id="handheld-shell">
      <div class="pad-cluster pad-left" id="pad-left">
        <span class="cluster-label">Điều hướng & Phím mềm</span>
        <div class="softkeys-row">
          <button type="button" class="vkey vkey-soft" data-action="SOFT_LEFT">L <small>Trái</small></button>
          <button type="button" class="vkey vkey-soft" data-action="SOFT_RIGHT">R <small>Menu</small></button>
        </div>
        <div class="dpad-grid">
          <div class="vkey-spacer"></div>
          <button type="button" class="vkey" data-action="UP" aria-label="Lên">▲</button>
          <div class="vkey-spacer"></div>
          <button type="button" class="vkey" data-action="LEFT" aria-label="Trái">◀</button>
          <button type="button" class="vkey vkey-ok" data-action="FIRE" aria-label="OK">OK</button>
          <button type="button" class="vkey" data-action="RIGHT" aria-label="Phải">▶</button>
          <div class="vkey-spacer"></div>
          <button type="button" class="vkey" data-action="DOWN" aria-label="Xuống">▼</button>
          <div class="vkey-spacer"></div>
        </div>
      </div>

      <div class="screen-bezel" id="screen-bezel">
        <div class="canvas-holder" id="canvas-holder">
          <canvas id="j2me-display" width="240" height="320" tabindex="0"></canvas>
        </div>
        <div id="gesture-badge" class="gesture-badge"></div>
        <div id="loading-overlay" class="loading-overlay">
          <div class="spinner"></div>
          <div class="loading-title" id="loading-title">Đang nạp J2ME Runtime...</div>
          <div class="loading-bar-track"><div id="loading-bar-fill" class="loading-bar-fill"></div></div>
          <div class="loading-timer" id="loading-timer">0.0s</div>
          <div class="loading-sub" id="loading-sub">Lần đầu mở trang sẽ tải OpenJDK WebAssembly từ CheerpJ CDN; các lần sau cache trình duyệt sẽ nhanh hơn nhiều.</div>
        </div>
      </div>

      <div class="pad-cluster pad-right" id="pad-right">
        <span class="cluster-label">Phím số J2ME</span>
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
    </section>
  </main>

  <div id="keymap-modal" class="modal-backdrop hidden"></div>
  <div id="guide-modal" class="modal-backdrop hidden"></div>
  <div id="toast" class="toast"></div>
`;

document.documentElement.style.setProperty('--pad-opacity', String(padOpacity));

const canvas = document.getElementById('j2me-display') as HTMLCanvasElement;
const canvasHolder = document.getElementById('canvas-holder') as HTMLElement;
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
const toastEl = document.getElementById('toast') as HTMLElement;

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 2600);
}

/**
 * Scales the J2ME canvas inside its bezel while preserving aspect ratio
 * and crisp pixelated rendering across Desktop and Mobile.
 */
function fitCanvasToBezel(): void {
  const cw = canvas.width || 240;
  const ch = canvas.height || 320;
  const availW = canvasHolder.clientWidth;
  const availH = canvasHolder.clientHeight;
  if (availW <= 0 || availH <= 0) return;

  const rawScale = Math.min(availW / cw, availH / ch);
  // Snap to integer scale on desktop when >= 2x for razor-sharp pixels, else smooth fit
  const scale = rawScale >= 2 && window.innerWidth > 920 ? Math.floor(rawScale) : rawScale;
  canvas.style.width = `${Math.max(1, Math.floor(cw * scale))}px`;
  canvas.style.height = `${Math.max(1, Math.floor(ch * scale))}px`;
}

const resizeObserver = new ResizeObserver(() => fitCanvasToBezel());
resizeObserver.observe(canvasHolder);
window.addEventListener('resize', () => requestAnimationFrame(fitCanvasToBezel));
window.addEventListener('orientationchange', () => setTimeout(fitCanvasToBezel, 80));
document.addEventListener('fullscreenchange', () => setTimeout(fitCanvasToBezel, 60));

function highlightActiveKeys(active: Set<J2meAction>): void {
  const buttons = handheldShell.querySelectorAll<HTMLElement>('[data-action]');
  for (const btn of buttons) {
    const act = btn.dataset.action as J2meAction;
    btn.classList.toggle('active', active.has(act));
  }
}

const bootStart = performance.now();
const bootTimer = setInterval(() => {
  loadingTimerEl.textContent = `${((performance.now() - bootStart) / 1000).toFixed(1)}s`;
}, 100);

const runtime = new J2meRuntime({
  canvas,
  screenRatio,
  muted,
  onStatus: (st) => {
    statusDot.className = `status-dot ${st.phase === 'running' ? 'running' : st.phase === 'error' ? 'error' : ''}`;
    const rmsNote = st.rmsFiles && st.rmsFiles.length > 0 ? ` • Save IDB (${st.rmsFiles.length})` : '';
    statusText.textContent = `${st.message}${rmsNote}`;
    loadingTitle.textContent = st.message;
    if (typeof st.progress === 'number') {
      loadingBarFill.style.width = `${st.progress}%`;
    }
    if (st.phase === 'running') {
      clearInterval(bootTimer);
      loadingOverlay.classList.add('hidden');
      fitCanvasToBezel();
    } else if (st.phase === 'error') {
      clearInterval(bootTimer);
      loadingOverlay.classList.remove('hidden');
    }
  },
  onCanvasSize: () => {
    clearInterval(bootTimer);
    loadingOverlay.classList.add('hidden');
    fitCanvasToBezel();
  },
  onTitle: (title) => {
    gameTitleEl.textContent = `${title} (v1.0.9)`;
  },
  onIcon: (url) => {
    gameIconEl.src = url;
  },
  onActiveActionsChange: highlightActiveKeys,
});

// Attach virtual keypad & canvas touch
attachVirtualKeypad({ root: handheldShell, runtime });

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

// Modals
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

// PC Keyboard listener
window.addEventListener('keydown', (e) => {
  if (keymapModal.isOpen()) return;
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

// Toolbar buttons
document.querySelectorAll<HTMLButtonElement>('[data-ratio]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const nextRatio = btn.dataset.ratio as ScreenRatioMode;
    if (nextRatio === screenRatio) return;
    localStorage.setItem(RATIO_STORAGE_KEY, nextRatio);
    showToast(`Đang chuyển màn hình sang ${nextRatio}...`);
    setTimeout(() => location.reload(), 250);
  });
});

document.getElementById('btn-fullscreen')!.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await stageWrapper.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (err) {
    console.warn('Fullscreen failed:', err);
  }
});

const touchKeyBtn = document.getElementById('btn-touch-key') as HTMLButtonElement;
touchKeyBtn.addEventListener('click', () => {
  touchToKey = !touchToKey;
  localStorage.setItem(TOUCH_KEY_STORAGE_KEY, String(touchToKey));
  touchKeyBtn.classList.toggle('active', touchToKey);
  touchKeyBtn.textContent = `👆 Touch-to-Key: ${touchToKey ? 'Bật' : 'Tắt'}`;
  showToast(touchToKey ? 'Touch-to-Key: Vuốt để di chuyển, chạm để OK' : 'Chạm trực tiếp gửi Pointer J2ME');
});

const muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
muteBtn.addEventListener('click', () => {
  muted = !muted;
  localStorage.setItem(MUTE_STORAGE_KEY, String(muted));
  runtime.setMuted(muted);
  muteBtn.classList.toggle('active', muted);
  muteBtn.textContent = muted ? '🔇 Đã tắt tiếng' : '🔊 Âm thanh';
});

document.getElementById('btn-toggle-numpad')!.addEventListener('click', () => {
  if (window.innerWidth <= 920) {
    hideNumpadMobile = !hideNumpadMobile;
    handheldShell.classList.toggle('hide-numpad', hideNumpadMobile);
  } else {
    compactPadDesktop = !compactPadDesktop;
    handheldShell.classList.toggle('compact-pad', compactPadDesktop);
  }
  setTimeout(fitCanvasToBezel, 50);
});

document.getElementById('btn-keymap')!.addEventListener('click', () => keymapModal.open());
document.getElementById('btn-mod-guide')!.addEventListener('click', () => guideModal.open());

const opacitySlider = document.getElementById('pad-opacity-slider') as HTMLInputElement;
opacitySlider.addEventListener('input', () => {
  padOpacity = Number(opacitySlider.value) / 100;
  document.documentElement.style.setProperty('--pad-opacity', String(padOpacity));
  localStorage.setItem(OPACITY_STORAGE_KEY, String(padOpacity));
});

// Save Export / Import
document.getElementById('btn-export-save')!.addEventListener('click', async () => {
  const appId = runtime.getAppId();
  if (!appId) {
    showToast('Game chưa khởi động xong.');
    return;
  }
  const bundle = await exportSaveBundle(appId);
  const count = Object.keys(bundle.records).length;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bolac109-save-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(count > 0 ? `Đã xuất ${count} bản ghi save từ IndexedDB!` : 'Đã xuất file save (chưa có dữ liệu chơi).');
});

const importInput = document.getElementById('import-file-input') as HTMLInputElement;
document.getElementById('btn-import-save')!.addEventListener('click', () => {
  importInput.value = '';
  importInput.click();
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
    setTimeout(() => location.reload(), 450);
  } catch (err: any) {
    showToast(err?.message || 'Lỗi đọc file save!');
  }
});

// Boot the emulator
void runtime.boot();
