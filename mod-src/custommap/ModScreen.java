import javax.microedition.lcdui.Canvas;
import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;

/**
 * Dynamic resolution & aspect-ratio manager for J2ME {@code bolac109.jar}.
 * Replaces legacy 240x320 portrait constants via 3-byte invokestatic hooks so
 * landscape screens (and higher display resolutions) expand map FOV and UI cleanly.
 */
public final class ModScreen {
    private static int W = 240;
    private static int H = 320;
    private static f currentF;
    private static Image menuLandscape;
    private static boolean menuLandscapeLoaded;
    private static f touchRefresh;
    private static int stripDx, stripDy;
    private static volatile int terrainProfiling;
    private static long refreshCount, refreshNs, peakRefreshNs;
    private static long stripPasses, fullRedraws, terrainTiles;
    private static long nextTerrainReport;
    private static long reportedRefreshCount;

    private ModScreen() {}

    public static void setFullScreen(Canvas c, boolean full) {
        c.setFullScreenMode(full);
        syncCanvas(c);
    }

    public static void syncCanvas(Canvas c) {
        if (c == null) return;
        int cw = c.getWidth();
        int ch = c.getHeight();
        if (cw > 0 && ch > 0) {
            W = cw;
            H = ch;
        }
    }

    public static void syncSize(f g) {
        if (g == null) return;
        int cw = g.getWidth();
        int ch = g.getHeight();
        if (cw > 0 && ch > 0) {
            W = cw;
            H = ch;
        }
    }

    public static int w() { return W; }
    public static int h() { return H; }
    public static int hMinus1() { return H - 1; }
    public static int hPlus1() { return H + 1; }
    public static int hPlus8() { return H + 8; }
    public static int hPlus16() { return H + 16; }
    public static int wPlus11() { return W + 11; }
    public static int halfW() { return W / 2; }
    public static int halfH() { return H / 2; }
    public static int splashX() { return 11 + W / 2; }
    public static int splashY() { return 8 + H / 2; }

    public static int cols() {
        int c = (W + 21) / 22 + 2;
        if (c < 11) c = 11;
        if (c > 95) c = 95;
        return c;
    }

    public static int rows0() {
        int r = (H - 32 + 15) / 16;
        if (r < 4) r = 4;
        if (r > 95) r = 95;
        return r;
    }

    public static int initViewH() { return rows0() * 16; }
    public static int bufW() { return (cols() + 1) * 22; }
    public static int bufWMinus2() { return bufW() - 2; }

    static int maxCameraCol(f g) { return Math.max(0, g.c - g.mb_O); }
    static int maxCameraRow(f g) { return Math.max(0, g.d - g.mb_P); }

    /** Runs on the game thread before the native renderer reads any terrain tiles. */
    public static int prepareTerrainScroll(f g) {
        if (g.mb_v == 1 && g.mb_Q == 28) {
            int col = Math.max(0, Math.min(maxCameraCol(g), g.mb_I));
            int row = Math.max(0, Math.min(maxCameraRow(g), g.mb_K));
            if (col != g.mb_I || row != g.mb_K) {
                g.mb_I = g.mb_J = col;
                g.mb_K = g.mb_L = row;
                g.ad = g.ae = 0;
                g.A = true;
            }
            // The native scroll copies the previous terrain and fills one exposed strip.
            // In loading mode it skips updating that cache altogether.
            boolean widenedStrip = stripDx != 0 || stripDy != 0;
            boolean largeStep = Math.abs(g.af) > 1 || Math.abs(g.ag) > 1;
            if ((g.s && (g.af != 0 || g.ag != 0)) || (largeStep && !widenedStrip)) {
                g.A = true;
            }
        }
        return g.ag;
    }

    static void setTerrainProfiling(int mode) {
        terrainProfiling = mode;
    }

    static void refreshTouchMap(f g) {
        int profile = terrainProfiling;
        long start = profile == 0 ? 0 : System.nanoTime();
        touchRefresh = g;
        try {
            g.modRefreshMap();
        } finally {
            touchRefresh = null;
        }
        if (profile != 0) {
            long elapsed = System.nanoTime() - start;
            refreshCount++;
            refreshNs += elapsed;
            peakRefreshNs = Math.max(peakRefreshNs, elapsed);
            flushTerrainPerf();
        }
    }

