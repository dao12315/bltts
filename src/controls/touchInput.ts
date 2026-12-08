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
 * 1) Touch-to-Key mode (smart mobile touch on game screen for hard-key games like bolac109.jar):
 *    - Drag/swipe anywhere -> responsive floating-joystick 4-way D-Pad with dynamic anchor.
 *    - Tap bottom-left softkey zone -> Left Soft Key (L / OK tick).
 *    - Tap bottom-right softkey zone -> Right Soft Key (R / Menu / Back).
 *    - Tap elsewhere -> Center OK / Fire.
 * 2) Direct J2ME Pointer mode: maps CSS coordinates into J2ME Canvas space.
 */
export function attachCanvasTouch(options: CanvasTouchOptions): () => void {
  const { canvas, runtime, isTouchToKeyEnabled, onGestureFeedback } = options;

  interface TouchTrack {
    anchorX: number;
    anchorY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    dirAction: J2meAction | null;
    mode: 'touch-to-key' | 'pointer';
  }

  const tracks = new Map<number, TouchTrack>();
  let directPointer: number | null = null;
  const SWIPE_THRESHOLD = 16;
  const MAX_ANCHOR_RADIUS = 34;
  let cachedRect: DOMRect | null = null;

  const invalidateRect = () => {
    cachedRect = null;
  };
  const getCanvasRect = (): DOMRect => {
    if (!cachedRect) cachedRect = canvas.getBoundingClientRect();
    return cachedRect;
  };

  const mapToJ2meCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = getCanvasRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor((clientX - rect.left) * scaleX)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((clientY - rect.top) * scaleY)));
    return { x, y };
  };

  const resolveTapAction = (clientX: number, clientY: number): { action: J2meAction; label: string } => {
    const rect = getCanvasRect();
    if (rect.width > 0 && rect.height > 0) {
      const rx = (clientX - rect.left) / rect.width;
      const ry = (clientY - rect.top) / rect.height;
      if (ry >= 0.82 && rx <= 0.28) {
        return { action: 'SOFT_LEFT', label: 'L (Chọn)' };
      }
      if (ry >= 0.82 && rx >= 0.72) {
        return { action: 'SOFT_RIGHT', label: 'R (Menu)' };
      }
    }
    return { action: 'FIRE', label: 'OK / Chọn' };
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (directPointer !== null) return;
    const touchToKey = isTouchToKeyEnabled();
    if (!touchToKey && tracks.size > 0) return;
    cachedRect = canvas.getBoundingClientRect();
    canvas.focus({ preventScroll: true });
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    if (touchToKey) {
      tracks.set(e.pointerId, {
        anchorX: e.clientX,
        anchorY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
        dirAction: null,
        mode: 'touch-to-key',
      });
    } else {
      directPointer = e.pointerId;
      const pt = mapToJ2meCoords(e.clientX, e.clientY);
      tracks.set(e.pointerId, {
        anchorX: e.clientX,
        anchorY: e.clientY,
        lastX: pt.x,
        lastY: pt.y,
        moved: false,
        dirAction: null,
        mode: 'pointer',
      });
      runtime.queuePointer('pointerpressed', pt.x, pt.y);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const track = tracks.get(e.pointerId);
    if (!track) return;
    e.preventDefault();

    if (track.mode === 'pointer') {
      const pt = mapToJ2meCoords(e.clientX, e.clientY);
      if (!track.moved) {
        if (Math.hypot(e.clientX - track.anchorX, e.clientY - track.anchorY) < 7) return;
        track.moved = true;
      }
      // Skip duplicate J2ME canvas coordinates to avoid redundant WASM bridge crossings.
      if (pt.x !== track.lastX || pt.y !== track.lastY) {
        track.lastX = pt.x;
        track.lastY = pt.y;
        runtime.queuePointer('pointerdragged', pt.x, pt.y);
      }
      return;
    }

    const dx = e.clientX - track.anchorX;
    const dy = e.clientY - track.anchorY;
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
    // Dynamic floating joystick anchor so reversing direction is instant
    if (dist > MAX_ANCHOR_RADIUS) {
      const ratio = (dist - MAX_ANCHOR_RADIUS) / dist;
      track.anchorX += dx * ratio;
      track.anchorY += dy * ratio;
    }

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
      directPointer = null;
      if (e.type === 'pointerup') {
        const pt = mapToJ2meCoords(e.clientX, e.clientY);
        if (track.moved) runtime.queuePointer('pointerdragged', pt.x, pt.y);
        runtime.queuePointer('pointerreleased', pt.x, pt.y);
      } else {
        runtime.queuePointer('pointerpressed', -104, 0);
      }
      onGestureFeedback?.(null);
      return;
    }

    if (track.dirAction) {
      runtime.releaseAction(track.dirAction, `swipe:${e.pointerId}`);
      onGestureFeedback?.(null);
    } else if (!track.moved && e.type === 'pointerup') {
      const { action, label } = resolveTapAction(e.clientX, e.clientY);
      onGestureFeedback?.(label);
      runtime.pressAction(action, `tap:${e.pointerId}`);
      setTimeout(() => {
        runtime.releaseAction(action, `tap:${e.pointerId}`);
        onGestureFeedback?.(null);
      }, 90);
    } else {
      onGestureFeedback?.(null);
    }
  };

  const preventNativeLongPress = (e: Event) => {
    e.preventDefault();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUpOrCancel);
  canvas.addEventListener('pointercancel', onPointerUpOrCancel);
  canvas.addEventListener('lostpointercapture', onPointerUpOrCancel);
  canvas.addEventListener('touchstart', preventNativeLongPress, { passive: false });
  canvas.addEventListener('contextmenu', preventNativeLongPress);
  canvas.addEventListener('selectstart', preventNativeLongPress);
  window.addEventListener('resize', invalidateRect);

  return () => {
    if (directPointer !== null) runtime.queuePointer('pointerpressed', -104, 0);
    for (const [pointerId, track] of tracks) {
      if (track.dirAction) runtime.releaseAction(track.dirAction, `swipe:${pointerId}`);
    }
    tracks.clear();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUpOrCancel);
    canvas.removeEventListener('pointercancel', onPointerUpOrCancel);
    canvas.removeEventListener('lostpointercapture', onPointerUpOrCancel);
    canvas.removeEventListener('touchstart', preventNativeLongPress);
    canvas.removeEventListener('contextmenu', preventNativeLongPress);
    canvas.removeEventListener('selectstart', preventNativeLongPress);
    window.removeEventListener('resize', invalidateRect);
  };
}
