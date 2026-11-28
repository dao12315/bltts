/**
 * Terrain for the in-game "random map" (CustomMapGen). {@code mod-src/tools/PatchMapGen.java} redirects both calls of
 * CustomMapGen.generateTerrain (new map and restoring a saved one) here, so the game uses MapGenerator: corner-matched
 * tiles, trails through woods and hills, reachable deposits and animals placed by habitat.
 *
 * The bases stay where CustomMapGen puts its buildings and units; MapGenerator keeps them clear and connected.
 */
public final class CustomMapTerrain {
    private static final int MAX_ANIMALS = 16; // the game has 22 animal slots; CustomMapGen adds up to 4 more

    private CustomMapTerrain() {}

    /**
     * Same contract as CustomMapGen.generateTerrain: fills terrain {@code b} and collision {@code c} for w x h, and when
     * {@code place} is true also registers the deposits (and here the animals) with the game.
     */
    public static void generate(CustomMapGen self, CustomMapConfig cfg, byte[][] b, byte[][] c, int w, int h,
                                int px, int py, int[] ex, int[] ey, f g, boolean place) {
        GenParams p = params(cfg, w, h, px, py, ex, ey);
        GeneratedMap m = MapGenerator.generate(p);

        // A game saved with the old generator keeps its own collision layer: rebuild the old terrain under it.
        if (!place && !matchesSavedMap(m, g)) {
            self.generateTerrain(cfg, b, c, w, h, px, py, ex, ey, g, false);
            return;
        }

        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                b[y][x] = m.terrain[y][x];
                c[y][x] = m.overlay[y][x];
            }
        }
        for (int[] d : m.deposits) {
            int x = d[1], y = d[2];
            c[y][x] = 0; // the game marks the deposit itself (as CustomMapGen did)
            if (place) CustomMapBridge.addDeposit(g, d[0], x, y, (byte) d[3]);
        }
        if (place) {
            int n = 0;
            for (int[] a : m.animals) {
                if (n >= MAX_ANIMALS) break;
                if (g.modAnimalSpawn(a[0], a[1], a[2], 30 + n) >= 0) n++;
            }
        }
    }

    static GenParams params(CustomMapConfig cfg, int w, int h, int px, int py, int[] ex, int[] ey) {
        GenParams p = new GenParams();
        p.width = w;
        p.height = h;
        p.biome = cfg.biome;
        p.factions = cfg.factions;
        p.resIdx = cfg.resIdx;
        p.diff = cfg.diff;
        p.seed = cfg.seed == 0 ? 918273 : cfg.seed;
        // The menu has no layout option: pick one of the six from the seed, so each seed is one fixed map.
        p.layout = ((p.seed >>> 4) & 0x7FFFFFF) % 6;
        p.baseX = new int[ex.length + 1];
        p.baseY = new int[ey.length + 1];
        p.baseX[0] = px;
        p.baseY[0] = py;
        for (int i = 0; i < ex.length; i++) {
            p.baseX[i + 1] = ex[i];
            p.baseY[i + 1] = ey[i];
        }
        return p;
    }

    /**
     * True when the collision layer loaded from the save agrees with the new terrain. Only cells the save holds as
     * open, tree or boulder are compared (buildings, units, animals, deposits and blocked cells change during play or
     * are kept anyway), and only where one side has an obstacle, so wide open grass cannot make two maps look alike.
     * A save of this map matches on nearly every such cell; one from the old generator or another seed does not.
     */
    static boolean matchesSavedMap(GeneratedMap m, f g) {
        byte[][] saved = g.modMap();
        if (saved == null) return true;
        int same = 0, total = 0;
        for (int y = 1; y < m.h - 1; y++) {
            for (int x = 1; x < m.w - 1; x++) {
                int s = saved[y][x], now = m.overlay[y][x];
                if (s != 0 && s != -124 && s != -125) continue;
                if (s == 0 && (now == 0 || isDeposit(m, x, y))) continue; // open in both (or a used-up deposit)
                total++;
                if (now == s) same++;
            }
        }
        return total < 20 || same * 100 >= total * 90;
    }

    private static boolean isDeposit(GeneratedMap m, int x, int y) {
        int t = m.terrain[y][x] & 0xFF;
        return t >= 175 && t <= 179;
    }
}
