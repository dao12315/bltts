import { ACTION_META_MAP } from '../controls/keymap';
import { EventQueue, KeyRepeatManager } from '../controls/keyRepeat';
import type { EmulatorStatus, J2meAction, QualityMode, ScreenRatioMode } from '../types';

export function resolveScreenSize(
  mode: ScreenRatioMode,
  containerW?: number,
  containerH?: number,
  qualityMode: QualityMode = 'smooth'
): { width: number; height: number } {
  if (mode === '240x320') return { width: 240, height: 320 };
  if (mode === '320x240') return { width: 320, height: 240 };

  const winW = Math.max(240, window.innerWidth || 1280);
  const winH = Math.max(240, window.innerHeight || 720);
  const isPortraitWin = winH > winW;

  let targetW: number;
  let targetH: number;
  if (!isPortraitWin && containerW && containerH && containerW >= 240 && containerH >= 200) {
    targetW = containerW;
    targetH = containerH;
  } else {
    // Portrait shell uses modern phone landscape proportions for the top game screen
    const scrW = window.screen?.width || winW;
    const scrH = window.screen?.height || winH;
    const scrLong = Math.max(scrW, scrH, winW, winH);
    const scrShort = Math.max(240, Math.min(scrW, scrH));
    const devRatio = Math.max(16 / 9, Math.min(2.16, scrLong / scrShort));
    targetH = Math.min(winW, winH);
    targetW = Math.round(targetH * devRatio);
  }

  const longSide = Math.max(targetW, targetH);
  const shortSide = Math.min(targetW, targetH);
  // Enforce landscape (width > height) matching modern phone & widescreen aspect ratios
  const aspect = Math.max(1.55, Math.min(2.25, longSide / shortSide));

  if (qualityMode === 'smooth') {
    const isCoarse = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false;
    const maxLogicalH = isCoarse || isPortraitWin ? 320 : 352;
    const maxLogicalW = isCoarse || isPortraitWin ? 608 : 672;
    let height = isCoarse || isPortraitWin ? 320 : Math.min(maxLogicalH, Math.max(320, Math.round((320 + Math.max(0, shortSide - 540) * 0.1) / 2) * 2));
    let width = Math.round((height * aspect) / 2) * 2;
    if (width > maxLogicalW) {
      width = maxLogicalW;
      height = Math.max(320, Math.round(width / aspect / 2) * 2);
    }
    return { width, height };
  }

  // Higher display/viewport resolution -> larger logical canvas -> wider visible map FOV
  const dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
  const effShort = shortSide * (dpr > 1 ? 1 + (dpr - 1) * 0.25 : 1);
  const rawH = Math.round(320 + Math.max(0, effShort - 360) * 0.16);
  const maxLogicalH = aspect > 2.0 ? 384 : 416;
  let height = Math.max(320, Math.min(maxLogicalH, Math.round(rawH / 2) * 2));
  let width = Math.round((height * aspect) / 2) * 2;
  const maxLogicalW = 800;
  if (width > maxLogicalW) {
    width = maxLogicalW;
    height = Math.max(320, Math.round(width / aspect / 2) * 2);
  }
  return { width, height };
}
import { base64ToUint8, consumePendingImport, listAndReadRmsRecords } from './saveManager';

export interface RuntimeOptions {
  canvas: HTMLCanvasElement;
  screenRatio: ScreenRatioMode;
  qualityMode: QualityMode;
  muted: boolean;
  getViewportSize?: () => { width: number; height: number };
  onStatus: (status: EmulatorStatus) => void;
  onCanvasSize: (width: number, height: number) => void;
  onTitle?: (title: string) => void;
  onIcon?: (dataUrl: string) => void;
  onActiveActionsChange?: (active: Set<J2meAction>) => void;
}

