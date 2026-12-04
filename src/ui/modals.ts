import {
  ACTION_META,
  DEFAULT_KEY_BINDINGS,
  formatKeyCode,
  saveKeyBindings,
} from '../controls/keymap';
import type { J2meAction, KeyBindings, LocalProfileSummary, QualityMode } from '../types';

export interface KeymapModalController {
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
}

export function createKeymapModal(
  container: HTMLElement,
  getBindings: () => KeyBindings,
  onUpdate: (next: KeyBindings) => void
): KeymapModalController {
  let listening: { action: J2meAction; slot: number } | null = null;
  let openState = false;

  const render = () => {
    const bindings = getBindings();
    const rowsHtml = ACTION_META.map((meta) => {
      const codes = bindings[meta.action] ?? [];
      const chip0 = codes[0] ?? '';
      const chip1 = codes[1] ?? '';
      const is0 = listening?.action === meta.action && listening?.slot === 0;
      const is1 = listening?.action === meta.action && listening?.slot === 1;
      return `
        <div class="keymap-row">
          <span>${meta.label}</span>
          <div class="keymap-keys">
            <button type="button" class="key-chip ${is0 ? 'listening' : ''}" data-bind-action="${meta.action}" data-bind-slot="0">
              ${is0 ? 'Nhấn phím...' : formatKeyCode(chip0)}
            </button>
            <button type="button" class="key-chip ${is1 ? 'listening' : ''}" data-bind-action="${meta.action}" data-bind-slot="1">
              ${is1 ? 'Nhấn phím...' : formatKeyCode(chip1)}
            </button>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Cấu hình phím">
        <div class="modal-header">
          <h2>Cấu hình bàn phím PC (Keymap)</h2>
          <button type="button" class="modal-close" data-close-modal>✕</button>
        </div>
        <div class="modal-body">
          <p style="margin:0 0 12px;color:var(--text-muted);font-size:0.82rem;">
            Nhấn vào ô phím bất kỳ rồi nhấn phím mới trên bàn phím để gán lại. Nhấn <span class="kbd-tag">Esc</span> để hủy chọn.
          </p>
          <div class="keymap-list">${rowsHtml}</div>
        </div>
        <div class="modal-footer">
          <button type="button" class="tb-btn pill" data-reset-keymap>Khôi phục mặc định</button>
          <button type="button" class="tb-btn active" data-close-modal>Xong</button>
        </div>
      </div>
    `;
  };

  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (!openState || !listening) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.code === 'Escape') {
      listening = null;
      render();
      return;
    }

    const next = structuredClone(getBindings());
    // Remove this physical key from any other slot to avoid conflicts
    for (const act of Object.keys(next) as J2meAction[]) {
      next[act] = next[act].map((c) => (c === e.code ? '' : c));
    }
    const arr = next[listening.action];
    while (arr.length <= listening.slot) arr.push('');
    arr[listening.slot] = e.code;

    saveKeyBindings(next);
    onUpdate(next);
    listening = null;
    render();
  };

  container.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target === container || target.closest('[data-close-modal]')) {
      close();
      return;
    }
    if (target.closest('[data-reset-keymap]')) {
      const fresh = structuredClone(DEFAULT_KEY_BINDINGS);
      saveKeyBindings(fresh);
      onUpdate(fresh);
      listening = null;
      render();
      return;
    }
    const chip = target.closest<HTMLElement>('[data-bind-action]');
    if (chip) {
      const action = chip.dataset.bindAction as J2meAction;
      const slot = Number(chip.dataset.bindSlot ?? '0');
      listening = { action, slot };
      render();
    }
  });

  const open = () => {
    openState = true;
    listening = null;
    render();
    container.classList.remove('hidden');
    window.addEventListener('keydown', onWindowKeyDown, true);
  };

  const close = () => {
    openState = false;
    listening = null;
    container.classList.add('hidden');
    window.removeEventListener('keydown', onWindowKeyDown, true);
  };

  return {
    open,
    close,
    isOpen: () => openState,
  };
}

