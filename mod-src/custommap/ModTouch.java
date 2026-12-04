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
    private static int downCamPxX;
    private static int downCamPxY;
    private static volatile int targetCamPxX;
    private static volatile int targetCamPxY;
    private static volatile boolean panDirty;
    private static volatile boolean draggingPan;
    private static boolean dragged;
    private static volatile boolean boxSelectMode;
    private static volatile boolean boxSelecting;
    private static int boxStartCol;
    private static int boxStartRow;
    private static int boxEndCol;
    private static int boxEndRow;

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

    public static boolean isDraggingPan() {
        return draggingPan || panDirty;
    }

    /** Executed safely on the main game thread inside ModFps.waitFrame(). */
    public static boolean applyPendingPan(f g) {
        if (boxSelecting && g != null && g.modGet(0) == 28 && g.mb_v == 1) {
            g.mb_y = boxStartCol;
            g.mb_A = boxStartRow;
            g.mb_z = boxEndCol;
            g.mb_B = boxEndRow;
        }
        if (!panDirty || g == null || g.mb_v != 1) return false;
        panDirty = false;
        int camX = targetCamPxX;
        int camY = targetCamPxY;
        int maxI = Math.max(0, g.c - Math.max(1, g.mb_O - 2));
        int maxK = Math.max(0, g.d - Math.max(1, g.mb_P - 1));
        int newI = clamp(floorDiv(camX, 22), 0, maxI);
        int newK = clamp(floorDiv(camY, 16), 0, maxK);
        int subAd = -(camX - newI * 22);
        int subAe = -(camY - newK * 16);
        if (subAd > 0) subAd = 0;
        if (subAd < -21) subAd = -21;
        if (subAe > 0) subAe = 0;
        if (subAe < -15) subAe = -15;

        int dI = newI - g.mb_I;
        int dK = newK - g.mb_K;
        g.ad = subAd;
        g.ae = subAe;
        if (dI != 0 || dK != 0) {
            g.af = dI;
            g.ag = dK;
            g.mb_I = newI;
            g.mb_J = newI;
            g.mb_K = newK;
            g.mb_L = newK;
            g.modRefreshMap();
        }
        g.repaint();
        g.serviceRepaints();
        return true;
    }

    public static void clampCamera(f g) {
        if (g == null || g.mb_v != 1 || g.c <= 0 || g.d <= 0) return;
        int maxI = Math.max(0, g.c - Math.max(1, g.mb_O - 2));
        int maxK = Math.max(0, g.d - Math.max(1, g.mb_P - 1));
        boolean dirty = false;
        if (g.mb_I < 0) { g.mb_I = 0; g.mb_J = 0; g.ad = 0; dirty = true; }
        else if (g.mb_I > maxI) { g.mb_I = maxI; g.mb_J = maxI; dirty = true; }
        if (g.mb_K < 0) { g.mb_K = 0; g.mb_L = 0; g.ae = 0; dirty = true; }
        else if (g.mb_K > maxK) { g.mb_K = maxK; g.mb_L = maxK; dirty = true; }
        if (dirty) {
            g.af = 0;
            g.ag = 0;
            g.modRefreshMap();
        }
    }

    public static void paint(f g, javax.microedition.lcdui.Graphics gfx) {
        ModScreen.syncSize(g);
        clampCamera(g);
        if (boxSelecting && g.modGet(0) == 28 && g.mb_v == 1) {
            g.mb_y = boxStartCol;
            g.mb_A = boxStartRow;
            g.mb_z = boxEndCol;
            g.mb_B = boxEndRow;
        }
        g.origPaint(gfx);
    }

    private static int panelTopForHud(f g) {
        int h = g.getHeight();
        return g.modSlotActive(6) ? h - 86 : ((g.modSlotActive(2) || g.modSlotActive(5)) ? h - 48 : (g.modSlotActive(9) ? h - 44 : h - 22));
    }

    private static void updateBoxEndFromPointer(f g, int x, int y) {
        int ox = (g.a - 11) + g.ad;
        int oy = (g.b - 8) + g.bb - g.mb_ax + g.ae;
        int maxCol = Math.min(Math.max(0, g.mb_O - 1), Math.max(0, (g.c - 1) - g.mb_I));
        int maxRow = Math.min(Math.max(0, g.mb_P - 1), Math.max(0, (g.d - 1) - g.mb_K));
        boxEndCol = clamp(floorDiv(x - ox, 22), 0, maxCol);
        boxEndRow = clamp(floorDiv(y - oy, 16), 0, maxRow);
        g.mb_y = boxStartCol;
        g.mb_A = boxStartRow;
        g.mb_z = boxEndCol;
        g.mb_B = boxEndRow;
    }

    public static void pointerPressed(f g, int x, int y) {
        if (x == -100 && y == -100) {
            boxSelectMode = true;
            boxSelecting = false;
            return;
        }
        if (x == -101 && y == -101) {
            if (boxSelecting) {
                boxSelecting = false;
                g.keyReleased(-5);
            }
            boxSelectMode = false;
            return;
        }

        downX = x;
        downY = y;
        lastMenuX = x;
        lastMenuY = y;
        downCamPxX = g.mb_I * 22 - g.ad;
        downCamPxY = g.mb_K * 16 - g.ae;
        dragged = false;

        if (boxSelectMode && g.modGet(0) == 28 && g.mb_v == 1 && y < panelTopForHud(g)) {
            int ox = (g.a - 11) + g.ad;
            int oy = (g.b - 8) + g.bb - g.mb_ax + g.ae;
            int maxCol = Math.min(Math.max(0, g.mb_O - 1), Math.max(0, (g.c - 1) - g.mb_I));
            int maxRow = Math.min(Math.max(0, g.mb_P - 1), Math.max(0, (g.d - 1) - g.mb_K));
            int col = clamp(floorDiv(x - ox, 22), 0, maxCol);
            int row = clamp(floorDiv(y - oy, 16), 0, maxRow);
            boxSelecting = true;
            boxStartCol = col;
            boxStartRow = row;
            boxEndCol = col;
            boxEndRow = row;
            g.mb_y = col;
            g.mb_z = col;
            g.mb_A = row;
            g.mb_B = row;
            g.keyPressed(-5);
            g.repaint();
        }
    }

    public static void pointerDragged(f g, int x, int y) {
        if (boxSelecting && g.modGet(0) == 28 && g.mb_v == 1) {
            dragged = true;
            updateBoxEndFromPointer(g, x, y);
            g.repaint();
            return;
        }

        int dx = x - downX;
        int dy = y - downY;
        if (!dragged && (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy) <= 8) {
            return;
        }
        dragged = true;

        if (g.modGet(0) == 28 && g.mb_v == 1) {
            // Smooth 1.35x responsive 1-finger map camera pan (tile cache updated on game thread)
            draggingPan = true;
            int maxI = Math.max(0, g.c - Math.max(1, g.mb_O - 2));
            int maxK = Math.max(0, g.d - Math.max(1, g.mb_P - 1));
            int panX = -(dx * 27) / 20;
            int panY = -(dy * 27) / 20;
            targetCamPxX = clamp(downCamPxX + panX, 0, maxI * 22);
            targetCamPxY = clamp(downCamPxY + panY, 0, maxK * 16);
            panDirty = true;
            int curI = floorDiv(targetCamPxX, 22);
            int curK = floorDiv(targetCamPxY, 16);
            if (curI == g.mb_I && curK == g.mb_K) {
                g.ad = -(targetCamPxX - curI * 22);
                g.ae = -(targetCamPxY - curK * 16);
                g.repaint();
            }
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
        if (boxSelecting) {
            boxSelecting = false;
            if (g.modGet(0) == 28 && g.mb_v == 1) {
                updateBoxEndFromPointer(g, x, y);
            }
            g.keyReleased(-5);
            g.repaint();
            return;
        }

        if (dragged) {
            draggingPan = false;
            if (g.modGet(0) == 28 && g.mb_v == 1) {
                int camX = targetCamPxX;
                int camY = targetCamPxY;
                int maxI = Math.max(0, g.c - Math.max(1, g.mb_O - 2));
                int maxK = Math.max(0, g.d - Math.max(1, g.mb_P - 1));
                int roundedI = clamp((camX + 11) / 22, 0, maxI);
                int roundedK = clamp((camY + 8) / 16, 0, maxK);
                targetCamPxX = roundedI * 22;
                targetCamPxY = roundedK * 16;
                panDirty = true;
            }
            return;
        }

        int w = g.getWidth();
        int h = g.getHeight();
        int edgeZone = Math.min(96, Math.max(54, w / 4));

        // Bottom-left / bottom-right softkey tap zones
        if (y >= h - 32) {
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
            // Direct tap on Build / Rally / Action quickbar icons
            int panelTop = panelTopForHud(g);
            if (y >= panelTop) {
                if (g.aW > 0 && g.mb_ar > 0 && f.aV > 0) {
                    if (x >= g.aY - 22 && x < g.aY) {
                        tapKey(g, -3); // LEFT arrow in quickbar
                        return;
                    }
                    if (x >= g.aY + g.aZ && x <= g.aY + g.aZ + 22) {
                        tapKey(g, -4); // RIGHT arrow in quickbar
                        return;
                    }
                    if (x >= g.aY && x < g.aY + g.aW * f.aV) {
                        int idx = (x - g.aY) / f.aV;
                        int target = g.aX + idx;
                        if (target >= 0 && target < g.mb_ar) {
                            int steps = target - g.mb_as;
                            int dirKey = steps > 0 ? -4 : -3;
                            int n = steps < 0 ? -steps : steps;
                            for (int s = 0; s < n; s++) tapKey(g, dirKey);
                            tapKey(g, -5); // Activate tapped icon!
                            return;
                        }
                    }
                }
                tapKey(g, -5);
                return;
            }

            // Exact pixel-to-tile & visual unit-sprite hit selection
            int ox = (g.a - 11) + g.ad;
            int oy = (g.b - 8) + g.bb - g.mb_ax + g.ae;
            int relPxX = x - ox;
            int relPxY = y - oy;
            int tapCol = floorDiv(relPxX, 22);
            int tapRow = floorDiv(relPxY, 16);

            int maxCol = Math.min(Math.max(0, g.mb_O - 1), Math.max(0, (g.c - 1) - g.mb_I));
            int maxRow = Math.min(Math.max(0, g.mb_P - 1), Math.max(0, (g.d - 1) - g.mb_K));

            // Hit-test visible units/villagers first so tapping head/torso/feet picks that exact person!
            byte[][] map = g.modMap();
            int bestCol = -1;
            int bestRow = -1;
            int bestDist = Integer.MAX_VALUE;
            if (map != null) {
                for (int dr = 0; dr <= 2; dr++) {
                    int scRow = tapRow + dr;
                    if (scRow < 0 || scRow > maxRow) continue;
                    int wr = g.mb_K + scRow;
                    if (wr < 0 || wr >= map.length) continue;
                    byte[] rowArr = map[wr];
                    for (int dc = -1; dc <= 1; dc++) {
                        int scCol = tapCol + dc;
                        if (scCol < 0 || scCol > maxCol) continue;
                        int wc = g.mb_I + scCol;
                        if (wc < 0 || wc >= rowArr.length) continue;
                        int id = rowArr[wc] & 0xff;
                        if (id >= 1 && id <= 100) {
                            int ux = scCol * 22 + g.modEByte(402 + id);
                            int uy = scRow * 16 + g.modEByte(603 + id);
                            // Villager sprite renders ~26px tall above feet (uy+14 down, uy-26 top)
                            if (relPxX >= ux - 3 && relPxX <= ux + 25 && relPxY >= uy - 26 && relPxY <= uy + 15) {
                                int dcx = relPxX - (ux + 11);
                                int dcy = relPxY - (uy - 3);
                                int d2 = dcx * dcx + dcy * dcy;
                                // Prefer unit whose feet are closer vertically when stacked
                                if (d2 < bestDist) {
                                    bestDist = d2;
                                    bestCol = scCol;
                                    bestRow = scRow;
                                }
                            }
                        }
                    }
                }
            }

            int col = bestCol >= 0 ? bestCol : clamp(tapCol, 0, maxCol);
            int row = bestRow >= 0 ? bestRow : clamp(tapRow, 0, maxRow);
            g.mb_y = col;
            g.mb_z = col;
            g.mb_A = row;
            g.mb_B = row;
            tapKey(g, -5); // FIRE / OK on exact unit or tile
            return;
        }

        // Menu tap -> FIRE / OK
        tapKey(g, -5);
    }
}
