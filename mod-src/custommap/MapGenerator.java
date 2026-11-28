import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;

/**
 * Pure deterministic procedural map generator for Bo Lac Thoi Tien Su.
 * Produces organic, hand-crafted-looking maps with zero invalid tile seams
 * and an ecologically coherent fauna distribution.
 */
public final class MapGenerator {
    public static final int GRP_GRASS = 0;
    public static final int GRP_SAND = 1;
    public static final int GRP_WATER = 2;
    public static final int GRP_ROCK = 3;
    public static final int GRP_FOREST = 4;

    private static final int[] GRASS_PEBBLES = {76, 77, 78, 79, 80, 81};
    private static final int[] GRASS_TUFTS = {83, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94};
    private static final int[] GRASS_FLOWERS = {95, 96, 97, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114};
    private static final int[] SAND_VARIANTS = {128, 129, 130, 131, 132, 133};
    private static final int[] ROCK_GRASS = {63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75};
    private static final int[] ROCK_SAND = {115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127};
    private static final int[] BUSH_TILES = {135, 136, 137, 138, 139, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155};
    private static final int[] TREE_TILES = {184, 185, 186, 187, 192, 193, 194, 195, 200, 201, 202, 203, 205, 206, 207, 208, 209, 210, 218, 219, 220, 221, 222, 223, 224, 227, 230, 231};
    private static final int[] LILYPAD_TILES = {169, 170, 171, 172};

    private static final int[] DX4 = {0, 1, 0, -1};
    private static final int[] DY4 = {-1, 0, 1, 0};

    private int rng;

    private int nextInt(int bound) {
        int x = rng;
        x ^= (x << 13);
        x ^= (x >>> 17);
        x ^= (x << 5);
        rng = x;
        if (bound <= 1) return 0;
        return (x & 0x7FFFFFFF) % bound;
    }

    private static int hash2D(int x, int y, int seed) {
        int h = seed ^ (x * 374761393) ^ (y * 668265263);
        h = (h ^ (h >>> 13)) * 1274126177;
        return (h ^ (h >>> 16)) & 0x7FFFFFFF;
    }

    /** Integer value noise in [0..1024] with period/cell size `cell`. */
    private static int valueNoise(int x, int y, int cell, int seed) {
        int gx = x / cell;
        int gy = y / cell;
        int fx = ((x % cell) * 1024) / cell;
        int fy = ((y % cell) * 1024) / cell;
        // Smoothstep: t*t*(3 - 2*t) in 1024 scale
        int ux = (fx * fx * (3072 - 2 * fx)) >>> 20;
        int uy = (fy * fy * (3072 - 2 * fy)) >>> 20;
        int v00 = hash2D(gx, gy, seed) & 1023;
        int v10 = hash2D(gx + 1, gy, seed) & 1023;
        int v01 = hash2D(gx, gy + 1, seed) & 1023;
        int v11 = hash2D(gx + 1, gy + 1, seed) & 1023;
        int a = v00 + (((v10 - v00) * ux) >> 10);
        int b = v01 + (((v11 - v01) * ux) >> 10);
        return a + (((b - a) * uy) >> 10);
    }

    /** Multi-octave FBM noise in [0..1024]. */
    private static int fbm(int x, int y, int seed) {
        int n1 = valueNoise(x, y, 16, seed);
        int n2 = valueNoise(x, y, 8, seed + 1013);
        int n3 = valueNoise(x, y, 4, seed + 2027);
        return (n1 * 55 + n2 * 30 + n3 * 15) / 100;
    }

    public static GeneratedMap generate(GenParams p) {
        return new MapGenerator().build(p);
    }

