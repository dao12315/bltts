import type { J2meAction, KeyBindings } from '../types';

const STORAGE_KEY = 'bolac.keymap.v1';

export interface ActionMeta {
  action: J2meAction;
  label: string;
  shortLabel: string;
  /** KeyEvent code expected by FreeJ2ME (Java side) */
  freej2meCode: number;
  /** ASCII character code if numeric/symbol */
  symbolCharCode: number;
}

export const ACTION_META: ActionMeta[] = [
  { action: 'UP', label: 'Lên (D-Pad Up)', shortLabel: '↑', freej2meCode: 38, symbolCharCode: 0 },
  { action: 'DOWN', label: 'Xuống (D-Pad Down)', shortLabel: '↓', freej2meCode: 40, symbolCharCode: 0 },
  { action: 'LEFT', label: 'Trái (D-Pad Left)', shortLabel: '←', freej2meCode: 37, symbolCharCode: 0 },
  { action: 'RIGHT', label: 'Phải (D-Pad Right)', shortLabel: '→', freej2meCode: 39, symbolCharCode: 0 },
  { action: 'FIRE', label: 'Chọn / OK (Fire)', shortLabel: 'OK', freej2meCode: 13, symbolCharCode: 0 },
  { action: 'SOFT_LEFT', label: 'Phím mềm Trái (L)', shortLabel: 'L', freej2meCode: 112, symbolCharCode: 0 },
  { action: 'SOFT_RIGHT', label: 'Phím mềm Phải (R / Pause)', shortLabel: 'R', freej2meCode: 113, symbolCharCode: 0 },
  { action: 'STAR', label: 'Phím * (Sao)', shortLabel: '*', freej2meCode: 106, symbolCharCode: 42 },
  { action: 'POUND', label: 'Phím # (Thăng)', shortLabel: '#', freej2meCode: 111, symbolCharCode: 35 },
  { action: 'NUM_1', label: 'Phím 1', shortLabel: '1', freej2meCode: 49, symbolCharCode: 49 },
  { action: 'NUM_2', label: 'Phím 2 (Lên)', shortLabel: '2', freej2meCode: 50, symbolCharCode: 50 },
  { action: 'NUM_3', label: 'Phím 3', shortLabel: '3', freej2meCode: 51, symbolCharCode: 51 },
  { action: 'NUM_4', label: 'Phím 4 (Trái)', shortLabel: '4', freej2meCode: 52, symbolCharCode: 52 },
  { action: 'NUM_5', label: 'Phím 5 (OK)', shortLabel: '5', freej2meCode: 53, symbolCharCode: 53 },
  { action: 'NUM_6', label: 'Phím 6 (Phải)', shortLabel: '6', freej2meCode: 54, symbolCharCode: 54 },
  { action: 'NUM_7', label: 'Phím 7', shortLabel: '7', freej2meCode: 55, symbolCharCode: 55 },
  { action: 'NUM_8', label: 'Phím 8 (Xuống)', shortLabel: '8', freej2meCode: 56, symbolCharCode: 56 },
  { action: 'NUM_9', label: 'Phím 9', shortLabel: '9', freej2meCode: 57, symbolCharCode: 57 },
  { action: 'NUM_0', label: 'Phím 0', shortLabel: '0', freej2meCode: 48, symbolCharCode: 48 },
];

export const ACTION_META_MAP: Record<J2meAction, ActionMeta> = Object.fromEntries(
  ACTION_META.map((m) => [m.action, m])
) as Record<J2meAction, ActionMeta>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  UP: ['ArrowUp', 'KeyW'],
  DOWN: ['ArrowDown', 'KeyS'],
  LEFT: ['ArrowLeft', 'KeyA'],
  RIGHT: ['ArrowRight', 'KeyD'],
  FIRE: ['Enter', 'Space'],
  SOFT_LEFT: ['KeyQ', 'F1'],
  SOFT_RIGHT: ['KeyE', 'F2'],
  STAR: ['KeyZ', 'NumpadMultiply'],
  POUND: ['KeyX', 'NumpadDivide'],
  NUM_0: ['Digit0', 'Numpad0'],
  NUM_1: ['Digit1', 'Numpad1'],
  NUM_2: ['Digit2', 'Numpad2'],
  NUM_3: ['Digit3', 'Numpad3'],
  NUM_4: ['Digit4', 'Numpad4'],
  NUM_5: ['Digit5', 'Numpad5'],
  NUM_6: ['Digit6', 'Numpad6'],
  NUM_7: ['Digit7', 'Numpad7'],
  NUM_8: ['Digit8', 'Numpad8'],
  NUM_9: ['Digit9', 'Numpad9'],
};

export function loadKeyBindings(): KeyBindings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_KEY_BINDINGS);
    const parsed = JSON.parse(raw) as Partial<KeyBindings>;
    const merged = structuredClone(DEFAULT_KEY_BINDINGS);
    for (const key of Object.keys(merged) as J2meAction[]) {
      if (Array.isArray(parsed[key])) {
        merged[key] = parsed[key].filter((c): c is string => typeof c === 'string');
      }
    }
    return merged;
  } catch {
    return structuredClone(DEFAULT_KEY_BINDINGS);
  }
}

export function saveKeyBindings(bindings: KeyBindings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    // Ignore storage quota issues
  }
}

export function formatKeyCode(code: string): string {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  const labels: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Enter: 'Enter',
    Space: 'Space',
    Escape: 'Esc',
    Backspace: 'Bksp',
    NumpadMultiply: 'Num*',
    NumpadDivide: 'Num/',
  };
  return labels[code] ?? code;
}

export function buildCodeLookup(bindings: KeyBindings): Map<string, J2meAction> {
  const map = new Map<string, J2meAction>();
  for (const [action, codes] of Object.entries(bindings) as [J2meAction, string[]][]) {
    for (const code of codes) {
      if (code && !map.has(code)) {
        map.set(code, action);
      }
    }
  }
  return map;
}
