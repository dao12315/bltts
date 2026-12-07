/**
 * High-precision direct touch handler for J2ME Canvas {@code f}:
 *  - In-game (state 28):
 *      * Tap -> converts exact (x, y) pixel to exact (col, row) tile using camera & HUD offsets,
 *        moves cursor directly to that tile, and triggers FIRE (-5) to select/command exact target.
 *      * Drag -> tracks the finger and renders each newly reached camera tile.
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
    private static int targetCamPxX;
    private static int targetCamPxY;
    private static int lastDragX;
    private static int lastDragY;
    private static long lastDragMs;
    private static float velX;
    private static float velY;
    private static boolean inertiaActive;
    private static boolean holdCamValid;
    private static int holdCol;
    private static int holdRow;
    private static int holdAd;
    private static int holdAe;
    private static f panOwner;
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
        return draggingPan || panDirty || inertiaActive;
    }

    private static boolean isInGame(f g) {
        return g != null && g.modGet(0) == 28 && g.mb_v == 1;
    }

    private static int originX(f g) {
        return (g.a - 11) + g.ad;
    }

    private static int originY(f g) {
        return (g.b - 8) + g.bb - g.mb_ax + g.ae;
    }

    private static int viewportMaxCol(f g) {
        return Math.min(Math.max(0, g.mb_O - 1), Math.max(0, (g.c - 1) - g.mb_I));
    }

    private static int viewportMaxRow(f g) {
        return Math.min(Math.max(0, g.mb_P - 1), Math.max(0, (g.d - 1) - g.mb_K));
    }

    private static void syncBoxSelection(f g) {
        if (boxSelecting && isInGame(g)) {
            g.mb_y = boxStartCol;
            g.mb_A = boxStartRow;
            g.mb_z = boxEndCol;
            g.mb_B = boxEndRow;
        }
    }

    private static float clampF(float v, float lo, float hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    private static synchronized void beginPan(f g, int x, int y) {
        // The next stroke can start before the game consumes the previous release.
        boolean queued = (panDirty || inertiaActive) && panOwner == g;
        downCamPxX = queued ? targetCamPxX : g.mb_I * 22 - g.ad;
        downCamPxY = queued ? targetCamPxY : g.mb_K * 16 - g.ae;
        targetCamPxX = downCamPxX;
        targetCamPxY = downCamPxY;
        lastDragX = x;
        lastDragY = y;
        lastDragMs = System.currentTimeMillis();
        velX = 0f;
        velY = 0f;
        inertiaActive = false;
        panOwner = g;
        draggingPan = false;
    }

    private static synchronized void queuePan(f g, int x, int y, boolean held) {
        if (panOwner != g) return;
        int maxPxX = ModScreen.maxCameraCol(g) * 22;
        int maxPxY = ModScreen.maxCameraRow(g) * 16;
        int nextPxX = clamp(downCamPxX - (x - downX) * 11 / 10, 0, maxPxX);
        int nextPxY = clamp(downCamPxY - (y - downY) * 11 / 10, 0, maxPxY);
        long now = System.currentTimeMillis();
        if (held) {
            long dt = now - lastDragMs;
            if (dt > 0 && dt < 160) {
                float scale = 16f / (float) dt;
                float ivx = clampF(-((x - lastDragX) * 1.1f) * scale, -24f, 24f);
                float ivy = clampF(-((y - lastDragY) * 1.1f) * scale, -24f, 24f);
                velX = velX * 0.45f + ivx * 0.55f;
                velY = velY * 0.45f + ivy * 0.55f;
            }
            lastDragX = x;
            lastDragY = y;
            lastDragMs = now;
        } else {
            if (now - lastDragMs < 110 && (Math.abs(velX) + Math.abs(velY)) >= 2.2f) {
                inertiaActive = true;
            } else {
                velX = 0f;
                velY = 0f;
                inertiaActive = false;
            }
        }
        boolean changed = nextPxX != targetCamPxX || nextPxY != targetCamPxY;
        targetCamPxX = nextPxX;
        targetCamPxY = nextPxY;
        draggingPan = held;
        int curPxX = g.mb_I * 22 - g.ad;
        int curPxY = g.mb_K * 16 - g.ae;
        if (changed || nextPxX != curPxX || nextPxY != curPxY) {
            panDirty = true;
        }
    }

    public static synchronized void cancelPan() {
        panOwner = null;
        draggingPan = false;
        panDirty = false;
        inertiaActive = false;
        velX = 0f;
        velY = 0f;
        holdCamValid = false;
    }

    /** Only the game thread changes the camera and rebuilds the map buffers. */
    public static boolean applyPendingPan(f g) {
        syncBoxSelection(g);
        boolean tileChanged = false;
        synchronized (ModTouch.class) {
            if (g == null) return false;
            if (g.mb_v != 1 || g.mb_Q != 28) {
                cancelPan();
                return false;
            }
            if (inertiaActive && !draggingPan && panOwner == g) {
                int maxPxX = ModScreen.maxCameraCol(g) * 22;
                int maxPxY = ModScreen.maxCameraRow(g) * 16;
                int nextPxX = clamp(Math.round(targetCamPxX + velX), 0, maxPxX);
                int nextPxY = clamp(Math.round(targetCamPxY + velY), 0, maxPxY);
                if (nextPxX == targetCamPxX) velX = 0f;
                if (nextPxY == targetCamPxY) velY = 0f;
                targetCamPxX = nextPxX;
                targetCamPxY = nextPxY;
                velX *= 0.82f;
                velY *= 0.82f;
                if (Math.abs(velX) < 0.7f && Math.abs(velY) < 0.7f) {
                    velX = 0f;
                    velY = 0f;
                    inertiaActive = false;
                }
                panDirty = true;
            }
            if (!panDirty || panOwner != g) return false;
            panDirty = false;
            int maxPxX = ModScreen.maxCameraCol(g) * 22;
            int maxPxY = ModScreen.maxCameraRow(g) * 16;
            int px = clamp(targetCamPxX, 0, maxPxX);
            int py = clamp(targetCamPxY, 0, maxPxY);
            int col = px / 22;
            int row = py / 16;
            int newAd = -(px % 22);
            int newAe = -(py % 16);
            tileChanged = (col != g.mb_I || row != g.mb_K);
            if (!tileChanged && newAd == g.ad && newAe == g.ae) return false;
            if (tileChanged) {
                g.af += col - g.mb_I;
                g.ag += row - g.mb_K;
                g.mb_I = g.mb_J = col;
                g.mb_K = g.mb_L = row;
            }
            g.ad = newAd;
            g.ae = newAe;
            holdCol = col;
            holdRow = row;
            holdAd = newAd;
            holdAe = newAe;
            holdCamValid = (newAd != 0 || newAe != 0);
        }
        if (tileChanged) {
            g.modRefreshMap();
        }
        g.repaint();
        g.serviceRepaints();
        return true;
    }

    public static void paint(f g, javax.microedition.lcdui.Graphics gfx) {
        ModScreen.syncSize(g);
        syncBoxSelection(g);
        if (holdCamValid && isInGame(g)) {
            if (g.mb_I == holdCol && g.mb_K == holdRow && g.ad == 0 && g.ae == 0) {
                g.ad = holdAd;
                g.ae = holdAe;
            } else if (g.mb_I != holdCol || g.mb_K != holdRow || g.ad != holdAd || g.ae != holdAe) {
                holdCamValid = false;
            }
        }
        g.origPaint(gfx);
    }

    private static int panelTopForHud(f g) {
        int h = g.getHeight();
        return g.modSlotActive(6) ? h - 86 : ((g.modSlotActive(2) || g.modSlotActive(5)) ? h - 48 : (g.modSlotActive(9) ? h - 44 : h - 22));
    }

    private static boolean updateBoxEndFromPointer(f g, int x, int y) {
        int nextCol = clamp(floorDiv(x - originX(g), 22), 0, viewportMaxCol(g));
        int nextRow = clamp(floorDiv(y - originY(g), 16), 0, viewportMaxRow(g));
        boolean changed = nextCol != boxEndCol || nextRow != boxEndRow;
        boxEndCol = nextCol;
        boxEndRow = nextRow;
        syncBoxSelection(g);
        return changed;
    }

    public static void pointerPressed(f g, int x, int y) {
        if (x == -102) {
            ModFps.setWebSpeedPercent(y);
            return;
        }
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
        if (g.mb_v == 1 && g.mb_Q == 28) beginPan(g, x, y);
        else cancelPan();
        dragged = false;

        if (boxSelectMode && isInGame(g) && y < panelTopForHud(g)) {
            int col = clamp(floorDiv(x - originX(g), 22), 0, viewportMaxCol(g));
            int row = clamp(floorDiv(y - originY(g), 16), 0, viewportMaxRow(g));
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
            if (updateBoxEndFromPointer(g, x, y)) {
                g.repaint();
            }
            return;
        }

        int dx = x - downX;
        int dy = y - downY;
        if (!dragged && (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy) <= 4) {
            return;
        }
        dragged = true;

        if (g.modGet(0) == 28 && g.mb_v == 1) {
            queuePan(g, x, y, true);
            return;
        }

        // Menu drag scrolling
        int mdx = x - lastMenuX;
        int mdy = y - lastMenuY;
        if (mdy >= 16) {
            tapKey(g, -2); // DOWN
            lastMenuY += 16;
        } else if (mdy <= -16) {
            tapKey(g, -1); // UP
            lastMenuY -= 16;
        }
        if (mdx >= 20) {
            tapKey(g, -4); // RIGHT
            lastMenuX += 20;
        } else if (mdx <= -20) {
            tapKey(g, -3); // LEFT
            lastMenuX -= 20;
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
            if (g.mb_Q == 28 && g.mb_v == 1) queuePan(g, x, y, false);
            else cancelPan();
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

        if (isInGame(g)) {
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
            int relPxX = x - originX(g);
            int relPxY = y - originY(g);
            int tapCol = floorDiv(relPxX, 22);
            int tapRow = floorDiv(relPxY, 16);

            int maxCol = viewportMaxCol(g);
            int maxRow = viewportMaxRow(g);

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
