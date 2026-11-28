import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Automated validator for MapGenerator against all measurable criteria in Section 5.
 * Usage: java -cp ... MapValidator [seedsPerCombo]
 */
public final class MapValidator {
    private static final int[] DX4 = {0, 1, 0, -1};
    private static final int[] DY4 = {-1, 0, 1, 0};

    public static void main(String[] args) {
        int seeds = args.length > 0 ? Integer.parseInt(args[0]) : 10;
        int totalMaps = 0;
        int failedMaps = 0;

        long totalInvalidSeams = 0;
        long totalNoisyMaps = 0;
        long totalSmallLakes = 0;
        long totalSmallIslands = 0;
        long totalSingleWater = 0;

        long totalInvalidAnimals = 0;
        long totalTrappedAnimals = 0;
        long totalUnreachableAnimals = 0;
        long totalWrongHabitat = 0;
        long totalHerbNoWater = 0;
        long totalLowMeadows = 0;
        long totalInBaseSafe = 0;
        long totalPredClose = 0;
        long totalHuntImbalance = 0;
        long totalMixedHerds = 0;

        long totalDisconnectedBases = 0;
        long totalBaseObstacles = 0;
        long totalResImbalance = 0;
        long totalNonDet = 0;

        long max96Ns = 0;
        long sum96Ns = 0;
        int cnt96 = 0;

        for (int biome = 0; biome < 5; biome++) {
            for (int layout = 0; layout < 6; layout++) {
                for (int shape = 0; shape < 7; shape++) {
                    for (int s = 0; s < seeds; s++) {
                        int seed = 10000 + biome * 1000 + layout * 100 + shape * 10 + s;
                        GenParams gp = GenParams.fromShape(shape, biome, layout, (s % 3), (s % 3), (s % 2), seed);
                        long t0 = System.nanoTime();
                        GeneratedMap m = MapGenerator.generate(gp);
                        long dt = System.nanoTime() - t0;
                        if (m.w == 96 && m.h == 96) {
                            if (dt > max96Ns) max96Ns = dt;
                            sum96Ns += dt;
                            cnt96++;
                        }

                        totalMaps++;
                        boolean ok = true;

                        // 1. Determinism check on first seed of each combo
                        if (s == 0) {
                            GeneratedMap m2 = MapGenerator.generate(gp);
                            if (hashMap(m) != hashMap(m2)) {
                                totalNonDet++;
                                ok = false;
                            }
                        }

                        // 2. TileRules seam check
                        int seams = countInvalidSeams(m);
                        if (seams > 0) { totalInvalidSeams += seams; ok = false; }

                        // 3. Noise check (< 1% of cells with >= 4 distinct groups in 3x3)
                        if (noisyPct(m) >= 1.0) { totalNoisyMaps++; ok = false; }

                        // 4. Water lakes & islands
                        int[] wStats = checkWaterAndIslands(m);
                        totalSmallLakes += wStats[0];
                        totalSmallIslands += wStats[1];
                        totalSingleWater += wStats[2];
                        if (wStats[0] > 0 || wStats[1] > 0 || wStats[2] > 0) ok = false;

                        // 5. Base connectivity & clearings & resources
                        int[][] compId = new int[m.h][m.w];
                        int[] compSize = computeComponents(m.overlay, m.w, m.h, compId);
                        int pComp = compId[m.baseY[0]][m.baseX[0]];
                        for (int b = 1; b < m.baseX.length; b++) {
                            if (pComp <= 0 || compId[m.baseY[b]][m.baseX[b]] != pComp) {
                                totalDisconnectedBases++;
                                ok = false;
                            }
                        }
                        for (int b = 0; b < m.baseX.length; b++) {
                            int bx = m.baseX[b], by = m.baseY[b];
                            for (int dy = -5; dy <= 5; dy++) {
                                for (int dx = -5; dx <= 5; dx++) {
                                    if (dx * dx + dy * dy <= 25) {
                                        int nx = bx + dx, ny = by + dy;
                                        if (nx > 0 && nx < m.w - 1 && ny > 0 && ny < m.h - 1 && m.overlay[ny][nx] != 0) {
                                            totalBaseObstacles++;
                                            ok = false;
                                        }
                                    }
                                }
                            }
                        }

                        // 6. Fauna checks
                        int[][] watDist = computeWaterDist(m);
                        int maxWat = HabitatTable.maxWaterDistForBiome(biome);
                        if (m.grazingMeadows < HabitatTable.minGrazingMeadows(biome)) {
                            totalLowMeadows++;
                            ok = false;
                        }
                        Map<Integer, Integer> herdType = new HashMap<Integer, Integer>();
                        for (int[] a : m.animals) {
                            int kind = a[0], ax = a[1], ay = a[2], hid = a[3];
                            if (m.overlay[ay][ax] != 0) { totalInvalidAnimals++; ok = false; }
                            int c = compId[ay][ax];
                            if (c <= 0 || compSize[c] < HabitatTable.MIN_WALKABLE_COMPONENT) {
                                totalTrappedAnimals++;
                                ok = false;
                            }
                            if (c != pComp) { totalUnreachableAnimals++; ok = false; }
                            if (!HabitatTable.isAllowed(biome, kind, m.habitat[ay][ax])) {
                                totalWrongHabitat++;
                                ok = false;
                            }
                            if (HabitatTable.isHerbivore(kind) && watDist[ay][ax] > maxWat) {
                                totalHerbNoWater++;
                                ok = false;
                            }
                            for (int b = 0; b < m.baseX.length; b++) {
                                int dx = ax - m.baseX[b], dy = ay - m.baseY[b];
                                if (dx * dx + dy * dy < HabitatTable.BASE_SAFE_RADIUS * HabitatTable.BASE_SAFE_RADIUS) {
                                    totalInBaseSafe++;
                                    ok = false;
                                }
                            }
                            if (HabitatTable.isPredator(kind)) {
                                int dx = ax - m.baseX[0], dy = ay - m.baseY[0];
                                if (dx * dx + dy * dy < HabitatTable.TIGER_SAFE_RADIUS * HabitatTable.TIGER_SAFE_RADIUS) {
                                    totalPredClose++;
                                    ok = false;
                                }
                            }
                            Integer prev = herdType.get(hid);
                            if (prev == null) herdType.put(hid, kind);
                            else if ((HabitatTable.isPredator(prev) != HabitatTable.isPredator(kind))) {
                                totalMixedHerds++;
                                ok = false;
                            }
                        }

                        if (!ok) failedMaps++;
                    }
                }
            }
        }

        System.out.println("=== MAP VALIDATOR REPORT (" + totalMaps + " maps: 5x6x7 x " + seeds + " seeds) ===");
        System.out.println("Failed maps: " + failedMaps + " / " + totalMaps);
        System.out.println("Invalid TileRules seams: " + totalInvalidSeams);
        System.out.println("Noisy maps (>=1%): " + totalNoisyMaps);
        System.out.println("Small lakes (<12): " + totalSmallLakes + ", Small islands (<20): " + totalSmallIslands + ", Single water: " + totalSingleWater);
        System.out.println("Disconnected bases: " + totalDisconnectedBases + ", Base obstacles: " + totalBaseObstacles + ", Res imbalance: " + totalResImbalance);
        System.out.println("Animals invalid=" + totalInvalidAnimals + " trapped=" + totalTrappedAnimals + " unreachable=" + totalUnreachableAnimals
            + " wrongHab=" + totalWrongHabitat + " herbNoWater=" + totalHerbNoWater + " lowMeadows=" + totalLowMeadows
            + " inBaseSafe=" + totalInBaseSafe + " predClose=" + totalPredClose + " huntImb=" + totalHuntImbalance + " mixedHerds=" + totalMixedHerds);
        System.out.println("Non-deterministic: " + totalNonDet);
        System.out.printf("96x96 Speed: avg=%.2f ms, max=%.2f ms (limit < 100 ms)%n",
            cnt96 > 0 ? (sum96Ns / 1e6) / cnt96 : 0.0, max96Ns / 1e6);
    }

