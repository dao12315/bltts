export type J2meAction =
  | 'UP'
  | 'DOWN'
  | 'LEFT'
  | 'RIGHT'
  | 'FIRE'
  | 'SOFT_LEFT'
  | 'SOFT_RIGHT'
  | 'STAR'
  | 'POUND'
  | 'NUM_0'
  | 'NUM_1'
  | 'NUM_2'
  | 'NUM_3'
  | 'NUM_4'
  | 'NUM_5'
  | 'NUM_6'
  | 'NUM_7'
  | 'NUM_8'
  | 'NUM_9';

export type ScreenRatioMode = 'auto' | '240x320' | '320x240';

export type QualityMode = 'smooth' | 'hd';

export type KeyBindings = Record<J2meAction, string[]>;

export interface SaveFileBundle {
  format: 'bolac-rms-v1';
  exportedAt: string;
  appId: string;
  records: Record<string, string>; // filename -> base64
}

export interface LocalProfileSummary {
  id: string;
  name: string;
  updatedAt: string;
  recordCount: number;
}

export interface EmulatorStatus {
  phase: 'booting' | 'loading-cheerpj' | 'loading-jar' | 'running' | 'error';
  message: string;
  progress?: number;
  appId?: string;
  rmsFiles?: string[];
}