const PRELOAD_RESOURCES: Record<string, number[]> = {
  '/lt/8/jre/lib/rt.jar': [
    0, 131072, 10354688, 10878976, 11403264, 11534336, 11665408, 12189696,
    12320768, 12451840, 15204352, 15335424, 15466496, 15597568, 17694720,
    17825792, 18087936, 18612224, 19005440, 19136512, 21102592, 21364736,
    21495808, 21757952, 22151168, 22282240, 22413312, 23068672, 23199744,
    23592960, 23724032, 27000832,
  ],
  '/lt/etc/users': [0, 131072],
  '/lt/etc/localtime': [],
  '/lt/8/jre/lib/cheerpj-awt.jar': [0, 131072],
  '/lt/8/lib/ext/meta-index': [0, 131072],
  '/lt/8/lib/ext': [],
  '/lt/8/lib/ext/index.list': [],
  '/lt/8/lib/ext/localedata.jar': [],
  '/lt/8/jre/lib/jsse.jar': [0, 131072, 786432, 917504],
  '/lt/8/jre/lib/jce.jar': [0, 131072],
  '/lt/8/jre/lib/charsets.jar': [0, 131072, 1703936, 1835008],
  '/lt/8/jre/lib/resources.jar': [0, 131072, 917504, 1179648],
  '/lt/8/jre/lib/javaws.jar': [0, 131072, 1441792, 1703936],
  '/lt/8/lib/ext/sunec.jar': [],
  '/lt/8/lib/ext/sunjce_provider.jar': [],
  '/lt/8/lib/ext/zipfs.jar': [],
};

async function waitForCheerpJLoader(timeoutMs = 20000): Promise<void> {
  if (typeof window.cheerpjInit === 'function') return;
  await new Promise<void>((resolve, reject) => {
    const script = document.querySelector<HTMLScriptElement>('script[src*="loader.js"]');
    const timer = setTimeout(() => {
      reject(new Error('Không tải được CheerpJ loader.js từ cjrtnc.leaningtech.com.'));
    }, timeoutMs);

    const check = () => {
      if (typeof window.cheerpjInit === 'function') {
        clearTimeout(timer);
        resolve();
        return true;
      }
      return false;
    };

    if (script) {
      script.addEventListener('load', () => {
        if (!check()) {
          setTimeout(check, 20);
        }
      });
    }
    const poll = setInterval(() => {
      if (check()) clearInterval(poll);
    }, 25);
  });
}

export class J2meRuntime {
  private readonly options: RuntimeOptions;
  private readonly evtQueue = new EventQueue();
  private readonly keyRepeat = new KeyRepeatManager();
  private readonly heldSources = new Map<J2meAction, Set<string>>();
  private readonly activeActions = new Set<J2meAction>();

  private appId = '';
  private midiCtx: AudioContext | null = null;
  private muted = false;
  private canvasCtx: CanvasRenderingContext2D | null = null;
  private started = false;

  constructor(options: RuntimeOptions) {
    this.options = options;
    this.muted = options.muted;
    window.evtQueue = this.evtQueue;
  }

  getAppId(): string {
    return this.appId;
  }

  isMuted(): boolean {
    return this.muted;
  }

  async boot(): Promise<void> {
    if (this.started) return;
    this.started = true;

    const ctx = this.options.canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) {
      this.options.onStatus({ phase: 'error', message: 'Không khởi tạo được Canvas 2D context.' });
      return;
    }
    this.canvasCtx = ctx;

    this.keyRepeat.register((kind, key, args) => {
      if (kind === 'click') return;
      const action = key as J2meAction;
      const meta = ACTION_META_MAP[action];
      if (!meta) return;
      this.evtQueue.queueEvent({
        kind: kind === 'up' ? 'keyup' : 'keydown',
        args: [meta.freej2meCode, args.symbol, args.ctrlKey, args.shiftKey],
      });
    });