    static void flushTerrainPerf() {
        if (reportedRefreshCount == refreshCount) return;
        long now = System.nanoTime();
        if (now < nextTerrainReport) return;
        nextTerrainReport = now + 250000000L;
        reportedRefreshCount = refreshCount;
        ModTouch.reportToWeb("terrain-perf:" + refreshCount + "," + refreshNs + "," + peakRefreshNs
                + "," + stripPasses + "," + fullRedraws + "," + terrainTiles);
    }

    /** Reuse the game's strip renderer for short touch scrolls, including diagonal ones. */
    public static void drawTerrain(f g) {
        if (touchRefresh != g || g.mb_Q != 28) {
            g.modDrawTerrain();
            return;
        }
        int dx = g.af, dy = g.ag;
        int horizontal = Math.abs(dx), vertical = Math.abs(dy);
        int steps = horizontal + vertical;
        int profile = terrainProfiling;
        if (steps <= 1 && profile == 0) {
            g.modDrawTerrain();
            return;
        }
        int tiles = horizontal * g.mb_P + vertical * g.mb_O;
        int fullTiles = g.mb_O * g.mb_P;
        int col = g.mb_I, row = g.mb_K;
        int oldCol = col - dx, oldRow = row - dy;
        boolean inBounds = Math.min(col, oldCol) >= 0 && Math.max(col, oldCol) <= maxCameraCol(g)
                && Math.min(row, oldRow) >= 0 && Math.max(row, oldRow) <= maxCameraRow(g);
        // The native renderer scrolls along one axis per pass. Widen its strips
        // for larger deltas so diagonal scrolls need at most two buffer copies each way.
        if (profile != 2 && steps > 1 && tiles * 2 <= fullTiles && inBounds
                && !g.A && !g.s && !g.modTerrainDirty()) {
            stripDx = dx;
            stripDy = dy;
            try {
                if (dx != 0) {
                    g.mb_K = oldRow;
                    g.ag = 0;
                    g.modDrawTerrain();
                }
                if (dy != 0) {
                    g.mb_K = row;
                    g.af = 0;
                    g.ag = dy;
                    g.modDrawTerrain();
                }
            } finally {
                g.mb_K = row;
                g.af = g.ag = 0;
                stripDx = stripDy = 0;
            }
            if (profile != 0) {
                stripPasses += (dx == 0 || dy == 0) ? 1 : 2;
                terrainTiles += tiles;
            }
            return;
        }
        if (profile != 0) {
            if (g.A || !inBounds || (steps > 0 && (g.s || steps > 1))) {
                fullRedraws++;
                terrainTiles += fullTiles;
            } else if (steps == 1) {
                stripPasses++;
                terrainTiles += tiles;
            }
            // The native dirty-tile pass is sparse, so it is excluded from terrainTiles.
        }
        g.modDrawTerrain();
    }

    public static void drawExposedColumns(f g) {
        if (stripDx == 0) {
            g.modDrawTerrainTiles();
            return;
        }
        int left = stripDx > 0 ? g.mb_O - stripDx : 0;
        g.modDrawTerrainTiles(left, 0, left + Math.abs(stripDx) - 1, g.mb_P - 1);
    }

    public static void drawExposedRows(f g) {
        if (stripDy == 0) {
            g.modDrawTerrainTiles();
            return;
        }
        int top = stripDy > 0 ? g.mb_P - stripDy : 0;
        g.modDrawTerrainTiles(0, top, g.mb_O - 1, top + Math.abs(stripDy) - 1);
    }
    public static int bufH() { return (rows0() + 3) * 16; }
    public static int a0H() { return bufH() + 160; }
    public static int hudY0() { return initViewH() + 16; }
    public static int hudY1() { return hudY0() + 22; }
    public static int d4() { return H - 22; }
    public static int d5() { return H - 48; }
    public static int d7() { return H - 86; }
    public static int d10() { return H - 44; }
    public static int mCopyH() { return Math.max(16, H - 19); }

    public static int clampLimitW() { return Math.max(232, W - 8); }
    public static int clampRight() { return Math.max(236, W - 4); }
    public static int menuOx() { return W > 240 ? (W - 240) / 2 : 0; }
    public static int menuOy() { return H > 320 ? (H - 320) / 2 : 0; }
    public static int menuScrollX() { return 208 + menuOx(); }
    public static int minimap131() { return 131 + menuOx(); }
    public static int minimap168() { return 168 + menuOy(); }
    public static int minimap160() { return 160 + menuOy(); }
    public static int addMenuOx(int a, int b) { return a + b + menuOx(); }

