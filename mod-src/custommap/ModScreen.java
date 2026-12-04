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
        int c = (W + 23) / 22;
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
    public static int bufH() { return (rows0() + 3) * 16; }
    public static int a0H() { return bufH() + 160; }
    public static int hudY0() { return initViewH() + 16; }
    public static int hudY1() { return hudY0() + 22; }
    public static int d4() { return H - 22; }
    public static int d5() { return H - 48; }
    public static int d7() { return H - 86; }
    public static int d10() { return H - 38; }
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

    private static boolean isHudSlot(int id) {
        return id == 2 || id == 3 || id == 4 || id == 5 || id == 7 || id == 10;
    }

    public static boolean onPanelBegin(f g) {
        currentF = g;
        syncSize(g);
        int id = g.aD;
        Graphics gx = g.modBufGfx(0);
        if (gx != null && W > 240) {
            if (isHudSlot(id)) {
                int cx = gx.getClipX(), cy = gx.getClipY(), cw = gx.getClipWidth(), ch = gx.getClipHeight();
                int bw = bufW();
                gx.setClip(0, 0, bw, a0H());
                if (g.mb_v == 1) {
                    int sy = g.modSlotSrcY(id);
                    int sh = g.modSlotH(id);
                    if (sh > 0) {
                        gx.setColor(0x2d2015);
                        gx.fillRect(0, sy, bw, sh);
                        gx.setColor(0x6c5132);
                        gx.fillRect(0, sy, bw, 1);
                        if (sh > 2) {
                            gx.setColor(0x1b120b);
                            gx.fillRect(0, sy + sh - 1, bw, 1);
                        }
                    }
                } else if (id == 2) {
                    gx.setColor(0x2d2015);
                    gx.fillRect(11, 8, W, 22);
                    gx.setColor(0x6c5132);
                    gx.fillRect(11, 8, W, 1);
                    gx.setColor(0x1b120b);
                    gx.fillRect(11, 29, W, 1);
                }
                gx.setClip(cx, cy, cw, ch);
            } else if (g.mb_v != 1 && id == 11) {
                int cx = gx.getClipX(), cy = gx.getClipY(), cw = gx.getClipWidth(), ch = gx.getClipHeight();
                gx.setClip(0, 0, bufW(), a0H());
                gx.setColor(0x18212e);
                gx.fillRect(11, 8, W, H);
                gx.setClip(cx, cy, cw, ch);
            }
        }
        return g.modCheckC();
    }

    public static int panelAddX(int base, int delta) {
        int raw = base + delta;
        f g = currentF;
        if (g == null) return raw;
        if (g.aD == 17) {
            if (raw >= 150) return raw + (W - 240);
            if (raw >= 90) return raw + menuOx();
            return raw;
        }
        if (isHudSlot(g.aD)) {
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
        if (g != null && g.mb_v != 1 && g.aD != 17 && g.mb_Q != 17 && !isHudSlot(g.aD)) {
            return raw + menuOy();
        }
        return raw;
    }

    public static void drawDivider(f g, Graphics gr, int id, int x, int y) {
        g.modDrawFrame(gr, id, x, y);
        if (W > 240 && gr != null) {
            int dx = x + 240;
            int rem = W - dx;
            if (rem > 0) {
                gr.setColor(0x7d613c);
                gr.fillRect(dx, y, rem, 1);
                gr.setColor(0x3a2817);
                gr.fillRect(dx, y + 1, rem, 1);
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
        if (gr == null || img == null) return;
        // Anchor a[1] at TOP|LEFT (0, 24) so y=248+menuOy lands at 272+menuOy right behind the foreground trees
        gr.drawImage(img, 0, 24, 20);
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
