/** Presents the emulator's completed LCD surface on the next eligible display frame. */
export function createFramePresenter(screen: CanvasRenderingContext2D, onFrame?: () => void) {
  let latest: HTMLCanvasElement | null = null;
  let request = 0;
  let nextFrame: number | null = null;
  let interval = 1000 / 60;

  function flush() {
    if (latest) {
      screen.drawImage(latest, 0, 0);
      onFrame?.();
    }
    latest = null;
  }

  function present(now: number) {
    request = 0;
    if (!latest) return;
    if (nextFrame === null || now + 1 >= nextFrame) {
      flush();
      nextFrame = nextFrame === null || now - nextFrame >= interval
        ? now + interval
        : nextFrame + interval;
    } else {
      request = requestAnimationFrame(present);
    }
  }

  return {
    queue(source: HTMLCanvasElement) {
      latest = source;
      if (!request) request = requestAnimationFrame(present);
    },
    setRate(fps: 30 | 60) {
      interval = 1000 / fps;
      nextFrame = null;
    },
    flush,
    reset() {
      if (request) cancelAnimationFrame(request);
      request = 0;
      latest = null;
      nextFrame = null;
    },
  };
}