    public static void setMbO(f g, int ignored) {
        syncSize(g);
        g.mb_O = cols();
    }

    public static void setMenuS(f g, int x) {
        g.S = x + menuOx();
    }

    public static void setMenuT(f g, int y) {
        g.T = y + menuOy();
    }

    private static int physSlot(f g, int id) {
        if (g == null || id < 0 || id >= 20) return id;
        int p = g.modPhysSlot(id);
        return (p >= 0 && p < 13) ? p : id;
    }

    private static boolean isFullBarPhys(int phys) {
        return phys == 2 || phys == 4 || phys == 5 || phys == 7 || phys == 10;
    }

    private static boolean isCenteredActionPhys(int phys) {
        return phys == 5 || phys == 7 || phys == 10;
    }

    public static boolean onPanelBegin(f g) {
        currentF = g;
        syncSize(g);
        boolean ok = g.modCheckC();
        int id = g.aD;
        if (W > 240 && g.modSlotDirty(id)) {
            int phys = physSlot(g, id);
            Graphics gx = g.modBufGfx(0);
            if (gx != null) {
                if (isFullBarPhys(phys)) {
                    int cx = gx.getClipX(), cy = gx.getClipY(), cw = gx.getClipWidth(), ch = gx.getClipHeight();
                    int bw = bufW();
                    gx.setClip(0, 0, bw, a0H());
                    if (g.mb_v == 1) {
                        int sy = g.modSlotSrcY(phys);
                        int sh = g.modSlotH(phys);
                        if (sh > 0) {
                            boolean centered = isCenteredActionPhys(phys);
                            int fx = centered ? 0 : 251;
                            int fw = bw - fx;
                            if (fw > 0) {
                                gx.setColor(0x2d2015);
                                gx.fillRect(fx, sy, fw, sh);
                                gx.setColor(0x6c5132);
                                gx.fillRect(fx, sy, fw, 1);
                                if (sh > 2) {
                                    gx.setColor(0x1b120b);
                                    gx.fillRect(fx, sy + sh - 1, fw, 1);
                                }
                            }
                            if (centered) {
                                int cardX = 11 + menuOx() - 2;
                                int cardW = 244;
                                gx.setColor(0x3b2919);
                                gx.fillRect(cardX, sy + 1, cardW, Math.max(1, sh - 2));
                                gx.setColor(0x9b7947);
                                gx.drawRect(cardX, sy + 1, cardW - 1, Math.max(1, sh - 3));
                            }
                        }
                    } else if (phys == 2) {
                        gx.setColor(0x2d2015);
                        gx.fillRect(11, 8, W, 22);
                        gx.setColor(0x6c5132);
                        gx.fillRect(11, 8, W, 1);
                        gx.setColor(0x1b120b);
                        gx.fillRect(11, 29, W, 1);
                    }
                    gx.setClip(cx, cy, cw, ch);
                }
                // The softkeys (physical slot 11) draw last on this same buffer.
                // Their transparent area must preserve the scene and its dialogue.
            }
        }
        return ok;
    }

    public static int panelAddX(int base, int delta) {
        int raw = base + delta;
        f g = currentF;
        if (g == null) return raw;
        int id = g.aD;
        int phys = physSlot(g, id);
        if (id == 17) {
            if (raw >= 150) return raw + (W - 240);
            if (raw >= 90) return raw + menuOx();
            return raw;
        }
        if (isCenteredActionPhys(phys)) {
            return raw + menuOx();
        }
        if (isFullBarPhys(phys) || phys == 3 || phys == 6 || phys == 8 || phys == 9) {
            return raw;
        }
        if (g.mb_v != 1) {
            return raw + menuOx();
        }
        return raw;
    }

    public static int panelAddY(int base, int delta) {
        int raw = base + delta;
        f g = currentF;
        if (g != null && g.mb_v != 1 && g.aD != 17 && g.mb_Q != 17) {
            int phys = physSlot(g, g.aD);
            if (!isFullBarPhys(phys) && phys != 3 && phys != 6 && phys != 8 && phys != 9) {
                return raw + menuOy();
            }
        }
        return raw;
    }

    public static void drawSlotPortrait(f g, Graphics gr, int id, int x, int y) {
        if (W > 240 && g != null && g.mb_v == 1 && y >= H / 2 && x > W - 240) {
            int nx = x - (W - 240) + menuOx();
            if (nx >= 0) x = nx;
        }
        g.modDrawFrame(gr, id, x, y);
    }

