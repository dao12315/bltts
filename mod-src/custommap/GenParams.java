/**
 * Pure generation parameters for MapGenerator (no dependency on game canvas f).
 */
public final class GenParams {
    public static final int BIOME_PLAIN = 0;
    public static final int BIOME_DESERT = 1;
    public static final int BIOME_LAKE = 2;
    public static final int BIOME_JUNGLE = 3;
    public static final int BIOME_HIGHLAND = 4;

    public static final int LAYOUT_CONTINENT = 0;
    public static final int LAYOUT_ARCHIPELAGO = 1;
    public static final int LAYOUT_CENTRAL_LAKE = 2;
    public static final int LAYOUT_SPLIT_RIVER = 3;
    public static final int LAYOUT_VALLEY = 4;
    public static final int LAYOUT_PENINSULA = 5;

    public static final int SHAPE_48X48 = 0;
    public static final int SHAPE_64X64 = 1;
    public static final int SHAPE_96X96 = 2;
    public static final int SHAPE_96X64 = 3;
    public static final int SHAPE_96X48 = 4;
    public static final int SHAPE_64X96 = 5;
    public static final int SHAPE_48X96 = 6;

    public int width = 64;
    public int height = 64;
    public int biome = BIOME_PLAIN;
    public int layout = LAYOUT_CONTINENT;
    public int factions = 0; // 0=2p, 1=3p, 2=4p
    public int resIdx = 1;   // 0=low, 1=med, 2=high
    public int diff = 0;     // 0=easy, 1=hard
    public int seed = 1337;
    /** Optional fixed base positions ([0] = player); null lets the generator use its own corners. */
    public int[] baseX;
    public int[] baseY;

    public static int[] shapeDimensions(int shapeIdx) {
        switch (shapeIdx) {
            case SHAPE_48X48: return new int[]{48, 48};
            case SHAPE_96X96: return new int[]{96, 96};
            case SHAPE_96X64: return new int[]{96, 64};
            case SHAPE_96X48: return new int[]{96, 48};
            case SHAPE_64X96: return new int[]{64, 96};
            case SHAPE_48X96: return new int[]{48, 96};
            default:          return new int[]{64, 64};
        }
    }

    public static GenParams fromShape(int shapeIdx, int biome, int layout, int factions, int resIdx, int diff, int seed) {
        GenParams p = new GenParams();
        int[] wh = shapeDimensions(shapeIdx);
        p.width = wh[0];
        p.height = wh[1];
        p.biome = biome;
        p.layout = layout;
        p.factions = factions;
        p.resIdx = resIdx;
        p.diff = diff;
        p.seed = seed == 0 ? 1337 : seed;
        return p;
    }
}
