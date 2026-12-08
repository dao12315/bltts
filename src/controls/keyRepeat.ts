export interface QueuedEvent {
  kind: 'keydown' | 'keyup' | 'pointerpressed' | 'pointerdragged' | 'pointerreleased' | 'player-eom' | 'player-video-frame' | 'visibility';
  args?: [number, number, boolean, boolean];
  x?: number;
  y?: number;
  player?: unknown;
}

export class EventQueue {
  private waiters: Array<() => void> = [];
  private started = false;
  private queue: QueuedEvent[] = [];

  queueEvent(evt: QueuedEvent, skipIfExists: ((e: QueuedEvent) => boolean) | null = null): void {
    if (!this.started) return;
    if (skipIfExists && this.queue.some(skipIfExists)) {
      return;
    }
    if (evt.kind === 'pointerdragged' && this.queue.length > 0) {
      const last = this.queue[this.queue.length - 1];
      if (last.kind === 'pointerdragged') {
        last.x = evt.x;
        last.y = evt.y;
        return;
      }
    }
    this.queue.push(evt);
    const resolve = this.waiters.shift();
    resolve?.();
  }

  async waitForEvent(): Promise<QueuedEvent> {
    this.started = true;
    while (this.queue.length === 0) {
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return this.queue.shift()!;
  }
}

export type KeyRepeatType = 'down' | 'repeat' | 'up' | 'click';

export interface KeyRepeatArgs {
  symbol: number;
  ctrlKey: boolean;
  shiftKey: boolean;
}

interface KeyState {
  args: KeyRepeatArgs;
  timeoutId: ReturnType<typeof setTimeout> | null;
  intervalId: ReturnType<typeof setInterval> | null;
}

export class KeyRepeatManager {
  static TIME_TO_FIRST_REPEAT = 320;
  static REPEAT_INTERVAL = 45;

  private keyStates = new Map<string, KeyState>();
  private listener: ((type: KeyRepeatType, key: string, args: KeyRepeatArgs) => void) | null = null;

  register(cb: (type: KeyRepeatType, key: string, args: KeyRepeatArgs) => void): void {
    this.listener = cb;
  }

  post(isDown: boolean, key: string, args: KeyRepeatArgs): void {
    const existing = this.keyStates.get(key);
    if (isDown) {
      if (existing) {
        existing.args = args;
        return;
      }
      const state: KeyState = {
        args,
        timeoutId: null,
        intervalId: null,
      };
      this.keyStates.set(key, state);
      this.emit('down', key, state.args);

      state.timeoutId = setTimeout(() => {
        this.emit('repeat', key, state.args);
        state.intervalId = setInterval(() => {
          this.emit('repeat', key, state.args);
        }, KeyRepeatManager.REPEAT_INTERVAL);
      }, KeyRepeatManager.TIME_TO_FIRST_REPEAT);
    } else if (existing) {
      this.emit('up', key, existing.args);
      if (existing.intervalId === null) {
        if (existing.timeoutId !== null) clearTimeout(existing.timeoutId);
        this.emit('click', key, existing.args);
      } else {
        clearInterval(existing.intervalId);
      }
      this.keyStates.delete(key);
    }
  }

  reset(): void {
    for (const [key, state] of this.keyStates.entries()) {
      if (state.timeoutId !== null) clearTimeout(state.timeoutId);
      if (state.intervalId !== null) clearInterval(state.intervalId);
      this.emit('up', key, state.args);
    }
    this.keyStates.clear();
  }

  private emit(type: KeyRepeatType, key: string, args: KeyRepeatArgs): void {
    try {
      this.listener?.(type, key, args);
    } catch (err) {
      console.error('KeyRepeat listener error:', err);
    }
  }
}
