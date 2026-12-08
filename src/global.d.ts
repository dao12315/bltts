/// <reference types="vite/client" />
import type { EventQueue } from './controls/keyRepeat';

declare global {
  interface Window {
    cheerpjInit: (options?: Record<string, unknown>) => Promise<void>;
    cheerpjRunLibrary: (path: string) => Promise<any>;
    cjFileBlob?: (path: string) => Promise<Blob | null>;
    evtQueue?: EventQueue;
    gameTerrainPerf?: () => {
      refreshes: number;
      refreshTotalMs: number;
      refreshMaxMs: number;
      stripPasses: number;
      fullRedraws: number;
      terrainTiles: number;
      drawCalls: number;
      pixelReadbackCalls: number;
      pixelsRead: number;
    };
    libmedia?: {
      muted: boolean;
      setMuted: (muted: boolean) => void;
      setBackgroundPaused: (paused: boolean) => void;
      createMediaPlayer: () => any;
    };
  }
}