    private GeneratedMap build(GenParams p) {
        this.rng = (p.seed == 0) ? 918273 : p.seed;
        this.seedForTrails = p.seed + 9091;
        int w = p.width;
        int h = p.height;
        int numEnemies = p.factions + 1;
        int numFactions = numEnemies + 1;
        GeneratedMap map = new GeneratedMap(p, numFactions);

        // 1. Compute base coordinates
        computeBases(p, map, w, h, numEnemies);

        // 2. Build heightmap & moisture with domain warping + layout mask
        int[][] height = new int[h][w];
        int[][] moist = new int[h][w];
        int[][] grp = new int[h][w];

        buildFields(p, map, height, moist, w, h);

        // 3. Classify biome & layout into grp[][]
        classifyGroups(p, height, moist, grp, w, h);

        // 4. Carve base clearings & guaranteed land connectivity
        ensureBasesAndPaths(p, map, grp, w, h);

        // 5. Morphological cleanup on water, sand, rock, forest
        cleanupGroups(p, map, grp, w, h);

        // 6. Final base clearings, connectivity & water/island cleanup
        for (int iter = 0; iter < 2; iter++) {
            ensureBasesAndPaths(p, map, grp, w, h);
            cleanupSmallWaterAndCheckerboards(grp, w, h);
        }

        // 7. Ensure grazing meadows with nearby water AFTER base/path cleanup
        ensureGrazingMeadows(p, map, grp, w, h);
        cleanupSmallWaterAndCheckerboards(grp, w, h);

        // 7b. Trails, forest passages, rock passes, linked clearings (obstacles are permanent in-game).
        // Runs before the water cleanups below so they also tidy the shores the trails create.
        buildPathNetwork(p, map, grp, w, h);
        for (int pass = 0; pass < 2; pass++) {
            closeTwoTileWaterGaps(grp, map, w, h);
            cleanupWaterPinchesOnly(grp, w, h);
            removeSmallComponents(grp, w, h, GRP_WATER, 12, GRP_GRASS);
            cleanupWaterPinchesOnly(grp, w, h);
        }

        // Guarantee all bases remain connected by walkable (non-shoreline) land
        for (int cpass = 0; cpass < 4; cpass++) {
            boolean allConn = true;
            for (int i = 1; i < map.baseX.length; i++) {
                if (!areConnectedLand(grp, w, h, map.baseX[0], map.baseY[0], map.baseX[i], map.baseY[i])) {
                    carveTrail(grp, w, h, map.baseX[0], map.baseY[0], map.baseX[i], map.baseY[i], 1 + (cpass >= 2 ? 1 : 0),
                        (p.biome == GenParams.BIOME_DESERT) ? GRP_SAND : GRP_GRASS);
                    allConn = false;
                }
            }
            if (allConn) break;
            for (int i = 0; i < map.baseX.length; i++) {
                carveDisk(grp, w, h, map.baseX[i], map.baseY[i], 7, GRP_GRASS);
            }
            if (cpass < 2) closeTwoTileWaterGaps(grp, map, w, h);
            cleanupWaterPinchesOnly(grp, w, h);
        }

        // 8. Smooth sand/grass protrusions & enforce buffers
        smoothSandAndGrassProtrusions(grp, w, h);
        removeSmallComponents(grp, w, h, GRP_WATER, 12, GRP_GRASS);
        // 8b. Re-link or fill clearings the water cleanups may have cut off (never touches water)
        linkOrFillPockets(p, map, grp, w, h, trailFill(p), true);
        map.grazingMeadows = countGrazingMeadows(grp, w, h, HabitatTable.maxWaterDistForBiome(p.biome));

        // 9. Autotile terrain[][] & overlay[][] using TileRules-verified masks
        autotile(p, grp, map.terrain, map.overlay, w, h);

        // 9b. Targeted grp repair if any 0..40 transition seam remains (~0.9% of maps)
        for (int fixPass = 0; fixPass < 4; fixPass++) {
            boolean changed = false;
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    int ta = map.terrain[y][x] & 0xFF;
                    if (ta > 40) continue;
                    boolean bad = false;
                    for (int d = 0; d < 4; d++) {
                        int nx = x + DX4[d], ny = y + DY4[d];
                        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                            int tb = map.terrain[ny][nx] & 0xFF;
                            if (tb <= 40 && !TileRules.isAllowed(d, ta, tb)) { bad = true; break; }
                        }
                    }
                    if (bad) {
                        boolean nearWat = (ta >= 25 && ta <= 40) || ta == 6;
                        if (!nearWat && ta == 0) {
                            for (int d = 0; d < 4; d++) {
                                int nx = x + DX4[d], ny = y + DY4[d];
                                if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                                    int tb = map.terrain[ny][nx] & 0xFF;
                                    if (tb == 6 || (tb >= 25 && tb <= 40)) { nearWat = true; break; }
                                }
                            }
                        }
                        if (nearWat) {
                            if (nearAnyBase(map, x, y, 7)) {
                                for (int d = 0; d < 4; d++) {
                                    int nx = x + DX4[d], ny = y + DY4[d];
                                    if (nx >= 0 && nx < w && ny >= 0 && ny < h && grp[ny][nx] == GRP_WATER) {
                                        grp[ny][nx] = GRP_GRASS;
                                        changed = true;
                                    }
                                }
                            } else if (grp[y][x] != GRP_WATER) {
                                grp[y][x] = GRP_WATER;
                                changed = true;
                            }
                        } else {
                            if (grp[y][x] == GRP_SAND) { grp[y][x] = GRP_GRASS; changed = true; }
                            for (int d = 0; d < 4; d++) {
                                int nx = x + DX4[d], ny = y + DY4[d];
                                if (nx >= 0 && nx < w && ny >= 0 && ny < h && grp[ny][nx] == GRP_SAND) {
                                    grp[ny][nx] = GRP_GRASS;
                                    changed = true;
                                }
                            }
                        }
                    }
                }
            }
            if (!changed) break;
            cleanupWaterPinchesOnly(grp, w, h);
            for (int i = 1; i < map.baseX.length; i++) {
                if (!areConnectedLand(grp, w, h, map.baseX[0], map.baseY[0], map.baseX[i], map.baseY[i])) {
                    carveTrail(grp, w, h, map.baseX[0], map.baseY[0], map.baseX[i], map.baseY[i], 1,
                        (p.biome == GenParams.BIOME_DESERT) ? GRP_SAND : GRP_GRASS);
                    for (int b = 0; b < map.baseX.length; b++) {
                        carveDisk(grp, w, h, map.baseX[b], map.baseY[b], 7, GRP_GRASS);
                    }
                    cleanupWaterPinchesOnly(grp, w, h);
                }
            }
            smoothSandAndGrassProtrusions(grp, w, h);
            autotile(p, grp, map.terrain, map.overlay, w, h);
        }

        // 10. Place logical resource deposits (dist >= 7 from bases, reachable, never on a trail)
        markReachable(map, w, h);
        placeDeposits(p, map, grp, w, h);

        // 11. Enforce 1-tile impassable border & repair any remaining TileRules seam
        enforceBorderAndSeams(p, grp, map.terrain, map.overlay, w, h);
        fillDeadPockets(map, w, h);

        // 11. Compute habitat[][] and place ecologically coherent animals
        computeHabitats(p, map, grp, w, h);
        placeFauna(p, map, w, h);

        return map;
    }

    private void computeBases(GenParams p, GeneratedMap map, int w, int h, int numEnemies) {
        int mx = w <= 48 ? 8 : (w <= 64 ? 10 : 12);
        int my = h <= 48 ? 8 : (h <= 64 ? 10 : 12);
        // Player at bottom-left
        map.baseX[0] = mx;
        map.baseY[0] = h - my;
        if (numEnemies == 1) {
            map.baseX[1] = w - mx;
            map.baseY[1] = my;
        } else if (numEnemies == 2) {
            map.baseX[1] = mx;
            map.baseY[1] = my;
            map.baseX[2] = w - mx;
            map.baseY[2] = my;
        } else {
            map.baseX[1] = mx;
            map.baseY[1] = my;
            map.baseX[2] = w - mx;
            map.baseY[2] = my;
            map.baseX[3] = w - mx;
            map.baseY[3] = h - my;
        }
    }

    private void buildFields(GenParams p, GeneratedMap map, int[][] height, int[][] moist, int w, int h) {
        int seedH = p.seed ^ 0x51F3A12B;
        int seedM = p.seed ^ 0x1A2B3C4D;
        int seedW = p.seed ^ 0x7F4A7C15;

        int cx = w / 2;
        int cy = h / 2;
        int maxR2 = (w * w + h * h) / 4;
        if (maxR2 < 1) maxR2 = 1;

        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                // Domain warp
                int wx = x + ((fbm(x + 17, y + 31, seedW) - 512) >> 7);
                int wy = y + ((fbm(x + 59, y + 11, seedW + 77) - 512) >> 7);
                if (wx < 0) wx = 0;
                if (wy < 0) wy = 0;

                int nH = fbm(wx, wy, seedH);
                int nM = fbm(wx + 23, wy + 41, seedM);

                // Layout elevation shaping
                int mask = 512;
                int dx = x - cx;
                int dy = y - cy;
                int d2 = dx * dx + dy * dy;

                switch (p.layout) {
                    case GenParams.LAYOUT_ARCHIPELAGO: {
                        // High around bases & center, lower in channels
                        int minBaseD2 = 999999;
                        for (int b = 0; b < map.baseX.length; b++) {
                            int bdx = x - map.baseX[b];
                            int bdy = y - map.baseY[b];
                            int bd2 = bdx * bdx + bdy * bdy;
                            if (bd2 < minBaseD2) minBaseD2 = bd2;
                        }
                        int cd2 = dx * dx + dy * dy;
                        if (cd2 < minBaseD2) minBaseD2 = cd2;
                        int rad = (Math.min(w, h) * Math.min(w, h)) / 10;
                        if (rad < 64) rad = 64;
                        mask = 720 - (minBaseD2 * 450) / rad;
                        break;
                    }
                    case GenParams.LAYOUT_CENTRAL_LAKE: {
                        // Deep depression in center
                        int rad = (Math.min(w, h) * Math.min(w, h)) / 16;
                        if (d2 < rad) {
                            mask = 180 + (d2 * 260) / Math.max(1, rad);
                        } else {
                            mask = 620;
                        }
                        break;
                    }
                    case GenParams.LAYOUT_SPLIT_RIVER: {
                        // Diagonal winding river from top-left-ish to bottom-right-ish (or perpendicular to player-enemy)
                        int riverCoord = (x * h - y * w) / Math.max(1, Math.max(w, h));
                        int wave = (fbm(x, y, seedW + 333) - 512) / 90;
                        int distR = Math.abs(riverCoord + wave);
                        if (distR <= 1) mask = 160;
                        else if (distR <= 3) mask = 360;
                        else mask = 600;
                        break;
                    }
                    case GenParams.LAYOUT_VALLEY: {
                        // High rock ridges along two flanks, open valley in middle
                        int band = Math.abs((y * 100) / Math.max(1, h) - 50);
                        if (band >= 22 && band <= 34) mask = 860;
                        else mask = 520;
                        break;
                    }
                    case GenParams.LAYOUT_PENINSULA: {
                        // Main landmass on left/bottom, water bay on top/right
                        int edgeDist = Math.min(x, h - 1 - y);
                        int oppDist = Math.min(w - 1 - x, y);
                        if (oppDist < Math.min(w, h) / 4) mask = 220;
                        else if (edgeDist < 4) mask = 560;
                        else mask = 620;
                        break;
                    }
                    default: { // LAYOUT_CONTINENT
                        int border = Math.min(Math.min(x, w - 1 - x), Math.min(y, h - 1 - y));
                        if (border <= 2) mask = 420;
                        else mask = 560;
                        break;
                    }
                }

                // Combine noise & layout mask
                int hv = (nH * 45 + mask * 55) / 100;
                if (hv < 0) hv = 0;
                if (hv > 1024) hv = 1024;
                height[y][x] = hv;
                moist[y][x] = nM;
            }
        }
    }

    private void classifyGroups(GenParams p, int[][] height, int[][] moist, int[][] grp, int w, int h) {
        int waterThresh;
        int rockThresh;
        int forestMoistThresh;
        int sandMoistThresh;

        switch (p.biome) {
            case GenParams.BIOME_DESERT:
                waterThresh = (p.layout == GenParams.LAYOUT_CENTRAL_LAKE || p.layout == GenParams.LAYOUT_ARCHIPELAGO) ? 310 : 210;
                rockThresh = 760;
                forestMoistThresh = 740;
                sandMoistThresh = 620;
                break;
            case GenParams.BIOME_LAKE:
                waterThresh = (p.layout == GenParams.LAYOUT_CENTRAL_LAKE) ? 430 : 390;
                rockThresh = 840;
                forestMoistThresh = 590;
                sandMoistThresh = 280;
                break;
            case GenParams.BIOME_JUNGLE:
                waterThresh = 280;
                rockThresh = 830;
                forestMoistThresh = 470;
                sandMoistThresh = 190;
                break;
            case GenParams.BIOME_HIGHLAND:
                waterThresh = 270;
                rockThresh = 690;
                forestMoistThresh = 630;
                sandMoistThresh = 310;
                break;
            default: // BIOME_PLAIN
                waterThresh = (p.layout == GenParams.LAYOUT_CENTRAL_LAKE || p.layout == GenParams.LAYOUT_ARCHIPELAGO) ? 365 : 310;
                rockThresh = 805;
                forestMoistThresh = 595;
                sandMoistThresh = 320;
                break;
        }

        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int hv = height[y][x];
                int mv = moist[y][x];
                if (hv < waterThresh) {
                    grp[y][x] = GRP_WATER;
                } else if (hv >= rockThresh) {
                    grp[y][x] = GRP_ROCK;
                } else if (p.biome == GenParams.BIOME_DESERT) {
                    if (mv < sandMoistThresh && hv > waterThresh + 60) grp[y][x] = GRP_SAND;
                    else if (mv >= forestMoistThresh) grp[y][x] = GRP_FOREST;
                    else grp[y][x] = GRP_GRASS;
                } else {
                    if (mv >= forestMoistThresh && hv < rockThresh - 40) grp[y][x] = GRP_FOREST;
                    else if (mv < sandMoistThresh && hv > waterThresh + 45) grp[y][x] = GRP_SAND;
                    else grp[y][x] = GRP_GRASS;
                }
            }
        }

        // Desert oases: ensure 2..4 green oases around water pools
        if (p.biome == GenParams.BIOME_DESERT) {
            int oases = (w * h >= 4500) ? 3 : 2;
            for (int i = 0; i < oases; i++) {
                int ox = (w / (oases + 1)) * (i + 1) + nextInt(7) - 3;
                int oy = h / 2 + nextInt(Math.max(3, h / 4)) - h / 8;
                ox = clamp(ox, 10, w - 11);
                oy = clamp(oy, 10, h - 11);
                carveDisk(grp, w, h, ox, oy, 5, GRP_GRASS);
                carveDisk(grp, w, h, ox, oy, 2, GRP_WATER);
                // Ring a few trees/bushes on one side of oasis
                for (int k = 0; k < 4; k++) {
                    int tx = clamp(ox + 3 + (k % 2), 2, w - 3);
                    int ty = clamp(oy - 2 + (k / 2), 2, h - 3);
                    if (grp[ty][tx] == GRP_GRASS) grp[ty][tx] = GRP_FOREST;
                }
            }
        }

        // Split river layout: carve a continuous winding 2-3 tile river with 2 wide fords
        if (p.layout == GenParams.LAYOUT_SPLIT_RIVER) {
            int x0 = 2, y0 = 2, x1 = w - 3, y1 = h - 3;
            int steps = Math.max(w, h);
            for (int s = 0; s <= steps; s++) {
                int rx = x0 + ((x1 - x0) * s) / steps + ((fbm(s * 3, 17, p.seed) - 512) >> 7);
                int ry = y0 + ((y1 - y0) * s) / steps + ((fbm(17, s * 3, p.seed + 99) - 512) >> 7);
                rx = clamp(rx, 3, w - 4);
                ry = clamp(ry, 3, h - 4);
                // Leave two 5-tile land crossings at 30% and 70%
                if (Math.abs(s - (steps * 30) / 100) <= 3 || Math.abs(s - (steps * 70) / 100) <= 3) {
                    carveDisk(grp, w, h, rx, ry, 3, GRP_GRASS);
                } else {
                    carveDisk(grp, w, h, rx, ry, 1, GRP_WATER);
                }
            }
        }
    }

    private void ensureBasesAndPaths(GenParams p, GeneratedMap map, int[][] grp, int w, int h) {
        // Clear 7-tile radius around every base so shoreline (r-1) stays outside radius 5
        for (int i = 0; i < map.baseX.length; i++) {
            int bx = map.baseX[i];
            int by = map.baseY[i];
            carveDisk(grp, w, h, bx, by, 7, GRP_GRASS);
        }

        // Ensure all bases are connected by walkable land (GRP_GRASS or GRP_SAND)
        // And for large/multi-faction maps, carve 2 distinct routes between player and nearest enemy
        int px = map.baseX[0], py = map.baseY[0];
        int midX = w / 2, midY = h / 2;
        if (p.biome == GenParams.BIOME_JUNGLE) {
            // In jungle, carve central clearing and trails to bases
            carveDisk(grp, w, h, midX, midY, 4, GRP_GRASS);
        }

        for (int i = 1; i < map.baseX.length; i++) {
            int ex = map.baseX[i], ey = map.baseY[i];
            int trailGrp = (p.biome == GenParams.BIOME_DESERT) ? GRP_SAND : GRP_GRASS;
            if (!areConnectedLand(grp, w, h, px, py, ex, ey)) {
                carveTrail(grp, w, h, px, py, ex, ey, 1, trailGrp);
            }
            if (i == 1 && (w >= 64 || h >= 64)) {
                // Guarantee second distinct route via an offset waypoint
                int wx = clamp(midX + (px < ex ? -w / 6 : w / 6), 6, w - 7);
                int wy = clamp(midY + (py < ey ? h / 6 : -h / 6), 6, h - 7);
                carveTrail(grp, w, h, px, py, wx, wy, 1, trailGrp);
                carveTrail(grp, w, h, wx, wy, ex, ey, 1, trailGrp);
            }
        }
        // Re-clear base 7-tile grass circles after trails
        for (int i = 0; i < map.baseX.length; i++) {
            carveDisk(grp, w, h, map.baseX[i], map.baseY[i], 7, GRP_GRASS);
        }
    }

    private int ensureGrazingMeadows(GenParams p, GeneratedMap map, int[][] grp, int w, int h) {
        int want = HabitatTable.minGrazingMeadows(p.biome) + 1;
        int maxWat = HabitatTable.maxWaterDistForBiome(p.biome);
        int found = countGrazingMeadows(grp, w, h, maxWat);
        int[][] cands = {
            {w / 2, h / 2}, {w / 2, h / 3}, {w / 2, (2 * h) / 3},
            {w / 3, h / 2}, {(2 * w) / 3, h / 2}, {w / 4, h / 2}, {(3 * w) / 4, h / 2},
            {w / 2, h / 4}, {w / 2, (3 * h) / 4}
        };
        int minBaseDist = (w <= 48 || h <= 48) ? 9 : 11;
        for (int i = 0; i < cands.length && found < want; i++) {
            int mx = clamp(cands[i][0] + nextInt(w / 5 + 1) - w / 10, 8, w - 9);
            int my = clamp(cands[i][1] + nextInt(h / 5 + 1) - h / 10, 8, h - 9);
            boolean nearBase = false;
            for (int b = 0; b < map.baseX.length; b++) {
                if (Math.abs(mx - map.baseX[b]) + Math.abs(my - map.baseY[b]) < minBaseDist) nearBase = true;
            }
            if (nearBase) continue;
            carveBlob(grp, w, h, mx, my, 7, GRP_GRASS);
            int wx = clamp(mx + 3 + nextInt(3), 5, w - 6);
            int wy = clamp(my - 2 + nextInt(5), 5, h - 6);
            carveBlob(grp, w, h, wx, wy, 3, GRP_WATER);
            found = countGrazingMeadows(grp, w, h, maxWat);
        }
        if (found < want) {
            int mx = w / 2, my = h / 2;
            carveBlob(grp, w, h, mx, my, 8, GRP_GRASS);
            carveBlob(grp, w, h, clamp(mx + 4, 5, w - 6), my, 3, GRP_WATER);
            found = countGrazingMeadows(grp, w, h, maxWat);
        }
        return found;
    }

    /** Organic blob (stretched ellipse with a noisy edge) instead of a grid disk, which autotiles into a diamond. */
    private void carveBlob(int[][] grp, int w, int h, int cx, int cy, int r, int val) {
        int sx = 3 + nextInt(3), sy = 3 + nextInt(3); // 4 = round
        int salt = nextInt(100000);
        int reach = r * 2;
        for (int y = Math.max(1, cy - reach); y <= Math.min(h - 2, cy + reach); y++) {
            for (int x = Math.max(1, cx - reach); x <= Math.min(w - 2, cx + reach); x++) {
                int ex = (x - cx) * 4 / sx, ey = (y - cy) * 4 / sy;
                int n = valueNoise(x * 8, y * 8, 16, salt);
                int limit = r * r * (650 + ((n * 700) >> 10)) / 1000;
                if (ex * ex + ey * ey <= limit) grp[y][x] = val;
            }
        }
    }

    private static int countGrazingMeadows(int[][] grp, int w, int h, int maxWaterDist) {
        boolean[][] nearWat = new boolean[h][w];
        for (int y = 1; y < h - 1; y++) {
            for (int x = 1; x < w - 1; x++) {
                if (grp[y][x] == GRP_WATER) {
                    int y0 = Math.max(1, y - maxWaterDist), y1 = Math.min(h - 2, y + maxWaterDist);
                    int x0 = Math.max(1, x - maxWaterDist), x1 = Math.min(w - 2, x + maxWaterDist);
                    for (int yy = y0; yy <= y1; yy++) {
                        for (int xx = x0; xx <= x1; xx++) {
                            if (Math.abs(xx - x) + Math.abs(yy - y) <= maxWaterDist) nearWat[yy][xx] = true;
                        }
                    }
                }
            }
        }
        boolean[][] vis = new boolean[h][w];
        int meadows = 0;
        for (int y = 1; y < h - 1; y++) {
            for (int x = 1; x < w - 1; x++) {
                if (grp[y][x] == GRP_GRASS && nearWat[y][x] && !vis[y][x]) {
                    int cnt = 0;
                    ArrayDeque<int[]> q = new ArrayDeque<int[]>();
                    q.add(new int[]{x, y});
                    vis[y][x] = true;
                    while (!q.isEmpty()) {
                        int[] cur = q.poll();
                        cnt++;
                        for (int d = 0; d < 4; d++) {
                            int nx = cur[0] + DX4[d], ny = cur[1] + DY4[d];
                            if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && !vis[ny][nx]
                                && grp[ny][nx] == GRP_GRASS && nearWat[ny][nx]) {
                                vis[ny][nx] = true;
                                q.add(new int[]{nx, ny});
                            }
                        }
                    }
                    if (cnt >= 40) meadows += cnt / 40;
                }
            }
        }
        return meadows;
    }

    private void cleanupGroups(GenParams p, GeneratedMap map, int[][] grp, int w, int h) {
        // 1. Majority filter pass to remove isolated 1-2 tile noise
        int[][] tmp = new int[h][w];
        for (int pass = 0; pass < 2; pass++) {
            for (int y = 1; y < h - 1; y++) {
                for (int x = 1; x < w - 1; x++) {
                    int[] counts = new int[5];
                    for (int dy = -1; dy <= 1; dy++) {
                        for (int dx = -1; dx <= 1; dx++) {
                            counts[grp[y + dy][x + dx]]++;
                        }
                    }
                    int cur = grp[y][x];
                    if (counts[cur] <= 2) {
                        int best = cur, bestC = 0;
                        for (int g = 0; g < 5; g++) {
                            if (counts[g] > bestC) { bestC = counts[g]; best = g; }
                        }
                        tmp[y][x] = best;
                    } else {
                        tmp[y][x] = cur;
                    }
                }
            }
            for (int y = 1; y < h - 1; y++) {
                System.arraycopy(tmp[y], 1, grp[y], 1, w - 2);
            }
        }

        // 2. Clean small lakes (< 12 tiles), tiny islands (< 20 tiles), and water checkerboards
        cleanupSmallWaterAndCheckerboards(grp, w, h);
        smoothSandAndGrassProtrusions(grp, w, h);
        removeSmallComponents(grp, w, h, GRP_ROCK, 3, GRP_GRASS);
        removeSmallComponents(grp, w, h, GRP_FOREST, 3, GRP_GRASS);
    }

    private void smoothSandAndGrassProtrusions(int[][] grp, int w, int h) {
        // Ensure 3-tile grass buffer around water so Sand & its transitions never touch Water/Shore directly
        // Also ensure 1-tile grass buffer around water for Rock/Forest
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                if (grp[y][x] == GRP_SAND && hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 3)) {
                    grp[y][x] = GRP_GRASS;
                } else if ((grp[y][x] == GRP_ROCK || grp[y][x] == GRP_FOREST) && hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 1)) {
                    grp[y][x] = GRP_GRASS;
                } else if ((grp[y][x] == GRP_ROCK || grp[y][x] == GRP_FOREST) && hasNeighborGrp(grp, w, h, x, y, GRP_SAND, 2)) {
                    grp[y][x] = GRP_GRASS;
                }
            }
        }
        // Remove 1-tile wide protrusions & pinches between Sand and Grass (4 passes)
        for (int pass = 0; pass < 4; pass++) {
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    if (grp[y][x] != GRP_SAND && grp[y][x] != GRP_GRASS) continue;
                    boolean nS = isGrp(grp, w, h, x, y - 1, GRP_SAND);
                    boolean sS = isGrp(grp, w, h, x, y + 1, GRP_SAND);
                    boolean eS = isGrp(grp, w, h, x + 1, y, GRP_SAND);
                    boolean wS = isGrp(grp, w, h, x - 1, y, GRP_SAND);
                    if (grp[y][x] == GRP_GRASS) {
                        int sn = (nS ? 1 : 0) + (sS ? 1 : 0) + (eS ? 1 : 0) + (wS ? 1 : 0);
                        if ((sn >= 3 || (nS && sS) || (eS && wS)) && !hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 3)) {
                            grp[y][x] = GRP_SAND;
                        }
                    } else {
                        int gn = (nS ? 0 : 1) + (sS ? 0 : 1) + (eS ? 0 : 1) + (wS ? 0 : 1);
                        if (gn >= 3 || (!nS && !sS) || (!eS && !wS)) {
                            grp[y][x] = GRP_GRASS;
                        }
                    }
                }
            }
            resolveCheckerboards(grp, w, h, GRP_SAND);
        }
        removeSmallComponents(grp, w, h, GRP_SAND, 6, GRP_GRASS);
        for (int pass = 0; pass < 4; pass++) {
            boolean changed = false;
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    if (grp[y][x] != GRP_SAND && grp[y][x] != GRP_GRASS) continue;
                    boolean nS = isGrp(grp, w, h, x, y - 1, GRP_SAND);
                    boolean sS = isGrp(grp, w, h, x, y + 1, GRP_SAND);
                    boolean eS = isGrp(grp, w, h, x + 1, y, GRP_SAND);
                    boolean wS = isGrp(grp, w, h, x - 1, y, GRP_SAND);
                    if (grp[y][x] == GRP_GRASS) {
                        int sn = (nS ? 1 : 0) + (sS ? 1 : 0) + (eS ? 1 : 0) + (wS ? 1 : 0);
                        boolean gapH = (wS && x + 2 < w && grp[y][x + 1] == GRP_GRASS && grp[y][x + 2] == GRP_SAND);
                        boolean gapV = (nS && y + 2 < h && grp[y + 1][x] == GRP_GRASS && grp[y + 2][x] == GRP_SAND);
                        if ((sn >= 3 || (nS && sS) || (eS && wS) || gapH || gapV)) {
                            if (!hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 3)) {
                                grp[y][x] = GRP_SAND;
                                changed = true;
                            } else {
                                // Cannot convert to sand near water -> recede adjacent sand to grass
                                for (int d = 0; d < 4; d++) {
                                    int nx = x + DX4[d], ny = y + DY4[d];
                                    if (nx >= 0 && nx < w && ny >= 0 && ny < h && grp[ny][nx] == GRP_SAND) {
                                        grp[ny][nx] = GRP_GRASS;
                                        changed = true;
                                    }
                                }
                            }
                        }
                    } else {
                        int gn = (nS ? 0 : 1) + (sS ? 0 : 1) + (eS ? 0 : 1) + (wS ? 0 : 1);
                        if (gn >= 3 || (!nS && !sS) || (!eS && !wS)) {
                            grp[y][x] = GRP_GRASS;
                            changed = true;
                        }
                    }
                }
            }
            if (resolveCheckerboards(grp, w, h, GRP_SAND)) changed = true;
            if (!changed) break;
        }
        // Close 2-tile grass gaps (including diagonal) between sand regions
        for (int pass = 0; pass < 3; pass++) {
            boolean changed = false;
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    if (grp[y][x] != GRP_GRASS || hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 3)) continue;
                    boolean nAny = isGrp(grp, w, h, x - 1, y - 1, GRP_SAND) || isGrp(grp, w, h, x, y - 1, GRP_SAND) || isGrp(grp, w, h, x + 1, y - 1, GRP_SAND);
                    boolean s2Any = isGrp(grp, w, h, x - 1, y + 2, GRP_SAND) || isGrp(grp, w, h, x, y + 2, GRP_SAND) || isGrp(grp, w, h, x + 1, y + 2, GRP_SAND);
                    boolean wAny = isGrp(grp, w, h, x - 1, y - 1, GRP_SAND) || isGrp(grp, w, h, x - 1, y, GRP_SAND) || isGrp(grp, w, h, x - 1, y + 1, GRP_SAND);
                    boolean e2Any = isGrp(grp, w, h, x + 2, y - 1, GRP_SAND) || isGrp(grp, w, h, x + 2, y, GRP_SAND) || isGrp(grp, w, h, x + 2, y + 1, GRP_SAND);
                    if ((nAny && s2Any) || (wAny && e2Any)) {
                        grp[y][x] = GRP_SAND;
                        changed = true;
                    }
                }
            }
            if (!changed) break;
        }
        // Final buffer + sand 2-tile gap + pinch & checkerboard convergence (2 outer passes)
        for (int outer = 0; outer < 2; outer++) {
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    if ((grp[y][x] == GRP_ROCK || grp[y][x] == GRP_FOREST)
                        && (hasNeighborGrp(grp, w, h, x, y, GRP_SAND, 2) || hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 1))) {
                        grp[y][x] = GRP_GRASS;
                    }
                }
            }
            for (int pass = 0; pass < 3; pass++) {
                boolean changed = false;
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        if (grp[y][x] != GRP_GRASS || hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 3)) continue;
                        boolean gapH = isGrp(grp, w, h, x - 1, y, GRP_SAND) && x + 2 < w && grp[y][x + 1] == GRP_GRASS && grp[y][x + 2] == GRP_SAND;
                        boolean gapV = isGrp(grp, w, h, x, y - 1, GRP_SAND) && y + 2 < h && grp[y + 1][x] == GRP_GRASS && grp[y + 2][x] == GRP_SAND;
                        if (gapH || gapV) {
                            grp[y][x] = GRP_SAND;
                            changed = true;
                        }
                    }
                }
                if (!changed) break;
            }
            for (int pass = 0; pass < 16; pass++) {
                boolean changed = false;
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        if (grp[y][x] != GRP_SAND && grp[y][x] != GRP_GRASS) continue;
                        boolean nS = isGrp(grp, w, h, x, y - 1, GRP_SAND);
                        boolean sS = isGrp(grp, w, h, x, y + 1, GRP_SAND);
                        boolean eS = isGrp(grp, w, h, x + 1, y, GRP_SAND);
                        boolean wS = isGrp(grp, w, h, x - 1, y, GRP_SAND);
                        if (grp[y][x] == GRP_GRASS) {
                            int sn = (nS ? 1 : 0) + (sS ? 1 : 0) + (eS ? 1 : 0) + (wS ? 1 : 0);
                            int diagS = (isGrp(grp, w, h, x - 1, y - 1, GRP_SAND) ? 1 : 0)
                                + (isGrp(grp, w, h, x + 1, y - 1, GRP_SAND) ? 1 : 0)
                                + (isGrp(grp, w, h, x - 1, y + 1, GRP_SAND) ? 1 : 0)
                                + (isGrp(grp, w, h, x + 1, y + 1, GRP_SAND) ? 1 : 0);
                            if (sn >= 3 || (nS && sS) || (eS && wS) || (sn == 0 && diagS >= 2)) {
                                if (!hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 3)) {
                                    grp[y][x] = GRP_SAND;
                                    changed = true;
                                } else {
                                    for (int dy = -1; dy <= 1; dy++) {
                                        for (int dx = -1; dx <= 1; dx++) {
                                            int nx = x + dx, ny = y + dy;
                                            if ((dx != 0 || dy != 0) && nx >= 0 && nx < w && ny >= 0 && ny < h && grp[ny][nx] == GRP_SAND) {
                                                grp[ny][nx] = GRP_GRASS;
                                                changed = true;
                                            }
                                        }
                                    }
                                }
                            }
                        } else {
                            int gn = (nS ? 0 : 1) + (sS ? 0 : 1) + (eS ? 0 : 1) + (wS ? 0 : 1);
                            if (gn >= 3 || (!nS && !sS) || (!eS && !wS)) {
                                grp[y][x] = GRP_GRASS;
                                changed = true;
                            }
                        }
                    }
                }
                if (resolveCheckerboards(grp, w, h, GRP_SAND)) changed = true;
                if (!changed) break;
            }
        }
    }

    private void cleanupWaterPinchesOnly(int[][] grp, int w, int h) {
        for (int pass = 0; pass < 6; pass++) {
            boolean changed = false;
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    if (grp[y][x] != GRP_WATER) {
                        boolean nW = isGrp(grp, w, h, x, y - 1, GRP_WATER);
                        boolean sW = isGrp(grp, w, h, x, y + 1, GRP_WATER);
                        boolean eW = isGrp(grp, w, h, x + 1, y, GRP_WATER);
                        boolean wW = isGrp(grp, w, h, x - 1, y, GRP_WATER);
                        int wn = (nW ? 1 : 0) + (sW ? 1 : 0) + (eW ? 1 : 0) + (wW ? 1 : 0);
                        if (wn >= 3 || (nW && sW) || (eW && wW)) {
                            grp[y][x] = GRP_WATER;
                            changed = true;
                        }
                    }
                }
            }
            if (resolveCheckerboards(grp, w, h, GRP_WATER)) changed = true;
            if (!changed) break;
        }
    }

    private void cleanupSmallWaterAndCheckerboards(int[][] grp, int w, int h) {
        // Remove lakes < 12 tiles and small land islands < 20 tiles, then converge pinches & checkerboards
        for (int outer = 0; outer < 2; outer++) {
            removeSmallComponents(grp, w, h, GRP_WATER, 12, GRP_GRASS);
            for (int pass = 0; pass < 6; pass++) {
                boolean changed = false;
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        if (grp[y][x] != GRP_WATER) {
                            boolean nW = isGrp(grp, w, h, x, y - 1, GRP_WATER);
                            boolean sW = isGrp(grp, w, h, x, y + 1, GRP_WATER);
                            boolean eW = isGrp(grp, w, h, x + 1, y, GRP_WATER);
                            boolean wW = isGrp(grp, w, h, x - 1, y, GRP_WATER);
                            int wn = (nW ? 1 : 0) + (sW ? 1 : 0) + (eW ? 1 : 0) + (wW ? 1 : 0);
                            if (wn >= 3 || (nW && sW) || (eW && wW)) {
                                grp[y][x] = GRP_WATER;
                                changed = true;
                            }
                        }
                    }
                }
                if (resolveCheckerboards(grp, w, h, GRP_WATER)) changed = true;
                if (!changed) break;
            }
            // Fill small land islands < 20 tiles surrounded by water
            boolean[][] vis = new boolean[h][w];
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    if (grp[y][x] != GRP_WATER && !vis[y][x]) {
                        List<int[]> comp = new ArrayList<int[]>();
                        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
                        q.add(new int[]{x, y});
                        vis[y][x] = true;
                        boolean touchesEdge = false;
                        while (!q.isEmpty()) {
                            int[] c = q.poll();
                            comp.add(c);
                            if (c[0] <= 1 || c[0] >= w - 2 || c[1] <= 1 || c[1] >= h - 2) touchesEdge = true;
                            for (int d = 0; d < 4; d++) {
                                int nx = c[0] + DX4[d], ny = c[1] + DY4[d];
                                if (nx >= 0 && nx < w && ny >= 0 && ny < h && !vis[ny][nx] && grp[ny][nx] != GRP_WATER) {
                                    vis[ny][nx] = true;
                                    q.add(new int[]{nx, ny});
                                }
                            }
                        }
                        if (comp.size() < 20) {
                            for (int[] c : comp) if (!onTrail(c[0], c[1])) grp[c[1]][c[0]] = GRP_WATER;
                        }
                    }
                }
            }
        }
    }

    private static boolean resolveCheckerboards(int[][] grp, int w, int h, int target) {
        boolean changed = false;
        for (int y = 0; y < h - 1; y++) {
            for (int x = 0; x < w - 1; x++) {
                boolean a = grp[y][x] == target;
                boolean b = grp[y][x + 1] == target;
                boolean c = grp[y + 1][x] == target;
                boolean d = grp[y + 1][x + 1] == target;
                if (a && d && !b && !c) {
                    if (target != GRP_SAND || grp[y][x + 1] == GRP_GRASS) {
                        grp[y][x + 1] = target;
                        changed = true;
                    }
                } else if (!a && !d && b && c) {
                    if (target != GRP_SAND || grp[y][x] == GRP_GRASS) {
                        grp[y][x] = target;
                        changed = true;
                    }
                }
            }
        }
        return changed;
    }

    private static void removeSmallComponents(int[][] grp, int w, int h, int target, int minSize, int fill) {
        boolean[][] vis = new boolean[h][w];
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                if (grp[y][x] == target && !vis[y][x]) {
                    List<int[]> comp = new ArrayList<int[]>();
                    ArrayDeque<int[]> q = new ArrayDeque<int[]>();
                    q.add(new int[]{x, y});
                    vis[y][x] = true;
                    while (!q.isEmpty()) {
                        int[] c = q.poll();
                        comp.add(c);
                        for (int d = 0; d < 4; d++) {
                            int nx = c[0] + DX4[d], ny = c[1] + DY4[d];
                            if (nx >= 0 && nx < w && ny >= 0 && ny < h && !vis[ny][nx] && grp[ny][nx] == target) {
                                vis[ny][nx] = true;
                                q.add(new int[]{nx, ny});
                            }
                        }
                    }
                    if (comp.size() < minSize) {
                        for (int[] c : comp) grp[c[1]][c[0]] = fill;
                    }
                }
            }
        }
    }

    private void autotile(GenParams p, int[][] grp, byte[][] terrain, byte[][] overlay, int w, int h) {
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int g = grp[y][x];
                int tile = 0;
                byte ov = 0;

                if (g == GRP_WATER) {
                    boolean allWat = isGrp(grp, w, h, x, y - 1, GRP_WATER) && isGrp(grp, w, h, x + 1, y, GRP_WATER)
                        && isGrp(grp, w, h, x, y + 1, GRP_WATER) && isGrp(grp, w, h, x - 1, y, GRP_WATER);
                    if (allWat && nextInt(18) == 0) {
                        tile = LILYPAD_TILES[nextInt(LILYPAD_TILES.length)];
                        ov = -126;
                    } else {
                        tile = 6;
                        ov = -126;
                    }
                } else if (g == GRP_ROCK) {
                    int[] pool = ROCK_GRASS;
                    tile = pickCompatible(pool, terrain, w, h, x, y, 0);
                    ov = (tile == 0) ? (byte) 0 : (byte) -125;
                } else if (g == GRP_FOREST) {
                    int fn = 0;
                    for (int d = 0; d < 4; d++) {
                        int nx = x + DX4[d], ny = y + DY4[d];
                        if (nx >= 0 && nx < w && ny >= 0 && ny < h && grp[ny][nx] == GRP_FOREST) fn++;
                    }
                    if (fn >= 3 || (fn == 2 && nextInt(3) != 0)) {
                        tile = pickCompatible(TREE_TILES, terrain, w, h, x, y, 186);
                        ov = (tile == 0) ? (byte) 0 : (byte) -124;
                    } else {
                        tile = pickCompatible(BUSH_TILES, terrain, w, h, x, y, 152);
                        ov = (tile == 0) ? (byte) 0 : (byte) -126;
                    }
                } else {
                    // Grass or Sand (check transitions first!)
                    int watTile = autotileTransition(grp, w, h, x, y, GRP_WATER, 25, 29, 33, 37);
                    if (watTile >= 0) {
                        tile = watTile;
                        ov = (tile >= 29 && tile <= 40) ? (byte) -126 : (byte) 0;
                    } else if (g == GRP_SAND) {
                        tile = 3;
                        // Low-frequency noise for sand pebbles (~10%), only in pure sand interior
                        boolean pureSand = isGrp(grp, w, h, x, y - 1, GRP_SAND) && isGrp(grp, w, h, x + 1, y, GRP_SAND)
                            && isGrp(grp, w, h, x, y + 1, GRP_SAND) && isGrp(grp, w, h, x - 1, y, GRP_SAND);
                        if (pureSand && fbm(x + 7, y + 13, p.seed + 555) > 640 && nextInt(4) == 0) {
                            tile = SAND_VARIANTS[nextInt(SAND_VARIANTS.length)];
                        }
                    } else {
                        // GRP_GRASS: check transition to GRP_SAND
                        int sandTile = autotileTransition(grp, w, h, x, y, GRP_SAND, 9, 13, 17, 21);
                        if (sandTile >= 0) {
                            tile = sandTile;
                        } else {
                            // Low-frequency meadow texture, only when neighbors are pure grass (away from transitions/rocks/trees)
                            boolean pureGrass = isGrp(grp, w, h, x, y - 1, GRP_GRASS) && isGrp(grp, w, h, x + 1, y, GRP_GRASS)
                                && isGrp(grp, w, h, x, y + 1, GRP_GRASS) && isGrp(grp, w, h, x - 1, y, GRP_GRASS)
                                && autotileTransition(grp, w, h, x, y - 1, GRP_SAND, 9, 13, 17, 21) < 0
                                && autotileTransition(grp, w, h, x + 1, y, GRP_SAND, 9, 13, 17, 21) < 0
                                && autotileTransition(grp, w, h, x, y + 1, GRP_SAND, 9, 13, 17, 21) < 0
                                && autotileTransition(grp, w, h, x - 1, y, GRP_SAND, 9, 13, 17, 21) < 0
                                && autotileTransition(grp, w, h, x, y - 1, GRP_WATER, 25, 29, 33, 37) < 0
                                && autotileTransition(grp, w, h, x + 1, y, GRP_WATER, 25, 29, 33, 37) < 0
                                && autotileTransition(grp, w, h, x, y + 1, GRP_WATER, 25, 29, 33, 37) < 0
                                && autotileTransition(grp, w, h, x - 1, y, GRP_WATER, 25, 29, 33, 37) < 0;
                            if (pureGrass) {
                                int tex = fbm(x + 19, y + 29, p.seed + 777);
                                int r = nextInt(100);
                                if (tex > 620 && r < 45) {
                                    tile = GRASS_FLOWERS[nextInt(GRASS_FLOWERS.length)];
                                } else if (tex < 420 && r < 40) {
                                    tile = GRASS_TUFTS[nextInt(GRASS_TUFTS.length)];
                                } else if (r < 12) {
                                    tile = GRASS_PEBBLES[nextInt(GRASS_PEBBLES.length)];
                                } else {
                                    tile = 0;
                                }
                            } else {
                                tile = 0;
                            }
                        }
                    }
                }
                terrain[y][x] = (byte) tile;
                overlay[y][x] = ov;
            }
        }
    }

    private int pickCompatible(int[] pool, byte[][] terrain, int w, int h, int x, int y, int fallback) {
        int up = (y > 0) ? (terrain[y - 1][x] & 0xFF) : -1;
        int left = (x > 0) ? (terrain[y][x - 1] & 0xFF) : -1;
        int start = nextInt(pool.length);
        for (int i = 0; i < pool.length; i++) {
            int cand = pool[(start + i) % pool.length];
            if ((up < 0 || TileRules.isAllowed(TileRules.DIR_N, cand, up))
                && (left < 0 || TileRules.isAllowed(TileRules.DIR_W, cand, left))) {
                return cand;
            }
        }
        return fallback;
    }

    /**
     * Computes 4-bit + diagonal corner transition tile when a cell borders `targetGrp`.
     * Returns -1 if not bordering `targetGrp`.
     */
    private int autotileTransition(int[][] grp, int w, int h, int x, int y, int targetGrp,
                                   int outerBase, int innerBase, int edgeBaseA, int edgeBaseB) {
        boolean n = isGrp(grp, w, h, x, y - 1, targetGrp);
        boolean e = isGrp(grp, w, h, x + 1, y, targetGrp);
        boolean s = isGrp(grp, w, h, x, y + 1, targetGrp);
        boolean west = isGrp(grp, w, h, x - 1, y, targetGrp);

        if (n && west && !s && !e) return innerBase;     // 13 or 29
        if (n && e && !s && !west) return innerBase + 1; // 14 or 30
        if (s && west && !n && !e) return innerBase + 2; // 15 or 31
        if (s && e && !n && !west) return innerBase + 3; // 16 or 32

        int alt = ((x + y) & 1) == 0 ? edgeBaseA : edgeBaseB;
        if (west && !e && !n && !s) return alt;          // 17/21 or 33/37
        if (e && !west && !n && !s) return alt + 1;      // 18/22 or 34/38
        if (s && !n && !e && !west) return alt + 2;      // 19/23 or 35/39
        if (n && !s && !e && !west) return alt + 3;      // 20/24 or 36/40

        if (!n && !e && !s && !west) {
            boolean se = isGrp(grp, w, h, x + 1, y + 1, targetGrp);
            boolean sw = isGrp(grp, w, h, x - 1, y + 1, targetGrp);
            boolean ne = isGrp(grp, w, h, x + 1, y - 1, targetGrp);
            boolean nw = isGrp(grp, w, h, x - 1, y - 1, targetGrp);
            if (se && !sw && !ne && !nw) return outerBase;     // 9 or 25
            if (sw && !se && !ne && !nw) return outerBase + 1; // 10 or 26
            if (ne && !se && !sw && !nw) return outerBase + 2; // 11 or 27
            if (nw && !se && !sw && !ne) return outerBase + 3; // 12 or 28
        }
        return -1;
    }

    private void closeTwoTileWaterGaps(int[][] grp, GeneratedMap map, int w, int h) {
        for (int pass = 0; pass < 3; pass++) {
            boolean changed = false;
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    if (grp[y][x] == GRP_WATER) continue;
                    boolean nearBase = false;
                    for (int b = 0; b < map.baseX.length; b++) {
                        int dx = x - map.baseX[b], dy = y - map.baseY[b];
                        if (dx * dx + dy * dy <= 49) { nearBase = true; break; }
                    }
                    if (nearBase) continue;
                    boolean nAny = isGrp(grp, w, h, x - 1, y - 1, GRP_WATER) || isGrp(grp, w, h, x, y - 1, GRP_WATER) || isGrp(grp, w, h, x + 1, y - 1, GRP_WATER);
                    boolean s2Any = isGrp(grp, w, h, x - 1, y + 2, GRP_WATER) || isGrp(grp, w, h, x, y + 2, GRP_WATER) || isGrp(grp, w, h, x + 1, y + 2, GRP_WATER);
                    boolean wAny = isGrp(grp, w, h, x - 1, y - 1, GRP_WATER) || isGrp(grp, w, h, x - 1, y, GRP_WATER) || isGrp(grp, w, h, x - 1, y + 1, GRP_WATER);
                    boolean e2Any = isGrp(grp, w, h, x + 2, y - 1, GRP_WATER) || isGrp(grp, w, h, x + 2, y, GRP_WATER) || isGrp(grp, w, h, x + 2, y + 1, GRP_WATER);
                    int wn = (isGrp(grp, w, h, x, y - 1, GRP_WATER) ? 1 : 0)
                        + (isGrp(grp, w, h, x + 1, y, GRP_WATER) ? 1 : 0)
                        + (isGrp(grp, w, h, x, y + 1, GRP_WATER) ? 1 : 0)
                        + (isGrp(grp, w, h, x - 1, y, GRP_WATER) ? 1 : 0);
                    int diagW = (isGrp(grp, w, h, x - 1, y - 1, GRP_WATER) ? 1 : 0)
                        + (isGrp(grp, w, h, x + 1, y - 1, GRP_WATER) ? 1 : 0)
                        + (isGrp(grp, w, h, x - 1, y + 1, GRP_WATER) ? 1 : 0)
                        + (isGrp(grp, w, h, x + 1, y + 1, GRP_WATER) ? 1 : 0);
                    if (((nAny && s2Any) || (wAny && e2Any) || (wn >= 1 && diagW >= 2)) && !onTrail(x, y)) {
                        grp[y][x] = GRP_WATER;
                        changed = true;
                    }
                }
            }
            if (!changed) break;
        }
    }

    private void enforceBorderAndSeams(GenParams p, int[][] grp, byte[][] terrain, byte[][] overlay, int w, int h) {
        // 1. Impassable 1-tile map border
        for (int x = 0; x < w; x++) {
            overlay[0][x] = -126;
            overlay[h - 1][x] = -126;
        }
        for (int y = 0; y < h; y++) {
            overlay[y][0] = -126;
            overlay[y][w - 1] = -126;
        }

        // 2. Pass A: revert any incompatible decoration/lilypad/bush/rock/tree to its base tile first
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int ta = terrain[y][x] & 0xFF;
                if (ta >= 76 && ta <= 114 && !allNeighborsValid(terrain, w, h, x, y, ta)) {
                    terrain[y][x] = 0;
                } else if (ta >= 128 && ta <= 134 && !allNeighborsValid(terrain, w, h, x, y, ta)) {
                    terrain[y][x] = 3;
                } else if (ta >= 169 && ta <= 172 && !allNeighborsValid(terrain, w, h, x, y, ta)) {
                    terrain[y][x] = 6;
                }
            }
        }
        // Pass B: repair any remaining pair (tileA, tileB, dir) that violates TileRules (never overwrite deposits 175..179)
        for (int pass = 0; pass < 6; pass++) {
            boolean changed = false;
            for (int y = 0; y < h; y++) {
                for (int x = 0; x < w; x++) {
                    int ta = terrain[y][x] & 0xFF;
                    if (ta >= 175 && ta <= 179) continue;
                    if (!allNeighborsValid(terrain, w, h, x, y, ta)) {
                        boolean fixed = false;
                        int[] quick = {0, 3, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40};
                        for (int cand : quick) {
                            if (allNeighborsValid(terrain, w, h, x, y, cand)) {
                                terrain[y][x] = (byte) cand;
                                if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
                                    overlay[y][x] = (cand == 6 || (cand >= 29 && cand <= 40)) ? (byte) -126 : (byte) 0;
                                }
                                changed = true;
                                fixed = true;
                                break;
                            }
                        }
                        if (!fixed && ta >= 180 && ta <= 231) {
                            for (int cand : TREE_TILES) {
                                if (allNeighborsValid(terrain, w, h, x, y, cand)) {
                                    terrain[y][x] = (byte) cand;
                                    changed = true;
                                    fixed = true;
                                    break;
                                }
                            }
                        }
                        if (!fixed && ta >= 135 && ta <= 155) {
                            for (int cand : BUSH_TILES) {
                                if (allNeighborsValid(terrain, w, h, x, y, cand)) {
                                    terrain[y][x] = (byte) cand;
                                    changed = true;
                                    fixed = true;
                                    break;
                                }
                            }
                        }
                        if (!fixed && ta != 0 && ta != 3 && ta != 6 && !(ta >= 9 && ta <= 24) && !(ta >= 29 && ta <= 40)) {
                            if (allNeighborsValid(terrain, w, h, x, y, 0) || (pass >= 1 && ta >= 63)) {
                                terrain[y][x] = (ta >= 115 && ta <= 134) ? (byte) 3 : (byte) 0;
                                if (x > 0 && x < w - 1 && y > 0 && y < h - 1) overlay[y][x] = 0;
                                changed = true;
                            }
                        }
                    }
                }
            }
            if (!changed) break;
        }
    }

    private static boolean allNeighborsValid(byte[][] terrain, int w, int h, int x, int y, int ta) {
        for (int d = 0; d < 4; d++) {
            int nx = x + DX4[d], ny = y + DY4[d];
            if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
                int tb = terrain[ny][nx] & 0xFF;
                if (!TileRules.isAllowed(d, ta, tb)) return false;
            }
        }
        return true;
    }

    private void placeDeposits(GenParams p, GeneratedMap map, int[][] grp, int w, int h) {
        int targetTotal = p.resIdx == 0 ? 18 : (p.resIdx == 2 ? 36 : 26);
        if (w * h <= 2500 && targetTotal > 28) targetTotal = 28;
        byte amt = (byte) (p.resIdx == 0 ? 16 : (p.resIdx == 2 ? 30 : 22));

        // Fair per-faction cluster (4 deposits near each base, balanced types)
        for (int b = 0; b < map.baseX.length; b++) {
            int bx = map.baseX[b], by = map.baseY[b];
            int placed = 0;
            for (int t = 0; t < 80 && placed < 4; t++) {
                int ox = bx - 10 + nextInt(21);
                int oy = by - 10 + nextInt(21);
                if (ox < 2 || ox >= w - 2 || oy < 2 || oy >= h - 2) continue;
                int dist = Math.abs(ox - bx) + Math.abs(oy - by);
                int r2 = (ox - bx) * (ox - bx) + (oy - by) * (oy - by);
                if (r2 <= 36 || dist < 7 || map.overlay[oy][ox] != 0) continue;
                int rKind = placed % 4; // 0..3 -> tiles 175..178
                if (addDeposit(map, rKind, ox, oy, amt)) placed++;
            }
        }

        // Contested neutral deposits in center & near rocks/forest edges
        int tries = 0;
        while (map.deposits.size() < targetTotal && tries < 500) {
            tries++;
            int rx = 3 + nextInt(w - 6);
            int ry = 3 + nextInt(h - 6);
            if (map.overlay[ry][rx] != 0) continue;
            if (nearAnyBase(map, rx, ry, 7)) continue;
            boolean nearRock = hasNeighborGrp(grp, w, h, rx, ry, GRP_ROCK, 2);
            boolean nearForest = hasNeighborGrp(grp, w, h, rx, ry, GRP_FOREST, 2);
            int rKind = nearRock ? 1 : (nearForest ? 0 : nextInt(5));
            addDeposit(map, rKind, rx, ry, amt);
        }
    }

    private boolean addDeposit(GeneratedMap map, int rKind, int x, int y, byte amt) {
        // Never block a narrow 1-tile or diagonal passage: require all 8 neighbors walkable
        for (int dy = -1; dy <= 1; dy++) {
            for (int dx = -1; dx <= 1; dx++) {
                if (dx == 0 && dy == 0) continue;
                int nx = x + dx, ny = y + dy;
                if (nx <= 0 || nx >= map.w - 1 || ny <= 0 || ny >= map.h - 1 || map.overlay[ny][nx] != 0) return false;
            }
        }
        // Verify TileRules compatibility with neighbors if we place 175+rKind
        if (trail != null && trail[y][x]) return false;
        if (reachComp != null) {
            boolean reachable = false;
            for (int d = 0; d < 4; d++) {
                if (reachComp[y + DY4[d]][x + DX4[d]] == reachMain) reachable = true;
            }
            if (!reachable) return false;
        }
        int tile = 175 + rKind;
        if (!allNeighborsValid(map.terrain, map.w, map.h, x, y, tile)) return false;
        map.terrain[y][x] = (byte) tile;
        map.overlay[y][x] = -126;
        map.deposits.add(new int[]{rKind + 1, x, y, amt});
        return true;
    }

    private void computeHabitats(GenParams p, GeneratedMap map, int[][] grp, int w, int h) {
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                if (map.overlay[y][x] != 0) {
                    map.habitat[y][x] = HabitatTable.HAB_BLOCKED;
                    continue;
                }
                boolean nearW = hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 3);
                boolean nearF = hasNeighborGrp(grp, w, h, x, y, GRP_FOREST, 2);
                boolean nearR = hasNeighborGrp(grp, w, h, x, y, GRP_ROCK, 2);
                int g = grp[y][x];
                if (p.biome == GenParams.BIOME_DESERT) {
                    if (g == GRP_SAND) map.habitat[y][x] = HabitatTable.HAB_SAND;
                    else if (nearW || nearF) map.habitat[y][x] = HabitatTable.HAB_OASIS;
                    else map.habitat[y][x] = HabitatTable.HAB_GRASS;
                } else if (g == GRP_SAND) {
                    map.habitat[y][x] = HabitatTable.HAB_SAND;
                } else if (nearW) {
                    map.habitat[y][x] = HabitatTable.HAB_SHORE;
                } else if (nearF) {
                    map.habitat[y][x] = (byte) ((p.biome == GenParams.BIOME_JUNGLE) ? HabitatTable.HAB_CLEARING : HabitatTable.HAB_FOREST_EDGE);
                } else if (nearR) {
                    map.habitat[y][x] = HabitatTable.HAB_ROCK;
                } else {
                    map.habitat[y][x] = HabitatTable.HAB_GRASS;
                }
            }
        }
    }

    private void placeFauna(GenParams p, GeneratedMap map, int w, int h) {
        int[][] compId = new int[h][w];
        int[] compSize = computeWalkableComponents(map.overlay, w, h, compId);
        int playerComp = compId[map.baseY[0]][map.baseX[0]];

        // Distance to water & BFS distance to each base
        int[][] waterDist = computeGroupDist(map, w, h, p);
        int[][][] baseDist = new int[map.baseX.length][][];
        for (int b = 0; b < map.baseX.length; b++) {
            baseDist[b] = computeBfsDist(map.overlay, w, h, map.baseX[b], map.baseY[b]);
        }

        int targetTotal = HabitatTable.targetAnimalCount(w, h, p.resIdx);
        int maxWatDist = HabitatTable.maxWaterDistForBiome(p.biome);
        int herdId = 1;

        // 1. Fairly place 1 herbivore herd (2-3 animals) within 12..25 BFS steps of EACH faction
        int herbKind = (p.biome == GenParams.BIOME_JUNGLE) ? HabitatTable.KIND_BOAR : HabitatTable.KIND_DEER;
        int wantHerdSize = (targetTotal >= 14) ? 3 : 2;
        for (int b = 0; b < map.baseX.length && map.animals.size() + wantHerdSize <= targetTotal; b++) {
            int[] anchor = findAnimalSpot(p, map, compId, compSize, playerComp, waterDist, baseDist, b, 12, 25, herbKind, maxWatDist, w, h);
            if (anchor == null) {
                anchor = findAnimalSpot(p, map, compId, compSize, playerComp, waterDist, baseDist, b, 9, 32, herbKind, maxWatDist, w, h);
            }
            if (anchor != null) {
                spawnHerd(p, map, compId, compSize, playerComp, waterDist, maxWatDist, herbKind, anchor[0], anchor[1], wantHerdSize, herdId++, w, h);
            }
        }

        // 2. Place remaining herbivore herds in valid habitats
        int tries = 0;
        while (map.animals.size() + 2 <= targetTotal && tries < 120) {
            tries++;
            int kind = (p.biome == GenParams.BIOME_JUNGLE)
                ? (nextInt(3) == 0 ? HabitatTable.KIND_DEER : HabitatTable.KIND_BOAR)
                : (nextInt(3) == 0 ? HabitatTable.KIND_BOAR : HabitatTable.KIND_DEER);
            int[] anchor = findAnySpot(p, map, compId, compSize, playerComp, waterDist, kind, maxWatDist, w, h);
            if (anchor != null) {
                int sz = 2 + nextInt(2);
                if (map.animals.size() + sz > targetTotal) sz = targetTotal - map.animals.size();
                spawnHerd(p, map, compId, compSize, playerComp, waterDist, maxWatDist, kind, anchor[0], anchor[1], sz, herdId++, w, h);
            }
        }

        // 3. Place 1..2 solitary predators (Tiger) far from player base (>= 18 tiles) if room remains
        int maxPreds = (p.biome == GenParams.BIOME_DESERT) ? 0 : ((w * h >= 4000) ? 2 : 1);
        for (int k = 0; k < maxPreds && map.animals.size() < targetTotal; k++) {
            int[] spot = findAnySpot(p, map, compId, compSize, playerComp, waterDist, HabitatTable.KIND_TIGER, maxWatDist + 4, w, h);
            if (spot != null) {
                map.animals.add(new int[]{HabitatTable.KIND_TIGER, spot[0], spot[1], herdId++});
            }
        }
    }

    private int[] findAnimalSpot(GenParams p, GeneratedMap map, int[][] compId, int[] compSize, int playerComp,
                                 int[][] waterDist, int[][][] baseDist, int bIdx, int minBfs, int maxBfs,
                                 int kind, int maxWatDist, int w, int h) {
        int bestX = -1, bestY = -1, bestScore = -1;
        for (int t = 0; t < 180; t++) {
            int x = 2 + nextInt(w - 4);
            int y = 2 + nextInt(h - 4);
            int bd = baseDist[bIdx][y][x];
            if (bd < minBfs || bd > maxBfs) continue;
            if (!isValidAnimalCell(p, map, compId, compSize, playerComp, waterDist, maxWatDist, kind, x, y)) continue;
            if (nearExistingAnimal(map, x, y, 5)) continue;
            int score = 100 - Math.abs(bd - 18) - waterDist[y][x] * 2;
            if (score > bestScore) { bestScore = score; bestX = x; bestY = y; }
        }
        return bestX >= 0 ? new int[]{bestX, bestY} : null;
    }

    private int[] findAnySpot(GenParams p, GeneratedMap map, int[][] compId, int[] compSize, int playerComp,
                              int[][] waterDist, int kind, int maxWatDist, int w, int h) {
        for (int t = 0; t < 160; t++) {
            int x = 2 + nextInt(w - 4);
            int y = 2 + nextInt(h - 4);
            if (!isValidAnimalCell(p, map, compId, compSize, playerComp, waterDist, maxWatDist, kind, x, y)) continue;
            if (nearExistingAnimal(map, x, y, HabitatTable.isPredator(kind) ? 8 : 5)) continue;
            return new int[]{x, y};
        }
        return null;
    }

    private void spawnHerd(GenParams p, GeneratedMap map, int[][] compId, int[] compSize, int playerComp,
                           int[][] waterDist, int maxWatDist, int kind, int ax, int ay, int count, int herdId, int w, int h) {
        map.animals.add(new int[]{kind, ax, ay, herdId});
        int placed = 1;
        for (int r = 1; r <= 3 && placed < count; r++) {
            for (int dy = -r; dy <= r && placed < count; dy++) {
                for (int dx = -r; dx <= r && placed < count; dx++) {
                    if (dx == 0 && dy == 0) continue;
                    int nx = ax + dx, ny = ay + dy;
                    if (nx < 2 || nx >= w - 2 || ny < 2 || ny >= h - 2) continue;
                    if (!isValidAnimalCell(p, map, compId, compSize, playerComp, waterDist, maxWatDist, kind, nx, ny)) continue;
                    if (nearExistingAnimal(map, nx, ny, 1)) continue;
                    map.animals.add(new int[]{kind, nx, ny, herdId});
                    placed++;
                }
            }
        }
    }

    private static boolean isValidAnimalCell(GenParams p, GeneratedMap map, int[][] compId, int[] compSize, int playerComp,
                                             int[][] waterDist, int maxWatDist, int kind, int x, int y) {
        if (map.overlay[y][x] != 0) return false;
        int c = compId[y][x];
        if (c <= 0 || c != playerComp || compSize[c] < HabitatTable.MIN_WALKABLE_COMPONENT) return false;
        if (nearAnyBase(map, x, y, HabitatTable.BASE_SAFE_RADIUS)) return false;
        if (HabitatTable.isPredator(kind)) {
            int dx = x - map.baseX[0], dy = y - map.baseY[0];
            if (dx * dx + dy * dy < HabitatTable.TIGER_SAFE_RADIUS * HabitatTable.TIGER_SAFE_RADIUS) return false;
        }
        if (HabitatTable.isHerbivore(kind) && waterDist[y][x] > maxWatDist) return false;
        return HabitatTable.isAllowed(p.biome, kind, map.habitat[y][x]);
    }

    private static boolean nearExistingAnimal(GeneratedMap map, int x, int y, int minDist) {
        for (int[] a : map.animals) {
            if (Math.abs(a[1] - x) + Math.abs(a[2] - y) <= minDist) return true;
        }
        return false;
    }

    private static boolean nearAnyBase(GeneratedMap map, int x, int y, int radius) {
        int r2 = radius * radius;
        for (int i = 0; i < map.baseX.length; i++) {
            int dx = x - map.baseX[i], dy = y - map.baseY[i];
            if (dx * dx + dy * dy <= r2) return true;
        }
        return false;
    }

    private static int[][] computeGroupDist(GeneratedMap map, int w, int h, GenParams p) {
        int[][] dist = new int[h][w];
        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int t = map.terrain[y][x] & 0xFF;
                if (t == 6 || (t >= 25 && t <= 40) || (t >= 169 && t <= 172)) {
                    dist[y][x] = 0;
                    q.add(new int[]{x, y});
                } else {
                    dist[y][x] = 9999;
                }
            }
        }
        while (!q.isEmpty()) {
            int[] cur = q.poll();
            int nd = dist[cur[1]][cur[0]] + 1;
            for (int d = 0; d < 4; d++) {
                int nx = cur[0] + DX4[d], ny = cur[1] + DY4[d];
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && dist[ny][nx] > nd) {
                    dist[ny][nx] = nd;
                    q.add(new int[]{nx, ny});
                }
            }
        }
        return dist;
    }

    private static int[][] computeBfsDist(byte[][] overlay, int w, int h, int sx, int sy) {
        int[][] dist = new int[h][w];
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) dist[y][x] = 9999;
        }
        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
        dist[sy][sx] = 0;
        q.add(new int[]{sx, sy});
        while (!q.isEmpty()) {
            int[] cur = q.poll();
            int nd = dist[cur[1]][cur[0]] + 1;
            for (int d = 0; d < 4; d++) {
                int nx = cur[0] + DX4[d], ny = cur[1] + DY4[d];
                if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && overlay[ny][nx] == 0 && dist[ny][nx] > nd) {
                    dist[ny][nx] = nd;
                    q.add(new int[]{nx, ny});
                }
            }
        }
        return dist;
    }

    private static int[] computeWalkableComponents(byte[][] overlay, int w, int h, int[][] compId) {
        int[] sizes = new int[w * h / 4 + 16];
        int nextId = 1;
        for (int y = 1; y < h - 1; y++) {
            for (int x = 1; x < w - 1; x++) {
                if (overlay[y][x] == 0 && compId[y][x] == 0) {
                    int id = nextId++;
                    int cnt = 0;
                    ArrayDeque<int[]> q = new ArrayDeque<int[]>();
                    q.add(new int[]{x, y});
                    compId[y][x] = id;
                    while (!q.isEmpty()) {
                        int[] cur = q.poll();
                        cnt++;
                        for (int d = 0; d < 4; d++) {
                            int nx = cur[0] + DX4[d], ny = cur[1] + DY4[d];
                            if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && overlay[ny][nx] == 0 && compId[ny][nx] == 0) {
                                compId[ny][nx] = id;
                                q.add(new int[]{nx, ny});
                            }
                        }
                    }
                    if (id < sizes.length) sizes[id] = cnt;
                }
            }
        }
        return sizes;
    }

    private static boolean areConnectedLand(int[][] grp, int w, int h, int sx, int sy, int tx, int ty) {
        boolean[][] vis = new boolean[h][w];
        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
        q.add(new int[]{sx, sy});
        vis[sy][sx] = true;
        while (!q.isEmpty()) {
            int[] cur = q.poll();
            if (cur[0] == tx && cur[1] == ty) return true;
            for (int d = 0; d < 4; d++) {
                int nx = cur[0] + DX4[d], ny = cur[1] + DY4[d];
                if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && !vis[ny][nx]) {
                    int g = grp[ny][nx];
                    if ((g == GRP_GRASS || g == GRP_SAND) && !isGrp(grp, w, h, nx, ny - 1, GRP_WATER)
                        && !isGrp(grp, w, h, nx + 1, ny, GRP_WATER) && !isGrp(grp, w, h, nx, ny + 1, GRP_WATER)
                        && !isGrp(grp, w, h, nx - 1, ny, GRP_WATER)) {
                        vis[ny][nx] = true;
                        q.add(new int[]{nx, ny});
                    }
                }
            }
        }
        return false;
    }

    /** Winding A* trail between two points (replaces the old jittered straight cut). */
    private void carveTrail(int[][] grp, int w, int h, int x0, int y0, int x1, int y1, int halfW, int fill) {
        int[] path = cheapestPath(grp, w, h, new int[]{y0 * w + x0}, null, y1 * w + x1, ROUTE_NORMAL);
        if (path != null) carvePath(grp, w, h, path, halfW, fill);
    }

    // ---------------------------------------------------------------------------------------------
    // Path network. In the game trees, bushes, cliffs and boulders are permanent obstacles (no code
    // path ever turns them walkable), so every clearing, meadow and route has to be left open here.
    // ---------------------------------------------------------------------------------------------

    private static final int ROUTE_NORMAL = 0;      // prefer open land, may bridge water if needed
    private static final int ROUTE_NO_WATER = 1;    // like NORMAL but never crosses water
    private static final int ROUTE_THROUGH_FOREST = 2;
    private static final int ROUTE_THROUGH_ROCK = 3;
    private static final int INF = Integer.MAX_VALUE / 4;

    /** Cells kept open by the path network: nothing may later be placed on them. */
    private boolean[][] trail;
    /** Walkable component id per cell and the player's component, valid while deposits are placed. */
    private int[][] reachComp;
    private int reachMain;

    /** Walkable at group level: open land that autotile will not turn into a steep shore. */
    private static boolean groupWalk(int[][] grp, int w, int h, int x, int y) {
        int g = grp[y][x];
        if (g != GRP_GRASS && g != GRP_SAND) return false;
        return !isGrp(grp, w, h, x, y - 1, GRP_WATER) && !isGrp(grp, w, h, x + 1, y, GRP_WATER)
            && !isGrp(grp, w, h, x, y + 1, GRP_WATER) && !isGrp(grp, w, h, x - 1, y, GRP_WATER);
    }

    private int stepCost(int[][] grp, int w, int h, int x, int y, int mode) {
        int g = grp[y][x];
        int c;
        if (g == GRP_WATER) {
            if (mode != ROUTE_NORMAL) return INF;
            c = 120; // bridges only when a land detour is much longer: the shore cleanups narrow them
        } else if (g == GRP_FOREST) {
            c = mode == ROUTE_THROUGH_FOREST ? 1 : (mode == ROUTE_THROUGH_ROCK ? 6 : 12);
        } else if (g == GRP_ROCK) {
            c = mode == ROUTE_THROUGH_ROCK ? 1 : (mode == ROUTE_THROUGH_FOREST ? 10 : 18);
        } else if (groupWalk(grp, w, h, x, y)) {
            c = (mode == ROUTE_THROUGH_FOREST || mode == ROUTE_THROUGH_ROCK) ? 4 : 2;
        } else {
            c = 6; // open land on a shore
        }
        // Low-frequency noise so trails meander instead of running straight.
        return c + (valueNoise(x * 3, y * 3, 8, seedForTrails) >> 8);
    }

    private int seedForTrails;

    /**
     * Dijkstra from any of the source cells to the target cell (target >= 0) or to any cell of targetMask.
     * Returns the path as cell indices from source to target, or null when unreachable.
     */
    private int[] cheapestPath(int[][] grp, int w, int h, int[] sources, boolean[][] targetMask, int target, int mode) {
        int n = w * h;
        int[] dist = new int[n];
        int[] prev = new int[n];
        java.util.Arrays.fill(dist, INF);
        java.util.PriorityQueue<Long> pq = new java.util.PriorityQueue<Long>();
        for (int s : sources) {
            dist[s] = 0;
            prev[s] = -1;
            pq.add((long) s);
        }
        int found = -1;
        while (!pq.isEmpty()) {
            long key = pq.poll();
            int idx = (int) (key & 0xFFFFFFL);
            int d = (int) (key >>> 24);
            if (d > dist[idx]) continue;
            int x = idx % w, y = idx / w;
            if (idx == target || (targetMask != null && targetMask[y][x])) { found = idx; break; }
            for (int k = 0; k < 4; k++) {
                int nx = x + DX4[k], ny = y + DY4[k];
                if (nx < 2 || nx > w - 3 || ny < 2 || ny > h - 3) continue;
                int sc = stepCost(grp, w, h, nx, ny, mode);
                if (sc >= INF) continue;
                int nd = d + sc;
                int ni = ny * w + nx;
                if (nd < dist[ni]) {
                    dist[ni] = nd;
                    prev[ni] = idx;
                    pq.add(((long) nd << 24) | ni);
                }
            }
        }
        if (found < 0) return null;
        int len = 0;
        for (int c = found; c != -1; c = prev[c]) len++;
        int[] path = new int[len];
        for (int c = found, i = len - 1; c != -1; c = prev[c], i--) path[i] = c;
        return path;
    }

    /**
     * Opens a path with the given half width (1 = 3 tiles wide). Where it runs near or across water it is widened by
     * one tile, because land next to water becomes a steep, impassable shore. Grass/sand keep their group; obstacles
     * and water become {@code fill}. Opened cells are reserved in {@link #trail} when the network is active.
     */
    private void carvePath(int[][] grp, int w, int h, int[] path, int halfW, int fill) {
        carvePath(grp, w, h, path, halfW, fill, false);
    }

    /** dry: used after the water cleanups have run, so it must not create new shore shapes. */
    private void carvePath(int[][] grp, int w, int h, int[] path, int halfW, int fill, boolean dry) {
        boolean[] wet = new boolean[path.length];
        boolean[] bridge = new boolean[path.length];
        for (int i = 0; i < path.length; i++) {
            int x = path[i] % w, y = path[i] / w;
            wet[i] = hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 2);
            bridge[i] = grp[y][x] == GRP_WATER;
        }
        for (int i = 0; i < path.length; i++) {
            int cx = path[i] % w, cy = path[i] / w;
            // Bridges lose a tile to the shore on each side and get trimmed by the water cleanups: open them wider.
            int r = halfW + (dry ? 0 : (bridgeNear(bridge, i) ? 2 : (wet[i] ? 1 : 0)));
            for (int dy = -r; dy <= r; dy++) {
                for (int dx = -r; dx <= r; dx++) {
                    if (dx * dx + dy * dy > r * r + r) continue;
                    int x = cx + dx, y = cy + dy;
                    if (x < 1 || x > w - 2 || y < 1 || y > h - 2) continue;
                    int g = grp[y][x];
                    if (g == GRP_WATER && !bridge[i]) continue; // follow the shore without eating into the lake
                    if (dry && hasNeighborGrp(grp, w, h, x, y, GRP_WATER, 2)) continue;
                    if (g != GRP_GRASS && g != GRP_SAND) grp[y][x] = fill;
                    if (trail != null) trail[y][x] = true;
                }
            }
        }
    }

    /** Cleanups never turn trail cells back into water: bridges and lakeside trails must stay open. */
    private boolean onTrail(int x, int y) {
        return trail != null && trail[y][x];
    }

    private static boolean bridgeNear(boolean[] bridge, int i) {
        for (int k = Math.max(0, i - 2); k <= Math.min(bridge.length - 1, i + 2); k++) if (bridge[k]) return true;
        return false;
    }

    private static int trailFill(GenParams p) {
        return p.biome == GenParams.BIOME_DESERT ? GRP_SAND : GRP_GRASS;
    }

    /** Lists 4-connected components of cells matching {@code mask}; each entry is the component's cell indices. */
    private static java.util.List<int[]> components(boolean[][] mask, int w, int h, int[][] compId) {
        java.util.List<int[]> comps = new java.util.ArrayList<int[]>();
        int[] buf = new int[w * h];
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                if (!mask[y][x] || compId[y][x] != 0) continue;
                int id = comps.size() + 1;
                int head = 0, tail = 0;
                buf[tail++] = y * w + x;
                compId[y][x] = id;
                while (head < tail) {
                    int c = buf[head++];
                    int cx = c % w, cy = c / w;
                    for (int k = 0; k < 4; k++) {
                        int nx = cx + DX4[k], ny = cy + DY4[k];
                        if (nx >= 0 && nx < w && ny >= 0 && ny < h && mask[ny][nx] && compId[ny][nx] == 0) {
                            compId[ny][nx] = id;
                            buf[tail++] = ny * w + nx;
                        }
                    }
                }
                comps.add(java.util.Arrays.copyOf(buf, tail));
            }
        }
        return comps;
    }

    /**
     * Main routes between bases, passages through large forests, passes over rock ranges, and links to (or filling
     * of) clearings that would otherwise be enclosed. Runs on the group grid before autotile.
     */
    private void buildPathNetwork(GenParams p, GeneratedMap map, int[][] grp, int w, int h) {
        trail = new boolean[h][w];
        seedForTrails = p.seed + 9091;
        int fill = trailFill(p);
        int px = map.baseX[0], py = map.baseY[0];

        // 1. Main routes from the player to every enemy (3 tiles wide), plus a second route on bigger maps.
        for (int i = 1; i < map.baseX.length; i++) {
            int[] path = cheapestPath(grp, w, h, new int[]{py * w + px}, null, map.baseY[i] * w + map.baseX[i], ROUTE_NORMAL);
            if (path != null) carvePath(grp, w, h, path, 1, fill);
        }
        if (map.baseX.length > 1 && (w >= 64 || h >= 64)) {
            int ex = map.baseX[1], ey = map.baseY[1];
            int wx = clamp((px + ex) / 2 + (py < ey ? w / 5 : -w / 5), 6, w - 7);
            int wy = clamp((py + ey) / 2 + (px < ex ? -h / 5 : h / 5), 6, h - 7);
            int[] a = cheapestPath(grp, w, h, new int[]{py * w + px}, null, wy * w + wx, ROUTE_NORMAL);
            int[] b = cheapestPath(grp, w, h, new int[]{wy * w + wx}, null, ey * w + ex, ROUTE_NORMAL);
            if (a != null) carvePath(grp, w, h, a, 1, fill);
            if (b != null) carvePath(grp, w, h, b, 1, fill);
        }

        // 2. Passages through large forests and passes over long rock ranges.
        openPassages(grp, w, h, GRP_FOREST, ROUTE_THROUGH_FOREST, fill);
        openPassages(grp, w, h, GRP_ROCK, ROUTE_THROUGH_ROCK, fill);

        // 3. Link enclosed clearings to the network, or fill the small far ones.
        for (int pass = 0; pass < 3; pass++) {
            if (!linkOrFillPockets(p, map, grp, w, h, fill, false)) break;
        }
        for (int i = 0; i < map.baseX.length; i++) carveDisk(grp, w, h, map.baseX[i], map.baseY[i], 7, GRP_GRASS);
    }

    /** One crossing per obstacle block > 150 cells (two above 400); rock ranges get a pass every ~22 tiles. */
    private void openPassages(int[][] grp, int w, int h, int group, int mode, int fill) {
        boolean[][] mask = new boolean[h][w];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) mask[y][x] = grp[y][x] == group;
        java.util.List<int[]> comps = components(mask, w, h, new int[h][w]);
        for (int[] cells : comps) {
            if (cells.length <= 150 && !(group == GRP_ROCK && cells.length > 60)) continue;
            int minX = w, minY = h, maxX = 0, maxY = 0;
            boolean crossed = false;
            for (int c : cells) {
                int x = c % w, y = c / w;
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
                if (trail[y][x]) crossed = true;
            }
            boolean horizontal = (maxX - minX) >= (maxY - minY);
            int span = horizontal ? maxX - minX : maxY - minY;
            java.util.List<int[]> cuts = new java.util.ArrayList<int[]>();
            if (group == GRP_ROCK) {
                if (span < 25) continue;
                for (int at = (horizontal ? minX : minY) + 11; at <= (horizontal ? maxX : maxY) - 6; at += 22) {
                    cuts.add(new int[]{horizontal ? 1 : 0, at});
                }
            } else {
                if (crossed && cells.length <= 400) continue;
                cuts.add(new int[]{horizontal ? 0 : 1, -1});
                if (cells.length > 400) cuts.add(new int[]{horizontal ? 1 : 0, -1});
            }
            for (int[] cut : cuts) {
                int[] ends = crossingEnds(grp, w, h, cut[0] == 0, cut[1], minX, minY, maxX, maxY);
                if (ends == null) continue;
                int[] path = cheapestPath(grp, w, h, new int[]{ends[0]}, null, ends[1], mode);
                if (path != null) carvePath(grp, w, h, path, 1, fill);
            }
        }
    }

    /**
     * Picks open cells on opposite sides of a block. alongX: cross from west to east (at row {@code at}, or the middle
     * row when at < 0); otherwise from north to south.
     */
    private int[] crossingEnds(int[][] grp, int w, int h, boolean alongX, int at, int minX, int minY, int maxX, int maxY) {
        if (alongX) {
            int y = at >= 0 ? at : (minY + maxY) / 2;
            int a = findOpen(grp, w, h, minX - 1, y, -1, 0, 8);
            int b = findOpen(grp, w, h, maxX + 1, y, 1, 0, 8);
            return (a < 0 || b < 0) ? null : new int[]{a, b};
        }
        int x = at >= 0 ? at : (minX + maxX) / 2;
        int a = findOpen(grp, w, h, x, minY - 1, 0, -1, 8);
        int b = findOpen(grp, w, h, x, maxY + 1, 0, 1, 8);
        return (a < 0 || b < 0) ? null : new int[]{a, b};
    }

    private static int findOpen(int[][] grp, int w, int h, int x, int y, int dx, int dy, int maxSteps) {
        for (int s = 0; s < maxSteps; s++, x += dx, y += dy) {
            if (x < 2 || x > w - 3 || y < 2 || y > h - 3) return -1;
            if (groupWalk(grp, w, h, x, y)) return y * w + x;
        }
        return -1;
    }

    /**
     * Connects every open area that the player's area cannot reach. Areas cut off only by water are islands and stay
     * as they are (nothing is placed on them later). Returns true when something changed.
     */
    private boolean linkOrFillPockets(GenParams p, GeneratedMap map, int[][] grp, int w, int h, int fill, boolean dry) {
        boolean[][] walk = new boolean[h][w];
        for (int y = 1; y < h - 1; y++) for (int x = 1; x < w - 1; x++) walk[y][x] = groupWalk(grp, w, h, x, y);
        int[][] compId = new int[h][w];
        java.util.List<int[]> comps = components(walk, w, h, compId);
        int main = compId[map.baseY[0]][map.baseX[0]];
        if (main == 0) return false;
        boolean[][] mainMask = new boolean[h][w];
        for (int c : comps.get(main - 1)) mainMask[c / w][c % w] = true;
        boolean changed = false;
        for (int i = 0; i < comps.size(); i++) {
            if (i + 1 == main) continue;
            int[] cells = comps.get(i);
            int[] path = cheapestPath(grp, w, h, cells, mainMask, -1, ROUTE_NO_WATER);
            if (path == null) continue; // island: separated by water only
            if (cells.length >= 30 || (cells.length >= 9 && path.length <= 10)) {
                carvePath(grp, w, h, path, 1, fill, dry);
            } else {
                int forest = 0, rock = 0;
                for (int c : cells) {
                    if (hasNeighborGrp(grp, w, h, c % w, c / w, GRP_FOREST, 1)) forest++;
                    if (hasNeighborGrp(grp, w, h, c % w, c / w, GRP_ROCK, 1)) rock++;
                }
                int g = rock > forest ? GRP_ROCK : GRP_FOREST;
                for (int c : cells) {
                    if (trail != null && trail[c / w][c % w]) continue;
                    if (dry && hasNeighborGrp(grp, w, h, c % w, c / w, GRP_WATER, 2)) continue;
                    grp[c / w][c % w] = g;
                }
            }
            changed = true;
        }
        return changed;
    }

    /** Records the player's walkable area on the final tiles so deposits are only placed where they can be reached. */
    private void markReachable(GeneratedMap map, int w, int h) {
        boolean[][] walk = new boolean[h][w];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) walk[y][x] = map.overlay[y][x] == 0;
        reachComp = new int[h][w];
        components(walk, w, h, reachComp);
        reachMain = reachComp[map.baseY[0]][map.baseX[0]];
    }

    private static boolean isWaterTile(int t) {
        return (t >= 6 && t <= 8) || (t >= 25 && t <= 40) || (t >= 156 && t <= 172) || t >= 247;
    }

    /**
     * After the last tile repairs: open cells that the player cannot reach and that are not on an island (small gaps
     * left between trees, bushes or rocks) are filled with a TileRules-compatible bush, tree or boulder.
     */
    private void fillDeadPockets(GeneratedMap map, int w, int h) {
        for (int pass = 0; pass < 2; pass++) {
            markReachable(map, w, h);
            boolean[][] walk = new boolean[h][w];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) walk[y][x] = map.overlay[y][x] == 0;
            java.util.List<int[]> comps = components(walk, w, h, new int[h][w]);
            boolean changed = false;
            for (int[] cells : comps) {
                int cx0 = cells[0] % w, cy0 = cells[0] / w;
                if (reachComp[cy0][cx0] == reachMain || cells.length >= 30) continue;
                boolean island = false;
                for (int c : cells) {
                    int x = c % w, y = c / w;
                    for (int dy = -1; dy <= 1 && !island; dy++) for (int dx = -1; dx <= 1; dx++) {
                        int nx = x + dx, ny = y + dy;
                        if (nx >= 0 && nx < w && ny >= 0 && ny < h && isWaterTile(map.terrain[ny][nx] & 0xFF)) { island = true; break; }
                    }
                    if (island) break;
                }
                if (island) continue;
                for (int c : cells) {
                    int x = c % w, y = c / w;
                    if (trail != null && trail[y][x]) continue;
                    if (placeObstacle(map, w, h, x, y)) changed = true;
                }
            }
            if (!changed) break;
        }
        markReachable(map, w, h);
    }

    private boolean placeObstacle(GeneratedMap map, int w, int h, int x, int y) {
        int[][] pools = {BUSH_TILES, TREE_TILES, ROCK_GRASS};
        byte[] marks = {-126, -124, -125};
        for (int k = 0; k < pools.length; k++) {
            for (int t : pools[k]) {
                if ((t >= 63 && t <= 75) || (t >= 135 && t <= 155) || (t >= 180 && t <= 231)) {
                    if (allNeighborsValid(map.terrain, w, h, x, y, t)) {
                        map.terrain[y][x] = (byte) t;
                        map.overlay[y][x] = marks[k];
                        return true;
                    }
                }
            }
        }
        return false;
    }

    private static void carveDisk(int[][] grp, int w, int h, int cx, int cy, int r, int val) {
        int r2 = r * r;
        for (int y = Math.max(1, cy - r); y <= Math.min(h - 2, cy + r); y++) {
            for (int x = Math.max(1, cx - r); x <= Math.min(w - 2, cx + r); x++) {
                int dx = x - cx, dy = y - cy;
                if (dx * dx + dy * dy <= r2) grp[y][x] = val;
            }
        }
    }

    private static boolean hasNeighborGrp(int[][] grp, int w, int h, int x, int y, int target, int r) {
        for (int dy = -r; dy <= r; dy++) {
            for (int dx = -r; dx <= r; dx++) {
                int nx = x + dx, ny = y + dy;
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && grp[ny][nx] == target) return true;
            }
        }
        return false;
    }

    private static boolean isGrp(int[][] grp, int w, int h, int x, int y, int target) {
        if (x < 0 || x >= w || y < 0 || y >= h) return false;
        return grp[y][x] == target;
    }

    private static int clamp(int v, int lo, int hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }
}
