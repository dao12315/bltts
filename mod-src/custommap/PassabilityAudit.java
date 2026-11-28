import java.util.ArrayDeque;
import java.util.Locale;

/**
 * Measures how navigable maps from MapGenerator are on the final overlay (0 = walkable, 4-neighbour moves).
 * Usage: java -cp <classes> PassabilityAudit [seedsPerCombo]
 */
public class PassabilityAudit {
    static final int[] DX4 = {1, -1, 0, 0}, DY4 = {0, 0, 1, -1};
    static final String[] BIOMES = {"dong bang", "sa mac", "ho lon", "rung ram", "dao da"};
    static final String[] LAYOUTS = {"luc dia", "quan dao", "ho giua", "song chia", "thung lung", "ban dao"};
    static final int[] SHAPES = {GenParams.SHAPE_64X64, GenParams.SHAPE_96X96, GenParams.SHAPE_96X48};

    static boolean isWaterTile(int t) {
        return (t >= 6 && t <= 8) || (t >= 25 && t <= 40) || (t >= 156 && t <= 172) || t >= 247;
    }

    public static void main(String[] args) {
        int seeds = args.length > 0 ? Integer.parseInt(args[0]) : 5;
        double[][] acc = new double[5][9]; // per biome
        int[] n = new int[5];
        double[][] accL = new double[6][9]; // per layout
        int[] nL = new int[6];
        String worst = "";
        double worstReach = 101;
        for (int b = 0; b < 5; b++) for (int l = 0; l < 6; l++) for (int sh : SHAPES) for (int s = 0; s < seeds; s++) {
            int seed = 50000 + b * 1000 + l * 100 + sh * 10 + s;
            GeneratedMap m = MapGenerator.generate(GenParams.fromShape(sh, b, l, s % 3, 1, 0, seed));
            double[] r = audit(m);
            for (int i = 0; i < r.length; i++) { acc[b][i] += r[i]; accL[l][i] += r[i]; }
            n[b]++; nL[l]++;
            if (r[0] < worstReach) { worstReach = r[0]; worst = String.format(Locale.ROOT, "%s/%s %dx%d seed=%d reach=%.1f%%", BIOMES[b], LAYOUTS[l], m.w, m.h, seed, r[0]); }
        }
        String head = String.format("%-12s %7s %9s %9s %9s %9s %9s %9s %8s %7s",
            "", "reach%", "pocket%", "mapsPckt", "narrow%", "wide3%", "avgWidth", "depUnrch", "walls", "detour");
        System.out.println("== Theo loai dia hinh (" + n[0] + " map/loai)");
        System.out.println(head);
        for (int b = 0; b < 5; b++) print(BIOMES[b], acc[b], n[b]);
        System.out.println("== Theo bo cuc (" + nL[0] + " map/bo cuc)");
        System.out.println(head);
        for (int l = 0; l < 6; l++) print(LAYOUTS[l], accL[l], nL[l]);
        System.out.println("Map te nhat: " + worst);
    }

    static void print(String name, double[] a, int n) {
        System.out.println(String.format(Locale.ROOT, "%-12s %7.1f %9.2f %9.0f%% %8.0f%% %8.0f%% %9.2f %9.2f %8.2f %7.2f",
            name, a[0] / n, a[1] / n, 100 * a[2] / n, 100 * a[3] / n, 100 * a[4] / n, a[5] / n, a[6] / n, a[7] / n, a[8] / n));
    }

    /**
     * [0] % walkable land reachable from player base, [1] % walkable land in cut-off pockets (>= 9 tiles),
     * [2] 1 if any such pocket, [3] 1 if best route to some enemy is only 1-2 tiles wide somewhere,
     * [4] 1 if every enemy is reachable through a corridor >= 3 tiles wide, [5] avg best-route clearance level,
     * [6] unreachable deposits, [7] land-obstacle "walls" spanning >= 60% of width or height, [8] avg detour ratio.
     */
    static double[] audit(GeneratedMap m) {
        int w = m.w, h = m.h;
        boolean[][] walk = new boolean[h][w];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) walk[y][x] = m.overlay[y][x] == 0;

        int[][] comp = new int[h][w];
        int[] sizes = new int[w * h + 2];
        int ids = 0;
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if (walk[y][x] && comp[y][x] == 0) {
            ids++;
            sizes[ids] = flood(walk, comp, w, h, x, y, ids);
        }
        int pc = comp[m.baseY[0]][m.baseX[0]];
        int totalWalk = 0, pocket = 0;
        boolean anyPocket = false;
        for (int c = 1; c <= ids; c++) {
            totalWalk += sizes[c];
            if (c != pc && sizes[c] >= 9) { pocket += sizes[c]; anyPocket = true; }
        }
        double reach = pc > 0 ? 100.0 * sizes[pc] / totalWalk : 0;