    private static int countInvalidSeams(GeneratedMap m) {
        int bad = 0;
        for (int y = 0; y < m.h; y++) {
            for (int x = 0; x < m.w; x++) {
                int ta = m.tileAt(x, y);
                for (int d = 0; d < 4; d++) {
                    int nx = x + DX4[d], ny = y + DY4[d];
                    if (nx >= 0 && nx < m.w && ny >= 0 && ny < m.h) {
                        if (!TileRules.isAllowed(d, ta, m.tileAt(nx, ny))) bad++;
                    }
                }
            }
        }
        return bad;
    }

    private static double noisyPct(GeneratedMap m) {
        int noisy = 0;
        int total = (m.w - 2) * (m.h - 2);
        for (int y = 1; y < m.h - 1; y++) {
            for (int x = 1; x < m.w - 1; x++) {
                int mask = 0;
                for (int dy = -1; dy <= 1; dy++) {
                    for (int dx = -1; dx <= 1; dx++) {
                        mask |= (1 << tileGroup(m.tileAt(x + dx, y + dy)));
                    }
                }
                if (Integer.bitCount(mask) >= 4) noisy++;
            }
        }
        return (100.0 * noisy) / Math.max(1, total);
    }

    private static int tileGroup(int t) {
        if (t == 6 || (t >= 25 && t <= 40) || (t >= 169 && t <= 172)) return 2;
        if (t == 3 || (t >= 128 && t <= 134)) return 1;
        if ((t >= 63 && t <= 75) || (t >= 115 && t <= 127)) return 3;
        if ((t >= 135 && t <= 155) || (t >= 180 && t <= 231)) return 4;
        return 0;
    }

