import java.lang.reflect.Method;
import java.util.Vector;
import javax.microedition.lcdui.Graphics;

/** Direct touch input for the original map, action bar, menus and dialogs. */
public final class ModTouch {
    private static final int SOFTKEY_HEIGHT = 22;
    private static final int CAN_SELECT_BOX = 1;
    private static final int HAS_SELECTION = 2;
    private static final int IS_BOX_ARMED = 4;
    private static final int IS_MAP = 8;
    private static final int IS_QUICKBAR = 16;
    private static final int IS_PLACING = 32;
    private static final int HAS_PREVIEW = 64;
    private static final int IS_CONSTRUCTION = 128;
    private static final int IS_CONFIRMATION = 256;
    private static final int IS_SOUND_PROMPT = 512;
    private static final int IS_MAP_MESSAGE = 1024;
    private static final int MAP_TAP = 1;
    private static final int QUICKBAR_HIGHLIGHT = 2;
    private static final int QUICKBAR_ACTIVATE = 3;
    private static final int BOX_SELECTION = 4;
    private static final int CONFIRM_PLACEMENT = 5;
    private static final int CLEAR_SELECTION = 6;
    private static final Vector<int[]> pendingActions = new Vector<int[]>();
    private static volatile boolean directControls = true;
    private static boolean webControlsAvailable = true;
    private static Method webSay;
    private static int sentControls = -1;
    private static final int[] lastInfo = new int[9];
    private static boolean sentInfo;
    private static volatile int previewCol = -1;
    private static volatile int previewRow = -1;
    private static int previewPlacement;
    private static int gestureState;
    private static int quickbarStart;
    private static int downButton;
    private static boolean quickbarGesture;
    private static boolean mapGesture;
    private static int downX;
    private static int downY;
    private static int lastMenuX;
    private static int lastMenuY;
    private static int downCamPxX;
    private static int downCamPxY;
    private static double targetCamPxX;
    private static double targetCamPxY;
    private static int lastDragX;
    private static int lastDragY;
    private static long lastDragNanos;
    private static long inertiaNanos;
    private static double velX;
    private static double velY;
    private static volatile boolean inertiaActive;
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

    static void tapKey(f g, int keyCode) {
        g.keyPressed(keyCode);
        g.keyReleased(keyCode);
    }

    public static boolean isDraggingPan() {
        return draggingPan || panDirty || inertiaActive;
    }

