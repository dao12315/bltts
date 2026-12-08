import { ACTION_META_MAP } from '../controls/keymap';
import { EventQueue, KeyRepeatManager } from '../controls/keyRepeat';
import { createFramePresenter } from './framePresenter';
import type { EmulatorStatus, J2meAction, QualityMode, ScreenRatioMode } from '../types';
import { base64ToUint8, consumePendingImport, discoverRmsRecordNames } from './saveManager';

function clampResolution(width: number, height: number, maxW: number, aspect: number): { width: number; height: number } {
  if (width > maxW) {
    width = maxW;
    height = Math.max(320, Math.round(width / aspect / 2) * 2);
  }
  return { width, height };
}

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
    const height = isCoarse || isPortraitWin
      ? 320
      : Math.min(maxLogicalH, Math.max(320, Math.round((320 + Math.max(0, shortSide - 540) * 0.1) / 2) * 2));
    const width = Math.round((height * aspect) / 2) * 2;
    return clampResolution(width, height, maxLogicalW, aspect);
  }

  // Higher display/viewport resolution -> larger logical canvas -> wider visible map FOV
  const dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
  const effShort = shortSide * (dpr > 1 ? 1 + (dpr - 1) * 0.25 : 1);
  const rawH = Math.round(320 + Math.max(0, effShort - 360) * 0.16);
  const maxLogicalH = aspect > 2.0 ? 384 : 416;
  const height = Math.max(320, Math.min(maxLogicalH, Math.round(rawH / 2) * 2));
  const width = Math.round((height * aspect) / 2) * 2;
  return clampResolution(width, height, 800, aspect);
}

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
  onTouchControls?: (state: number) => void;
  onGameInfo?: (info: GameInfo | null) => void;
  onGameMenu?: (menu: GameMenu | null) => void;
  onFrame?: () => void;
}

export type GameMenu = { revision: number } & (
  { dialog: 'sound' | 'exit' | 'unlock' | 'unlock-confirm' | 'population' } |
  { dialog: 'notice' | 'native-notice' | 'question'; message: string } |
  {
    state: number;
    page: number;
    custom: number;
    selected: number;
    first: number;
    count: number;
    rows: { label: string; enabled: boolean }[];
  }
);

export interface GameInfo {
  portraitHeight: number;
  inventoryTop: number;
  food: number;
  wood: number;
  stone: number;
  bones: number;
  population: number;
  capacity: number;
  resourceHeight: number;
}

