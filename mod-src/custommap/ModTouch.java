/**
 * High-precision direct touch handler for J2ME Canvas {@code f}:
 *  - In-game (state 28):
 *      * Tap -> converts exact (x, y) pixel to exact (col, row) tile using camera & HUD offsets,
 *        moves cursor directly to that tile, and triggers FIRE (-5) to select/command exact target.
 *      * Drag -> pans camera smoothly by pixel/tile delta at 30 FPS.
 *  - Menus / Dialogs:
 *      * Bottom-left tap -> SOFT_LEFT (-6), Bottom-right tap -> SOFT_RIGHT (-7).
 *      * Vertical/horizontal drag -> steps UP/DOWN/LEFT/RIGHT through lists.
 *      * Center tap -> FIRE (-5).
 */
public final class ModTouch {
    private static int downX;
    private static int downY;
    private static int lastMenuX;
    private static int lastMenuY;
    private static int downCamI;
    private static int downCamK;
    private static boolean dragged;

    private static int clamp(int v, int lo, int hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    private static int floorDiv(int a, int b) {
        int q = a / b;
        if ((a ^ b) < 0 && (q * b != a)) q--;
        return q;
    }

    private static void tapKey(f g, int keyCode) {
        g.keyPressed(keyCode);
        g.keyReleased(keyCode);
    }

    public static void paint(f g, javax.microedition.lcdui.Graphics gfx) {
        ModScreen.syncSize(g);
        g.origPaint(gfx);
    }

    public static void pointerPressed(f g, int x, int y) {
        downX = x;
        downY = y;
        lastMenuX = x;
        lastMenuY = y;
        downCamI = g.mb_I;
        downCamK = g.mb_K;
        dragged = false;
    }

    public static void pointerDragged(f g, int x, int y) {
        int dx = x - downX;
        int dy = y - downY;
        if (!dragged && (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy) <= 6) {
            return;
        }
        dragged = true;

        if (g.modGet(0) == 28 && g.mb_v == 1) {
            // 1-finger map camera pan
            int maxI = Math.max(0, g.c - Math.max(1, g.mb_O - 1));
            int maxK = Math.max(0, g.d - Math.max(1, g.mb_P - 1));
            int panX = -dx;
            int panY = -dy;
            int dtx = floorDiv(panX, 22);
            int dty = floorDiv(panY, 16);
            int newI = clamp(downCamI + dtx, 0, maxI);
            int newK = clamp(downCamK + dty, 0, maxK);
            g.mb_I = newI;
            g.mb_J = newI;
            g.mb_K = newK;
            g.mb_L = newK;
            g.ad = -(panX - dtx * 22);
            g.ae = -(panY - dty * 16);
            g.repaint();
            return;
        }

        // Menu drag scrolling
        int mdx = x - lastMenuX;
        int mdy = y - lastMenuY;
        if (mdy >= 20) {
            tapKey(g, -2); // DOWN
            lastMenuY += 20;
        } else if (mdy <= -20) {
            tapKey(g, -1); // UP
            lastMenuY -= 20;
        }
        if (mdx >= 24) {
            tapKey(g, -4); // RIGHT
            lastMenuX += 24;
        } else if (mdx <= -24) {
            tapKey(g, -3); // LEFT
            lastMenuX -= 24;
        }
    }

    public static void pointerReleased(f g, int x, int y) {
        if (dragged) {
            if (g.modGet(0) == 28 && g.mb_v == 1) {
                g.ad = 0;
                g.ae = 0;
                g.repaint();
            }
            return;
        }

        int w = g.getWidth();
        int h = g.getHeight();
        int edgeZone = Math.min(110, Math.max(60, w / 3));

        // Bottom-left / bottom-right softkey tap zones (works cleanly in menus & in-game HUD)
        if (y >= h - 30) {
            if (x <= edgeZone) {
                tapKey(g, -6); // SOFT_LEFT
                return;
            }
            if (x >= w - edgeZone) {
                tapKey(g, -7); // SOFT_RIGHT
                return;
            }
        }

        if (g.modGet(0) == 28 && g.mb_v == 1) {
            // Exact pixel-to-tile selection in game
            int ox = g.a - 11;
            int oy = (g.b - 8) + g.bb - g.mb_ax;
            int col = floorDiv(x - ox, 22);
            int row = floorDiv(y - oy, 16);
            int maxCol = Math.min(Math.max(0, g.mb_O - 1), Math.max(0, (g.c - 1) - g.mb_I));
            int maxRow = Math.min(Math.max(0, g.mb_P - 1), Math.max(0, (g.d - 1) - g.mb_K));
            col = clamp(col, 0, maxCol);
            row = clamp(row, 0, maxRow);
            g.mb_y = col;
            g.mb_z = col;
            g.mb_A = row;
            g.mb_B = row;
            tapKey(g, -5); // FIRE / OK on exact target tile
            return;
        }

        // Menu tap -> FIRE / OK
        tapKey(g, -5);
    }
}