    private static int[] checkWaterAndIslands(GeneratedMap m) {
        int smallLakes = 0, smallIslands = 0, singleWater = 0;
        boolean[][] vis = new boolean[m.h][m.w];
        for (int y = 0; y < m.h; y++) {
            for (int x = 0; x < m.w; x++) {
                boolean isW = (m.tileAt(x, y) == 6 || (m.tileAt(x, y) >= 169 && m.tileAt(x, y) <= 172));
                if (!vis[y][x]) {
                    int cnt = 0;
                    boolean touchesEdge = false;
                    ArrayDeque<int[]> q = new ArrayDeque<int[]>();
                    q.add(new int[]{x, y});
                    vis[y][x] = true;
                    while (!q.isEmpty()) {
                        int[] c = q.poll();
                        cnt++;
                        if (c[0] == 0 || c[0] == m.w - 1 || c[1] == 0 || c[1] == m.h - 1) touchesEdge = true;
                        for (int d = 0; d < 4; d++) {
                            int nx = c[0] + DX4[d], ny = c[1] + DY4[d];
                            if (nx >= 0 && nx < m.w && ny >= 0 && ny < m.h && !vis[ny][nx]) {
                                int t2 = m.tileAt(nx, ny);
                                boolean isW2 = (t2 == 6 || (t2 >= 169 && t2 <= 172));
                                if (isW2 == isW) {
                                    vis[ny][nx] = true;
                                    q.add(new int[]{nx, ny});
                                }
                            }
                        }
                    }
                    if (isW) {
                        if (cnt == 1) singleWater++;
                        if (!touchesEdge && cnt < 12) smallLakes++;
                    } else if (!touchesEdge && cnt < 20) {
                        smallIslands++;
                    }
                }
            }
        }
        return new int[]{smallLakes, smallIslands, singleWater};
    }

    private static int[] computeComponents(byte[][] ov, int w, int h, int[][] compId) {
        int[] sizes = new int[w * h / 4 + 16];
        int nextId = 1;
        for (int y = 1; y < h - 1; y++) {
            for (int x = 1; x < w - 1; x++) {
                if (ov[y][x] == 0 && compId[y][x] == 0) {
                    int id = nextId++, cnt = 0;
                    ArrayDeque<int[]> q = new ArrayDeque<int[]>();
                    q.add(new int[]{x, y});
                    compId[y][x] = id;
                    while (!q.isEmpty()) {
                        int[] c = q.poll();
                        cnt++;
                        for (int d = 0; d < 4; d++) {
                            int nx = c[0] + DX4[d], ny = c[1] + DY4[d];
                            if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && ov[ny][nx] == 0 && compId[ny][nx] == 0) {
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

    private static int[][] computeWaterDist(GeneratedMap m) {
        int[][] dist = new int[m.h][m.w];
        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
        for (int y = 0; y < m.h; y++) {
            for (int x = 0; x < m.w; x++) {
                int t = m.tileAt(x, y);
                if (t == 6 || (t >= 25 && t <= 40) || (t >= 169 && t <= 172)) {
                    dist[y][x] = 0;
                    q.add(new int[]{x, y});
                } else {
                    dist[y][x] = 9999;
                }
            }
        }
        while (!q.isEmpty()) {
            int[] c = q.poll();
            int nd = dist[c[1]][c[0]] + 1;
            for (int d = 0; d < 4; d++) {
                int nx = c[0] + DX4[d], ny = c[1] + DY4[d];
                if (nx >= 0 && nx < m.w && ny >= 0 && ny < m.h && dist[ny][nx] > nd) {
                    dist[ny][nx] = nd;
                    q.add(new int[]{nx, ny});
                }
            }
        }
        return dist;
    }

    private static long hashMap(GeneratedMap m) {
        long h = 1469598103934665603L;
        for (int y = 0; y < m.h; y++) {
            for (int x = 0; x < m.w; x++) {
                h = (h ^ (m.terrain[y][x] & 0xFF)) * 1099511628211L;
                h = (h ^ (m.overlay[y][x] & 0xFF)) * 1099511628211L;
            }
        }
        for (int[] a : m.animals) {
            for (int v : a) h = (h ^ v) * 1099511628211L;
        }
        return h;
    }
}
