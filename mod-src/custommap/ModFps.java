/**
 * Decouples render repaints from the 120 ms (8.33 Hz) game logic tick so the
 * canvas updates at ~30 FPS (33 ms) without speeding up game logic or AI.
 * Adaptive: if a device/CheerpJ frame takes longer than the remaining tick budget,
 * sub-frames are skipped so logic speed never slows down.
 */
public final class ModFps {
    private static final int TARGET_FRAME_MS = 33; // ~30 FPS
    private static f owner;

    public static int adjustedDelay(f game, int baseDelay) {
        owner = game;
        return ModSpeed.adjustedDelay(game, baseDelay);
    }

    private static void sleepQuietly(int ms) {
        if (ms <= 0) return;
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {}
    }

    public static void waitFrame(int delayMs) {
        if (delayMs <= 0) return;
        f g = owner;
        if (g == null || g.mb_v != 1 || delayMs <= TARGET_FRAME_MS + 8) {
            sleepQuietly(delayMs);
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

            long sleepMs = rem > TARGET_FRAME_MS ? TARGET_FRAME_MS : rem;
            sleepQuietly((int) sleepMs);

            now = System.currentTimeMillis();
            rem = end - now;
            if (rem <= 6) break;

            // Interpolate any pending camera pixel offset across sub-frames
            if (origAd != 0 || origAe != 0) {
                g.ad = (int) ((origAd * rem) / delayMs);
                g.ae = (int) ((origAe * rem) / delayMs);
            }
            g.repaint();
            g.serviceRepaints();
        }
        if (origAd != 0 || origAe != 0) {
            g.ad = 0;
            g.ae = 0;
        }
    }
}
