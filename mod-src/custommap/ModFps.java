/**
 * Decouples render repaints from the 120 ms (8.33 Hz) game logic tick so the
 * canvas updates at ~30 FPS (33 ms) without speeding up game logic or AI.
 * Adaptive: if a device/CheerpJ frame takes longer than the remaining tick budget,
 * sub-frames are skipped so logic speed never slows down.
 */
public final class ModFps {
    private static final int TARGET_FRAME_MS = 24; // ~42 FPS adaptive keyboard pan
    private static final int DRAG_PAN_STEP_MS = 16; // ~60 Hz vsync-aligned touch pan polling
    private static f owner;
    private static volatile int webSpeedPercent = 100;

    public static void setWebSpeedPercent(int pct) {
        if (pct < 100) pct = 100;
        if (pct > 300) pct = 300;
        webSpeedPercent = pct;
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

    private static void sleepQuietly(int ms) {
        if (ms <= 0) return;
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {}
    }

    public static void waitFrame(int delayMs) {
        f g = owner;
        if (g == null || g.mb_v != 1 || delayMs <= 16) {
            sleepQuietly(delayMs);
            if (g != null && g.mb_v == 1) {
                ModTouch.applyPendingPan(g);
            }
            return;
        }
        long start = System.currentTimeMillis();
        long end = start + delayMs;
        int origAd = g.ad;
        int origAe = g.ae;

        while (true) {
            long now = System.currentTimeMillis();
            long rem = end - now;
            if (rem <= 0) break;

            boolean dragging = ModTouch.isDraggingPan();
            int stepMs = dragging ? DRAG_PAN_STEP_MS : TARGET_FRAME_MS;
            long sleepMs = rem > stepMs ? stepMs : rem;
            sleepQuietly((int) sleepMs);

            now = System.currentTimeMillis();
            rem = end - now;
            if (ModTouch.applyPendingPan(g)) {
                origAd = 0;
                origAe = 0;
                continue;
            }
            if (rem <= 4) break;
            if (dragging || ModTouch.isDraggingPan()) {
                continue;
            }

            // Only repaint sub-frames when keyboard camera pan interpolation is active;
            // skipping idle sub-frame repaints saves ~65% CheerpJ canvas bridge overhead.
            if (origAd != 0 || origAe != 0) {
                g.ad = (int) ((origAd * rem) / delayMs);
                g.ae = (int) ((origAe * rem) / delayMs);
                g.repaint();
                g.serviceRepaints();
            }
        }
        if (!ModTouch.isDraggingPan() && (origAd != 0 || origAe != 0)) {
            g.ad = 0;
            g.ae = 0;
        }
    }
}