    try {
      const baseHref = import.meta.env.BASE_URL || '/';
      const runtimeUrl = (subpath: string) => new URL(`${baseHref}runtime/${subpath}`, location.origin).href;

      this.options.onStatus({
        phase: 'loading-cheerpj',
        message: 'Đang tải CheerpJ WASM & thư viện cầu nối...',
        progress: 8,
      });

      const [
        libMediaMod,
        libMidiMod,
        canvasFontNatives,
        canvasGraphicsNatives,
        gles2Natives,
        jsReferenceNatives,
        mediaBridgeNatives,
        midiBridgeNatives,
      ] = await Promise.all([
        import(/* @vite-ignore */ runtimeUrl('libmedia/libmedia.js')),
        import(/* @vite-ignore */ runtimeUrl('libmidi/libmidi.js')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libcanvasfont.js?v=3')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libcanvasgraphics.js?v=3')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libgles2.js')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libjsreference.js?v=3')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libmediabridge.js')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libmidibridge.js')),
        waitForCheerpJLoader(),
      ]);

      const { LibMedia } = libMediaMod;
      const { LibMidi, createUnlockingAudioContext } = libMidiMod;

      // Initialize LibMidi asynchronously in the background so it never blocks CheerpJ boot
      this.midiCtx = createUnlockingAudioContext() as AudioContext;
      const libmidi = new LibMidi(this.midiCtx);
      window.libmidi = libmidi;
      window.__libmidiReady = libmidi
        .init()
        .then(() => {
          libmidi.midiPlayer.addEventListener('end-of-media', (e: any) => {
            this.evtQueue.queueEvent({ kind: 'player-eom', player: e.target });
          });
          this.applyAudioMuteState();
        })
        .catch((err: unknown) => {
          console.warn('LibMidi init warning (non-fatal):', err);
        });

      const libmedia = new LibMedia();
      libmedia.setMuted(this.muted);
      window.libmedia = libmedia;
      this.applyAudioMuteState();

      this.options.onStatus({
        phase: 'loading-cheerpj',
        message: 'Đang khởi động OpenJDK WebAssembly (lần đầu ~15–25s)...',
        progress: 22,
      });

      const screenCtx = this.canvasCtx;
      const onTitle = this.options.onTitle;
      const onIcon = this.options.onIcon;
      const onCanvasSize = this.options.onCanvasSize;
      const onStatus = this.options.onStatus;

      let cachedKeyEventCls: any = null;
      let cachedPointerEventCls: any = null;

      await window.cheerpjInit({
        enableDebug: false,
        status: 'none',
        preloadResources: PRELOAD_RESOURCES,
        preloadProgress: (loaded: number, total: number) => {
          if (total > 0) {
            const pct = Math.min(82, Math.max(22, Math.round(22 + (loaded / total) * 60)));
            onStatus({
              phase: 'loading-cheerpj',
              message: `Đang tải JVM runtime (${Math.round((loaded / total) * 100)}%)...`,
              progress: pct,
            });
          }
        },
        natives: {
          ...canvasFontNatives.default,
          ...canvasGraphicsNatives.default,
          ...gles2Natives.default,
          ...jsReferenceNatives.default,
          ...mediaBridgeNatives.default,
          ...midiBridgeNatives.default,
          Java_pl_zb3_freej2me_bridge_shell_Shell_setTitle: async (_lib: any, title: string) => {
            if (title) {
              document.title = `${title} — Web J2ME`;
              onTitle?.(title);
            }
          },
          Java_pl_zb3_freej2me_bridge_shell_Shell_setIcon: async (_lib: any, iconBytes: any) => {
            if (iconBytes?.buffer) {
              const url = await blobToDataUrl(new Blob([iconBytes.buffer], { type: 'image/png' }));
              if (url) {
                setFavicon(url);
                onIcon?.(url);
              }
            }
          },
          Java_pl_zb3_freej2me_bridge_shell_Shell_getScreenCtx: async () => screenCtx,
          Java_pl_zb3_freej2me_bridge_shell_Shell_setCanvasSize: async (_lib: any, width: number, height: number) => {
            screenCtx.canvas.width = width;
            screenCtx.canvas.height = height;
            screenCtx.imageSmoothingEnabled = false;
            onCanvasSize(width, height);
            const resolvedAppId = this.appId || (await readFirstAppIdFromVfs());
            if (resolvedAppId) this.appId = resolvedAppId;
            onStatus({
              phase: 'running',
              message: `Đang chạy (${width}×${height})`,
              progress: 100,
              appId: this.appId,
            });
          },
          Java_pl_zb3_freej2me_bridge_shell_Shell_waitForAndDispatchEvents: async (lib: any, listener: any) => {
            if (!cachedKeyEventCls) {
              cachedKeyEventCls = await lib.pl.zb3.freej2me.bridge.shell.KeyEvent;
            }
            if (!cachedPointerEventCls) {
              cachedPointerEventCls = await lib.pl.zb3.freej2me.bridge.shell.PointerEvent;
            }

            const evt = await this.evtQueue.waitForEvent();
            if (evt.kind === 'keydown' && evt.args) {
              await listener.keyPressed(await new cachedKeyEventCls(...evt.args));
            } else if (evt.kind === 'keyup' && evt.args) {
              await listener.keyReleased(await new cachedKeyEventCls(...evt.args));
            } else if (evt.kind === 'pointerpressed' && evt.x !== undefined && evt.y !== undefined) {
              await listener.pointerPressed(await new cachedPointerEventCls(evt.x, evt.y));
            } else if (evt.kind === 'pointerdragged' && evt.x !== undefined && evt.y !== undefined) {
              await listener.pointerDragged(await new cachedPointerEventCls(evt.x, evt.y));
            } else if (evt.kind === 'pointerreleased' && evt.x !== undefined && evt.y !== undefined) {
              await listener.pointerReleased(await new cachedPointerEventCls(evt.x, evt.y));
            } else if (evt.kind === 'player-eom') {
              await listener.playerEOM(evt.player);
            } else if (evt.kind === 'player-video-frame') {
              await listener.playerVideoFrame(evt.player);
            }
          },
          Java_pl_zb3_freej2me_bridge_shell_Shell_restart: async () => {
            location.reload();
          },
          Java_pl_zb3_freej2me_bridge_shell_Shell_exit: async () => {
            location.reload();
          },
          Java_pl_zb3_freej2me_bridge_shell_Shell_sthop: async () => { },
          Java_pl_zb3_freej2me_bridge_shell_Shell_say: async (_lib: any, msg: string) => {
            console.log('[FreeJ2ME]', msg);
          },
          Java_pl_zb3_freej2me_bridge_shell_Shell_sayObject: async (_lib: any, label: string, obj: unknown) => {
            console.log('[FreeJ2ME]', label, obj);
          },
        },
      });

      this.options.onStatus({
        phase: 'loading-jar',
        message: 'Đang nạp FreeJ2ME & ./bolac109.jar...',
        progress: 86,
      });

      const cleanBase = baseHref.replace(/\/$/, '');
      const cheerpjWebRoot = `/app${cleanBase}`;

      const [lib, pending, existingAppId] = await Promise.all([
        window.cheerpjRunLibrary(`${cheerpjWebRoot}/runtime/freej2me-web.jar`),
        consumePendingImport(),
        readFirstAppIdFromVfs(),
      ]);

      const FreeJ2ME = await lib.org.recompile.freej2me.FreeJ2ME;

      const vp = this.options.getViewportSize?.();
      const resolved = resolveScreenSize(this.options.screenRatio, vp?.width, vp?.height, this.options.qualityMode);
      const widthStr = String(resolved.width);
      const heightStr = String(resolved.height);

      // Fast path: if no pending import and resolved size is default 240x320, let Java handle init in 1 single call!
      let launchArgs: string[];

      if (!pending && widthStr === '240' && heightStr === '320' && !existingAppId) {
        launchArgs = ['jar', `${cheerpjWebRoot}/bolac109.jar`];
      } else {
        const launcherUtil = await lib.pl.zb3.freej2me.launcher.LauncherUtil;

        if (pending) {
          if (pending.kind === 'zip') {
            await launcherUtil.importData(new Int8Array(pending.bytes));
          } else if (pending.kind === 'json') {
            const Files = await lib.java.nio.file.Files;
            const Paths = await lib.java.nio.file.Paths;
            const FileCls = await lib.java.io.File;
            const targetAppId = pending.bundle.appId;
            const rmsPathStr = `/files/${targetAppId}/rms`;
            if (pending.replaceAll) {
              try {
                const rmsDirFile = await new FileCls(rmsPathStr);
                const list = await rmsDirFile.listFiles();
                if (list) {
                  const len: number = list.length;
                  for (let i = 0; i < len; i++) {
                    const entry = list[i];
                    if (entry) await entry.delete();
                  }
                }
              } catch {
                // Ignore cleanup failure if dir doesn't exist yet
              }
            }
            const rmsDir = await Paths.get(rmsPathStr);
            await Files.createDirectories(rmsDir);
            for (const [name, b64] of Object.entries(pending.bundle.records)) {
              if (!name || name.includes('/') || name.includes('..')) continue;
              const bytes = base64ToUint8(b64);
              const path = await Paths.get(`${rmsPathStr}/${name}`);
              await Files.write(path, new Int8Array(bytes.buffer));
            }
          }
        }

        let resolvedAppId = existingAppId;
        if (!resolvedAppId) {
          const FileCls = await lib.java.io.File;
          const MIDletLoader = await lib.org.recompile.mobile.MIDletLoader;
          const jarFile = await new FileCls(`${cheerpjWebRoot}/bolac109.jar`);
          const loader = await MIDletLoader.getMIDletLoader(jarFile);
          await launcherUtil.ensureAppId(loader, 'bolac109.jar');
          const fetchedId: string = await loader.getAppId();
          resolvedAppId = fetchedId;
          await launcherUtil.initApp(jarFile, loader, null, null, null);
        }
        const appId = resolvedAppId as string;
        this.appId = appId;

        // 'app' mode runs the copy installed in the VFS on first launch, so a redeployed jar would never be
        // picked up. Refresh that copy when the served jar differs (saves and config live elsewhere and are kept).
        if (existingAppId) {
          await refreshInstalledJar(lib, appId, `${cleanBase}/bolac109.jar`);
        }

        // Apply resolved width/height config (auto-scales FOV on high-res screens)
        const currentConf = await readConfigWidthHeight(appId);
        if (!currentConf || currentConf.width !== widthStr || currentConf.height !== heightStr) {
          const HashMap = await lib.java.util.HashMap;
          const settingsMap = await new HashMap();
          await settingsMap.put('width', widthStr);
          await settingsMap.put('height', heightStr);
          await settingsMap.put('sound', 'on');
          await settingsMap.put('phone', 'Nokia');
          await launcherUtil.saveApp(appId, settingsMap, null, null);
        }

        launchArgs = ['app', appId];
      }

      this.options.onStatus({
        phase: 'loading-jar',
        message: 'Đang khởi chạy game Bộ Lạc 1.0.9...',
        progress: 94,
      });

      FreeJ2ME.main(launchArgs).catch((err: any) => {
        console.error('FreeJ2ME runtime error:', err);
        this.options.onStatus({
          phase: 'error',
          message: 'FreeJ2ME gặp lỗi khi chạy game.',
          appId: this.appId,
        });
      });

      setTimeout(async () => {
        if (!this.appId) {
          this.appId = (await readFirstAppIdFromVfs()) || '';
        }
        if (!this.appId) return;
        const recs = await listAndReadRmsRecords(this.appId);
        this.options.onStatus({
          phase: 'running',
          message: `Đang chạy (${this.options.screenRatio.replace('x', '×')})`,
          progress: 100,
          appId: this.appId,
          rmsFiles: Object.keys(recs),
        });
      }, 2000);
    } catch (err: any) {
      console.error('Boot failure:', err);
      this.options.onStatus({
        phase: 'error',
        message: err?.message || 'Không thể khởi động trình giả lập J2ME.',
      });
    }
  }

  unlockAudio(): void {
    if (this.midiCtx && this.midiCtx.state === 'suspended') {
      void this.midiCtx.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyAudioMuteState();
  }

  private applyAudioMuteState(): void {
    if (window.libmidi?.midiPlayer) {
      window.libmidi.midiPlayer.volume = this.muted ? 0 : 1;
    }
    if (window.libmedia?.setMuted) {
      window.libmedia.setMuted(this.muted);
    }
  }

  pressAction(action: J2meAction, sourceId: string): void {
    this.unlockAudio();
    let set = this.heldSources.get(action);
    if (!set) {
      set = new Set();
      this.heldSources.set(action, set);
    }
    const wasEmpty = set.size === 0;
    set.add(sourceId);
    if (wasEmpty) {
      const meta = ACTION_META_MAP[action];
      this.keyRepeat.post(true, action, {
        symbol: meta.symbolCharCode,
        ctrlKey: false,
        shiftKey: false,
      });
      this.activeActions.add(action);
      this.options.onActiveActionsChange?.(new Set(this.activeActions));
    }
  }

  releaseAction(action: J2meAction, sourceId: string): void {
    const set = this.heldSources.get(action);
    if (!set) return;
    set.delete(sourceId);
    if (set.size === 0) {
      const meta = ACTION_META_MAP[action];
      this.keyRepeat.post(false, action, {
        symbol: meta.symbolCharCode,
        ctrlKey: false,
        shiftKey: false,
      });
      this.activeActions.delete(action);
      this.options.onActiveActionsChange?.(new Set(this.activeActions));
    }
  }

  releaseAllForSourcePrefix(prefix: string): void {
    for (const [action, set] of this.heldSources.entries()) {
      let changed = false;
      for (const src of [...set]) {
        if (src.startsWith(prefix)) {
          set.delete(src);
          changed = true;
        }
      }
      if (changed && set.size === 0) {
        const meta = ACTION_META_MAP[action];
        this.keyRepeat.post(false, action, {
          symbol: meta.symbolCharCode,
          ctrlKey: false,
          shiftKey: false,
        });
        this.activeActions.delete(action);
      }
    }
    this.options.onActiveActionsChange?.(new Set(this.activeActions));
  }

  queuePointer(kind: 'pointerpressed' | 'pointerdragged' | 'pointerreleased', x: number, y: number): void {
    this.unlockAudio();
    this.evtQueue.queueEvent({ kind, x, y });
  }
}

