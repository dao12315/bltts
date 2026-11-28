/**
 * Corner materials of the game's ground tiles, measured from the tile pixels (TILES.md, section 4).
 *
 * The grass/sand tiles 9..24 and grass/water tiles 25..40 are corner ("Wang") tiles: each corner of a 22x16 tile is
 * one material and the boundary always crosses a tile edge at its midpoint. Two tiles join cleanly exactly when the
 * two corners on their shared edge are the same. The sets have no tile for the two diagonal patterns
 * (NW+SE or NE+SW) and there is no sand/water tile, so a cell may only mix grass with one other material.
 */
public final class WangTiles {
    public static final int G = 0; // grass
    public static final int S = 1; // sand
    public static final int W = 2; // water

    // Corner bits of a transition mask: set = the non-grass material.
    public static final int NW = 8, NE = 4, SE = 2, SW = 1;

    private static final int[][] SAND = new int[16][];
    private static final int[][] WATER = new int[16][];
    private static final int[] CORNERS = new int[256];

    static {
        SAND[0] = new int[]{0};
        SAND[15] = new int[]{3};
        WATER[0] = new int[]{0};
        WATER[15] = new int[]{6};
        // Order of the two sets is identical: water tile = sand tile + 16.
        int[][] base = {
            {SE, 9}, {SW, 10}, {NE, 11}, {NW, 12},                    // one corner
            {NW | NE | SW, 13}, {NW | NE | SE, 14}, {NW | SE | SW, 15}, {NE | SE | SW, 16}, // three corners
            {NW | SW, 17}, {NE | SE, 18}, {SE | SW, 19}, {NW | NE, 20},  // half tile, first variant
        };
        for (int[] b : base) {
            int m = b[0], t = b[1];
            boolean half = t >= 17;
            SAND[m] = half ? new int[]{t, t + 4} : new int[]{t};
            WATER[m] = half ? new int[]{t + 16, t + 20} : new int[]{t + 16};
        }

        java.util.Arrays.fill(CORNERS, -1);
        for (int m = 0; m < 16; m++) {
            if (SAND[m] != null) for (int t : SAND[m]) CORNERS[t] = pack(m, S);
            if (WATER[m] != null) for (int t : WATER[m]) CORNERS[t] = pack(m, W);
        }
        int gggg = pack(0, S);
        int ssss = pack(15, S);
        int wwww = pack(15, W);
        // Ground variants and objects drawn on a plain grass, sand or water background (trees checked with the
        // game's tree drawing, which adds a sand patch under 225..229).
        for (int t = 0; t <= 2; t++) CORNERS[t] = gggg;
        for (int t = 3; t <= 5; t++) CORNERS[t] = ssss;
        for (int t = 6; t <= 8; t++) CORNERS[t] = wwww;
        for (int t = 63; t <= 114; t++) CORNERS[t] = gggg;   // boulders on grass, pebbles, tufts, flowers
        for (int t = 115; t <= 134; t++) CORNERS[t] = ssss;  // boulders on sand, sand detail
        for (int t = 135; t <= 155; t++) CORNERS[t] = gggg;  // bushes and ferns
        for (int t = 173; t <= 231; t++) CORNERS[t] = gggg;  // big bushes, deposits, trees
        for (int t = 225; t <= 229; t++) CORNERS[t] = ssss;  // palms drawn with their own patch of sand
        for (int t = 168; t <= 172; t++) CORNERS[t] = wwww;  // reeds and lily pads on open water
        // Reed beds drawn over a straight bank; their bank line is hidden by reeds.
        CORNERS[160] = pack(SE | SW, W);
        CORNERS[161] = pack(SE | SW, W);
        CORNERS[162] = pack(NW | NE, W);
    }

    private WangTiles() {}

    private static int pack(int mask, int other) {
        int nw = (mask & NW) != 0 ? other : G, ne = (mask & NE) != 0 ? other : G;
        int se = (mask & SE) != 0 ? other : G, sw = (mask & SW) != 0 ? other : G;
        return nw | (ne << 2) | (se << 4) | (sw << 6);
    }

    /** Tiles for a grass/sand mask (bits NW, NE, SE, SW set where the corner is sand), or null for a diagonal. */
    public static int[] sandTiles(int mask) {
        return SAND[mask];
    }

    /** Tiles for a grass/water mask, or null for a diagonal. */
    public static int[] waterTiles(int mask) {
        return WATER[mask];
    }

    /** Packed corners (2 bits each: NW, NE, SE, SW) of a tile, or -1 when the tile is not part of the ground sets. */
    public static int corners(int tile) {
        return CORNERS[tile & 0xFF];
    }

    public static int nw(int c) { return c & 3; }
    public static int ne(int c) { return (c >> 2) & 3; }
    public static int se(int c) { return (c >> 4) & 3; }
    public static int sw(int c) { return (c >> 6) & 3; }

    /** True when the tile has all four corners of material m (plain ground or an object standing on it). */
    public static boolean solid(int tile, int m) {
        int c = corners(tile);
        return c >= 0 && nw(c) == m && ne(c) == m && se(c) == m && sw(c) == m;
    }

    /**
     * Counts tile edges whose shared corners differ in the given terrain (rows [h][w]). Tiles outside the ground sets
     * (cliffs, reeds) are skipped. Returns {mismatched edges, unknown tiles}.
     */
    public static int[] countSeams(byte[][] terrain, int w, int h) {
        int bad = 0, unknown = 0;
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int a = corners(terrain[y][x]);
                if (a < 0) { unknown++; continue; }
                if (x + 1 < w) {
                    int b = corners(terrain[y][x + 1]);
                    if (b >= 0 && (ne(a) != nw(b) || se(a) != sw(b))) bad++;
                }
                if (y + 1 < h) {
                    int b = corners(terrain[y + 1][x]);
                    if (b >= 0 && (sw(a) != nw(b) || se(a) != ne(b))) bad++;
                }
            }
        }
        return new int[]{bad, unknown};
    }
}