function runtimeUrl(subpath: string): string {
  return new URL(`${import.meta.env.BASE_URL || '/'}runtime/${subpath}`, location.origin).href;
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
    let poll: ReturnType<typeof setInterval> | null = null;
    const timer = setTimeout(() => {
      if (poll) clearInterval(poll);
      reject(new Error('Không tải được CheerpJ loader.js từ cjrtnc.leaningtech.com.'));
    }, timeoutMs);

    const check = () => {
      if (typeof window.cheerpjInit === 'function') {
        clearTimeout(timer);
        if (poll) clearInterval(poll);
        resolve();
        return true;
      }
      return false;
    };

    if (script) {
      script.addEventListener('load', () => {
        if (!check()) setTimeout(check, 20);
      });
    }
    poll = setInterval(check, 25);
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
  private midiGain: GainNode | null = null;
  private midiReady: Promise<EventTarget> | null = null;
  private hidden = document.hidden;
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
      this.options.onStatus({
        phase: 'loading-cheerpj',
        message: 'Đang tải CheerpJ WASM & thư viện cầu nối...',
        progress: 8,
      });

      const [
        libMediaMod,
        canvasFontNatives,
        canvasGraphicsNatives,
        gles2Natives,
        jsReferenceNatives,
        mediaBridgeNatives,
        midiBridgeNatives,
      ] = await Promise.all([
        import(/* @vite-ignore */ runtimeUrl('libmedia/libmedia.js')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libcanvasfont.js?v=3')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libcanvasgraphics.js?v=3')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libgles2.js')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libjsreference.js?v=3')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libmediabridge.js')),
        import(/* @vite-ignore */ runtimeUrl('libjs/libmidibridge.js')),
        waitForCheerpJLoader(),
      ]);

      const { LibMedia } = libMediaMod;
      const libmedia = new LibMedia();
      window.libmedia = libmedia;
      this.applyAudioMuteState();

      this.options.onStatus({
        phase: 'loading-cheerpj',
        message: 'Đang khởi động OpenJDK WebAssembly (lần đầu ~15–25s)...',
        progress: 22,
      });

      const screenCtx = this.canvasCtx;
      const presenter = createFramePresenter(screenCtx, this.options.onFrame);
      const updateVisibility = () => {
        this.hidden = document.hidden;
        presenter.setPaused(this.hidden);
        libmedia.setBackgroundPaused(this.hidden);
        if (this.hidden) this.releaseAllForSourcePrefix('');
        this.updateMidiSuspension();
        // Wake the bridge even when there is no keyboard or pointer input.
        this.evtQueue.queueEvent({ kind: 'visibility' }, event => event.kind === 'visibility');
      };
      updateVisibility();
      document.addEventListener('visibilitychange', updateVisibility);
      const terrainPerf = new URLSearchParams(location.search).get('terrainPerf');
      const terrainPerfMode = terrainPerf === '1' ? 1 : terrainPerf === 'legacy' ? 2 : 0;
      const bridgeStats = { drawCalls: 0, pixelReadbackCalls: 0, pixelsRead: 0 };
      let terrainStats = { refreshes: 0, refreshTotalMs: 0, refreshMaxMs: 0, stripPasses: 0, fullRedraws: 0, terrainTiles: 0 };
      const graphicsNatives = { ...canvasGraphicsNatives.default };
      if (terrainPerfMode) {
        for (const [name, native] of Object.entries(graphicsNatives)) {
          if (/CanvasGraphics_(?:draw|fill|clearRect|putRGBAData)/.test(name)) {
            graphicsNatives[name] = (...args: any[]) => {
              bridgeStats.drawCalls++;
              return (native as (...values: any[]) => unknown)(...args);
            };
          } else if (/_(?:getRGBAFromCtx|getRGBAFromBitmap)$/.test(name)) {
            graphicsNatives[name] = (...args: any[]) => {
              const [, , , , width, height] = args;
              bridgeStats.pixelReadbackCalls++;
              bridgeStats.pixelsRead += width * height;
              return (native as (...values: any[]) => unknown)(...args);
            };
          }
        }
        window.gameTerrainPerf = () => ({ ...terrainStats, ...bridgeStats });
      }
      const drawImage = graphicsNatives.Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawImage2;
      const onTitle = this.options.onTitle;
      const onIcon = this.options.onIcon;
      const onCanvasSize = this.options.onCanvasSize;
      const onStatus = this.options.onStatus;

      let cachedKeyEventCls: any = null;
      let cachedPointerEventCls: any = null;
      let sendTerrainPerfMode = terrainPerfMode;
      let javaHidden = false;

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
          ...graphicsNatives,
          ...gles2Natives.default,
          ...jsReferenceNatives.default,
          ...mediaBridgeNatives.default,
          ...midiBridgeNatives.default,
          Java_pl_zb3_freej2me_bridge_media_MidiBridge_getMidiPlayer: () => this.loadMidi(),
          Java_pl_zb3_freej2me_bridge_graphics_CanvasGraphics_drawImage2: async (
            lib: any, target: CanvasRenderingContext2D, source: CanvasImageSource,
            sx: number, sy: number, dx: number, dy: number, width: number, height: number,
            flipY: boolean, withAlpha: boolean,
          ) => {
            if (target === screenCtx) {
              // FreeJ2ME's final blit copies the completed LCD canvas in one call.
              if (source instanceof HTMLCanvasElement && source !== screenCtx.canvas &&
                  !flipY && withAlpha && sx === 0 && sy === 0 && dx === 0 && dy === 0 &&
                  width === screenCtx.canvas.width && height === screenCtx.canvas.height &&
                  width === source.width && height === source.height) {
                presenter.queue(source);
                if (terrainPerfMode) bridgeStats.drawCalls++;
                return;
              }
              // Keep other screen writes in order, including rotated or partial blits.
              presenter.flush();
            }
            await drawImage(lib, target, source, sx, sy, dx, dy, width, height, flipY, withAlpha);
            if (target === screenCtx && !this.hidden) this.options.onFrame?.();
          },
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
            presenter.reset();
            screenCtx.canvas.width = width;
            screenCtx.canvas.height = height;
            screenCtx.imageSmoothingEnabled = false;
            onCanvasSize(width, height);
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

            if (javaHidden !== this.hidden) {
              javaHidden = this.hidden;
              await listener.pointerPressed(await new cachedPointerEventCls(-111, javaHidden ? 1 : 0));
            }
            const evt = await this.evtQueue.waitForEvent();
            if (evt.kind === 'visibility') return;
            if (sendTerrainPerfMode) {
              await listener.pointerPressed(await new cachedPointerEventCls(-110, sendTerrainPerfMode));
              sendTerrainPerfMode = 0;
            }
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
            const touchControls = /^touch-controls:(\d+)$/.exec(msg);
            if (touchControls) this.options.onTouchControls?.(Number(touchControls[1]));
            else if (msg.startsWith('menu-view:')) {
              let menu: GameMenu | null = null;
              try {
                menu = JSON.parse(msg.slice('menu-view:'.length)) as GameMenu | null;
              } catch {
                // The canvas remains available if the menu snapshot could not be decoded.
              }
              this.options.onGameMenu?.(menu);
            } else if (msg === 'game-info:menu') this.options.onGameInfo?.(null);
            else if (msg.startsWith('game-info:')) {
              const fields = msg.slice('game-info:'.length).split(',').map(Number);
              if (fields.length === 9 && fields.every(Number.isSafeInteger)) {
                const [portraitHeight, inventoryTop, food, wood, stone, population, capacity, bones, resourceHeight] = fields;
                this.options.onGameInfo?.({ portraitHeight, inventoryTop, food, wood, stone, population, capacity, bones, resourceHeight });
              }
            }
            else if (msg === 'frame-rate:30') presenter.setRate(30);
            else if (msg === 'frame-rate:60') presenter.setRate(60);
            else if (msg.startsWith('terrain-perf:')) {
              const values = msg.slice('terrain-perf:'.length).split(',').map(Number);
              if (values.length === 6 && values.every(Number.isSafeInteger)) {
                const [refreshes, totalNs, maxNs, stripPasses, fullRedraws, terrainTiles] = values;
                terrainStats = {
                  refreshes, refreshTotalMs: totalNs / 1e6, refreshMaxMs: maxNs / 1e6,
                  stripPasses, fullRedraws, terrainTiles,
                };
              }
            }
            else console.log('[FreeJ2ME]', msg);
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

      const cleanBase = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
      const cheerpjWebRoot = `/app${cleanBase}`;

      const [lib, pending] = await Promise.all([
        window.cheerpjRunLibrary(`${cheerpjWebRoot}/runtime/freej2me-web.jar`),
        consumePendingImport(),
      ]);

      const FreeJ2ME = await lib.org.recompile.freej2me.FreeJ2ME;

      const vp = this.options.getViewportSize?.();
      const resolved = resolveScreenSize(this.options.screenRatio, vp?.width, vp?.height, this.options.qualityMode);
      const widthStr = String(resolved.width);
      const heightStr = String(resolved.height);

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

      const appId = await prepareGameJar(lib, launcherUtil, `${cheerpjWebRoot}/bolac109.jar`);
      this.appId = appId;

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

      this.options.onStatus({
        phase: 'loading-jar',
        message: 'Đang khởi chạy game Bộ Lạc 1.0.9...',
        progress: 94,
      });

      FreeJ2ME.main(['app', appId]).catch((err: any) => {
        console.error('FreeJ2ME runtime error:', err);
        this.options.onStatus({
          phase: 'error',
          message: 'FreeJ2ME gặp lỗi khi chạy game.',
          appId: this.appId,
        });
      });

      setTimeout(async () => {
        const rmsFiles = await discoverRmsRecordNames(this.appId);
        this.options.onStatus({
          phase: 'running',
          message: `Đang chạy (${this.options.screenRatio.replace('x', '×')})`,
          progress: 100,
          appId: this.appId,
          rmsFiles,
        });
      }, 3000);
    } catch (err: any) {
      console.error('Boot failure:', err);
      this.options.onStatus({
        phase: 'error',
        message: err?.message || 'Không thể khởi động trình giả lập J2ME.',
      });
    }
  }

  unlockAudio(): void {
    if (!this.hidden && this.midiCtx?.state === 'suspended') {
      void this.midiCtx.resume().catch(() => {});
    }
  }

  prepareMusic(): void {
    void this.loadMidi().catch((error: unknown) => console.warn('LibMidi init failed:', error));
  }

  private loadMidi(): Promise<EventTarget> {
    this.midiReady ??= this.initMidi().catch((error: unknown) => {
      void this.midiCtx?.close().catch(() => {});
      this.midiCtx = this.midiGain = this.midiReady = null;
      throw error;
    });
    return this.midiReady;
  }

  private async initMidi(): Promise<EventTarget> {
    // Create the context synchronously when called directly from a music control.
    const context = new AudioContext();
    this.midiCtx = context;
    const gain = context.createGain();
    this.midiGain = gain;
    gain.connect(context.destination);
    this.applyAudioMuteState();
    this.updateMidiSuspension();
    const { LibMidi } = await import(/* @vite-ignore */ runtimeUrl('libmidi/libmidi.js'));
    const midi = new LibMidi(context, gain);
    await midi.init();
    const player: EventTarget = midi.midiPlayer;
    player.addEventListener('end-of-media', event => {
      this.evtQueue.queueEvent({ kind: 'player-eom', player: event.target });
    });
    return player;
  }

  private updateMidiSuspension(): void {
    const context = this.midiCtx;
    if (context) {
      void (this.hidden ? context.suspend() : context.resume()).catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyAudioMuteState();
    if (!muted) {
      this.prepareMusic();
      this.unlockAudio();
    }
  }

  private applyAudioMuteState(): void {
    if (this.midiGain) this.midiGain.gain.value = this.muted ? 0 : 1;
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
    let anyChanged = false;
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
        anyChanged = true;
      }
    }
    if (anyChanged) {
      this.options.onActiveActionsChange?.(new Set(this.activeActions));
    }
  }

  queuePointer(kind: 'pointerpressed' | 'pointerdragged' | 'pointerreleased', x: number, y: number): void {
    this.unlockAudio();
    this.evtQueue.queueEvent({ kind, x, y });
  }
}

