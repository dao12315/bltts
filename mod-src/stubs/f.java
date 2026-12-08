/**
 * Compile-only stub of the game's obfuscated canvas class {@code f} (never packaged into the jar).
 * Declares just the members referenced by mod sources; the real class has several same-named fields of different
 * types, so only the ones we need are listed here with their exact types.
 */
public class f {
    static int mb_a;
    /** Loading flag: while true, the game does not update per-player unit/building counters. */
    boolean s;
    int i;
    int mb_v;
    int mb_M;
    int mb_N;
    int aD;
    int S;
    int T;
    int ad;
    int ae;
    short a;
    short b;
    short c;
    short d;
    /** f.A:Z requests a full terrain redraw in f.n(). */
    boolean A;
    int bb;
    int mb_ax;
    int mb_I;
    int mb_J;
    int mb_K;
    int mb_L;
    int mb_y;
    int mb_z;
    int mb_A;
    int mb_B;
    int mb_O;
    int mb_P;
    int mb_Q;
    int af;
    int ag;
    static int aV;
    int aW;
    int aX;
    int aY;
    int aZ;
    int mb_ar;
    int mb_as;
    int mb_ad;
    int mb_w;
    int mb_k;
    int mb_F;
    int B, C, D, E;
    int q;
    int Y;
    int v;
    int n, mb_W;
    boolean k;

    public int getWidth() { return 240; }
    public int getHeight() { return 320; }
    public int modGet(int id) { return 0; }
    protected void keyPressed(int keyCode) {}
    protected void keyReleased(int keyCode) {}
    public void origPaint(javax.microedition.lcdui.Graphics g) {}
    public void repaint() {}
    public void modAcknowledgePaint() {}
    public void serviceRepaints() {}

    public short[][] modRes() {
        return null;
    }
    public int modResourceIndex(int slot) { return 0; }
    public boolean modIsArmory() { return false; }

    /** Collision layer c[y][x] (0 open, -124 tree, -125 boulder, -126 blocked, other values: objects). */
    public byte[][] modMap() {
        return null;
    }

    /** Spawns an animal (kind 0 boar, 1 tiger, 2 deer) on open land; returns its slot or -1. */
    public int modAnimalSpawn(int kind, int x, int y, int p) {
        return -1;
    }

    /** Screen/layout helpers injected by PatchScreen into f.class. */
    public javax.microedition.lcdui.Graphics modBufGfx(int idx) { return null; }
    public int modSlotH(int idx) { return 0; }
    public int modSlotSrcY(int idx) { return 0; }
    public boolean modCheckC() { return false; }
    public void modDrawFrame(javax.microedition.lcdui.Graphics g, int id, int x, int y) {}
    public void modDrawSprite(int id, int x, int y) {}
    public void modDrawAnim(int id, int x, int y, int frame) {}
    public void modRefreshMap() {}
    public void modDrawTerrain() {}
    public void modDrawTerrainTiles() {}
    public void modDrawTerrainTiles(int left, int top, int right, int bottom) {}
    public boolean modTerrainDirty() { return false; }
    public int modEByte(int idx) { return 0; }
    public boolean modSlotActive(int idx) { return false; }
    public boolean modSlotDirty(int idx) { return false; }
    public int modPhysSlot(int idx) { return idx; }
    public int modStep() { return 0; }
    public int modCenter(int panel, int x) { return x; }
    public void modSet(int id, int value) {}
    public boolean promptActive() { return false; }
    public void modTouchDrawMenu(int panel, int x, int y) {}
    public void modTouchDrawRow(int sprite, int x, int y) {}
    public void modTouchSelectBox() {}
    public void modTouchRefreshQuickbar() {}
    public int modTouchPlacement() { return 0; }
}
