import type { J2meAction } from '../types';
import type { J2meRuntime } from '../emulator/j2meRuntime';

export interface VirtualKeypadBindingOptions {
  root: HTMLElement;
  runtime: J2meRuntime;
}

/**
 * Multi-touch & mouse virtual button handler using Pointer Events
 * (pointerdown / pointerup / pointerleave / pointercancel).
 */
export function attachVirtualKeypad(options: VirtualKeypadBindingOptions): () => void {
  const { root, runtime } = options;
  const activePointers = new Map<number, J2meAction>();

  const releasePointer = (pointerId: number) => {
    const prevAction = activePointers.get(pointerId);
    if (!prevAction) return;
    activePointers.delete(pointerId);
    runtime.releaseAction(prevAction, `vpad:${pointerId}`);
  };

  const onPointerDown = (e: PointerEvent) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action as J2meAction | undefined;
    if (!action) return;

    e.preventDefault();
    try {
      btn.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active capture
    }

    releasePointer(e.pointerId);
    activePointers.set(e.pointerId, action);
    runtime.pressAction(action, `vpad:${e.pointerId}`);
  };

  const onPointerUpOrCancel = (e: PointerEvent) => {
    if (activePointers.has(e.pointerId)) {
      e.preventDefault();
      releasePointer(e.pointerId);
    }
  };

  const onPointerLeave = (e: PointerEvent) => {
    // Only release on leave for mouse hover-out when capture isn't held
    if (e.pointerType === 'mouse' && activePointers.has(e.pointerId)) {
      releasePointer(e.pointerId);
    }
  };

  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointerup', onPointerUpOrCancel);
  root.addEventListener('pointercancel', onPointerUpOrCancel);
  root.addEventListener('pointerleave', onPointerLeave, true);
  window.addEventListener('pointerup', onPointerUpOrCancel);
  window.addEventListener('pointercancel', onPointerUpOrCancel);

  return () => {
    for (const pointerId of [...activePointers.keys()]) {
      releasePointer(pointerId);
    }
    root.removeEventListener('pointerdown', onPointerDown);
    root.removeEventListener('pointerup', onPointerUpOrCancel);
    root.removeEventListener('pointercancel', onPointerUpOrCancel);
    root.removeEventListener('pointerleave', onPointerLeave, true);
    window.removeEventListener('pointerup', onPointerUpOrCancel);
    window.removeEventListener('pointercancel', onPointerUpOrCancel);
  };
}

export interface CanvasTouchOptions {
  canvas: HTMLCanvasElement;
  runtime: J2meRuntime;
  isTouchToKeyEnabled: () => boolean;
  onGestureFeedback?: (label: string | null) => void;
}

/**
 * Handles both:
 * 1) Touch-to-Key mode (recommended for bolac109.jar since it has no pointerPressed):
 *    drag >= threshold -> continuous 4-way D-Pad direction; quick tap -> OK/Fire.
 * 2) Direct J2ME Pointer mode: accurately maps CSS coordinates into J2ME Canvas space.
 */
export function attachCanvasTouch(options: CanvasTouchOptions): () => void {
  const { canvas, runtime, isTouchToKeyEnabled, onGestureFeedback } = options;

  interface TouchTrack {
    startX: number;
    startY: number;
    moved: boolean;
    dirAction: J2meAction | null;
    mode: 'touch-to-key' | 'pointer';
  }

  const tracks = new Map<number, TouchTrack>();
  const SWIPE_THRESHOLD = 18;

  const mapToJ2meCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((clientX - rect.left) * scaleX)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((clientY - rect.top) * scaleY)));
    return { x, y };
  };

  const onPointerDown = (e: PointerEvent) => {
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    if (isTouchToKeyEnabled()) {
      tracks.set(e.pointerId, {
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        dirAction: null,
        mode: 'touch-to-key',
      });
    } else {
      tracks.set(e.pointerId, {
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        dirAction: null,
        mode: 'pointer',
      });
      const pt = mapToJ2meCoords(e.clientX, e.clientY);
      runtime.queuePointer('pointerpressed', pt.x, pt.y);
      onGestureFeedback?.(`Pointer (${pt.x}, ${pt.y})`);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const track = tracks.get(e.pointerId);
    if (!track) return;
    e.preventDefault();

    if (track.mode === 'pointer') {
      const pt = mapToJ2meCoords(e.clientX, e.clientY);
      runtime.queuePointer('pointerdragged', pt.x, pt.y);
      return;
    }

    const dx = e.clientX - track.startX;
    const dy = e.clientY - track.startY;
    const dist = Math.hypot(dx, dy);

    if (dist < SWIPE_THRESHOLD) {
      if (track.dirAction) {
        runtime.releaseAction(track.dirAction, `swipe:${e.pointerId}`);
        track.dirAction = null;
        onGestureFeedback?.(null);
      }
      return;
    }

    track.moved = true;
    const nextDir: J2meAction =
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'RIGHT' : 'LEFT') : dy > 0 ? 'DOWN' : 'UP';

    if (track.dirAction !== nextDir) {
      if (track.dirAction) {
        runtime.releaseAction(track.dirAction, `swipe:${e.pointerId}`);
      }
      track.dirAction = nextDir;
      runtime.pressAction(nextDir, `swipe:${e.pointerId}`);
      const arrowMap: Record<string, string> = {
        UP: '↑ Lên',
        DOWN: '↓ Xuống',
        LEFT: '← Trái',
        RIGHT: '→ Phải',
      };
      onGestureFeedback?.(arrowMap[nextDir] ?? nextDir);
    }
  };

  const onPointerUpOrCancel = (e: PointerEvent) => {
    const track = tracks.get(e.pointerId);
    if (!track) return;
    e.preventDefault();
    tracks.delete(e.pointerId);

    if (track.mode === 'pointer') {
      const pt = mapToJ2meCoords(e.clientX, e.clientY);
      runtime.queuePointer('pointerreleased', pt.x, pt.y);
      onGestureFeedback?.(null);
      return;
    }

    if (track.dirAction) {
      runtime.releaseAction(track.dirAction, `swipe:${e.pointerId}`);
      onGestureFeedback?.(null);
    } else if (!track.moved && e.type === 'pointerup') {
      // Quick tap triggers OK / Fire
      onGestureFeedback?.('OK / Chọn');
      runtime.pressAction('FIRE', `tap:${e.pointerId}`);
      setTimeout(() => {
        runtime.releaseAction('FIRE', `tap:${e.pointerId}`);
        onGestureFeedback?.(null);
      }, 90);
    } else {
      onGestureFeedback?.(null);
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUpOrCancel);
  canvas.addEventListener('pointercancel', onPointerUpOrCancel);

  return () => {
    tracks.clear();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUpOrCancel);
    canvas.removeEventListener('pointercancel', onPointerUpOrCancel);
  };
}
