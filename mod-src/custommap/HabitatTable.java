/**
 * Habitat & species rules derived from FAUNA.md and /a[179..184].
 * Valid animal kinds: 0 = Lon rung (Wild Boar), 1 = Ho/Bao (Tiger), 2 = Huou (Deer).
 */
public final class HabitatTable {
    public static final int KIND_BOAR = 0;
    public static final int KIND_TIGER = 1;
    public static final int KIND_DEER = 2;

    public static final int HAB_GRASS = 0;
    public static final int HAB_FOREST_EDGE = 1;
    public static final int HAB_CLEARING = 2;
    public static final int HAB_SHORE = 3;
    public static final int HAB_ROCK = 4;
    public static final int HAB_OASIS = 5;
    public static final int HAB_SAND = 6;
    public static final int HAB_BLOCKED = 7;

    public static final int BASE_SAFE_RADIUS = 8;
    public static final int TIGER_SAFE_RADIUS = 18;
    public static final int HERBIVORE_WATER_DIST = 6;
    public static final int JUNGLE_WATER_DIST = 8;
    public static final int MIN_WALKABLE_COMPONENT = 40;

    private HabitatTable() {}

    public static int meatValue(int kind) {
        if (kind == KIND_BOAR) return 25;
        if (kind == KIND_TIGER || kind == KIND_DEER) return 15;
        return 0;
    }

    public static boolean isPredator(int kind) {
        return kind == KIND_TIGER;
    }

    public static boolean isHerbivore(int kind) {
        return kind == KIND_DEER || kind == KIND_BOAR;
    }

    public static boolean isAllowed(int biome, int kind, int hab) {
        if (hab == HAB_BLOCKED || hab == HAB_SAND || hab == HAB_ROCK) return false;
        switch (biome) {
            case GenParams.BIOME_DESERT:
                if (kind == KIND_DEER) return hab == HAB_OASIS || hab == HAB_SHORE;
                if (kind == KIND_BOAR) return hab == HAB_OASIS || hab == HAB_FOREST_EDGE;
                if (kind == KIND_TIGER) return hab == HAB_OASIS || hab == HAB_FOREST_EDGE;
                return false;
            case GenParams.BIOME_JUNGLE:
                if (kind == KIND_BOAR) return hab == HAB_CLEARING || hab == HAB_FOREST_EDGE || hab == HAB_SHORE || hab == HAB_GRASS;
                if (kind == KIND_DEER) return hab == HAB_CLEARING || hab == HAB_GRASS || hab == HAB_SHORE;
                if (kind == KIND_TIGER) return hab == HAB_CLEARING || hab == HAB_FOREST_EDGE;
                return false;
            case GenParams.BIOME_LAKE:
                if (kind == KIND_DEER) return hab == HAB_SHORE || hab == HAB_GRASS;
                if (kind == KIND_BOAR) return hab == HAB_FOREST_EDGE || hab == HAB_SHORE || hab == HAB_GRASS;
                if (kind == KIND_TIGER) return hab == HAB_FOREST_EDGE || hab == HAB_CLEARING;
                return false;
            case GenParams.BIOME_HIGHLAND:
                if (kind == KIND_DEER) return hab == HAB_GRASS || hab == HAB_SHORE;
                if (kind == KIND_BOAR) return hab == HAB_FOREST_EDGE || hab == HAB_GRASS || hab == HAB_CLEARING;
                if (kind == KIND_TIGER) return hab == HAB_FOREST_EDGE || hab == HAB_CLEARING;
                return false;
            default: // BIOME_PLAIN
                if (kind == KIND_DEER) return hab == HAB_GRASS || hab == HAB_SHORE;
                if (kind == KIND_BOAR) return hab == HAB_FOREST_EDGE || hab == HAB_CLEARING || hab == HAB_GRASS;
                if (kind == KIND_TIGER) return hab == HAB_FOREST_EDGE || hab == HAB_CLEARING;
                return false;
        }
    }

    public static int maxWaterDistForBiome(int biome) {
        return biome == GenParams.BIOME_JUNGLE ? JUNGLE_WATER_DIST : HERBIVORE_WATER_DIST;
    }

    public static int targetAnimalCount(int w, int h, int resIdx) {
        int area = w * h;
        int base;
        if (area <= 2500) base = 8;       // 48x48
        else if (area <= 4700) base = 12; // 64x64, 96x48, 48x96
        else base = 16;                   // 96x64, 64x96, 96x96
        if (resIdx == 0) base -= 2;
        else if (resIdx == 2) base += 2;
        if (base < 4) base = 4;
        if (base > 18) base = 18; // Leave headroom under 22-slot engine cap
        return base;
    }

    public static int minGrazingMeadows(int biome) {
        if (biome == GenParams.BIOME_DESERT) return 1;
        if (biome == GenParams.BIOME_JUNGLE) return 1;
        return 2;
    }
}