    public static void drawDivider(f g, Graphics gr, int id, int x, int y) {
        boolean actionOpen = g != null && (g.modSlotActive(2) || g.modSlotActive(5) || g.modSlotActive(6) || g.modSlotActive(9));
        if (W > 240 && gr != null && g != null && g.mb_v == 1) {
            if (id == 524 && y > 0) {
                // Ensure top bar 240..W is never polluted if slot 2 shifted vertically without redrawing
                gr.setColor(0x2d2015);
                gr.fillRect(x + 240, 0, W - (x + 240), y);
            } else if (id == 528 && !actionOpen) {
                int barX = Math.max(0, x - 11 + 240);
                int barY = Math.max(0, y - 8);
                int clearW = W - barX - 24;
                if (clearW > 0) {
                    gr.setColor(0x2d2015);
                    gr.fillRect(barX, barY, clearW, Math.max(24, H - barY));
                }
            }
        }
        g.modDrawFrame(gr, id, x, y);
        if (W > 240 && gr != null && !(id == 528 && actionOpen)) {
            int dx = id == 528 ? Math.max(0, x - 11 + 240) : (x + 240);
            int dy = id == 528 ? Math.max(0, y - 8) : y;
            int rem = W - dx;
            if (rem > 0) {
                gr.setColor(0x7d613c);
                gr.fillRect(dx, dy, rem, 1);
                gr.setColor(0x3a2817);
                gr.fillRect(dx, dy + 1, rem, 1);
            }
        }
    }

    public static void drawSpriteRepeatW(f g, int id, int x, int y) {
        g.modDrawSprite(id, x, y);
        if (W > 240) {
            for (int px = x + 240; px < W + 24; px += 240) {
                g.modDrawSprite(id, px, y);
            }
        }
    }

    public static void drawSpriteCenteredMenu(f g, int id, int x, int y) {
        g.modDrawSprite(id, x + menuOx(), y + menuOy());
    }

    public static void drawTitleGround(Graphics gr, int x, int y, int w, int h) {
        if (gr == null) return;
        int gw = w > W ? w : W;
        // Drawn into a[1] which is later blitted at y=24 on a[0], aligning horizon right behind the jungle base
        int groundY = 248 + menuOy();
        gr.fillRect(11 + x, 8 + groundY, gw + 24, Math.max(96, H + 64));
    }

    public static void drawTiledHill(Graphics gr, Image img, int x, int y, int anchor) {
        if (gr == null) return;
        if (!menuLandscapeLoaded) {
            menuLandscapeLoaded = true;
            try {
                menuLandscape = Image.createImage("/menu-jungle.jpg");
            } catch (java.io.IOException ignored) {
                // Keep the original landscape when the optional artwork is unavailable.
            }
        }
        if (menuLandscape != null) {
            gr.drawImage(menuLandscape, 11 + W / 2, 8 + H / 2, 3);
            return;
        }
        // Anchor a[1] at TOP|LEFT (0, 24) so y=248+menuOy lands at 272+menuOy right behind the foreground trees
        if (img != null) gr.drawImage(img, 0, 24, 20);
    }

    public static void drawMenuSky(Graphics gr, int x, int y, int width, int height) {
        if (menuLandscape == null) gr.fillRect(x + 11, y + 8, width, height);
    }

    public static void drawFullCenterBg(Graphics gr, Image img, int x, int y, int anchor) {
        if (gr == null) return;
        gr.setColor(0x000000);
        gr.fillRect(11, 8, W, H);
        if (img != null) {
            gr.drawImage(img, 11 + W / 2, 8 + H / 2, 3);
        }
    }

    public static void drawCutsceneTop(Graphics gr, int x, int y, int w, int h) {
        if (gr == null) return;
        gr.fillRect(11 + x, 8 + y, W, h);
    }

    public static void drawCutsceneBottom(Graphics gr, int x, int y, int w, int h) {
        if (gr == null) return;
        gr.fillRect(11 + x, 8 + y, W, Math.max(h, H - y + 24));
    }

    public static void drawCutsceneMiddleBg(Graphics gr, int x, int y, int w, int h) {
        if (gr == null) return;
        gr.fillRect(11 + x, 8 + y, W, h);
    }

    public static void drawCutsceneAnim(f g, int id, int x, int y, int frame) {
        g.modDrawAnim(id, x + menuOx(), y, frame);
    }
}
