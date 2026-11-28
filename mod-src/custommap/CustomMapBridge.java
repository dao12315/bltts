/**
 * Bridge between the custom map generator (CustomMapGen/CustomMapMenu) and the obfuscated game canvas {@code f}.
 *
 * <p>The original bridge is kept unchanged as {@code CustomMapBridgeRaw} (renamed at build time) because it reads
 * several overloaded fields of {@code f} that cannot be expressed in Java source. This class delegates to it and
 * fixes the game state the generator leaves behind:
 *
 * <ul>
 *   <li>The game only increments the per-player counters (population [11]/[19], finished buildings [14]/[20])
 *   while its loading flag {@code f.s} is false. The generator spawns everything while that flag is still true, so
 *   the enemy appeared to own no building and the match was won instantly. We count spawns ourselves.</li>
 *   <li>The loading flag was never cleared, so births and new buildings during the match were not counted either.
 *   {@link #bInit} clears it once the map is ready, as the game does when a normal level starts.</li>
 * </ul>
 */
public final class CustomMapBridge {

    private static final int STAT_POPULATION = 11;
    private static final int STAT_BUILDINGS = 14;
    private static final int STAT_UNITS_TOTAL = 19;
    private static final int STAT_BUILDINGS_TOTAL = 20;
    /** Last argument of the game's addBuilding that marks a finished building (anything else is under construction). */
    private static final int BUILDING_FINISHED = -1;

    private CustomMapBridge() {}

    public static byte[][] terrain(f g) { return CustomMapBridgeRaw.terrain(g); }
    public static byte[][] buildings(f g) { return CustomMapBridgeRaw.buildings(g); }
    public static byte[][][] buildExtra(f g) { return CustomMapBridgeRaw.buildExtra(g); }
    public static int[][][] fog(f g) { return CustomMapBridgeRaw.fog(g); }
    public static byte[] unitRow2(f g) { return CustomMapBridgeRaw.unitRow2(g); }
    public static byte[] unitRow3(f g) { return CustomMapBridgeRaw.unitRow3(g); }
    public static byte[] unitRow4(f g) { return CustomMapBridgeRaw.unitRow4(g); }
    public static void bReset(f g) { CustomMapBridgeRaw.bReset(g); }

    /** Called once the generated map is fully placed: finish initialisation and leave the loading state. */
    public static void bInit(f g) {
        CustomMapBridgeRaw.bInit(g);
        g.s = false;
    }

    public static void setSize(f g, int w, int h) { CustomMapBridgeRaw.setSize(g, w, h); }
    public static void setCamera(f g, int x, int y) { CustomMapBridgeRaw.setCamera(g, x, y); }
    public static int camC(f g) { return CustomMapBridgeRaw.camC(g); }
    public static int camD(f g) { return CustomMapBridgeRaw.camD(g); }
    public static int viewW(f g) { return CustomMapBridgeRaw.viewW(g); }
    public static int viewH(f g) { return CustomMapBridgeRaw.viewH(g); }
    public static void addDeposit(f g, int x, int y, int amount, byte kind) { CustomMapBridgeRaw.addDeposit(g, x, y, amount, kind); }

    public static int addBuilding(f g, byte owner, int type, int x, int y, int arg, boolean flag, int state) {
        int id = CustomMapBridgeRaw.addBuilding(g, owner, type, x, y, arg, flag, state);
        if (id >= 0 && g.s && state == BUILDING_FINISHED) {
            bump(g, owner, STAT_BUILDINGS);
            bump(g, owner, STAT_BUILDINGS_TOTAL);
        }
        return id;
    }

    public static int addUnit(f g, byte owner, byte x, byte y, byte kind, byte flags) {
        int id = CustomMapBridgeRaw.addUnit(g, owner, x, y, kind, flags);
        if (id >= 0 && g.s) {
            bump(g, owner, STAT_POPULATION);
            bump(g, owner, STAT_UNITS_TOTAL);
        }
        return id;
    }

    public static void revealRect(f g, int x, int y, int w, int h) { CustomMapBridgeRaw.revealRect(g, x, y, w, h); }
    public static void startSkirmish(f g, int level) { CustomMapBridgeRaw.startSkirmish(g, level); }
    public static int backTarget(f g) { return CustomMapBridgeRaw.backTarget(g); }
    public static void enterMenu(f g, int q, int r, int z) { CustomMapBridgeRaw.enterMenu(g, q, r, z); }

    public static int dbgA(f g) { return CustomMapBridgeRaw.dbgA(g); }
    public static int dbgB(f g) { return CustomMapBridgeRaw.dbgB(g); }
    public static int dbgN(f g) { return CustomMapBridgeRaw.dbgN(g); }
    public static int dbgC0(f g) { return CustomMapBridgeRaw.dbgC0(g); }
    public static int dbgC1(f g) { return CustomMapBridgeRaw.dbgC1(g); }
    public static int dbgY(f g) { return CustomMapBridgeRaw.dbgY(g); }
    public static int dbgKA(f g) { return CustomMapBridgeRaw.dbgKA(g); }
    public static int dbgU(f g) { return CustomMapBridgeRaw.dbgU(g); }
    public static int dbgS(f g) { return CustomMapBridgeRaw.dbgS(g); }

    private static void bump(f g, int owner, int stat) {
        short[][] stats = g.modRes();
        if (stats != null && owner >= 0 && owner < stats.length && stat < stats[owner].length) {
            stats[owner][stat]++;
        }
    }
}
