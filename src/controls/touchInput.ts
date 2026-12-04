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
  isBoxSelectEnabled?: () => boolean;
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
  const { canvas, runtime, isTouchToKeyEnabled, isBoxSelectEnabled, onGestureFeedback } = options;

  interface TouchTrack {
    anchorX: number;
    anchorY: number;
    moved: boolean;
    dirAction: J2meAction | null;
    mode: 'touch-to-key' | 'pointer';
  }

  const tracks = new Map<number, TouchTrack>();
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
    e.preventDefault();
    cachedRect = canvas.getBoundingClientRect();
    canvas.focus({ preventScroll: true });
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic events
    }

    if (isTouchToKeyEnabled()) {
      tracks.set(e.pointerId, {
        anchorX: e.clientX,
        anchorY: e.clientY,
        moved: false,
        dirAction: null,
        mode: 'touch-to-key',
      });
    } else {
      tracks.set(e.pointerId, {
        anchorX: e.clientX,
        anchorY: e.clientY,
        moved: false,
        dirAction: null,
        mode: 'pointer',
      });
      const pt = mapToJ2meCoords(e.clientX, e.clientY);
      runtime.queuePointer('pointerpressed', pt.x, pt.y);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const track = tracks.get(e.pointerId);
    if (!track) return;
    e.preventDefault();

    if (track.mode === 'pointer') {
      const pt = mapToJ2meCoords(e.clientX, e.clientY);
      if (!track.moved && Math.hypot(e.clientX - track.anchorX, e.clientY - track.anchorY) > 8) {
        track.moved = true;
        if (isBoxSelectEnabled?.()) {
          onGestureFeedback?.('⬚ Khoanh vùng');
        }
      }
      runtime.queuePointer('pointerdragged', pt.x, pt.y);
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
      const pt = mapToJ2meCoords(e.clientX, e.clientY);
      runtime.queuePointer('pointerreleased', pt.x, pt.y);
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
  canvas.addEventListener('touchstart', preventNativeLongPress, { passive: false });
  canvas.addEventListener('contextmenu', preventNativeLongPress);
  canvas.addEventListener('selectstart', preventNativeLongPress);
  window.addEventListener('resize', invalidateRect);

  return () => {
    tracks.clear();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUpOrCancel);
    canvas.removeEventListener('pointercancel', onPointerUpOrCancel);
    canvas.removeEventListener('touchstart', preventNativeLongPress);
    canvas.removeEventListener('contextmenu', preventNativeLongPress);
    canvas.removeEventListener('selectstart', preventNativeLongPress);
    window.removeEventListener('resize', invalidateRect);
  };
}

export interface MapJoystickOptions {
  container: HTMLElement;
  knob: HTMLElement;
  canvas: HTMLCanvasElement;
  runtime: J2meRuntime;
  isTouchToKeyEnabled: () => boolean;
}

/**
 * Analog thumbstick overlay for smooth 360-degree map camera panning via ModTouch pointer deltas
 * (or D-Pad directions when Touch-to-Key mode is active).
 */