    static boolean hasPendingPan() {
        return panDirty || inertiaActive;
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

    private static boolean isOnMap(f g) {
        return isInGame(g) && !ModTouchMenu.isConfirmation(g) && !isMapMessage(g);
    }

    private static boolean isMapMessage(f g) {
        // The campfire's message panel only exposes the right softkey.
        return isInGame(g) && g.mb_w == 4 && g.Y == 4;
    }

    private static boolean isPlacing(f g) {
        return isOnMap(g) && g.mb_w == 3;
    }

    private static boolean hasSelection(f g) {
        return g.mb_k > 0 || g.mb_F >= 0 || (g.mb_w == 2 && g.q > 0);
    }

    private static void queueAction(int kind, int first, int second, int third, int fourth) {
        int[] action = {kind, first, second, third, fourth};
        synchronized (pendingActions) {
            int last = pendingActions.size() - 1;
            if (kind == QUICKBAR_HIGHLIGHT && last >= 0 && pendingActions.elementAt(last)[0] == kind) {
                pendingActions.setElementAt(action, last);
            } else {
                pendingActions.addElement(action);
            }
        }
    }

    private static void setCursor(f g, int col, int row) {
        g.mb_y = g.mb_z = col;
        g.mb_A = g.mb_B = row;
    }

    public static void beginInputTick(f g) {
        ResponsiveKeys.begin(g);
        ModScreen.flushTerrainPerf();
        if (!isOnMap(g)) {
            pendingActions.removeAllElements();
            previewCol = previewRow = -1;
            boxSelectMode = boxSelecting = false;
            return;
        }
        ModFps.beforeGameTick(g);
        if (!isPlacing(g)) previewCol = previewRow = -1;
        if (!pendingActions.isEmpty()) applyAction(g, pendingActions.remove(0));
    }

    private static void applyAction(f g, int[] action) {
        if (action[0] == CLEAR_SELECTION) {
            if (!isPlacing(g) && hasSelection(g)) g.k = true;
        } else if (action[0] == BOX_SELECTION) {
            if (isPlacing(g)) return;
            // The native selection scans from B/C + 1 through B/C + D/E.
            g.B = Math.min(action[1], action[3]) - 1;
            g.C = Math.min(action[2], action[4]) - 1;
            g.D = Math.abs(action[3] - action[1]) + 1;
            g.E = Math.abs(action[4] - action[2]) + 1;
            g.n = 0;
            g.modTouchSelectBox();
            if (g.mb_k == 0 && g.mb_F < 0) g.k = true;
        } else if (action[0] == QUICKBAR_HIGHLIGHT || action[0] == QUICKBAR_ACTIVATE) {
            if (!hasQuickbar(g)) return;
            int index = clamp(action[1], 0, g.mb_ar - 1);
            g.aX = clamp(g.aX, Math.max(0, index - g.aW + 1), index);
            g.mb_as = index;
            g.modTouchRefreshQuickbar();
            if (action[0] == QUICKBAR_ACTIVATE) tapKey(g, -5);
        } else {
            int col = action[1] - g.mb_I;
            int row = action[2] - g.mb_K;
            if (col < 0 || row < 0 || col > viewportMaxCol(g) || row > viewportMaxRow(g)) return;
            if (action[0] == CONFIRM_PLACEMENT && (!isPlacing(g) || !hasPreview(g))) return;
            setCursor(g, col, row);
            if (action[0] == CONFIRM_PLACEMENT) {
                tapKey(g, -5);
            } else if (isPlacing(g)) {
                previewPlacement = g.modTouchPlacement();
                previewCol = action[1];
                previewRow = action[2];
            } else {
                // Do not reuse a target left under the previous keyboard cursor.
                g.mb_W = 0;
                g.n = 0;
                tapKey(g, -5);
            }
        }
        g.repaint();
    }

    private static double clampDouble(double v, double lo, double hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    private static void stopInertia() {
        velX = velY = 0;
        inertiaActive = false;
    }

    private static synchronized void beginPan(f g, int x, int y) {
        // The next stroke can start before the game consumes the previous release.
        boolean queued = (panDirty || inertiaActive) && panOwner == g;
        downCamPxX = queued ? (int) Math.round(targetCamPxX) : g.mb_I * 22 - g.ad;
        downCamPxY = queued ? (int) Math.round(targetCamPxY) : g.mb_K * 16 - g.ae;
        targetCamPxX = downCamPxX;
        targetCamPxY = downCamPxY;
        lastDragX = x;
        lastDragY = y;
        lastDragNanos = System.nanoTime();
        stopInertia();
        panOwner = g;
        draggingPan = false;
    }

    private static synchronized void queuePan(f g, int x, int y, boolean held) {
        if (panOwner != g) return;
        int maxPxX = ModScreen.maxCameraCol(g) * 22;
        int maxPxY = ModScreen.maxCameraRow(g) * 16;
        int nextPxX = clamp(downCamPxX - (x - downX) * 11 / 10, 0, maxPxX);
        int nextPxY = clamp(downCamPxY - (y - downY) * 11 / 10, 0, maxPxY);
        long now = System.nanoTime();
        boolean alreadyPending = hasPendingPan();
        if (held) {
            if (x != lastDragX || y != lastDragY) {
                double ms = (now - lastDragNanos) / 1000000.0;
                if (ms > 0 && ms < 160) {
                    double scale = 16.0 / ms;
                    double weight = 1 - Math.pow(0.45, ms / 16.0);
                    double vx = clampDouble(-(x - lastDragX) * 1.1 * scale, -24, 24);
                    double vy = clampDouble(-(y - lastDragY) * 1.1 * scale, -24, 24);
                    velX += (vx - velX) * weight;
                    velY += (vy - velY) * weight;
                } else {
                    velX = velY = 0;
                }
                lastDragX = x;
                lastDragY = y;
                lastDragNanos = now;
            }
        } else {
            if (now - lastDragNanos < 110000000L && (Math.abs(velX) + Math.abs(velY)) >= 2.2) {
                inertiaNanos = now;
                inertiaActive = true;
            } else {
                stopInertia();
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
        if (!alreadyPending && hasPendingPan()) ModFps.wakeForPan();
    }

    public static synchronized void cancelPan() {
        panOwner = null;
        draggingPan = false;
        panDirty = false;
        stopInertia();
        holdCamValid = false;
    }

    /** Only the game thread changes the camera and rebuilds the map buffers. */
    static boolean applyPendingPan(f g, long now, boolean repaint) {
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
                double elapsedSteps = Math.max(0, now - inertiaNanos) / 16000000.0;
                inertiaNanos = Math.max(inertiaNanos, now);
                // Integrate the same decay over elapsed time at either render rate.
                double decay = Math.pow(0.82, elapsedSteps);
                double distance = (1 - decay) / (1 - 0.82);
                targetCamPxX = clampDouble(targetCamPxX + velX * distance, 0, maxPxX);
                targetCamPxY = clampDouble(targetCamPxY + velY * distance, 0, maxPxY);
                velX *= decay;
                velY *= decay;
                if ((targetCamPxX == 0 && velX < 0) || (targetCamPxX == maxPxX && velX > 0)) velX = 0;
                if ((targetCamPxY == 0 && velY < 0) || (targetCamPxY == maxPxY && velY > 0)) velY = 0;
                if (Math.abs(velX) < 0.7 && Math.abs(velY) < 0.7) {
                    stopInertia();
                }
                panDirty = true;
            }
            if (!panDirty || panOwner != g) return false;
            panDirty = false;
            int maxPxX = ModScreen.maxCameraCol(g) * 22;
            int maxPxY = ModScreen.maxCameraRow(g) * 16;
            int px = clamp((int) Math.round(targetCamPxX), 0, maxPxX);
            int py = clamp((int) Math.round(targetCamPxY), 0, maxPxY);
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
            if (isPlacing(g) && hasPreview(g)) {
                setCursor(g, previewCol - col, previewRow - row);
            }
            holdCol = col;
            holdRow = row;
            holdAd = newAd;
            holdAe = newAe;
            holdCamValid = (newAd != 0 || newAe != 0);
        }
        if (tileChanged) {
            ModScreen.refreshTouchMap(g);
        }
        if (repaint) {
            g.repaint();
            g.serviceRepaints();
        }
        return true;
    }

    public static void paint(f g, Graphics gfx) {
        ModScreen.syncSize(g);
        if (holdCamValid && isInGame(g)) {
            if (g.mb_I == holdCol && g.mb_K == holdRow && g.ad == 0 && g.ae == 0) {
                g.ad = holdAd;
                g.ae = holdAe;
            } else if (g.mb_I != holdCol || g.mb_K != holdRow || g.ad != holdAd || g.ae != holdAe) {
                holdCamValid = false;
            }
        }
        g.origPaint(gfx);
        ModTouchMenu.publish(g);
        updateGameInfo(g);
        if (directControls) {
            updateWebControls(g);
            drawTouchIndicators(g, gfx);
        }
    }

    private static void updateGameInfo(f g) {
        if (!webControlsAvailable) return;
        if (!isInGame(g)) {
            if (sentInfo) {
                sentInfo = false;
                reportToWeb("game-info:menu");
            }
            return;
        }
        short[][] stock = g.modRes();
        if (stock == null || stock.length == 0 || stock[0] == null) return;
        short[] resources = stock[0];
        // The selected unit's name and lower stats span both stacked top HUD rows.
        int portraitHeight = g.mb_k > 0 && g.modSlotActive(1) ? g.modSlotH(3) : 0;
        int inventoryTop = g.mb_w == 2 && g.q > 0 && g.modIsArmory() && hasQuickbar(g)
            ? panelTopForHud(g) : 0;
        int population = resources[g.modResourceIndex(0)];
        int food = resources[g.modResourceIndex(1)];
        int wood = resources[g.modResourceIndex(2)];
        int stone = resources[g.modResourceIndex(3)];
        int capacity = resources[16];
        int bones = resources[g.modResourceIndex(4)];
        int resourceHeight = g.modSlotActive(0) ? g.modSlotH(g.modPhysSlot(0)) : 0;
        if (sentInfo && lastInfo[0] == portraitHeight && lastInfo[1] == inventoryTop
                && lastInfo[2] == food && lastInfo[3] == wood && lastInfo[4] == stone
                && lastInfo[5] == population && lastInfo[6] == capacity
                && lastInfo[7] == bones && lastInfo[8] == resourceHeight) return;
        lastInfo[0] = portraitHeight;
        lastInfo[1] = inventoryTop;
        lastInfo[2] = food;
        lastInfo[3] = wood;
        lastInfo[4] = stone;
        lastInfo[5] = population;
        lastInfo[6] = capacity;
        lastInfo[7] = bones;
        lastInfo[8] = resourceHeight;
        sentInfo = true;
        reportToWeb("game-info:" + portraitHeight + "," + inventoryTop + "," + food + "," + wood
                    + "," + stone + "," + population + "," + capacity + "," + bones + "," + resourceHeight);
    }

    private static boolean hasPreview(f g) {
        int col = previewCol - g.mb_I;
        int row = previewRow - g.mb_K;
        return col >= 0 && col <= viewportMaxCol(g) && row >= 0 && row <= viewportMaxRow(g)
            && previewPlacement == g.modTouchPlacement();
    }

    private static int buttonAt(f g, int x, int y) {
        if (y < g.getHeight() - SOFTKEY_HEIGHT) return 0;
        int width = Math.min(96, Math.max(54, g.getWidth() / 4));
        if (x < width) return 1;
        if (x >= g.getWidth() - width) return 3;
        return 0;
    }

    private static void updateWebControls(f g) {
        if (!webControlsAvailable) return;
        int controls = 0;
        if (isOnMap(g)) {
            controls |= IS_MAP;
            if (isPlacing(g)) {
                controls |= IS_PLACING;
                if (hasPreview(g)) controls |= HAS_PREVIEW;
                if (g.Y == 0 && Mod.trapMode < 0) controls |= IS_CONSTRUCTION;
            } else {
                controls |= CAN_SELECT_BOX;
                if (hasSelection(g)) controls |= HAS_SELECTION;
                if (boxSelectMode) controls |= IS_BOX_ARMED;
                if (hasQuickbar(g)) controls |= IS_QUICKBAR;
            }
        } else if (ModTouchMenu.isConfirmation(g)) {
            controls |= IS_CONFIRMATION;
            if (g.mb_Q == 16 && g.v == 59) controls |= IS_SOUND_PROMPT;
        } else if (isMapMessage(g)) {
            controls |= IS_MAP_MESSAGE;
        }
        if (sentControls != controls) {
            sentControls = controls;
            reportToWeb("touch-controls:" + controls);
        }
    }

    static void reportToWeb(String message) {
        if (!webControlsAvailable) return;
        try {
            if (webSay == null) {
                // The MIDlet loader only delegates J2ME classes to the emulator.
                Class<?> shell = Class.forName("pl.zb3.freej2me.bridge.shell.Shell", true,
                                              Graphics.class.getClassLoader());
                webSay = shell.getMethod("say", String.class);
            }
            webSay.invoke(null, message);
        } catch (ReflectiveOperationException | LinkageError | SecurityException e) {
            webControlsAvailable = false;
        }
    }
    private static void drawTouchIndicators(f g, Graphics gfx) {
        if (!isOnMap(g)) return;
        boolean placing = isPlacing(g);
        if (!boxSelecting && !(placing ? hasPreview(g) : hasSelection(g))) return;
        int x = gfx.getClipX(), y = gfx.getClipY();
        int clipW = gfx.getClipWidth(), clipH = gfx.getClipHeight();
        int color = gfx.getColor();
        gfx.setClip(0, 0, g.getWidth(), panelTopForHud(g));
        if (boxSelecting) {
            int col = Math.min(boxStartCol, boxEndCol);
            int row = Math.min(boxStartRow, boxEndRow);
            gfx.setColor(0x73e5b0);
            gfx.drawRect(originX(g) + col * 22, originY(g) + row * 16,
                         (Math.abs(boxEndCol - boxStartCol) + 1) * 22 - 1,
                         (Math.abs(boxEndRow - boxStartRow) + 1) * 16 - 1);
        }
        if (placing && hasPreview(g)) {
            int px = originX(g) + (previewCol - g.mb_I) * 22;
            int py = originY(g) + (previewRow - g.mb_K) * 16;
            if (py + 16 < panelTopForHud(g)) {
                gfx.setColor(0xffd886);
                gfx.drawRect(px, py, 21, 15);
            }
        }
        if (!placing && hasSelection(g)) paintSelection(g, gfx);
        gfx.setClip(x, y, clipW, clipH);
        gfx.setColor(color);
    }

    private static void paintSelection(f g, Graphics gfx) {
        boolean building = g.mb_w == 2 && g.q > 0;
        int id = building ? g.q : g.mb_k;
        if (id <= 0) return; // The native renderer marks members of a selected group.
        int col = g.modEByte((building ? 16683 : 0) + id) - g.mb_I;
        int row = g.modEByte((building ? 16744 : 201) + id) - g.mb_K;
        int left = originX(g) + col * 22;
        int top = originY(g) + row * 16;
        if (top >= panelTopForHud(g) || col < 0 || row < 0 || col > viewportMaxCol(g)) return;
        gfx.setColor(0x73e5b0);
        gfx.drawRect(left, top, 21, 15);
    }

    private static int panelTopForHud(f g) {
        int h = g.getHeight();
        return g.modSlotActive(6) ? h - 86 : ((g.modSlotActive(2) || g.modSlotActive(5)) ? h - 48 : (g.modSlotActive(9) ? h - 44 : h - 22));
    }

    private static boolean hasQuickbar(f g) {
        return (g.mb_w == 2 || g.mb_w == 4) && g.modSlotActive(g.mb_ad)
            && g.aW > 0 && g.mb_ar > 0 && f.aV > 0;
    }

    private static boolean updateBoxEndFromPointer(f g, int x, int y) {
        int nextCol = clamp(floorDiv(x - originX(g), 22), 0, viewportMaxCol(g));
        int nextRow = clamp(floorDiv(y - originY(g), 16), 0, viewportMaxRow(g));
        boolean changed = nextCol != boxEndCol || nextRow != boxEndRow;
        boxEndCol = nextCol;
        boxEndRow = nextRow;
        return changed;
    }

    public static void pointerPressed(f g, int x, int y) {
        if (x == -111) {
            ModFps.setHidden(g, y == 1);
            return;
        }
        if (x == -110) {
            ModScreen.setTerrainProfiling(y);
            return;
        }
        if (x >= -109 && x <= -107) {
            ModTouchMenu.webInput(g, x, y);
            return;
        }
        if (x == -102) {
            ModFps.setWebSpeedPercent(y);
            return;
        }
        if (x == -103) {
            directControls = y == 1;
            boxSelectMode = boxSelecting = false;
            sentControls = -1;
            g.repaint();
            return;
        }
        if (x == -105) {
            if (directControls) pressButton(g, y);
            return;
        }
        if (x == -104) {
            boxSelecting = false;
            cancelPan();
            g.repaint();
            return;
        }

        downX = x;
        downY = y;
        lastMenuX = x;
        lastMenuY = y;
        dragged = false;
        gestureState = g.mb_Q;
        downButton = directControls && !g.s ? buttonAt(g, x, y) : 0;
        boolean map = isOnMap(g);
        quickbarGesture = downButton == 0 && map && y >= panelTopForHud(g) && hasQuickbar(g);
        quickbarStart = g.mb_as;
        mapGesture = downButton == 0 && map && y < panelTopForHud(g);
        if (mapGesture && !boxSelectMode) beginPan(g, x, y);
        else cancelPan();

        if (boxSelectMode && mapGesture && !isPlacing(g)) {
            int col = clamp(floorDiv(x - originX(g), 22), 0, viewportMaxCol(g));
            int row = clamp(floorDiv(y - originY(g), 16), 0, viewportMaxRow(g));
            boxSelecting = true;
            boxStartCol = col;
            boxStartRow = row;
            boxEndCol = col;
            boxEndRow = row;
            g.repaint();
        }
    }

    public static void pointerDragged(f g, int x, int y) {
        if (boxSelecting && isOnMap(g)) {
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

        if (downButton != 0 || gestureState != g.mb_Q) return;
        if (quickbarGesture && isOnMap(g)) {
            int delta = (downX - x) / Math.max(12, f.aV);
            int target = clamp(quickbarStart + delta, 0, Math.max(0, g.mb_ar - 1));
            if (target != g.mb_as) queueAction(QUICKBAR_HIGHLIGHT, target, 0, 0, 0);
            return;
        }
        if (mapGesture && isOnMap(g)) {
            queuePan(g, x, y, true);
            return;
        }
        if (isOnMap(g)) return;

        int mdx = x - lastMenuX;
        int mdy = y - lastMenuY;
        int rows = mdy / 18;
        if (rows != 0 && Math.abs(dy) >= Math.abs(dx)) {
            if (!ModTouchMenu.scroll(g, -rows)) tapKey(g, rows > 0 ? -1 : -2);
            lastMenuY += rows * 18;
        }
        if (mdx >= 20 && Math.abs(dx) > Math.abs(dy)) {
            tapKey(g, -4); // RIGHT
            lastMenuX += 20;
        } else if (mdx <= -20 && Math.abs(dx) > Math.abs(dy)) {
            tapKey(g, -3); // LEFT
            lastMenuX -= 20;
        }
    }

    public static void pointerReleased(f g, int x, int y) {
        if (boxSelecting) {
            boxSelecting = false;
            boxSelectMode = false;
            if (isOnMap(g)) {
                updateBoxEndFromPointer(g, x, y);
                queueAction(BOX_SELECTION, g.mb_I + boxStartCol, g.mb_K + boxStartRow,
                            g.mb_I + boxEndCol, g.mb_K + boxEndRow);
            }
            g.repaint();
            return;
        }

        if (gestureState != g.mb_Q) return;
        if (dragged) {
            if (mapGesture && isOnMap(g)) queuePan(g, x, y, false);
            else cancelPan();
            return;
        }

        if (downButton != 0) {
            if (downButton == buttonAt(g, x, y)) pressButton(g, downButton);
            return;
        }

        if (quickbarGesture && isOnMap(g)) {
            tapQuickbar(g, x);
            return;
        }
        if (mapGesture && isOnMap(g) && y < panelTopForHud(g)) {
            tapMap(g, x, y);
            return;
        }
        if (!isOnMap(g)) ModTouchMenu.tap(g, x, y);
    }

    private static void pressButton(f g, int button) {
        if (button == 1 && isPlacing(g)) {
            if (hasPreview(g)) queueAction(CONFIRM_PLACEMENT, previewCol, previewRow, 0, 0);
        } else if (button == 1) {
            tapKey(g, -6);
        } else if (button == 3) {
            boxSelectMode = false;
            previewCol = previewRow = -1;
            tapKey(g, -7);
        } else if (button == 2 && isOnMap(g) && !isPlacing(g)) {
            boxSelectMode = !boxSelectMode;
        } else if (button == 4 && isOnMap(g) && !isPlacing(g) && hasSelection(g)) {
            boxSelectMode = false;
            queueAction(CLEAR_SELECTION, 0, 0, 0, 0);
        }
        g.repaint();
    }

    private static void tapQuickbar(f g, int x) {
        if (!hasQuickbar(g)) return;
        if (x >= g.aY - 22 && x < g.aY) {
            queueAction(QUICKBAR_HIGHLIGHT, g.mb_as - 1, 0, 0, 0);
        } else if (x >= g.aY + g.aZ && x < g.aY + g.aZ + 22) {
            queueAction(QUICKBAR_HIGHLIGHT, g.mb_as + 1, 0, 0, 0);
        } else if (x >= g.aY && x < g.aY + g.aW * f.aV) {
            int index = g.aX + (x - g.aY) / f.aV;
            if (index < g.mb_ar) queueAction(QUICKBAR_ACTIVATE, index, 0, 0, 0);
        }
    }

    private static void tapMap(f g, int x, int y) {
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
        if (map != null && !isPlacing(g)) {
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
        queueAction(MAP_TAP, g.mb_I + col, g.mb_K + row, 0, 0);
    }
}
