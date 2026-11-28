/// <reference types="vite/client" />
import type { EventQueue } from './controls/keyRepeat';

declare global {
  interface Window {
    cheerpjInit: (options?: Record<string, unknown>) => Promise<void>;
    cheerpjRunLibrary: (path: string) => Promise<any>;
    cjFileBlob?: (path: string) => Promise<Blob | null>;
    evtQueue?: EventQueue;
    libmidi?: {
      init: () => Promise<void>;
      midiPlayer: {
        volume: number;
        addEventListener: (type: string, cb: (e: any) => void) => void;
      };
    };
    __libmidiReady?: Promise<void>;
    libmedia?: {
      muted: boolean;
      setMuted: (muted: boolean) => void;
      createMediaPlayer: () => any;
    };
  }
}