async function readFirstAppIdFromVfs(): Promise<string | null> {
  if (typeof window.cjFileBlob !== 'function') return null;
  try {
    const blob = await window.cjFileBlob('/files/apps.list');
    if (!blob) return null;
    const text = (await blob.text()).trim();
    const first = text.split(/\r?\n/)[0]?.trim();
    if (!first) return null;
    const jarBlob = await window.cjFileBlob(`/files/${first}/app.jar`);
    return jarBlob ? first : null;
  } catch {
    return null;
  }
}

async function refreshInstalledJar(lib: any, appId: string, jarUrl: string): Promise<void> {
  if (typeof window.cjFileBlob !== 'function') return;
  try {
    const res = await fetch(jarUrl, { cache: 'no-cache' });
    if (!res.ok) return;
    const served = new Uint8Array(await res.arrayBuffer());
    const installedBlob = await window.cjFileBlob(`/files/${appId}/app.jar`);
    const installed = installedBlob ? new Uint8Array(await installedBlob.arrayBuffer()) : null;
    if (installed && bytesEqual(installed, served)) return;
    const FileCls = await lib.java.io.File;
    const launcherUtil = await lib.pl.zb3.freej2me.launcher.LauncherUtil;
    const target = await new FileCls(`/files/${appId}/app.jar`);
    await launcherUtil.copyJar(new Int8Array(served.buffer), target);
    console.info(`[J2ME] Updated installed game jar (${served.byteLength} bytes).`);
  } catch (err) {
    // Keep playing the installed copy if the check fails (e.g. offline).
    console.warn('[J2ME] Could not check for a newer game jar:', err);
  }
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

async function readConfigWidthHeight(appId: string): Promise<{ width: string; height: string } | null> {
  if (typeof window.cjFileBlob !== 'function') return null;
  try {
    const blob = await window.cjFileBlob(`/files/${appId}/config/settings.conf`);
    if (!blob) return null;
    const text = await blob.text();
    const map: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
    if (map.width && map.height) {
      return { width: map.width, height: map.height };
    }
    return null;
  } catch {
    return null;
  }
}

function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

function setFavicon(href: string): void {
  let link = document.querySelector<HTMLLinkElement>("link[rel*='icon']");
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.href = href;
}