export function attachMapJoystick(opts: MapJoystickOptions): () => void {
  const { container, knob, canvas, runtime, isTouchToKeyEnabled } = opts;
  const MAX_RADIUS = 26;
  const DEADZONE = 0.16;
  const PAN_PX_PER_TICK = 14;

  let activePointerId: number | null = null;
  let centerClientX = 0;
  let centerClientY = 0;
  let nx = 0;
  let ny = 0;
  let panTimer: ReturnType<typeof setInterval> | null = null;
  let virtX = 0;
  let virtY = 0;
  let keyDir: J2meAction | null = null;

  const stopLoop = () => {
    if (panTimer) {
      clearInterval(panTimer);
      panTimer = null;
    }
    if (keyDir) {
      runtime.releaseAction(keyDir, 'joystick');
      keyDir = null;
    }
  };

  const resetKnob = () => {
    knob.style.transform = 'translate3d(0px, 0px, 0px)';
    container.classList.remove('active');
    nx = 0;
    ny = 0;
  };

  const startPanStroke = () => {
    const w = canvas.width || 240;
    const h = canvas.height || 320;
    virtX = Math.floor(w / 2);
    virtY = Math.floor(h / 2);
    runtime.queuePointer('pointerpressed', virtX, virtY);
  };

  const tickPan = () => {
    if (activePointerId === null) return;
    if (isTouchToKeyEnabled()) {
      const mag = Math.hypot(nx, ny);
      if (mag < DEADZONE) {
        if (keyDir) {
          runtime.releaseAction(keyDir, 'joystick');
          keyDir = null;
        }
        return;
      }
      const nextDir: J2meAction =
        Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'RIGHT' : 'LEFT') : ny > 0 ? 'DOWN' : 'UP';
      if (keyDir !== nextDir) {
        if (keyDir) runtime.releaseAction(keyDir, 'joystick');
        keyDir = nextDir;
        runtime.pressAction(nextDir, 'joystick');
      }
      return;
    }

    const mag = Math.hypot(nx, ny);
    if (mag < DEADZONE) return;

    const w = canvas.width || 240;
    const h = canvas.height || 320;
    const dx = -nx * PAN_PX_PER_TICK;
    const dy = -ny * PAN_PX_PER_TICK;
    let nextX = Math.round(virtX + dx);
    let nextY = Math.round(virtY + dy);

    if (nextX < 20 || nextX > w - 20 || nextY < 24 || nextY > h - 24) {
      runtime.queuePointer('pointerreleased', virtX, virtY);
      startPanStroke();
      const kickX = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? Math.max(10, dx) : Math.min(-10, dx)) : dx;
      const kickY = Math.abs(dy) > Math.abs(dx) ? (dy >= 0 ? Math.max(10, dy) : Math.min(-10, dy)) : dy;
      nextX = Math.round(virtX + kickX);
      nextY = Math.round(virtY + kickY);
    }
    virtX = Math.max(8, Math.min(w - 8, nextX));
    virtY = Math.max(8, Math.min(h - 8, nextY));
    runtime.queuePointer('pointerdragged', virtX, virtY);
  };

  const updateStick = (clientX: number, clientY: number) => {
    let dx = clientX - centerClientX;
    let dy = clientY - centerClientY;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      const s = MAX_RADIUS / dist;
      dx *= s;
      dy *= s;
    }
    nx = dx / MAX_RADIUS;
    ny = dy / MAX_RADIUS;
    knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0px)`;
  };

  const onDown = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = container.getBoundingClientRect();
    centerClientX = rect.left + rect.width / 2;
    centerClientY = rect.top + rect.height / 2;
    activePointerId = e.pointerId;
    container.classList.add('active');
    try {
      container.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
    updateStick(e.clientX, e.clientY);
    if (!isTouchToKeyEnabled()) {
      startPanStroke();
    }
    stopLoop();
    panTimer = setInterval(tickPan, 33);
  };

  const onMove = (e: PointerEvent) => {
    if (activePointerId !== e.pointerId) return;
    e.preventDefault();
    updateStick(e.clientX, e.clientY);
  };

  const onUp = (e: PointerEvent) => {
    if (activePointerId !== e.pointerId) return;
    e.preventDefault();
    activePointerId = null;
    stopLoop();
    if (!isTouchToKeyEnabled()) {
      runtime.queuePointer('pointerreleased', virtX, virtY);
    }
    resetKnob();
  };

  const blockEvent = (e: Event) => e.preventDefault();

  container.addEventListener('pointerdown', onDown);
  container.addEventListener('pointermove', onMove);
  container.addEventListener('pointerup', onUp);
  container.addEventListener('pointercancel', onUp);
  container.addEventListener('touchstart', blockEvent, { passive: false });
  container.addEventListener('contextmenu', blockEvent);
  container.addEventListener('selectstart', blockEvent);

  return () => {
    stopLoop();
    resetKnob();
    container.removeEventListener('pointerdown', onDown);
    container.removeEventListener('pointermove', onMove);
    container.removeEventListener('pointerup', onUp);
    container.removeEventListener('pointercancel', onUp);
    container.removeEventListener('touchstart', blockEvent);
    container.removeEventListener('contextmenu', blockEvent);
    container.removeEventListener('selectstart', blockEvent);
  };
}
