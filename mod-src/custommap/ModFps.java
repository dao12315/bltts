/** Adds camera frames during the native game loop's existing sleep budget. */
public final class ModFps {
    private static final long MS = 1000000L;
    private static final long SECOND = 1000 * MS;
    private static final long SIMULATION_RESERVE = 4 * MS;
    private static final Object PAN_WAKE = new Object();
    private static f owner;
    private static volatile int webSpeedPercent = 100;
    private static volatile boolean hidden;
    private static long lastBackgroundPaint = System.nanoTime() - SECOND;
    private static int fps = 60;
    private static int expensiveFrames;
    private static long lastFrame = System.nanoTime() - SECOND;
    private static long lastCameraWork = lastFrame;
    private static long lastPaintCost;

    public static void setWebSpeedPercent(int pct) {
        webSpeedPercent = Math.max(100, Math.min(300, pct));
    }

    static void setHidden(f game, boolean value) {
        hidden = value;
        if (value) ModTouch.cancelPan();
        else game.repaint();
        wakeForPan();
    }

    public static void repaint(f game) {
        if (hidden) {
            long now = System.nanoTime();
            if (now - lastBackgroundPaint < SECOND) {
                // The original game waits for paint to acknowledge this request.
                game.modAcknowledgePaint();
                return;
            }
            lastBackgroundPaint = now;
        }
        game.repaint();
    }

    public static int adjustedDelay(f game, int baseDelay) {
        owner = game;
        if (game == null || game.mb_v != 1 || game.mb_Q != 28) ModTouch.cancelPan();
        int delay = ModSpeed.adjustedDelay(game, baseDelay);
        int pct = webSpeedPercent;
        if (pct > 100 && game != null && game.modGet(0) == 28 && game.mb_v == 1) {
            delay = Math.max(16, (delay * 100) / pct);
        }
        return delay;
    }

    static void wakeForPan() {
        synchronized (PAN_WAKE) {
            PAN_WAKE.notify();
        }
    }

    private static void sleepUntil(long deadline, boolean wakeForPan) {
        try {
            synchronized (PAN_WAKE) {
                while (!wakeForPan || !ModTouch.hasPendingPan()) {
                    long remaining = deadline - System.nanoTime();
                    if (remaining <= 0) return;
                    PAN_WAKE.wait(remaining / MS, (int) (remaining % MS));
                }
            }
        } catch (InterruptedException ignored) {}
    }

    private static void setRate(int rate) {
        if (fps == rate) return;
        fps = rate;
        expensiveFrames = 0;
        ModTouch.reportToWeb("frame-rate:" + rate);
    }

    private static void trackFrameCost(long cost) {
        lastPaintCost = cost;
        if (fps == 60) {
            // Leave room for input and presentation in a 16.7 ms frame.
            expensiveFrames = cost >= 14 * MS ? expensiveFrames + 1 : 0;
            if (expensiveFrames >= 4) setRate(30);
        }
    }

    static void beforeGameTick(f g) {
        long now = System.nanoTime();
        if (ModTouch.hasPendingPan() && now - lastFrame >= SECOND / fps) {
            // Use the game's regular repaint when there was no time for a camera sub-frame.
            ModTouch.applyPendingPan(g, now, false);
            lastFrame = now;
        }
    }

    public static void waitFrame(int delayMs) {
        if (delayMs <= 0) return;
        long start = System.nanoTime();
        long duration = delayMs * MS;
        long deadline = start + duration;
        f g = owner;
        if (hidden || g == null || g.mb_v != 1 || g.mb_Q != 28) {
            sleepUntil(deadline, false);
            return;
        }

        if (start - lastCameraWork >= 4 * SECOND) {
            setRate(60);
            lastPaintCost = 0;
            expensiveFrames = 0;
        }
        int origAd = g.ad;
        int origAe = g.ae;
        while (!hidden) {
            long now = System.nanoTime();
            if (deadline - now <= SIMULATION_RESERVE + lastPaintCost) break;
            boolean pan = ModTouch.hasPendingPan();
            boolean keyboard = (origAd != 0 || origAe != 0) && !ModTouch.isDraggingPan();
            if (!pan && !keyboard) {
                sleepUntil(deadline, true);
                continue;
            }
            long nextFrame = lastFrame + SECOND / fps;
            if (keyboard && !pan) nextFrame = Math.max(nextFrame, start + SECOND / fps);
            if (now < nextFrame) {
                sleepUntil(Math.min(nextFrame, deadline), false);
                continue;
            }

            boolean painted = false;
            if (pan) {
                painted = ModTouch.applyPendingPan(g, now, true);
                if (painted) origAd = origAe = 0;
            } else if (keyboard) {
                int ad = (int) (origAd * (deadline - now) / duration);
                int ae = (int) (origAe * (deadline - now) / duration);
                if (ad != g.ad || ae != g.ae) {
                    g.ad = ad;
                    g.ae = ae;
                    g.repaint();
                    g.serviceRepaints();
                    painted = true;
                }
            }
            lastFrame = now;
            lastCameraWork = now;
            if (painted) trackFrameCost(System.nanoTime() - now);
        }
        sleepUntil(deadline, false);
        if (!ModTouch.isDraggingPan() && (origAd != 0 || origAe != 0)) {
            g.ad = g.ae = 0;
        }
    }
}