        // clearance: Chebyshev distance to nearest non-walkable tile
        int[][] clr = new int[h][w];
        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            if (!walk[y][x]) { clr[y][x] = 0; q.add(new int[]{x, y}); } else clr[y][x] = Integer.MAX_VALUE;
        }
        while (!q.isEmpty()) {
            int[] c = q.poll();
            for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
                int nx = c[0] + dx, ny = c[1] + dy;
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && clr[ny][nx] > clr[c[1]][c[0]] + 1) {
                    clr[ny][nx] = clr[c[1]][c[0]] + 1;
                    q.add(new int[]{nx, ny});
                }
            }
        }
        int minBest = Integer.MAX_VALUE;
        double detourSum = 0;
        int enemies = m.baseX.length - 1;
        for (int e = 1; e <= enemies; e++) {
            int best = 0;
            for (int k = 1; k <= 6; k++) {
                if (routeWithClearance(walk, clr, w, h, m.baseX[0], m.baseY[0], m.baseX[e], m.baseY[e], k) > 0) best = k; else break;
            }
            minBest = Math.min(minBest, best);
            int d = routeWithClearance(walk, clr, w, h, m.baseX[0], m.baseY[0], m.baseX[e], m.baseY[e], 1);
            int manhattan = Math.abs(m.baseX[e] - m.baseX[0]) + Math.abs(m.baseY[e] - m.baseY[0]);
            detourSum += d > 0 ? (double) d / Math.max(1, manhattan) : 3.0;
        }

        int depUnreach = 0;
        for (int[] dep : m.deposits) {
            boolean ok = false;
            for (int d = 0; d < 4; d++) {
                int nx = dep[1] + DX4[d], ny = dep[2] + DY4[d];
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && walk[ny][nx] && comp[ny][nx] == pc) ok = true;
            }
            if (!ok) depUnreach++;
        }

        // land obstacle components (trees/bushes/rocks/cliffs, not water, not the 1-tile border)
        boolean[][] land = new boolean[h][w];
        for (int y = 1; y < h - 1; y++) for (int x = 1; x < w - 1; x++)
            land[y][x] = !walk[y][x] && !isWaterTile(m.terrain[y][x] & 0xFF);
        int[][] oc = new int[h][w];
        int walls = 0, oid = 0;
        for (int y = 1; y < h - 1; y++) for (int x = 1; x < w - 1; x++) if (land[y][x] && oc[y][x] == 0) {
            oid++;
            int[] bb = floodBox(land, oc, w, h, x, y, oid);
            if (bb[2] - bb[0] + 1 >= 0.6 * w || bb[3] - bb[1] + 1 >= 0.6 * h) walls++;
        }
        return new double[]{reach, totalWalk > 0 ? 100.0 * pocket / totalWalk : 0, anyPocket ? 1 : 0,
            minBest <= 1 ? 1 : 0, minBest >= 2 ? 1 : 0, minBest, depUnreach, walls, detourSum / Math.max(1, enemies)};
    }

    /** BFS length from (sx,sy) to (tx,ty) using walkable tiles with clearance >= k (endpoints exempt), or -1. */
    static int routeWithClearance(boolean[][] walk, int[][] clr, int w, int h, int sx, int sy, int tx, int ty, int k) {
        int[][] dist = new int[h][w];
        for (int[] row : dist) java.util.Arrays.fill(row, -1);
        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
        dist[sy][sx] = 0;
        q.add(new int[]{sx, sy});
        while (!q.isEmpty()) {
            int[] c = q.poll();
            if (c[0] == tx && c[1] == ty) return dist[ty][tx];
            for (int d = 0; d < 4; d++) {
                int nx = c[0] + DX4[d], ny = c[1] + DY4[d];
                if (nx < 0 || nx >= w || ny < 0 || ny >= h || dist[ny][nx] >= 0 || !walk[ny][nx]) continue;
                boolean endpointArea = Math.abs(nx - tx) + Math.abs(ny - ty) <= 3 || Math.abs(nx - sx) + Math.abs(ny - sy) <= 3;
                if (clr[ny][nx] < k && !endpointArea) continue;
                dist[ny][nx] = dist[c[1]][c[0]] + 1;
                q.add(new int[]{nx, ny});
            }
        }
        return -1;
    }

    static int flood(boolean[][] walk, int[][] comp, int w, int h, int sx, int sy, int id) {
        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
        q.add(new int[]{sx, sy});
        comp[sy][sx] = id;
        int cnt = 0;
        while (!q.isEmpty()) {
            int[] c = q.poll();
            cnt++;
            for (int d = 0; d < 4; d++) {
                int nx = c[0] + DX4[d], ny = c[1] + DY4[d];
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && walk[ny][nx] && comp[ny][nx] == 0) {
                    comp[ny][nx] = id;
                    q.add(new int[]{nx, ny});
                }
            }
        }
        return cnt;
    }

    static int[] floodBox(boolean[][] cell, int[][] comp, int w, int h, int sx, int sy, int id) {
        int[] bb = {sx, sy, sx, sy};
        ArrayDeque<int[]> q = new ArrayDeque<int[]>();
        q.add(new int[]{sx, sy});
        comp[sy][sx] = id;
        while (!q.isEmpty()) {
            int[] c = q.poll();
            bb[0] = Math.min(bb[0], c[0]); bb[1] = Math.min(bb[1], c[1]);
            bb[2] = Math.max(bb[2], c[0]); bb[3] = Math.max(bb[3], c[1]);
            for (int d = 0; d < 4; d++) {
                int nx = c[0] + DX4[d], ny = c[1] + DY4[d];
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && cell[ny][nx] && comp[ny][nx] == 0) {
                    comp[ny][nx] = id;
                    q.add(new int[]{nx, ny});
                }
            }
        }
        return bb;
    }
}