async function prepareGameJar(lib: any, launcher: any, sourcePath: string): Promise<string> {
  const File = await lib.java.io.File;
  const Files = await lib.java.nio.file.Files;
  const MIDletLoader = await lib.org.recompile.mobile.MIDletLoader;
  const source = await new File(sourcePath);
  const loader = await MIDletLoader.getMIDletLoader(source);
  try {
    await launcher.ensureAppId(loader, 'bolac109.jar');
    const appId: string = await loader.getAppId();
    // Match the relative path that FreeJ2ME opens in "app" mode.
    const target = await new File(appId, 'app.jar');
    if (!(await target.isFile())) {
      await launcher.initApp(source, loader, null, null, null);
    }

    const deployed = await Files.readAllBytes(await source.toPath());
    if (await target.isFile()) {
      const installed = await Files.readAllBytes(await target.toPath());
      const MessageDigest = await lib.java.security.MessageDigest;
      if (await MessageDigest.isEqual(installed, deployed)) return appId;
    }

    // Stage the complete replacement beside app.jar. Keep RMS and config in their existing directory.
    const staged = await File.createTempFile('bolac-', '.jar', await target.getParentFile());
    try {
      await launcher.copyJar(deployed, staged);
      const from = await staged.toPath();
      const to = await target.toPath();
      const options = await lib.java.nio.file.StandardCopyOption;
      try {
        await Files.move(from, to, [options.ATOMIC_MOVE]);
      } catch (error) {
        const UnsupportedMove = await lib.java.nio.file.AtomicMoveNotSupportedException;
        if (!(error instanceof UnsupportedMove)) throw error;
        await Files.move(from, to, [options.REPLACE_EXISTING]);
      }
    } finally {
      await staged.delete();
    }
    return appId;
  } finally {
    await loader.close();
  }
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