export function renderModGuideModal(container: HTMLElement): { open: () => void; close: () => void } {
  container.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="Hướng dẫn phím Mod">
      <div class="modal-header">
        <h2>Hướng dẫn Mod & Phím tắt (Bộ Lạc 1.0.9)</h2>
        <button type="button" class="modal-close" data-close-guide>✕</button>
      </div>
      <div class="modal-body">
        <div class="guide-section">
          <h3>1. Phím mở Menu Mod & Xác nhận (từ mã nguồn ModControls / UnlockPrompt)</h3>
          <table class="guide-table">
            <thead>
              <tr><th>Thao tác</th><th>Phím J2ME</th><th>Phím PC mặc định</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>Mở Menu Tạm dừng / Mod</td>
                <td>Phím mềm Phải <span class="kbd-tag">R</span> / <span class="kbd-tag">#</span></td>
                <td><span class="kbd-tag">E</span> / <span class="kbd-tag">F2</span> / <span class="kbd-tag">X</span></td>
              </tr>
              <tr>
                <td>Kích hoạt Mod (trong Pause Menu)</td>
                <td>Chọn <b>Bật cheat</b> / <b>Cheat</b> bằng <span class="kbd-tag">OK</span> hoặc <span class="kbd-tag">5</span></td>
                <td><span class="kbd-tag">Enter</span> / <span class="kbd-tag">5</span></td>
              </tr>
              <tr>
                <td>Xác nhận UnlockPrompt (mở khóa giới hạn)</td>
                <td><span class="kbd-tag">L</span> / <span class="kbd-tag">*</span> / <span class="kbd-tag">OK</span> / <span class="kbd-tag">5</span> (Bỏ qua: <span class="kbd-tag">R</span> / <span class="kbd-tag">#</span>)</td>
                <td><span class="kbd-tag">Q</span> / <span class="kbd-tag">Enter</span> / <span class="kbd-tag">Z</span></td>
              </tr>
              <tr>
                <td>Đóng thông báo CheatNotice</td>
                <td><span class="kbd-tag">OK</span> / <span class="kbd-tag">5</span> / <span class="kbd-tag">L</span></td>
                <td><span class="kbd-tag">Enter</span> / <span class="kbd-tag">Q</span></td>
              </tr>
              <tr>
                <td>Quay lại menu trước</td>
                <td>Phím mềm Phải <span class="kbd-tag">R</span> / <span class="kbd-tag">#</span></td>
                <td><span class="kbd-tag">E</span> / <span class="kbd-tag">F2</span> / <span class="kbd-tag">X</span></td>
              </tr>
              <tr>
                <td>Bật nhạc nền MP3 (<code>promax.mp3</code>)</td>
                <td>Tùy chọn (Options) → <b>Chọn nhạc</b> → <b>ProMax</b></td>
                <td>Điều hướng <span class="kbd-tag">↑↓</span> + <span class="kbd-tag">Enter</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="guide-section">
          <h3>2. Các nhóm tính năng Mod (GroupedCheat)</h3>
          <table class="guide-table">
            <tbody>
              <tr><td><b>Tốc độ game</b></td><td>Tăng tốc độ chạy game (×1 / ×2)</td></tr>
              <tr><td><b>Tài nguyên</b></td><td>Vô hạn tài nguyên, nhân số lượng tài nguyên (×1 → ×5), thêm thú (Lợn rừng / Hươu)</td></tr>
              <tr><td><b>Dân làng</b></td><td>Thêm dân mình, thêm trẻ em, thêm dân địch, trẻ em lớn ngay, giới hạn dân (tới 100)</td></tr>
              <tr><td><b>Dụng cụ & Vũ khí</b></td><td>Thêm vũ khí, bẫy (lưới / lò xo / hầm), Combo ×99, tối ưu sức mạnh & tự trang bị</td></tr>
              <tr><td><b>Công trình</b></td><td>Xong công trình ngay, xây nhanh, thêm công trình không giới hạn, onehit công trình</td></tr>
              <tr><td><b>Vippro</b></td><td>Onehit, Bất tử, Mở toàn bộ bản đồ</td></tr>
            </tbody>
          </table>
        </div>
        <div class="guide-section" style="margin-bottom:0;">
          <h3>3. Chơi bằng cảm ứng trực tiếp trên màn hình</h3>
          <p style="margin:0;color:var(--text-muted);font-size:0.82rem;">
            Game gốc chỉ dùng phím cứng nên chế độ <b>Touch-to-Key</b> được bật sẵn: <b>Vuốt</b> trực tiếp trên màn hình game để di chuyển 4 hướng, <b>chạm góc dưới trái</b> để bấm <b>L</b>, <b>chạm góc dưới phải</b> để bấm <b>R (Menu/Thoát)</b>, <b>chạm giữa</b> để bấm <b>OK</b>.
          </p>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="tb-btn active" data-close-guide>Đóng</button>
      </div>
    </div>
  `;

  const open = () => container.classList.remove('hidden');
  const close = () => container.classList.add('hidden');

  container.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target === container || target.closest('[data-close-guide]')) {
      close();
    }
  });

  return { open, close };
}

export interface SettingsModalOptions {
  getRatio: () => 'auto' | '240x320' | '320x240';
  getQuality: () => QualityMode;
  getTouchToKey: () => boolean;
  getOpacity: () => number;
  getMuted: () => boolean;
  getProfiles: () => LocalProfileSummary[];
  getActiveProfileId: () => string;
  onRatioChange: (ratio: 'auto' | '240x320' | '320x240') => void;
  onQualityChange: (quality: QualityMode) => void;
  onFullscreen: () => void;
  onToggleTouchToKey: () => void;
  onToggleMute: () => void;
  onOpacityChange: (val: number) => void;
  onOpenModGuide: () => void;
  onOpenKeymap: () => void;
  onExportSave: () => void;
  onImportSave: () => void;
  onSwitchProfile: (id: string) => void;
  onCreateProfile: (name: string) => void;
  getCloud: () => CloudPanelState;
  onCloudLogin: (user: string, pass: string) => void;
  onCloudRegister: (user: string, pass: string) => void;
  onCloudLogout: () => void;
  onCloudSave: () => void;
  onCloudLoad: () => void;
}

export interface CloudPanelState {
  user: string | null;
  lastSync: string | null;
  busy: boolean;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function renderCloudBlock(cloud: CloudPanelState, registerMode: boolean): string {
  const disabled = cloud.busy ? 'disabled' : '';
  if (!cloud.user) {
    const confirmInput = registerMode
      ? `<input id="cloud-pass2" class="profile-select" type="password" autocomplete="new-password" placeholder="Nhập lại mật khẩu" ${disabled} />`
      : '';
    return `
      <div class="setting-block">
        <div class="setting-label">☁️ Tài khoản online (lưu save & bản đồ lên server)</div>
        <div class="profile-row">
          <input id="cloud-user" class="profile-select" autocomplete="username" placeholder="Tài khoản" ${disabled} />
          <input id="cloud-pass" class="profile-select" type="password" autocomplete="${registerMode ? 'new-password' : 'current-password'}" placeholder="Mật khẩu" ${disabled} />
          ${confirmInput}
        </div>
        <div class="setting-row-btns" style="margin-top:8px;">
          ${
            registerMode
              ? `<button type="button" class="tb-btn pill" data-cloud-register ${disabled}>${cloud.busy ? 'Đang xử lý...' : 'Xác nhận đăng ký'}</button>
                 <button type="button" class="tb-btn pill" data-cloud-mode="login" ${disabled}>Quay lại đăng nhập</button>`
              : `<button type="button" class="tb-btn pill" data-cloud-login ${disabled}>${cloud.busy ? 'Đang xử lý...' : 'Đăng nhập'}</button>
                 <button type="button" class="tb-btn pill" data-cloud-mode="register" ${disabled}>Đăng ký mới</button>`
          }
        </div>
        <div class="profile-note">Chưa có tài khoản? Nhập tên (3–32 ký tự, không dấu) và mật khẩu (ít nhất 6 ký tự) rồi bấm "Đăng ký mới". Tiến trình chơi và bản đồ tự tạo sẽ được lưu lên server, chơi tiếp được trên thiết bị khác.</div>
      </div>`;
  }
  const last = cloud.lastSync ? new Date(cloud.lastSync).toLocaleString('vi-VN') : 'chưa lưu lần nào';
  return `
    <div class="setting-block">
      <div class="setting-label">☁️ Tài khoản online: <b>${escapeHtml(cloud.user)}</b></div>
      <div class="setting-row-btns">
        <button type="button" class="tb-btn pill" data-cloud-save ${disabled}>☁️ Lưu lên server</button>
        <button type="button" class="tb-btn pill" data-cloud-load ${disabled}>⬇️ Tải từ server</button>
        <button type="button" class="tb-btn pill" data-cloud-logout ${disabled}>Đăng xuất</button>
      </div>
      <div class="profile-note">Lần lưu gần nhất: ${escapeHtml(last)}. Game tự lưu lên server mỗi 2 phút khi có thay đổi.</div>
    </div>`;
}

export function createSettingsModal(
  container: HTMLElement,
  opts: SettingsModalOptions
): { open: () => void; close: () => void; refresh: () => void } {
  let isOpen = false;

  const render = () => {
    const ratio = opts.getRatio();
    const quality = opts.getQuality();
    const touchKey = opts.getTouchToKey();
    const opacityPct = Math.round(opts.getOpacity() * 100);
    const muted = opts.getMuted();
    const profiles = opts.getProfiles();
    const activeId = opts.getActiveProfileId();
    const profileOptions = profiles
      .map(
        (p) =>
          `<option value="${p.id}" ${p.id === activeId ? 'selected' : ''}>${p.name}${
            p.recordCount > 0 ? ` (${p.recordCount} file)` : ''
          }</option>`
      )
      .join('');

    container.innerHTML = `
      <div class="modal-card settings-card" role="dialog" aria-modal="true" aria-label="Cài đặt">
        <div class="modal-header">
          <h2>⚙️ Cài đặt & Tiện ích</h2>
          <button type="button" class="modal-close" data-close-settings>✕</button>
        </div>
        <div class="modal-body settings-body">
          <div class="setting-block">
            <div class="setting-label">Tỷ lệ & Hiệu năng đồ họa</div>
            <div class="setting-row-btns">
              <button type="button" class="tb-btn pill ${ratio === 'auto' ? 'active' : ''}" data-set-ratio="auto">Tự động (Ngang theo màn)</button>
              <button type="button" class="tb-btn pill ${ratio === '240x320' ? 'active' : ''}" data-set-ratio="240x320">240×320 (Dọc gốc)</button>
              <button type="button" class="tb-btn pill ${ratio === '320x240' ? 'active' : ''}" data-set-ratio="320x240">320×240 (Ngang gốc)</button>
              <button type="button" class="tb-btn pill" data-set-fullscreen>⛶ Toàn màn hình</button>
            </div>
            <div class="setting-row-btns" style="margin-top:8px;">
              <button type="button" class="tb-btn pill ${quality === 'smooth' ? 'active' : ''}" data-set-quality="smooth">🚀 Ưu tiên mượt (FPS cao)</button>
              <button type="button" class="tb-btn pill ${quality === 'hd' ? 'active' : ''}" data-set-quality="hd">🗺️ Góc nhìn rộng (HD)</button>
            </div>
            <div class="profile-note">Chế độ Ưu tiên mượt giảm tải pixel cho CheerpJ giúp kéo bản đồ & di chuyển mượt hơn trên điện thoại.</div>
          </div>

          <div class="setting-block">
            <div class="setting-label">Điều khiển cảm ứng & Âm thanh</div>
            <div class="setting-row-btns">
              <button type="button" class="tb-btn pill ${touchKey ? 'active' : ''}" data-set-touchkey>
                👆 Touch-to-Key: ${touchKey ? 'Bật (Vuốt=D-Pad)' : 'Tắt (Pointer)'}
              </button>
              <button type="button" class="tb-btn pill ${muted ? 'active' : ''}" data-set-mute>
                ${muted ? '🔇 Đang tắt tiếng' : '🔊 Đang bật âm thanh'}
              </button>
            </div>
            <label class="setting-slider-row">
              <span>Độ mờ nút ảo: <b id="settings-opacity-val">${opacityPct}%</b></span>
              <input type="range" id="settings-opacity-input" min="20" max="100" value="${opacityPct}" />
            </label>
          </div>

          <div class="setting-block">
            <div class="setting-label">Mod & Bàn phím PC</div>
            <div class="setting-row-btns">
              <button type="button" class="tb-btn pill" data-open-mod-guide>⚡ Hướng dẫn phím Mod</button>
              <button type="button" class="tb-btn pill" data-open-keymap>🎮 Đổi phím PC (Keymap)</button>
            </div>
          </div>

          ${renderCloudBlock(opts.getCloud(), cloudRegisterMode)}

          <div class="setting-block">
            <div class="setting-label">👤 Tài khoản cục bộ (Lưu tiến trình & Bản đồ)</div>
            <div class="profile-row">
              <select id="profile-select" class="profile-select" aria-label="Chọn tài khoản">${profileOptions}</select>
              <button type="button" class="tb-btn pill" data-create-profile>+ Tạo tài khoản</button>
            </div>
            <div class="profile-note">Mỗi tài khoản lưu riêng save game & danh sách bản đồ tự tạo (<code>BLTSCustomMaps</code>) trong IndexedDB. Dùng Export/Import để chuyển sang thiết bị khác.</div>
          </div>

          <div class="setting-block" style="margin-bottom:0;">
            <div class="setting-label">Sao lưu Save & Bản đồ tự tạo (IndexedDB)</div>
            <div class="setting-row-btns">
              <button type="button" class="tb-btn pill" data-do-export>💾 Export Save & Map</button>
              <button type="button" class="tb-btn pill" data-do-import>📂 Import Save & Map</button>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="tb-btn active" data-close-settings>Đóng</button>
        </div>
      </div>
    `;

    const slider = container.querySelector<HTMLInputElement>('#settings-opacity-input');
    const valEl = container.querySelector<HTMLElement>('#settings-opacity-val');
    slider?.addEventListener('input', () => {
      const pct = Number(slider.value);
      if (valEl) valEl.textContent = `${pct}%`;
      opts.onOpacityChange(pct / 100);
    });

    const profileSel = container.querySelector<HTMLSelectElement>('#profile-select');
    profileSel?.addEventListener('change', () => {
      if (profileSel.value) opts.onSwitchProfile(profileSel.value);
    });

    // Re-rendering replaces the inputs: put back what was typed (passwords only via .value, never into markup).
    const fields: Array<[string, keyof typeof cloudDraft]> = [
      ['#cloud-user', 'user'],
      ['#cloud-pass', 'pass'],
      ['#cloud-pass2', 'pass2'],
    ];
    for (const [selector, key] of fields) {
      const input = container.querySelector<HTMLInputElement>(selector);
      if (!input) continue;
      input.value = cloudDraft[key];
      input.addEventListener('input', () => {
        cloudDraft[key] = input.value;
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') (cloudRegisterMode ? submitCloudRegister : submitCloudLogin)();
      });
    }
    if (opts.getCloud().user) {
      cloudDraft = { user: '', pass: '', pass2: '' };
      cloudRegisterMode = false;
    }
  };

  let cloudRegisterMode = false;
  let cloudDraft = { user: '', pass: '', pass2: '' };

  const submitCloudLogin = () => {
    const user = cloudDraft.user.trim();
    if (user && cloudDraft.pass) opts.onCloudLogin(user, cloudDraft.pass);
  };

  const submitCloudRegister = () => {
    const user = cloudDraft.user.trim();
    if (!user || !cloudDraft.pass) {
      window.alert('Nhập tên tài khoản và mật khẩu muốn đăng ký.');
      return;
    }
    if (cloudDraft.pass !== cloudDraft.pass2) {
      window.alert('Mật khẩu nhập lại không khớp.');
      return;
    }
    opts.onCloudRegister(user, cloudDraft.pass);
  };

  container.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target === container || target.closest('[data-close-settings]')) {
      close();
      return;
    }
    const ratioBtn = target.closest<HTMLElement>('[data-set-ratio]');
    if (ratioBtn) {
      opts.onRatioChange(ratioBtn.dataset.setRatio as 'auto' | '240x320' | '320x240');
      return;
    }
    const qualityBtn = target.closest<HTMLElement>('[data-set-quality]');
    if (qualityBtn) {
      opts.onQualityChange(qualityBtn.dataset.setQuality as QualityMode);
      return;
    }
    if (target.closest('[data-set-fullscreen]')) {
      opts.onFullscreen();
      close();
      return;
    }
    if (target.closest('[data-set-touchkey]')) {
      opts.onToggleTouchToKey();
      render();
      return;
    }
    if (target.closest('[data-set-mute]')) {
      opts.onToggleMute();
      render();
      return;
    }
    if (target.closest('[data-open-mod-guide]')) {
      close();
      opts.onOpenModGuide();
      return;
    }
    if (target.closest('[data-open-keymap]')) {
      close();
      opts.onOpenKeymap();
      return;
    }
    if (target.closest('[data-do-export]')) {
      opts.onExportSave();
      return;
    }
    if (target.closest('[data-do-import]')) {
      opts.onImportSave();
      return;
    }
    if (target.closest('[data-cloud-login]')) {
      submitCloudLogin();
      return;
    }
    if (target.closest('[data-cloud-register]')) {
      submitCloudRegister();
      return;
    }
    const modeBtn = target.closest<HTMLElement>('[data-cloud-mode]');
    if (modeBtn) {
      cloudRegisterMode = modeBtn.dataset.cloudMode === 'register';
      cloudDraft.pass2 = '';
      render();
      container.querySelector<HTMLInputElement>(cloudRegisterMode ? '#cloud-pass2' : '#cloud-pass')?.focus();
      return;
    }
    if (target.closest('[data-cloud-save]')) {
      opts.onCloudSave();
      return;
    }
    if (target.closest('[data-cloud-load]')) {
      opts.onCloudLoad();
      return;
    }
    if (target.closest('[data-cloud-logout]')) {
      opts.onCloudLogout();
      return;
    }
    if (target.closest('[data-create-profile]')) {
      const name = window.prompt('Nhập tên tài khoản mới (ví dụ: Bao, Khach):');
      if (name && name.trim()) opts.onCreateProfile(name.trim());
    }
  });

  const open = () => {
    isOpen = true;
    render();
    container.classList.remove('hidden');
  };

  const close = () => {
    isOpen = false;
    container.classList.add('hidden');
  };

  const refresh = () => {
    if (isOpen) render();
  };

  return { open, close, refresh };
}
