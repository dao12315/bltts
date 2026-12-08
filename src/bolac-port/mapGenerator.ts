import * as GenParams from './genParams.ts';
import type { GenParams as Parameters } from './genParams.ts';
import { GeneratedMap } from './generatedMap.ts';
import * as HabitatTable from './habitatTable.ts';
import * as WangTiles from './wangTiles.ts';
import { CellQueue, MinHeap } from './pathQueues.ts';

const CELL_KEY_BASE = 0x1000000;
// Unlike Java integer division, JavaScript division retains a fractional part.
const div = (n: number, d: number) => Math.trunc(n / d);

/** Deterministic port of the procedural map mod in mod-src/custommap/MapGenerator.java. */
class MapGenerator {
    static readonly GRP_GRASS = 0;
    static readonly GRP_SAND = 1;
    static readonly GRP_WATER = 2;
    static readonly GRP_ROCK = 3;
    static readonly GRP_FOREST = 4;

    private static readonly GRASS_PEBBLES = [76, 77, 78, 79, 80, 81];
    private static readonly GRASS_TUFTS = [83, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94];
    private static readonly GRASS_FLOWERS = [95, 96, 97, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114];
    private static readonly SAND_VARIANTS = [128, 129, 130, 131, 132, 133];
    private static readonly ROCK_GRASS = [63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75];
    private static readonly ROCK_SAND = [115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127];
    private static readonly BUSH_TILES = [135, 136, 137, 138, 139, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155];
    private static readonly TREE_TILES = [184, 185, 186, 187, 192, 193, 194, 195, 200, 201, 202, 203, 205, 206, 207, 208, 209, 210, 218, 219, 220, 221, 222, 223, 224, 230, 231];
    /** Palms drawn with their own patch of sand: only for full sand tiles. */
    private static readonly TREE_SAND = [225, 226, 227, 228, 229];
    private static readonly LILYPAD_TILES = [169, 170, 171, 172];

    private static readonly DX4 = [0, 1, 0, -1];
    private static readonly DY4 = [-1, 0, 1, 0];

    private rng = 0;

    private nextInt(bound: number): number {
        let x = this.rng;
        x ^= (x << 13);
        x ^= (x >>> 17);
        x ^= (x << 5);
        this.rng = x;
        if (bound <= 1) return 0;
        return (x & 0x7FFFFFFF) % bound;
    }

    private static hash2D(x: number, y: number, seed: number): number {
        let h = seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return (h ^ (h >>> 16)) & 0x7FFFFFFF;
    }

    /** Integer value noise in [0..1024] with period/cell size `cell`. */
    private static valueNoise(x: number, y: number, cell: number, seed: number): number {
        let gx = div(x, cell);
        let gy = div(y, cell);
        let fx = div((x % cell) * 1024, cell);
        let fy = div((y % cell) * 1024, cell);
        // Smoothstep: t*t*(3 - 2*t) in 1024 scale
        let ux = (fx * fx * (3072 - 2 * fx)) >>> 20;
        let uy = (fy * fy * (3072 - 2 * fy)) >>> 20;
        let v00 = MapGenerator.hash2D(gx, gy, seed) & 1023;
        let v10 = MapGenerator.hash2D(gx + 1, gy, seed) & 1023;
        let v01 = MapGenerator.hash2D(gx, gy + 1, seed) & 1023;
        let v11 = MapGenerator.hash2D(gx + 1, gy + 1, seed) & 1023;
        let a = v00 + (((v10 - v00) * ux) >> 10);
        let b = v01 + (((v11 - v01) * ux) >> 10);
        return a + (((b - a) * uy) >> 10);
    }

    /** Multi-octave FBM noise in [0..1024]. */
    private static fbm(x: number, y: number, seed: number): number {
        let n1 = MapGenerator.valueNoise(x, y, 16, seed);
        let n2 = MapGenerator.valueNoise(x, y, 8, seed + 1013);
        let n3 = MapGenerator.valueNoise(x, y, 4, seed + 2027);
        return div(n1 * 55 + n2 * 30 + n3 * 15, 100);
    }

    static generate(p: Parameters): GeneratedMap {
        return new MapGenerator().build(p);
    }

    private build(p: Parameters): GeneratedMap {
        this.rng = (p.seed === 0) ? 918273 : p.seed;
        this.seedForTrails = p.seed + 9091;
        let w = p.width;
        let h = p.height;
        let numEnemies = p.factions + 1;
        let numFactions = numEnemies + 1;
        let map = new GeneratedMap(p, numFactions);

        // 1. Compute base coordinates
        this.computeBases(p, map, w, h, numEnemies);

        // 2. Build heightmap & moisture with domain warping + layout mask
        let height = Array.from({ length: h }, () => Array<number>(w).fill(0));
        let moist = Array.from({ length: h }, () => Array<number>(w).fill(0));
        let grp = Array.from({ length: h }, () => Array<number>(w).fill(0));

        this.buildFields(p, map, height, moist, w, h);

        // 3. Classify biome & layout into grp[][]
        this.classifyGroups(p, height, moist, grp, w, h);

        // 4. Carve base clearings & guaranteed land connectivity
        this.ensureBasesAndPaths(p, map, grp, w, h);

        // 5. Morphological cleanup on water, sand, rock, forest
        this.cleanupGroups(grp, w, h);

        // 6. Final base clearings, connectivity & water/island cleanup
        for (let iter = 0; iter < 2; iter++) {
            this.ensureBasesAndPaths(p, map, grp, w, h);
            this.cleanupSmallWaterAndCheckerboards(grp, w, h);
        }

        // 7. Ensure grazing meadows with nearby water AFTER base/path cleanup
        this.ensureGrazingMeadows(p, map, grp, w, h);
        this.cleanupSmallWaterAndCheckerboards(grp, w, h);

        // 7b. Trails, forest passages, rock passes, linked clearings (obstacles are permanent in-game).
        // Runs before the water cleanups below so they also tidy the shores the trails create.
        this.buildPathNetwork(p, map, grp, w, h);
        for (let pass = 0; pass < 2; pass++) {
            this.closeTwoTileWaterGaps(grp, map, w, h);
            this.cleanupWaterPinchesOnly(grp, w, h);
            MapGenerator.removeSmallComponents(grp, w, h, MapGenerator.GRP_WATER, 12, MapGenerator.GRP_GRASS);
            this.cleanupWaterPinchesOnly(grp, w, h);
        }

        // Guarantee all bases remain connected by walkable (non-shoreline) land
        for (let cpass = 0; cpass < 4; cpass++) {
            let allConn = true;
            for (let i = 1; i < map.baseX.length; i++) {
                if (!MapGenerator.areConnectedLand(grp, w, h, map.baseX[0], map.baseY[0], map.baseX[i], map.baseY[i])) {
                    this.carveTrail(grp, w, h, map.baseX[0], map.baseY[0], map.baseX[i], map.baseY[i], 1 + (cpass >= 2 ? 1 : 0),
                        (p.biome === GenParams.BIOME_DESERT) ? MapGenerator.GRP_SAND : MapGenerator.GRP_GRASS);
                    allConn = false;
                }
            }
            if (allConn) break;
            for (let i = 0; i < map.baseX.length; i++) {
                MapGenerator.carveDisk(grp, w, h, map.baseX[i], map.baseY[i], 7, MapGenerator.GRP_GRASS);
            }
            if (cpass < 2) this.closeTwoTileWaterGaps(grp, map, w, h);
            this.cleanupWaterPinchesOnly(grp, w, h);
        }

        // 8. Sand specks and shore buffers (the corner autotile draws any outline, so shapes stay natural)
        this.smoothSandAndGrassProtrusions(grp, w, h);
        MapGenerator.removeSmallComponents(grp, w, h, MapGenerator.GRP_WATER, 12, MapGenerator.GRP_GRASS);
        // 8b. Re-link or fill clearings the water cleanups may have cut off (never touches water)
        this.linkOrFillPockets(map, grp, w, h, MapGenerator.trailFill(p), true);
        map.grazingMeadows = MapGenerator.countGrazingMeadows(grp, w, h, HabitatTable.maxWaterDistForBiome(p.biome));

        // 9. Autotile from tile corners (dual grid): neighbouring tiles share corners, so no seam is possible
        this.autotile(p, grp, map.terrain, map.overlay, w, h);
        for (let fix = 0; fix < 3 && this.reconnectBases(p, map, grp, w, h); fix++) {
            this.autotile(p, grp, map.terrain, map.overlay, w, h);
        }
        this.featherForestEdges(p, map, grp, w, h);

        // 10. Place logical resource deposits (dist >= 7 from bases, reachable, never on a this.trail)
        this.markReachable(map, w, h);
        this.placeDeposits(p, map, grp, w, h);

        // 11. Impassable 1-tile border, then fill clearings nobody can reach
        MapGenerator.enforceBorder(map.overlay, w, h);
        this.fillDeadPockets(map, w, h);

        // 12. Compute habitat[][] and place ecologically coherent animals
        this.computeHabitats(p, map, grp, w, h);
        this.placeFauna(p, map, w, h);

        return map;
    }

    private computeBases(p: Parameters, map: GeneratedMap, w: number, h: number, numEnemies: number): void {
        if (p.baseX && p.baseY && p.baseX.length === map.baseX.length && p.baseY.length === map.baseY.length) {
            for (let i = 0; i < map.baseX.length; i++) {
                map.baseX[i] = MapGenerator.clamp(p.baseX[i], 2, w - 3);
                map.baseY[i] = MapGenerator.clamp(p.baseY[i], 2, h - 3);
            }
            return;
        }
        let mx = w <= 48 ? 8 : (w <= 64 ? 10 : 12);
        let my = h <= 48 ? 8 : (h <= 64 ? 10 : 12);
        // Player at bottom-left
        map.baseX[0] = mx;
        map.baseY[0] = h - my;
        if (numEnemies === 1) {
            map.baseX[1] = w - mx;
            map.baseY[1] = my;
        } else if (numEnemies === 2) {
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

    private buildFields(p: Parameters, map: GeneratedMap, height: number[][], moist: number[][], w: number, h: number): void {
        let seedH = p.seed ^ 0x51F3A12B;
        let seedM = p.seed ^ 0x1A2B3C4D;
        let seedW = p.seed ^ 0x7F4A7C15;

        let cx = div(w, 2);
        let cy = div(h, 2);
        let maxR2 = div(w * w + h * h, 4);
        if (maxR2 < 1) maxR2 = 1;

        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                // Domain warp
                let wx = x + ((MapGenerator.fbm(x + 17, y + 31, seedW) - 512) >> 7);
                let wy = y + ((MapGenerator.fbm(x + 59, y + 11, seedW + 77) - 512) >> 7);
                if (wx < 0) wx = 0;
                if (wy < 0) wy = 0;

                let nH = MapGenerator.fbm(wx, wy, seedH);
                let nM = MapGenerator.fbm(wx + 23, wy + 41, seedM);

                // Layout elevation shaping
                let mask = 512;
                let dx = x - cx;
                let dy = y - cy;
                let d2 = dx * dx + dy * dy;

                switch (p.layout) {
                    case GenParams.LAYOUT_ARCHIPELAGO: {
                        // High around bases & center, lower in channels
                        let minBaseD2 = 999999;
                        for (let b = 0; b < map.baseX.length; b++) {
                            let bdx = x - map.baseX[b];
                            let bdy = y - map.baseY[b];
                            let bd2 = bdx * bdx + bdy * bdy;
                            if (bd2 < minBaseD2) minBaseD2 = bd2;
                        }
                        let cd2 = dx * dx + dy * dy;
                        if (cd2 < minBaseD2) minBaseD2 = cd2;
                        let rad = div(Math.min(w, h) ** 2, 10);
                        if (rad < 64) rad = 64;
                        mask = 720 - div(minBaseD2 * 450, rad);
                        break;
                    }
                    case GenParams.LAYOUT_CENTRAL_LAKE: {
                        // Deep depression in center
                        let rad = div(Math.min(w, h) ** 2, 16);
                        if (d2 < rad) {
                            mask = 180 + div(d2 * 260, Math.max(1, rad));
                        } else {
                            mask = 620;
                        }
                        break;
                    }
                    case GenParams.LAYOUT_SPLIT_RIVER: {
                        // Diagonal winding river from top-left-ish to bottom-right-ish (or perpendicular to player-enemy)
                        let riverCoord = div(x * h - y * w, Math.max(1, Math.max(w, h)));
                        let wave = div(MapGenerator.fbm(x, y, seedW + 333) - 512, 90);
                        let distR = Math.abs(riverCoord + wave);
                        if (distR <= 1) mask = 160;
                        else if (distR <= 3) mask = 360;
                        else mask = 600;
                        break;
                    }
                    case GenParams.LAYOUT_VALLEY: {
                        // High rock ridges along two flanks, open valley in middle
                        let band = Math.abs(div(y * 100, Math.max(1, h)) - 50);
                        if (band >= 22 && band <= 34) mask = 860;
                        else mask = 520;
                        break;
                    }
                    case GenParams.LAYOUT_PENINSULA: {
                        // Main landmass on left/bottom, water bay on top/right
                        let edgeDist = Math.min(x, h - 1 - y);
                        let oppDist = Math.min(w - 1 - x, y);
                        if (oppDist < div(Math.min(w, h), 4)) mask = 220;
                        else if (edgeDist < 4) mask = 560;
                        else mask = 620;
                        break;
                    }
                    default: { // LAYOUT_CONTINENT
                        let border = Math.min(Math.min(x, w - 1 - x), Math.min(y, h - 1 - y));
                        if (border <= 2) mask = 420;
                        else mask = 560;
                        break;
                    }
                }

                // Combine noise & layout mask. A fine octave (4-tile period) roughens shores and outlines that the
                // smooth layout masks would otherwise leave as long 45-degree staircases.
                let hv = div(nH * 45 + mask * 55, 100) + div(MapGenerator.valueNoise(x, y, 4, seedH + 4049) - 512, 10);
                nM += div(MapGenerator.valueNoise(x, y, 4, seedM + 4049) - 512, 10);
                if (hv < 0) hv = 0;
                if (hv > 1024) hv = 1024;
                height[y][x] = hv;
                moist[y][x] = nM;
            }
        }
    }

    private classifyGroups(p: Parameters, height: number[][], moist: number[][], grp: number[][], w: number, h: number): void {
        let waterThresh;
        let rockThresh;
        let forestMoistThresh;
        let sandMoistThresh;

        switch (p.biome) {
            case GenParams.BIOME_DESERT:
                waterThresh = (p.layout === GenParams.LAYOUT_CENTRAL_LAKE || p.layout === GenParams.LAYOUT_ARCHIPELAGO) ? 310 : 210;
                rockThresh = 760;
                forestMoistThresh = 740;
                sandMoistThresh = 620;
                break;
            case GenParams.BIOME_LAKE:
                waterThresh = (p.layout === GenParams.LAYOUT_CENTRAL_LAKE) ? 430 : 390;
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
                waterThresh = (p.layout === GenParams.LAYOUT_CENTRAL_LAKE || p.layout === GenParams.LAYOUT_ARCHIPELAGO) ? 365 : 310;
                rockThresh = 805;
                forestMoistThresh = 595;
                sandMoistThresh = 320;
                break;
        }

        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let hv = height[y][x];
                let mv = moist[y][x];
                if (hv < waterThresh) {
                    grp[y][x] = MapGenerator.GRP_WATER;
                } else if (hv >= rockThresh) {
                    grp[y][x] = MapGenerator.GRP_ROCK;
                } else if (p.biome === GenParams.BIOME_DESERT) {
                    if (mv < sandMoistThresh && hv > waterThresh + 60) grp[y][x] = MapGenerator.GRP_SAND;
                    else if (mv >= forestMoistThresh) grp[y][x] = MapGenerator.GRP_FOREST;
                    else grp[y][x] = MapGenerator.GRP_GRASS;
                } else {
                    if (mv >= forestMoistThresh && hv < rockThresh - 40) grp[y][x] = MapGenerator.GRP_FOREST;
                    else if (mv < sandMoistThresh && hv > waterThresh + 45) grp[y][x] = MapGenerator.GRP_SAND;
                    else grp[y][x] = MapGenerator.GRP_GRASS;
                }
            }
        }

        // Desert oases: ensure 2..4 green oases around water pools
        if (p.biome === GenParams.BIOME_DESERT) {
            let oases = (w * h >= 4500) ? 3 : 2;
            for (let i = 0; i < oases; i++) {
                let ox = (div(w, oases + 1)) * (i + 1) + this.nextInt(7) - 3;
                let oy = div(h, 2) + this.nextInt(Math.max(3, div(h, 4))) - div(h, 8);
                ox = MapGenerator.clamp(ox, 10, w - 11);
                oy = MapGenerator.clamp(oy, 10, h - 11);
                MapGenerator.carveDisk(grp, w, h, ox, oy, 5, MapGenerator.GRP_GRASS);
                MapGenerator.carveDisk(grp, w, h, ox, oy, 2, MapGenerator.GRP_WATER);
                // Ring a few trees/bushes on one side of oasis
                for (let k = 0; k < 4; k++) {
                    let tx = MapGenerator.clamp(ox + 3 + (k % 2), 2, w - 3);
                    let ty = MapGenerator.clamp(oy - 2 + (div(k, 2)), 2, h - 3);
                    if (grp[ty][tx] === MapGenerator.GRP_GRASS) grp[ty][tx] = MapGenerator.GRP_FOREST;
                }
            }
        }

        // Split river layout: carve a continuous winding 2-3 tile river with 2 wide fords
        if (p.layout === GenParams.LAYOUT_SPLIT_RIVER) {
            let x0 = 2, y0 = 2, x1 = w - 3, y1 = h - 3;
            let steps = Math.max(w, h);
            for (let s = 0; s <= steps; s++) {
                let rx = x0 + div((x1 - x0) * s, steps) + ((MapGenerator.fbm(s * 3, 17, p.seed) - 512) >> 7);
                let ry = y0 + div((y1 - y0) * s, steps) + ((MapGenerator.fbm(17, s * 3, p.seed + 99) - 512) >> 7);
                rx = MapGenerator.clamp(rx, 3, w - 4);
                ry = MapGenerator.clamp(ry, 3, h - 4);
                // Leave two 5-tile land crossings at 30% and 70%
                if (Math.abs(s - div(steps * 30, 100)) <= 3 || Math.abs(s - div(steps * 70, 100)) <= 3) {
                    MapGenerator.carveDisk(grp, w, h, rx, ry, 3, MapGenerator.GRP_GRASS);
                } else {
                    MapGenerator.carveDisk(grp, w, h, rx, ry, 1, MapGenerator.GRP_WATER);
                }
            }
        }
    }

    private ensureBasesAndPaths(p: Parameters, map: GeneratedMap, grp: number[][], w: number, h: number): void {
        // Clear 7-tile radius around every base so shoreline (r-1) stays outside radius 5
        for (let i = 0; i < map.baseX.length; i++) {
            let bx = map.baseX[i];
            let by = map.baseY[i];
            MapGenerator.carveDisk(grp, w, h, bx, by, 7, MapGenerator.GRP_GRASS);
        }

        // Ensure all bases are connected by walkable land (MapGenerator.GRP_GRASS or MapGenerator.GRP_SAND)
        // And for large/multi-faction maps, carve 2 distinct routes between player and nearest enemy
        let px = map.baseX[0], py = map.baseY[0];
        let midX = div(w, 2), midY = div(h, 2);
        if (p.biome === GenParams.BIOME_JUNGLE) {
            // In jungle, carve central clearing and trails to bases
            MapGenerator.carveDisk(grp, w, h, midX, midY, 4, MapGenerator.GRP_GRASS);
        }

        for (let i = 1; i < map.baseX.length; i++) {
            let ex = map.baseX[i], ey = map.baseY[i];
            let trailGrp = (p.biome === GenParams.BIOME_DESERT) ? MapGenerator.GRP_SAND : MapGenerator.GRP_GRASS;
            if (!MapGenerator.areConnectedLand(grp, w, h, px, py, ex, ey)) {
                this.carveTrail(grp, w, h, px, py, ex, ey, 1, trailGrp);
            }
            if (i === 1 && (w >= 64 || h >= 64)) {
                // Guarantee second distinct route via an offset waypoint
                let wx = MapGenerator.clamp(midX + (px < ex ? div(-w, 6) : div(w, 6)), 6, w - 7);
                let wy = MapGenerator.clamp(midY + (py < ey ? div(h, 6) : div(-h, 6)), 6, h - 7);
                this.carveTrail(grp, w, h, px, py, wx, wy, 1, trailGrp);
                this.carveTrail(grp, w, h, wx, wy, ex, ey, 1, trailGrp);
            }
        }
        // Re-clear base 7-tile grass circles after trails
        for (let i = 0; i < map.baseX.length; i++) {
            MapGenerator.carveDisk(grp, w, h, map.baseX[i], map.baseY[i], 7, MapGenerator.GRP_GRASS);
        }
    }

    private ensureGrazingMeadows(p: Parameters, map: GeneratedMap, grp: number[][], w: number, h: number): number {
        let want = HabitatTable.minGrazingMeadows(p.biome) + 1;
        let maxWat = HabitatTable.maxWaterDistForBiome(p.biome);
        let found = MapGenerator.countGrazingMeadows(grp, w, h, maxWat);
        const cands = [
            [div(w, 2), div(h, 2)], [div(w, 2), div(h, 3)], [div(w, 2), div(2 * h, 3)],
            [div(w, 3), div(h, 2)], [div(2 * w, 3), div(h, 2)], [div(w, 4), div(h, 2)], [div(3 * w, 4), div(h, 2)],
            [div(w, 2), div(h, 4)], [div(w, 2), div(3 * h, 4)]
        ];
        let minBaseDist = (w <= 48 || h <= 48) ? 9 : 11;
        for (let i = 0; i < cands.length && found < want; i++) {
            let mx = MapGenerator.clamp(cands[i][0] + this.nextInt(div(w, 5) + 1) - div(w, 10), 8, w - 9);
            let my = MapGenerator.clamp(cands[i][1] + this.nextInt(div(h, 5) + 1) - div(h, 10), 8, h - 9);
            let nearBase = false;
            for (let b = 0; b < map.baseX.length; b++) {
                if (Math.abs(mx - map.baseX[b]) + Math.abs(my - map.baseY[b]) < minBaseDist) nearBase = true;
            }
            if (nearBase) continue;
            this.carveBlob(grp, w, h, mx, my, 7, MapGenerator.GRP_GRASS);
            let wx = MapGenerator.clamp(mx + 3 + this.nextInt(3), 5, w - 6);
            let wy = MapGenerator.clamp(my - 2 + this.nextInt(5), 5, h - 6);
            this.carveBlob(grp, w, h, wx, wy, 3, MapGenerator.GRP_WATER);
            found = MapGenerator.countGrazingMeadows(grp, w, h, maxWat);
        }
        if (found < want) {
            let mx = div(w, 2), my = div(h, 2);
            this.carveBlob(grp, w, h, mx, my, 8, MapGenerator.GRP_GRASS);
            this.carveBlob(grp, w, h, MapGenerator.clamp(mx + 4, 5, w - 6), my, 3, MapGenerator.GRP_WATER);
            found = MapGenerator.countGrazingMeadows(grp, w, h, maxWat);
        }
        return found;
    }

    /** Organic blob (stretched ellipse with a noisy edge) instead of a grid disk, which autotiles into a diamond. */
    private carveBlob(grp: number[][], w: number, h: number, cx: number, cy: number, r: number, val: number): void {
        let sx = 3 + this.nextInt(3), sy = 3 + this.nextInt(3); // 4 = round
        let salt = this.nextInt(100000);
        let reach = r * 2;
        for (let y = Math.max(1, cy - reach); y <= Math.min(h - 2, cy + reach); y++) {
            for (let x = Math.max(1, cx - reach); x <= Math.min(w - 2, cx + reach); x++) {
                let ex = div((x - cx) * 4, sx), ey = div((y - cy) * 4, sy);
                let n = MapGenerator.valueNoise(x * 8, y * 8, 16, salt);
                let limit = div(r * r * (650 + ((n * 700) >> 10)), 1000);
                if (ex * ex + ey * ey <= limit) grp[y][x] = val;
            }
        }
    }

    private static countGrazingMeadows(grp: number[][], w: number, h: number, maxWaterDist: number): number {
        let nearWat = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                if (grp[y][x] === MapGenerator.GRP_WATER) {
                    let y0 = Math.max(1, y - maxWaterDist), y1 = Math.min(h - 2, y + maxWaterDist);
                    let x0 = Math.max(1, x - maxWaterDist), x1 = Math.min(w - 2, x + maxWaterDist);
                    for (let yy = y0; yy <= y1; yy++) {
                        for (let xx = x0; xx <= x1; xx++) {
                            if (Math.abs(xx - x) + Math.abs(yy - y) <= maxWaterDist) nearWat[yy][xx] = true;
                        }
                    }
                }
            }
        }
        let vis = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        let meadows = 0;
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                if (grp[y][x] === MapGenerator.GRP_GRASS && nearWat[y][x] && !vis[y][x]) {
                    let cnt = 0;
                    const q = new CellQueue();
                    q.add([x, y]);
                    vis[y][x] = true;
                    while (!q.isEmpty()) {
                        let cur = q.poll();
                        cnt++;
                        for (let d = 0; d < 4; d++) {
                            let nx = cur[0] + MapGenerator.DX4[d], ny = cur[1] + MapGenerator.DY4[d];
                            if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && !vis[ny][nx]
                                && grp[ny][nx] === MapGenerator.GRP_GRASS && nearWat[ny][nx]) {
                                vis[ny][nx] = true;
                                q.add([nx, ny]);
                            }
                        }
                    }
                    if (cnt >= 40) meadows += div(cnt, 40);
                }
            }
        }
        return meadows;
    }

    private cleanupGroups(grp: number[][], w: number, h: number): void {
        // 1. Majority filter pass to remove isolated 1-2 tile noise
        let tmp = Array.from({ length: h }, () => Array<number>(w).fill(0));
        for (let pass = 0; pass < 2; pass++) {
            for (let y = 1; y < h - 1; y++) {
                for (let x = 1; x < w - 1; x++) {
                    let counts = Array<number>(5).fill(0);
                    for (let dy = -1; dy <= 1; dy++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            counts[grp[y + dy][x + dx]]++;
                        }
                    }
                    let cur = grp[y][x];
                    if (counts[cur] <= 2) {
                        let best = cur, bestC = 0;
                        for (let g = 0; g < 5; g++) {
                            if (counts[g] > bestC) { bestC = counts[g]; best = g; }
                        }
                        tmp[y][x] = best;
                    } else {
                        tmp[y][x] = cur;
                    }
                }
            }
            for (let y = 1; y < h - 1; y++) {
                for (let x = 1; x < w - 1; x++) grp[y][x] = tmp[y][x];
            }
        }

        // 2. Clean small lakes (< 12 tiles), tiny islands (< 20 tiles), and water checkerboards
        this.cleanupSmallWaterAndCheckerboards(grp, w, h);
        this.smoothSandAndGrassProtrusions(grp, w, h);
        MapGenerator.removeSmallComponents(grp, w, h, MapGenerator.GRP_ROCK, 3, MapGenerator.GRP_GRASS);
        MapGenerator.removeSmallComponents(grp, w, h, MapGenerator.GRP_FOREST, 3, MapGenerator.GRP_GRASS);
    }

    /**
     * Sand tidy-up. The corner autotile draws any sand outline, so sand keeps its natural shape: only specks are
     * removed and a grass bank is kept between sand and water. Rocks and woods stay off the water's edge so the
     * shore is walkable.
     */
    private smoothSandAndGrassProtrusions(grp: number[][], w: number, h: number): void {
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let g = grp[y][x];
                if ((g === MapGenerator.GRP_SAND || g === MapGenerator.GRP_ROCK || g === MapGenerator.GRP_FOREST) && MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_WATER, 1)) {
                    grp[y][x] = MapGenerator.GRP_GRASS;
                }
            }
        }
        MapGenerator.removeSmallComponents(grp, w, h, MapGenerator.GRP_SAND, 4, MapGenerator.GRP_GRASS);
    }

    private cleanupWaterPinchesOnly(grp: number[][], w: number, h: number): void {
        for (let pass = 0; pass < 6; pass++) {
            let changed = false;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    if (grp[y][x] !== MapGenerator.GRP_WATER) {
                        let nW = MapGenerator.isGrp(grp, w, h, x, y - 1, MapGenerator.GRP_WATER);
                        let sW = MapGenerator.isGrp(grp, w, h, x, y + 1, MapGenerator.GRP_WATER);
                        let eW = MapGenerator.isGrp(grp, w, h, x + 1, y, MapGenerator.GRP_WATER);
                        let wW = MapGenerator.isGrp(grp, w, h, x - 1, y, MapGenerator.GRP_WATER);
                        let wn = (nW ? 1 : 0) + (sW ? 1 : 0) + (eW ? 1 : 0) + (wW ? 1 : 0);
                        if (wn >= 3 || (nW && sW) || (eW && wW)) {
                            grp[y][x] = MapGenerator.GRP_WATER;
                            changed = true;
                        }
                    }
                }
            }
            if (MapGenerator.resolveCheckerboards(grp, w, h, MapGenerator.GRP_WATER)) changed = true;
            if (!changed) break;
        }
    }

    private cleanupSmallWaterAndCheckerboards(grp: number[][], w: number, h: number): void {
        // Remove lakes < 12 tiles and small land islands < 20 tiles, then converge pinches & checkerboards
        for (let outer = 0; outer < 2; outer++) {
            MapGenerator.removeSmallComponents(grp, w, h, MapGenerator.GRP_WATER, 12, MapGenerator.GRP_GRASS);
            for (let pass = 0; pass < 6; pass++) {
                let changed = false;
                for (let y = 0; y < h; y++) {
                    for (let x = 0; x < w; x++) {
                        if (grp[y][x] !== MapGenerator.GRP_WATER) {
                            let nW = MapGenerator.isGrp(grp, w, h, x, y - 1, MapGenerator.GRP_WATER);
                            let sW = MapGenerator.isGrp(grp, w, h, x, y + 1, MapGenerator.GRP_WATER);
                            let eW = MapGenerator.isGrp(grp, w, h, x + 1, y, MapGenerator.GRP_WATER);
                            let wW = MapGenerator.isGrp(grp, w, h, x - 1, y, MapGenerator.GRP_WATER);
                            let wn = (nW ? 1 : 0) + (sW ? 1 : 0) + (eW ? 1 : 0) + (wW ? 1 : 0);
                            if (wn >= 3 || (nW && sW) || (eW && wW)) {
                                grp[y][x] = MapGenerator.GRP_WATER;
                                changed = true;
                            }
                        }
                    }
                }
                if (MapGenerator.resolveCheckerboards(grp, w, h, MapGenerator.GRP_WATER)) changed = true;
                if (!changed) break;
            }
            // Fill small land islands < 20 tiles surrounded by water
            let vis = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    if (grp[y][x] !== MapGenerator.GRP_WATER && !vis[y][x]) {
                        const comp: number[][] = [];
                        const q = new CellQueue();
                        q.add([x, y]);
                        vis[y][x] = true;
                        while (!q.isEmpty()) {
                            let c = q.poll();
                            comp.push(c);
                            for (let d = 0; d < 4; d++) {
                                let nx = c[0] + MapGenerator.DX4[d], ny = c[1] + MapGenerator.DY4[d];
                                if (nx >= 0 && nx < w && ny >= 0 && ny < h && !vis[ny][nx] && grp[ny][nx] !== MapGenerator.GRP_WATER) {
                                    vis[ny][nx] = true;
                                    q.add([nx, ny]);
                                }
                            }
                        }
                        if (comp.length < 20) {
                            for (const c of comp) if (!this.onTrail(c[0], c[1])) grp[c[1]][c[0]] = MapGenerator.GRP_WATER;
                        }
                    }
                }
            }
        }
    }

    private static resolveCheckerboards(grp: number[][], w: number, h: number, target: number): boolean {
        let changed = false;
        for (let y = 0; y < h - 1; y++) {
            for (let x = 0; x < w - 1; x++) {
                let a = grp[y][x] === target;
                let b = grp[y][x + 1] === target;
                let c = grp[y + 1][x] === target;
                let d = grp[y + 1][x + 1] === target;
                if (a && d && !b && !c) {
                    if (target !== MapGenerator.GRP_SAND || grp[y][x + 1] === MapGenerator.GRP_GRASS) {
                        grp[y][x + 1] = target;
                        changed = true;
                    }
                } else if (!a && !d && b && c) {
                    if (target !== MapGenerator.GRP_SAND || grp[y][x] === MapGenerator.GRP_GRASS) {
                        grp[y][x] = target;
                        changed = true;
                    }
                }
            }
        }
        return changed;
    }

    private static removeSmallComponents(grp: number[][], w: number, h: number, target: number, minSize: number, fill: number): void {
        let vis = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (grp[y][x] === target && !vis[y][x]) {
                    const comp: number[][] = [];
                    const q = new CellQueue();
                    q.add([x, y]);
                    vis[y][x] = true;
                    while (!q.isEmpty()) {
                        let c = q.poll();
                        comp.push(c);
                        for (let d = 0; d < 4; d++) {
                            let nx = c[0] + MapGenerator.DX4[d], ny = c[1] + MapGenerator.DY4[d];
                            if (nx >= 0 && nx < w && ny >= 0 && ny < h && !vis[ny][nx] && grp[ny][nx] === target) {
                                vis[ny][nx] = true;
                                q.add([nx, ny]);
                            }
                        }
                    }
                    if (comp.length < minSize) {
                        for (const c of comp) grp[c[1]][c[0]] = fill;
                    }
                }
            }
        }
    }

    // ---------- 9. Corner-based (dual-grid) autotiling ----------

    /**
     * Picks every tile from the materials at its four corners (see WangTiles). The corners live on a (w+1) x (h+1)
     * vertex grid from {@link #cornerMaterials}; two neighbouring tiles share two corners, so they always join.
     * Forest and rock cells only get their tree, bush or boulder when all four corners are plain ground for it,
     * otherwise they show the transition (this only happens at a shore).
     */
    private autotile(p: Parameters, grp: number[][], terrain: Int8Array[], overlay: Int8Array[], w: number, h: number): void {
        let v = this.cornerMaterials(grp, w, h);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let nw = v[y][x], ne = v[y][x + 1], se = v[y + 1][x + 1], sw = v[y + 1][x];
                let g = grp[y][x];
                let tile;
                let ov = 0;
                if (nw === ne && ne === se && se === sw) {
                    if (nw === WangTiles.WATER) {
                        let open = true; // lily pads only away from the banks
                        for (let dy = -1; dy <= 1 && open; dy++) {
                            for (let dx = -1; dx <= 1; dx++) {
                                if (!MapGenerator.isGrp(grp, w, h, x + dx, y + dy, MapGenerator.GRP_WATER)) { open = false; break; }
                            }
                        }
                        tile = open && this.nextInt(16) === 0 ? MapGenerator.LILYPAD_TILES[this.nextInt(MapGenerator.LILYPAD_TILES.length)] : 6;
                        ov = -126;
                    } else if (g === MapGenerator.GRP_FOREST && nw === WangTiles.GRASS) {
                        let fn = 0;
                        for (let d = 0; d < 4; d++) if (MapGenerator.isGrp(grp, w, h, x + MapGenerator.DX4[d], y + MapGenerator.DY4[d], MapGenerator.GRP_FOREST)) fn++;
                        if (fn >= 3 || (fn === 2 && this.nextInt(3) !== 0)) {
                            tile = MapGenerator.TREE_TILES[this.nextInt(MapGenerator.TREE_TILES.length)];
                            ov = -124;
                        } else {
                            tile = MapGenerator.BUSH_TILES[this.nextInt(MapGenerator.BUSH_TILES.length)];
                            ov = -126;
                        }
                    } else if (g === MapGenerator.GRP_ROCK) {
                        let pool = nw === WangTiles.SAND ? MapGenerator.ROCK_SAND : MapGenerator.ROCK_GRASS;
                        tile = pool[this.nextInt(pool.length)];
                        ov = -125;
                    } else if (nw === WangTiles.SAND) {
                        tile = this.sandTile(p, x, y);
                    } else {
                        tile = this.grassTile(p, x, y);
                    }
                } else {
                    let wet = nw === WangTiles.WATER || ne === WangTiles.WATER || se === WangTiles.WATER || sw === WangTiles.WATER;
                    let other = wet ? WangTiles.WATER : WangTiles.SAND;
                    let mask = (nw === other ? WangTiles.NORTH_WEST : 0) | (ne === other ? WangTiles.NORTH_EAST : 0)
                        | (se === other ? WangTiles.SOUTH_EAST : 0) | (sw === other ? WangTiles.SOUTH_WEST : 0);
                    const pool = wet ? WangTiles.waterTiles(mask) : WangTiles.sandTiles(mask);
                    if (!pool) throw new Error(`Invalid corner mask ${mask}`);
                    tile = pool[pool.length === 1 ? 0 : MapGenerator.hash2D(x, y, p.seed + 31) & 1];
                    if (wet) {
                        let oneCorner = mask === WangTiles.NORTH_WEST || mask === WangTiles.NORTH_EAST || mask === WangTiles.SOUTH_EAST || mask === WangTiles.SOUTH_WEST;
                        if (oneCorner) {
                            ov = 0; // a single water corner is a walkable bank
                        } else {
                            ov = -126;
                            tile = this.reedVariant(p, tile, mask, x, y);
                        }
                    }
                }
                terrain[y][x] = tile;
                overlay[y][x] = ov;
            }
        }
    }

    /**
     * Material (WangTiles.GRASS/S/W) of every tile corner. A corner is water when a water cell touches it, grass when a
     * forest cell touches it (trees stand on grass), sand when a sand cell touches it, grass otherwise; corners with
     * only rock around take the ground of the wider area. Then the patterns the tile set cannot draw are removed:
     * a diagonal pair inside one tile and a tile that would mix sand with water.
     */
    private cornerMaterials(grp: number[][], w: number, h: number): number[][] {
        let G = WangTiles.GRASS, S = WangTiles.SAND, W = WangTiles.WATER;
        let v = Array.from({ length: h + 1 }, () => Array<number>(w + 1).fill(0));
        let keepGrass = Array.from({ length: h + 1 }, () => Array<boolean>(w + 1).fill(false));
        for (let y = 0; y <= h; y++) {
            for (let x = 0; x <= w; x++) {
                let water = false, sand = false, grass = false;
                for (let dy = -1; dy <= 0; dy++) {
                    for (let dx = -1; dx <= 0; dx++) {
                        let g = grp[MapGenerator.clamp(y + dy, 0, h - 1)][MapGenerator.clamp(x + dx, 0, w - 1)];
                        if (g === MapGenerator.GRP_WATER) water = true;
                        else if (g === MapGenerator.GRP_SAND) sand = true;
                        else if (g === MapGenerator.GRP_GRASS) grass = true;
                        else if (g === MapGenerator.GRP_FOREST) keepGrass[y][x] = true;
                    }
                }
                if (water) v[y][x] = W;
                else if (keepGrass[y][x]) v[y][x] = G;
                else if (sand) v[y][x] = S;
                else if (grass) v[y][x] = G;
                else v[y][x] = MapGenerator.sandAround(grp, w, h, x, y) ? S : G;
            }
        }

        // Water: a diagonal pair of water corners has no tile, so the more exposed of the two drains to a grass bank
        // (water only shrinks here, so no path is ever closed and the loop ends).
        let changed = true;
        while (changed) {
            changed = false;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    let a = v[y][x], b = v[y][x + 1], c = v[y + 1][x + 1], d = v[y + 1][x];
                    if (a === W && c === W && b !== W && d !== W) {
                        if (MapGenerator.countAround(v, w, h, x, y, W) <= MapGenerator.countAround(v, w, h, x + 1, y + 1, W)) v[y][x] = G;
                        else v[y + 1][x + 1] = G;
                        changed = true;
                    } else if (b === W && d === W && a !== W && c !== W) {
                        if (MapGenerator.countAround(v, w, h, x + 1, y, W) <= MapGenerator.countAround(v, w, h, x, y + 1, W)) v[y][x + 1] = G;
                        else v[y + 1][x] = G;
                        changed = true;
                    }
                }
            }
        }

        // Sand and water never share a tile: such sand corners become the grass bank (sand only shrinks here).
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (MapGenerator.hasCorner(v, x, y, W) && MapGenerator.hasCorner(v, x, y, S)) {
                    if (v[y][x] === S) v[y][x] = G;
                    if (v[y][x + 1] === S) v[y][x + 1] = G;
                    if (v[y + 1][x + 1] === S) v[y + 1][x + 1] = G;
                    if (v[y + 1][x] === S) v[y + 1][x] = G;
                }
            }
        }

        // Sand diagonals: first join the two sand corners where the joining corner may be sand (sand only grows),
        // then drop one sand corner of whatever is left (sand only shrinks), so both loops end.
        changed = true;
        while (changed) {
            changed = false;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    let a = v[y][x], b = v[y][x + 1], c = v[y + 1][x + 1], d = v[y + 1][x];
                    if (a === S && c === S && b === G && d === G) {
                        if (MapGenerator.canBeSand(v, keepGrass, w, h, x + 1, y)) { v[y][x + 1] = S; changed = true; }
                        else if (MapGenerator.canBeSand(v, keepGrass, w, h, x, y + 1)) { v[y + 1][x] = S; changed = true; }
                    } else if (b === S && d === S && a === G && c === G) {
                        if (MapGenerator.canBeSand(v, keepGrass, w, h, x, y)) { v[y][x] = S; changed = true; }
                        else if (MapGenerator.canBeSand(v, keepGrass, w, h, x + 1, y + 1)) { v[y + 1][x + 1] = S; changed = true; }
                    }
                }
            }
        }
        changed = true;
        while (changed) {
            changed = false;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    let a = v[y][x], b = v[y][x + 1], c = v[y + 1][x + 1], d = v[y + 1][x];
                    if (a === S && c === S && b === G && d === G) {
                        if (MapGenerator.countAround(v, w, h, x, y, S) <= MapGenerator.countAround(v, w, h, x + 1, y + 1, S)) v[y][x] = G;
                        else v[y + 1][x + 1] = G;
                        changed = true;
                    } else if (b === S && d === S && a === G && c === G) {
                        if (MapGenerator.countAround(v, w, h, x + 1, y, S) <= MapGenerator.countAround(v, w, h, x, y + 1, S)) v[y][x + 1] = G;
                        else v[y + 1][x] = G;
                        changed = true;
                    }
                }
            }
        }
        return v;
    }

    /**
     * Safety net on the drawn tiles: when a base cannot walk to the player's base, open a wider this.trail (bridging water
     * if needed) and clear the base clearings again. Returns true when anything was carved, so autotile must rerun.
     */
    private reconnectBases(p: Parameters, map: GeneratedMap, grp: number[][], w: number, h: number): boolean {
        let walk = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) walk[y][x] = map.overlay[y][x] === 0;
        let comp = Array.from({ length: h }, () => Array<number>(w).fill(0));
        MapGenerator.components(walk, w, h, comp);
        let main = comp[map.baseY[0]][map.baseX[0]];
        let carved = false;
        let fill = p.biome === GenParams.BIOME_DESERT ? MapGenerator.GRP_SAND : MapGenerator.GRP_GRASS;
        for (let i = 1; i < map.baseX.length; i++) {
            if (main !== 0 && comp[map.baseY[i]][map.baseX[i]] === main) continue;
            let path = this.cheapestPath(grp, w, h, [map.baseY[0] * w + map.baseX[0]], null,
                map.baseY[i] * w + map.baseX[i], MapGenerator.ROUTE_NORMAL);
            if (path === null) continue;
            // A causeway 5 tiles wide: the outer tile on each side becomes the bank, 3 tiles stay walkable.
            for (const c of path) {
                let cx = c % w, cy = div(c, w);
                for (let y = Math.max(1, cy - 2); y <= Math.min(h - 2, cy + 2); y++) {
                    for (let x = Math.max(1, cx - 2); x <= Math.min(w - 2, cx + 2); x++) {
                        if (grp[y][x] !== MapGenerator.GRP_GRASS && grp[y][x] !== MapGenerator.GRP_SAND) grp[y][x] = fill;
                        if (this.trail !== null) this.trail[y][x] = true;
                    }
                }
            }
            carved = true;
        }
        if (carved) {
            for (let i = 0; i < map.baseX.length; i++) MapGenerator.carveDisk(grp, w, h, map.baseX[i], map.baseY[i], 7, MapGenerator.GRP_GRASS);
            MapGenerator.removeSmallComponents(grp, w, h, MapGenerator.GRP_WATER, 12, MapGenerator.GRP_GRASS); // no puddles cut off by the causeway
        }
        return carved;
    }

    /** True when sand cells outnumber grass and forest cells in the 4x4 block around vertex (x, y). */
    private static sandAround(grp: number[][], w: number, h: number, x: number, y: number): boolean {
        let sand = 0, grass = 0;
        for (let cy = y - 2; cy <= y + 1; cy++) {
            for (let cx = x - 2; cx <= x + 1; cx++) {
                let g = grp[MapGenerator.clamp(cy, 0, h - 1)][MapGenerator.clamp(cx, 0, w - 1)];
                if (g === MapGenerator.GRP_SAND) sand++;
                else if (g === MapGenerator.GRP_GRASS || g === MapGenerator.GRP_FOREST) grass++;
            }
        }
        return sand > grass;
    }

    private static countAround(v: number[][], w: number, h: number, x: number, y: number, m: number): number {
        let n = 0;
        if (y > 0 && v[y - 1][x] === m) n++;
        if (y < h && v[y + 1][x] === m) n++;
        if (x > 0 && v[y][x - 1] === m) n++;
        if (x < w && v[y][x + 1] === m) n++;
        return n;
    }

    private static hasCorner(v: number[][], x: number, y: number, m: number): boolean {
        return v[y][x] === m || v[y][x + 1] === m || v[y + 1][x + 1] === m || v[y + 1][x] === m;
    }

    /** A grass corner may turn to sand when no tree stands on it and no tile around it has a water corner. */
    private static canBeSand(v: number[][], keepGrass: boolean[][], w: number, h: number, x: number, y: number): boolean {
        if (keepGrass[y][x]) return false;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                let nx = x + dx, ny = y + dy;
                if (nx >= 0 && nx <= w && ny >= 0 && ny <= h && v[ny][nx] === WangTiles.WATER) return false;
            }
        }
        return true;
    }

    private grassTile(p: Parameters, x: number, y: number): number {
        let tex = MapGenerator.fbm(x + 19, y + 29, p.seed + 777);
        let r = this.nextInt(100);
        if (tex > 620 && r < 45) return MapGenerator.GRASS_FLOWERS[this.nextInt(MapGenerator.GRASS_FLOWERS.length)];
        if (tex < 420 && r < 40) return MapGenerator.GRASS_TUFTS[this.nextInt(MapGenerator.GRASS_TUFTS.length)];
        if (r < 12) return MapGenerator.GRASS_PEBBLES[this.nextInt(MapGenerator.GRASS_PEBBLES.length)];
        return 0;
    }

    private sandTile(p: Parameters, x: number, y: number): number {
        if (MapGenerator.fbm(x + 7, y + 13, p.seed + 555) > 640 && this.nextInt(4) === 0) return MapGenerator.SAND_VARIANTS[this.nextInt(MapGenerator.SAND_VARIANTS.length)];
        return 3;
    }

    /** Reed beds in patches along straight banks: 160/161 are the 35/39 shore with reeds, 162 the 36/40 one. */
    private reedVariant(p: Parameters, tile: number, mask: number, x: number, y: number): number {
        if (MapGenerator.valueNoise(x * 4, y * 4, 24, p.seed + 4242) < 600) return tile;
        if (mask === (WangTiles.SOUTH_EAST | WangTiles.SOUTH_WEST)) return this.nextInt(2) === 0 ? 160 : 161;
        if (mask === (WangTiles.NORTH_WEST | WangTiles.NORTH_EAST)) return 162;
        return tile;
    }

    /**
     * Breaks up the straight outline of woods: some edge trees become bushes or open grass, single bushes or trees
     * stand on open meadow near the woods, and palms on the sand around water. A lone plant needs open ground for three
     * tiles around it, so it never closes or narrows a path; nothing is placed on a this.trail or near a base.
     */
    private featherForestEdges(p: Parameters, map: GeneratedMap, grp: number[][], w: number, h: number): void {
        let t = map.terrain, ov = map.overlay;
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                if (ov[y][x] !== -124) continue;
                let open = 0;
                for (let d = 0; d < 4; d++) if (ov[y + MapGenerator.DY4[d]][x + MapGenerator.DX4[d]] === 0) open++;
                if (open === 0) continue;
                let patch = MapGenerator.valueNoise(x * 3, y * 3, 12, p.seed + 6060);
                let r = this.nextInt(100);
                if (patch > 560 && r < 35) {
                    t[y][x] = MapGenerator.BUSH_TILES[this.nextInt(MapGenerator.BUSH_TILES.length)];
                    ov[y][x] = -126;
                } else if (open >= 2 && r < 10) {
                    t[y][x] = this.grassTile(p, x, y);
                    ov[y][x] = 0;
                }
            }
        }
        for (let y = 3; y < h - 3; y++) {
            for (let x = 3; x < w - 3; x++) {
                if (ov[y][x] !== 0 || this.onTrail(x, y) || MapGenerator.nearAnyBase(map, x, y, 9)) continue;
                let grass = WangTiles.solid(t[y][x], WangTiles.GRASS);
                let chance;
                if (grass) {
                    let dist = 0;
                    for (let r = 2; r <= 5 && dist === 0; r++) if (MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_FOREST, r)) dist = r;
                    if (dist === 0 || MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_FOREST, 1)) continue;
                    chance = dist === 2 ? 14 : (dist === 3 ? 9 : 5);
                } else if (WangTiles.solid(t[y][x], WangTiles.SAND) && MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_WATER, 6)) {
                    chance = 10; // palms on the sand around water
                } else {
                    continue;
                }
                if (this.nextInt(100) >= chance) continue;
                let clear = true;
                for (let dy = -3; dy <= 3 && clear; dy++) {
                    for (let dx = -3; dx <= 3; dx++) {
                        if (ov[y + dy][x + dx] !== 0 || this.onTrail(x + dx, y + dy)) { clear = false; break; }
                    }
                }
                if (!clear) continue;
                if (!grass) {
                    t[y][x] = MapGenerator.TREE_SAND[this.nextInt(MapGenerator.TREE_SAND.length)];
                    ov[y][x] = -124;
                    continue;
                }
                let tree = this.nextInt(5) < 2;
                t[y][x] = (tree ? MapGenerator.TREE_TILES[this.nextInt(MapGenerator.TREE_TILES.length)] : MapGenerator.BUSH_TILES[this.nextInt(MapGenerator.BUSH_TILES.length)]);
                ov[y][x] = (tree ? -124 : -126);
            }
        }
    }

    private closeTwoTileWaterGaps(grp: number[][], map: GeneratedMap, w: number, h: number): void {
        for (let pass = 0; pass < 3; pass++) {
            let changed = false;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    if (grp[y][x] === MapGenerator.GRP_WATER) continue;
                    let nearBase = false;
                    for (let b = 0; b < map.baseX.length; b++) {
                        let dx = x - map.baseX[b], dy = y - map.baseY[b];
                        if (dx * dx + dy * dy <= 49) { nearBase = true; break; }
                    }
                    if (nearBase) continue;
                    let nAny = MapGenerator.isGrp(grp, w, h, x - 1, y - 1, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x, y - 1, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x + 1, y - 1, MapGenerator.GRP_WATER);
                    let s2Any = MapGenerator.isGrp(grp, w, h, x - 1, y + 2, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x, y + 2, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x + 1, y + 2, MapGenerator.GRP_WATER);
                    let wAny = MapGenerator.isGrp(grp, w, h, x - 1, y - 1, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x - 1, y, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x - 1, y + 1, MapGenerator.GRP_WATER);
                    let e2Any = MapGenerator.isGrp(grp, w, h, x + 2, y - 1, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x + 2, y, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x + 2, y + 1, MapGenerator.GRP_WATER);
                    if (((nAny && s2Any) || (wAny && e2Any)) && !this.onTrail(x, y)) {
                        grp[y][x] = MapGenerator.GRP_WATER;
                        changed = true;
                    }
                }
            }
            if (!changed) break;
        }
    }

    /** Impassable 1-tile map border (the tiles themselves already join, see autotile). */
    private static enforceBorder(overlay: Int8Array[], w: number, h: number): void {
        for (let x = 0; x < w; x++) {
            overlay[0][x] = -126;
            overlay[h - 1][x] = -126;
        }
        for (let y = 0; y < h; y++) {
            overlay[y][0] = -126;
            overlay[y][w - 1] = -126;
        }
    }

    private placeDeposits(p: Parameters, map: GeneratedMap, grp: number[][], w: number, h: number): void {
        let targetTotal = p.resIdx === 0 ? 18 : (p.resIdx === 2 ? 36 : 26);
        if (w * h <= 2500 && targetTotal > 28) targetTotal = 28;
        let amt = (p.resIdx === 0 ? 16 : (p.resIdx === 2 ? 30 : 22));

        // Fair per-faction cluster (4 deposits near each base, balanced types)
        for (let b = 0; b < map.baseX.length; b++) {
            let bx = map.baseX[b], by = map.baseY[b];
            let placed = 0;
            for (let t = 0; t < 80 && placed < 4; t++) {
                let ox = bx - 10 + this.nextInt(21);
                let oy = by - 10 + this.nextInt(21);
                if (ox < 2 || ox >= w - 2 || oy < 2 || oy >= h - 2) continue;
                let dist = Math.abs(ox - bx) + Math.abs(oy - by);
                let r2 = (ox - bx) * (ox - bx) + (oy - by) * (oy - by);
                if (r2 <= 36 || dist < 7 || map.overlay[oy][ox] !== 0) continue;
                let rKind = placed % 4; // 0..3 -> tiles 175..178
                if (this.addDeposit(map, rKind, ox, oy, amt)) placed++;
            }
        }

        // Contested neutral deposits in center & near rocks/forest edges
        let tries = 0;
        while (map.deposits.length < targetTotal && tries < 500) {
            tries++;
            let rx = 3 + this.nextInt(w - 6);
            let ry = 3 + this.nextInt(h - 6);
            if (map.overlay[ry][rx] !== 0) continue;
            if (MapGenerator.nearAnyBase(map, rx, ry, 7)) continue;
            let nearRock = MapGenerator.hasNeighborGrp(grp, w, h, rx, ry, MapGenerator.GRP_ROCK, 2);
            let nearForest = MapGenerator.hasNeighborGrp(grp, w, h, rx, ry, MapGenerator.GRP_FOREST, 2);
            let rKind = nearRock ? 1 : (nearForest ? 0 : this.nextInt(5));
            this.addDeposit(map, rKind, rx, ry, amt);
        }
    }

    private addDeposit(map: GeneratedMap, rKind: number, x: number, y: number, amt: number): boolean {
        // Never block a narrow 1-tile or diagonal passage: require all 8 neighbors walkable
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                let nx = x + dx, ny = y + dy;
                if (nx <= 0 || nx >= map.w - 1 || ny <= 0 || ny >= map.h - 1 || map.overlay[ny][nx] !== 0) return false;
            }
        }
        if (this.trail !== null && this.trail[y][x]) return false;
        if (this.reachComp !== null) {
            let reachable = false;
            for (let d = 0; d < 4; d++) {
                if (this.reachComp[y + MapGenerator.DY4[d]][x + MapGenerator.DX4[d]] === this.reachMain) reachable = true;
            }
            if (!reachable) return false;
        }
        let tile = 175 + rKind;
        if (!WangTiles.solid(map.terrain[y][x], WangTiles.GRASS)) return false; // deposits are drawn on plain grass
        map.terrain[y][x] = tile;
        map.overlay[y][x] = -126;
        map.deposits.push([rKind + 1, x, y, amt]);
        return true;
    }

    private computeHabitats(p: Parameters, map: GeneratedMap, grp: number[][], w: number, h: number): void {
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (map.overlay[y][x] !== 0) {
                    map.habitat[y][x] = HabitatTable.HAB_BLOCKED;
                    continue;
                }
                let nearW = MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_WATER, 3);
                let nearF = MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_FOREST, 2);
                let nearR = MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_ROCK, 2);
                let g = grp[y][x];
                if (p.biome === GenParams.BIOME_DESERT) {
                    if (g === MapGenerator.GRP_SAND) map.habitat[y][x] = HabitatTable.HAB_SAND;
                    else if (nearW || nearF) map.habitat[y][x] = HabitatTable.HAB_OASIS;
                    else map.habitat[y][x] = HabitatTable.HAB_GRASS;
                } else if (g === MapGenerator.GRP_SAND) {
                    map.habitat[y][x] = HabitatTable.HAB_SAND;
                } else if (nearW) {
                    map.habitat[y][x] = HabitatTable.HAB_SHORE;
                } else if (nearF) {
                    map.habitat[y][x] = ((p.biome === GenParams.BIOME_JUNGLE) ? HabitatTable.HAB_CLEARING : HabitatTable.HAB_FOREST_EDGE);
                } else if (nearR) {
                    map.habitat[y][x] = HabitatTable.HAB_ROCK;
                } else {
                    map.habitat[y][x] = HabitatTable.HAB_GRASS;
                }
            }
        }
    }

    private placeFauna(p: Parameters, map: GeneratedMap, w: number, h: number): void {
        let compId = Array.from({ length: h }, () => Array<number>(w).fill(0));
        let compSize = MapGenerator.computeWalkableComponents(map.overlay, w, h, compId);
        let playerComp = compId[map.baseY[0]][map.baseX[0]];

        // Distance to water & BFS distance to each base
        let waterDist = MapGenerator.computeGroupDist(map, w, h);
        let baseDist = Array<number[][]>(map.baseX.length);
        for (let b = 0; b < map.baseX.length; b++) {
            baseDist[b] = MapGenerator.computeBfsDist(map.overlay, w, h, map.baseX[b], map.baseY[b]);
        }

        let targetTotal = HabitatTable.targetAnimalCount(w, h, p.resIdx);
        let maxWatDist = HabitatTable.maxWaterDistForBiome(p.biome);
        let herdId = 1;

        // 1. Fairly place 1 herbivore herd (2-3 animals) within 12..25 BFS steps of EACH faction
        let herbKind = (p.biome === GenParams.BIOME_JUNGLE) ? HabitatTable.KIND_BOAR : HabitatTable.KIND_DEER;
        let wantHerdSize = (targetTotal >= 14) ? 3 : 2;
        for (let b = 0; b < map.baseX.length && map.animals.length + wantHerdSize <= targetTotal; b++) {
            let anchor = this.findAnimalSpot(p, map, compId, compSize, playerComp, waterDist, baseDist, b, 12, 25, herbKind, maxWatDist, w, h);
            if (anchor === null) {
                anchor = this.findAnimalSpot(p, map, compId, compSize, playerComp, waterDist, baseDist, b, 9, 32, herbKind, maxWatDist, w, h);
            }
            if (anchor !== null) {
                this.spawnHerd(p, map, compId, compSize, playerComp, waterDist, maxWatDist, herbKind, anchor[0], anchor[1], wantHerdSize, herdId++, w, h);
            }
        }

        // 2. Place remaining herbivore herds in valid habitats
        let tries = 0;
        while (map.animals.length + 2 <= targetTotal && tries < 120) {
            tries++;
            let kind = (p.biome === GenParams.BIOME_JUNGLE)
                ? (this.nextInt(3) === 0 ? HabitatTable.KIND_DEER : HabitatTable.KIND_BOAR)
                : (this.nextInt(3) === 0 ? HabitatTable.KIND_BOAR : HabitatTable.KIND_DEER);
            let anchor = this.findAnySpot(p, map, compId, compSize, playerComp, waterDist, kind, maxWatDist, w, h);
            if (anchor !== null) {
                let sz = 2 + this.nextInt(2);
                if (map.animals.length + sz > targetTotal) sz = targetTotal - map.animals.length;
                this.spawnHerd(p, map, compId, compSize, playerComp, waterDist, maxWatDist, kind, anchor[0], anchor[1], sz, herdId++, w, h);
            }
        }

        // 3. Place 1..2 solitary predators (Tiger) far from player base (>= 18 tiles) if room remains
        let maxPreds = (p.biome === GenParams.BIOME_DESERT) ? 0 : ((w * h >= 4000) ? 2 : 1);
        for (let k = 0; k < maxPreds && map.animals.length < targetTotal; k++) {
            let spot = this.findAnySpot(p, map, compId, compSize, playerComp, waterDist, HabitatTable.KIND_TIGER, maxWatDist + 4, w, h);
            if (spot !== null) {
                map.animals.push([HabitatTable.KIND_TIGER, spot[0], spot[1], herdId++]);
            }
        }
    }

    private findAnimalSpot(p: Parameters, map: GeneratedMap, compId: number[][], compSize: number[], playerComp: number,
                                 waterDist: number[][], baseDist: number[][][], bIdx: number, minBfs: number, maxBfs: number,
                                 kind: number, maxWatDist: number, w: number, h: number): number[] | null {
        let bestX = -1, bestY = -1, bestScore = -1;
        for (let t = 0; t < 180; t++) {
            let x = 2 + this.nextInt(w - 4);
            let y = 2 + this.nextInt(h - 4);
            let bd = baseDist[bIdx][y][x];
            if (bd < minBfs || bd > maxBfs) continue;
            if (!MapGenerator.isValidAnimalCell(p, map, compId, compSize, playerComp, waterDist, maxWatDist, kind, x, y)) continue;
            if (MapGenerator.nearExistingAnimal(map, x, y, 5)) continue;
            let score = 100 - Math.abs(bd - 18) - waterDist[y][x] * 2;
            if (score > bestScore) { bestScore = score; bestX = x; bestY = y; }
        }
        return bestX >= 0 ? [bestX, bestY] : null;
    }

    private findAnySpot(p: Parameters, map: GeneratedMap, compId: number[][], compSize: number[], playerComp: number,
                              waterDist: number[][], kind: number, maxWatDist: number, w: number, h: number): number[] | null {
        for (let t = 0; t < 160; t++) {
            let x = 2 + this.nextInt(w - 4);
            let y = 2 + this.nextInt(h - 4);
            if (!MapGenerator.isValidAnimalCell(p, map, compId, compSize, playerComp, waterDist, maxWatDist, kind, x, y)) continue;
            if (MapGenerator.nearExistingAnimal(map, x, y, HabitatTable.isPredator(kind) ? 8 : 5)) continue;
            return [x, y];
        }
        return null;
    }

    private spawnHerd(p: Parameters, map: GeneratedMap, compId: number[][], compSize: number[], playerComp: number,
                           waterDist: number[][], maxWatDist: number, kind: number, ax: number, ay: number, count: number, herdId: number, w: number, h: number): void {
        map.animals.push([kind, ax, ay, herdId]);
        let placed = 1;
        for (let r = 1; r <= 3 && placed < count; r++) {
            for (let dy = -r; dy <= r && placed < count; dy++) {
                for (let dx = -r; dx <= r && placed < count; dx++) {
                    if (dx === 0 && dy === 0) continue;
                    let nx = ax + dx, ny = ay + dy;
                    if (nx < 2 || nx >= w - 2 || ny < 2 || ny >= h - 2) continue;
                    if (!MapGenerator.isValidAnimalCell(p, map, compId, compSize, playerComp, waterDist, maxWatDist, kind, nx, ny)) continue;
                    if (MapGenerator.nearExistingAnimal(map, nx, ny, 1)) continue;
                    map.animals.push([kind, nx, ny, herdId]);
                    placed++;
                }
            }
        }
    }

    private static isValidAnimalCell(p: Parameters, map: GeneratedMap, compId: number[][], compSize: number[], playerComp: number,
                                             waterDist: number[][], maxWatDist: number, kind: number, x: number, y: number): boolean {
        if (map.overlay[y][x] !== 0) return false;
        let c = compId[y][x];
        if (c <= 0 || c !== playerComp || compSize[c] < HabitatTable.MIN_WALKABLE_COMPONENT) return false;
        if (MapGenerator.nearAnyBase(map, x, y, HabitatTable.BASE_SAFE_RADIUS)) return false;
        if (HabitatTable.isPredator(kind)) {
            let dx = x - map.baseX[0], dy = y - map.baseY[0];
            if (dx * dx + dy * dy < HabitatTable.TIGER_SAFE_RADIUS * HabitatTable.TIGER_SAFE_RADIUS) return false;
        }
        if (HabitatTable.isHerbivore(kind) && waterDist[y][x] > maxWatDist) return false;
        return HabitatTable.isAllowed(p.biome, kind, map.habitat[y][x]);
    }

    private static nearExistingAnimal(map: GeneratedMap, x: number, y: number, minDist: number): boolean {
        for (const a of map.animals) {
            if (Math.abs(a[1] - x) + Math.abs(a[2] - y) <= minDist) return true;
        }
        return false;
    }

    private static nearAnyBase(map: GeneratedMap, x: number, y: number, radius: number): boolean {
        let r2 = radius * radius;
        for (let i = 0; i < map.baseX.length; i++) {
            let dx = x - map.baseX[i], dy = y - map.baseY[i];
            if (dx * dx + dy * dy <= r2) return true;
        }
        return false;
    }

    private static computeGroupDist(map: GeneratedMap, w: number, h: number): number[][] {
        let dist = Array.from({ length: h }, () => Array<number>(w).fill(0));
        const q = new CellQueue();
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                let t = map.terrain[y][x] & 0xFF;
                if (t === 6 || (t >= 25 && t <= 40) || (t >= 169 && t <= 172)) {
                    dist[y][x] = 0;
                    q.add([x, y]);
                } else {
                    dist[y][x] = 9999;
                }
            }
        }
        while (!q.isEmpty()) {
            let cur = q.poll();
            let nd = dist[cur[1]][cur[0]] + 1;
            for (let d = 0; d < 4; d++) {
                let nx = cur[0] + MapGenerator.DX4[d], ny = cur[1] + MapGenerator.DY4[d];
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && dist[ny][nx] > nd) {
                    dist[ny][nx] = nd;
                    q.add([nx, ny]);
                }
            }
        }
        return dist;
    }

    private static computeBfsDist(overlay: Int8Array[], w: number, h: number, sx: number, sy: number): number[][] {
        let dist = Array.from({ length: h }, () => Array<number>(w).fill(0));
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) dist[y][x] = 9999;
        }
        const q = new CellQueue();
        dist[sy][sx] = 0;
        q.add([sx, sy]);
        while (!q.isEmpty()) {
            let cur = q.poll();
            let nd = dist[cur[1]][cur[0]] + 1;
            for (let d = 0; d < 4; d++) {
                let nx = cur[0] + MapGenerator.DX4[d], ny = cur[1] + MapGenerator.DY4[d];
                if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && overlay[ny][nx] === 0 && dist[ny][nx] > nd) {
                    dist[ny][nx] = nd;
                    q.add([nx, ny]);
                }
            }
        }
        return dist;
    }

    private static computeWalkableComponents(overlay: Int8Array[], w: number, h: number, compId: number[][]): number[] {
        let sizes = Array<number>(div(w * h, 4) + 16).fill(0);
        let nextId = 1;
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                if (overlay[y][x] === 0 && compId[y][x] === 0) {
                    let id = nextId++;
                    let cnt = 0;
                    const q = new CellQueue();
                    q.add([x, y]);
                    compId[y][x] = id;
                    while (!q.isEmpty()) {
                        let cur = q.poll();
                        cnt++;
                        for (let d = 0; d < 4; d++) {
                            let nx = cur[0] + MapGenerator.DX4[d], ny = cur[1] + MapGenerator.DY4[d];
                            if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && overlay[ny][nx] === 0 && compId[ny][nx] === 0) {
                                compId[ny][nx] = id;
                                q.add([nx, ny]);
                            }
                        }
                    }
                    if (id < sizes.length) sizes[id] = cnt;
                }
            }
        }
        return sizes;
    }

    private static areConnectedLand(grp: number[][], w: number, h: number, sx: number, sy: number, tx: number, ty: number): boolean {
        let vis = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        const q = new CellQueue();
        q.add([sx, sy]);
        vis[sy][sx] = true;
        while (!q.isEmpty()) {
            let cur = q.poll();
            if (cur[0] === tx && cur[1] === ty) return true;
            for (let d = 0; d < 4; d++) {
                let nx = cur[0] + MapGenerator.DX4[d], ny = cur[1] + MapGenerator.DY4[d];
                if (nx >= 1 && nx < w - 1 && ny >= 1 && ny < h - 1 && !vis[ny][nx]) {
                    if (MapGenerator.groupWalk(grp, w, h, nx, ny)) {
                        vis[ny][nx] = true;
                        q.add([nx, ny]);
                    }
                }
            }
        }
        return false;
    }

    /** Winding A* this.trail between two points (replaces the old jittered straight cut). */
    private carveTrail(grp: number[][], w: number, h: number, x0: number, y0: number, x1: number, y1: number, halfW: number, fill: number): void {
        let path = this.cheapestPath(grp, w, h, [y0 * w + x0], null, y1 * w + x1, MapGenerator.ROUTE_NORMAL);
        if (path !== null) this.carvePath(grp, w, h, path, halfW, fill);
    }

    // ---------------------------------------------------------------------------------------------
    // Path network. In the game trees, bushes, cliffs and boulders are permanent obstacles (no code
    // path ever turns them walkable), so every clearing, meadow and route has to be left open here.
    // ---------------------------------------------------------------------------------------------

    private static readonly ROUTE_NORMAL = 0;      // prefer open land, may bridge water if needed
    private static readonly ROUTE_NO_WATER = 1;    // like NORMAL but never crosses water
    private static readonly ROUTE_THROUGH_FOREST = 2;
    private static readonly ROUTE_THROUGH_ROCK = 3;
    private static readonly INF = 0x1fffffff;

    /** Cells kept open by the path network: nothing may later be placed on them. */
    private trail: boolean[][] | null = null;
    /** Walkable component id per cell and the player's component, valid while deposits are placed. */
    private reachComp: number[][] | null = null;
    private reachMain = 0;

    /**
     * Walkable at group level: open land that the corner autotile draws with at most one water corner (plain ground or
     * a one-corner bank). Water beside it, or water on two diagonals, makes it a steep impassable shore.
     */
    private static groupWalk(grp: number[][], w: number, h: number, x: number, y: number): boolean {
        let g = grp[y][x];
        if (g !== MapGenerator.GRP_GRASS && g !== MapGenerator.GRP_SAND) return false;
        if (MapGenerator.isGrp(grp, w, h, x, y - 1, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x + 1, y, MapGenerator.GRP_WATER)
            || MapGenerator.isGrp(grp, w, h, x, y + 1, MapGenerator.GRP_WATER) || MapGenerator.isGrp(grp, w, h, x - 1, y, MapGenerator.GRP_WATER)) return false;
        let diag = (MapGenerator.isGrp(grp, w, h, x - 1, y - 1, MapGenerator.GRP_WATER) ? 1 : 0) + (MapGenerator.isGrp(grp, w, h, x + 1, y - 1, MapGenerator.GRP_WATER) ? 1 : 0)
            + (MapGenerator.isGrp(grp, w, h, x - 1, y + 1, MapGenerator.GRP_WATER) ? 1 : 0) + (MapGenerator.isGrp(grp, w, h, x + 1, y + 1, MapGenerator.GRP_WATER) ? 1 : 0);
        return diag <= 1;
    }

    private stepCost(grp: number[][], w: number, h: number, x: number, y: number, mode: number): number {
        let g = grp[y][x];
        let c;
        if (g === MapGenerator.GRP_WATER) {
            if (mode !== MapGenerator.ROUTE_NORMAL) return MapGenerator.INF;
            c = 120; // bridges only when a land detour is much longer: the shore cleanups narrow them
        } else if (g === MapGenerator.GRP_FOREST) {
            c = mode === MapGenerator.ROUTE_THROUGH_FOREST ? 1 : (mode === MapGenerator.ROUTE_THROUGH_ROCK ? 6 : 12);
        } else if (g === MapGenerator.GRP_ROCK) {
            c = mode === MapGenerator.ROUTE_THROUGH_ROCK ? 1 : (mode === MapGenerator.ROUTE_THROUGH_FOREST ? 10 : 18);
        } else if (MapGenerator.groupWalk(grp, w, h, x, y)) {
            c = (mode === MapGenerator.ROUTE_THROUGH_FOREST || mode === MapGenerator.ROUTE_THROUGH_ROCK) ? 4 : 2;
        } else {
            c = 6; // open land on a shore
        }
        // Low-frequency noise so trails meander instead of running straight.
        return c + (MapGenerator.valueNoise(x * 3, y * 3, 8, this.seedForTrails) >> 8);
    }

    private seedForTrails = 0;

    /**
     * Dijkstra from any of the source cells to the target cell (target >= 0) or to any cell of targetMask.
     * Returns the path as cell indices from source to target, or null when unreachable.
     */
    private cheapestPath(grp: number[][], w: number, h: number, sources: number[], targetMask: boolean[][] | null, target: number, mode: number): number[] | null {
        let n = w * h;
        let dist = Array<number>(n).fill(0);
        let prev = Array<number>(n).fill(0);
        dist.fill(MapGenerator.INF);
        const pq = new MinHeap();
        for (const s of sources) {
            dist[s] = 0;
            prev[s] = -1;
            pq.add(s);
        }
        let found = -1;
        while (!pq.isEmpty()) {
            const key = pq.poll();
            const idx = key % CELL_KEY_BASE;
            const d = div(key, CELL_KEY_BASE);
            if (d > dist[idx]) continue;
            let x = idx % w, y = div(idx, w);
            if (idx === target || (targetMask !== null && targetMask[y][x])) { found = idx; break; }
            for (let k = 0; k < 4; k++) {
                let nx = x + MapGenerator.DX4[k], ny = y + MapGenerator.DY4[k];
                if (nx < 2 || nx > w - 3 || ny < 2 || ny > h - 3) continue;
                let sc = this.stepCost(grp, w, h, nx, ny, mode);
                if (sc >= MapGenerator.INF) continue;
                let nd = d + sc;
                let ni = ny * w + nx;
                if (nd < dist[ni]) {
                    dist[ni] = nd;
                    prev[ni] = idx;
                    pq.add(nd * CELL_KEY_BASE + ni);
                }
            }
        }
        if (found < 0) return null;
        let len = 0;
        for (let c = found; c !== -1; c = prev[c]) len++;
        let path = Array<number>(len).fill(0);
        for (let c = found, i = len - 1; c !== -1; c = prev[c], i--) path[i] = c;
        return path;
    }

    /**
     * Opens a path with the given half width (1 = 3 tiles wide). Where it runs near or across water it is widened by
     * one tile, because land next to water becomes a steep, impassable shore. Grass/sand keep their group; obstacles
     * and water become {@code fill}. Opened cells are reserved in {@link #trail} when the network is active.
     */
    private carvePath(grp: number[][], w: number, h: number, path: number[], halfW: number, fill: number, dry: boolean = false): void {
        let wet = Array<boolean>(path.length).fill(false);
        let bridge = Array<boolean>(path.length).fill(false);
        for (let i = 0; i < path.length; i++) {
            let x = path[i] % w, y = div(path[i], w);
            wet[i] = MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_WATER, 2);
            bridge[i] = grp[y][x] === MapGenerator.GRP_WATER;
        }
        for (let i = 0; i < path.length; i++) {
            let cx = path[i] % w, cy = div(path[i], w);
            // Bridges lose a tile to the shore on each side and get trimmed by the water cleanups: open them wider.
            let r = halfW + (dry ? 0 : (MapGenerator.bridgeNear(bridge, i) ? 2 : (wet[i] ? 1 : 0)));
            for (let dy = -r; dy <= r; dy++) {
                for (let dx = -r; dx <= r; dx++) {
                    if (dx * dx + dy * dy > r * r + r) continue;
                    let x = cx + dx, y = cy + dy;
                    if (x < 1 || x > w - 2 || y < 1 || y > h - 2) continue;
                    let g = grp[y][x];
                    if (g === MapGenerator.GRP_WATER && !bridge[i]) continue; // follow the shore without eating into the lake
                    if (dry && MapGenerator.hasNeighborGrp(grp, w, h, x, y, MapGenerator.GRP_WATER, 2)) continue;
                    if (g !== MapGenerator.GRP_GRASS && g !== MapGenerator.GRP_SAND) grp[y][x] = fill;
                    if (this.trail !== null) this.trail[y][x] = true;
                }
            }
        }
    }

    /** Cleanups never turn this.trail cells back into water: bridges and lakeside trails must stay open. */
    private onTrail(x: number, y: number): boolean {
        return this.trail !== null && this.trail[y][x];
    }

    private static bridgeNear(bridge: boolean[], i: number): boolean {
        for (let k = Math.max(0, i - 2); k <= Math.min(bridge.length - 1, i + 2); k++) if (bridge[k]) return true;
        return false;
    }

    private static trailFill(p: Parameters): number {
        return p.biome === GenParams.BIOME_DESERT ? MapGenerator.GRP_SAND : MapGenerator.GRP_GRASS;
    }

    /** Lists 4-connected components of cells matching {@code mask}; each entry is the component's cell indices. */
    private static components(mask: boolean[][], w: number, h: number, compId: number[][]): number[][] {
        const comps: number[][] = [];
        let buf = Array<number>(w * h).fill(0);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (!mask[y][x] || compId[y][x] !== 0) continue;
                let id = comps.length + 1;
                let head = 0, tail = 0;
                buf[tail++] = y * w + x;
                compId[y][x] = id;
                while (head < tail) {
                    let c = buf[head++];
                    let cx = c % w, cy = div(c, w);
                    for (let k = 0; k < 4; k++) {
                        let nx = cx + MapGenerator.DX4[k], ny = cy + MapGenerator.DY4[k];
                        if (nx >= 0 && nx < w && ny >= 0 && ny < h && mask[ny][nx] && compId[ny][nx] === 0) {
                            compId[ny][nx] = id;
                            buf[tail++] = ny * w + nx;
                        }
                    }
                }
                comps.push(buf.slice(0, tail));
            }
        }
        return comps;
    }

    /**
     * Main routes between bases, passages through large forests, passes over rock ranges, and links to (or filling
     * of) clearings that would otherwise be enclosed. Runs on the group grid before autotile.
     */
    private buildPathNetwork(p: Parameters, map: GeneratedMap, grp: number[][], w: number, h: number): void {
        this.trail = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        this.seedForTrails = p.seed + 9091;
        let fill = MapGenerator.trailFill(p);
        let px = map.baseX[0], py = map.baseY[0];

        // 1. Main routes from the player to every enemy (3 tiles wide), plus a second route on bigger maps.
        for (let i = 1; i < map.baseX.length; i++) {
            let path = this.cheapestPath(grp, w, h, [py * w + px], null, map.baseY[i] * w + map.baseX[i], MapGenerator.ROUTE_NORMAL);
            if (path !== null) this.carvePath(grp, w, h, path, 1, fill);
        }
        if (map.baseX.length > 1 && (w >= 64 || h >= 64)) {
            let ex = map.baseX[1], ey = map.baseY[1];
            let wx = MapGenerator.clamp(div(px + ex, 2) + (py < ey ? div(w, 5) : div(-w, 5)), 6, w - 7);
            let wy = MapGenerator.clamp(div(py + ey, 2) + (px < ex ? div(-h, 5) : div(h, 5)), 6, h - 7);
            let a = this.cheapestPath(grp, w, h, [py * w + px], null, wy * w + wx, MapGenerator.ROUTE_NORMAL);
            let b = this.cheapestPath(grp, w, h, [wy * w + wx], null, ey * w + ex, MapGenerator.ROUTE_NORMAL);
            if (a !== null) this.carvePath(grp, w, h, a, 1, fill);
            if (b !== null) this.carvePath(grp, w, h, b, 1, fill);
        }

        // 2. Passages through large forests and passes over long rock ranges.
        this.openPassages(grp, w, h, MapGenerator.GRP_FOREST, MapGenerator.ROUTE_THROUGH_FOREST, fill);
        this.openPassages(grp, w, h, MapGenerator.GRP_ROCK, MapGenerator.ROUTE_THROUGH_ROCK, fill);

        // 3. Link enclosed clearings to the network, or fill the small far ones.
        for (let pass = 0; pass < 3; pass++) {
            if (!this.linkOrFillPockets(map, grp, w, h, fill, false)) break;
        }
        for (let i = 0; i < map.baseX.length; i++) MapGenerator.carveDisk(grp, w, h, map.baseX[i], map.baseY[i], 7, MapGenerator.GRP_GRASS);
    }

    /** One crossing per obstacle block > 150 cells (two above 400); rock ranges get a pass every ~22 tiles. */
    private openPassages(grp: number[][], w: number, h: number, group: number, mode: number, fill: number): void {
        let mask = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y][x] = grp[y][x] === group;
        const comps = MapGenerator.components(mask, w, h, Array.from({ length: h }, () => Array<number>(w).fill(0)));
        for (const cells of comps) {
            if (cells.length <= 150 && !(group === MapGenerator.GRP_ROCK && cells.length > 60)) continue;
            let minX = w, minY = h, maxX = 0, maxY = 0;
            let crossed = false;
            for (const c of cells) {
                let x = c % w, y = div(c, w);
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
                if (this.trail?.[y][x]) crossed = true;
            }
            let horizontal = (maxX - minX) >= (maxY - minY);
            let span = horizontal ? maxX - minX : maxY - minY;
            const cuts: number[][] = [];
            if (group === MapGenerator.GRP_ROCK) {
                if (span < 25) continue;
                for (let at = (horizontal ? minX : minY) + 11; at <= (horizontal ? maxX : maxY) - 6; at += 22) {
                    cuts.push([horizontal ? 1 : 0, at]);
                }
            } else {
                if (crossed && cells.length <= 400) continue;
                cuts.push([horizontal ? 0 : 1, -1]);
                if (cells.length > 400) cuts.push([horizontal ? 1 : 0, -1]);
            }
            for (const cut of cuts) {
                let ends = this.crossingEnds(grp, w, h, cut[0] === 0, cut[1], minX, minY, maxX, maxY);
                if (ends === null) continue;
                let path = this.cheapestPath(grp, w, h, [ends[0]], null, ends[1], mode);
                if (path !== null) this.carvePath(grp, w, h, path, 1, fill);
            }
        }
    }

    /**
     * Picks open cells on opposite sides of a block. alongX: cross from west to east (at row {@code at}, or the middle
     * row when at < 0); otherwise from north to south.
     */
    private crossingEnds(grp: number[][], w: number, h: number, alongX: boolean, at: number, minX: number, minY: number, maxX: number, maxY: number): number[] | null {
        if (alongX) {
            let y = at >= 0 ? at : div(minY + maxY, 2);
            let a = MapGenerator.findOpen(grp, w, h, minX - 1, y, -1, 0, 8);
            let b = MapGenerator.findOpen(grp, w, h, maxX + 1, y, 1, 0, 8);
            return (a < 0 || b < 0) ? null : [a, b];
        }
        let x = at >= 0 ? at : div(minX + maxX, 2);
        let a = MapGenerator.findOpen(grp, w, h, x, minY - 1, 0, -1, 8);
        let b = MapGenerator.findOpen(grp, w, h, x, maxY + 1, 0, 1, 8);
        return (a < 0 || b < 0) ? null : [a, b];
    }

    private static findOpen(grp: number[][], w: number, h: number, x: number, y: number, dx: number, dy: number, maxSteps: number): number {
        for (let s = 0; s < maxSteps; s++, x += dx, y += dy) {
            if (x < 2 || x > w - 3 || y < 2 || y > h - 3) return -1;
            if (MapGenerator.groupWalk(grp, w, h, x, y)) return y * w + x;
        }
        return -1;
    }

    /**
     * Connects every open area that the player's area cannot reach. Areas cut off only by water are islands and stay
     * as they are (nothing is placed on them later). Returns true when something changed.
     */
    private linkOrFillPockets(map: GeneratedMap, grp: number[][], w: number, h: number, fill: number, dry: boolean): boolean {
        let walk = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) walk[y][x] = MapGenerator.groupWalk(grp, w, h, x, y);
        let compId = Array.from({ length: h }, () => Array<number>(w).fill(0));
        const comps = MapGenerator.components(walk, w, h, compId);
        let main = compId[map.baseY[0]][map.baseX[0]];
        if (main === 0) return false;
        let mainMask = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        for (const c of comps[main - 1]) mainMask[div(c, w)][c % w] = true;
        let changed = false;
        for (let i = 0; i < comps.length; i++) {
            if (i + 1 === main) continue;
            let cells = comps[i];
            let path = this.cheapestPath(grp, w, h, cells, mainMask, -1, MapGenerator.ROUTE_NO_WATER);
            if (path === null) continue; // island: separated by water only
            if (cells.length >= 30 || (cells.length >= 9 && path.length <= 10)) {
                this.carvePath(grp, w, h, path, 1, fill, dry);
            } else {
                let forest = 0, rock = 0;
                for (const c of cells) {
                    if (MapGenerator.hasNeighborGrp(grp, w, h, c % w, div(c, w), MapGenerator.GRP_FOREST, 1)) forest++;
                    if (MapGenerator.hasNeighborGrp(grp, w, h, c % w, div(c, w), MapGenerator.GRP_ROCK, 1)) rock++;
                }
                let g = rock > forest ? MapGenerator.GRP_ROCK : MapGenerator.GRP_FOREST;
                for (const c of cells) {
                    if (this.trail !== null && this.trail[div(c, w)][c % w]) continue;
                    if (dry && MapGenerator.hasNeighborGrp(grp, w, h, c % w, div(c, w), MapGenerator.GRP_WATER, 2)) continue;
                    grp[div(c, w)][c % w] = g;
                }
            }
            changed = true;
        }
        return changed;
    }

    /** Records the player's walkable area on the final tiles so deposits are only placed where they can be reached. */
    private markReachable(map: GeneratedMap, w: number, h: number): void {
        let walk = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) walk[y][x] = map.overlay[y][x] === 0;
        this.reachComp = Array.from({ length: h }, () => Array<number>(w).fill(0));
        MapGenerator.components(walk, w, h, this.reachComp);
        this.reachMain = this.reachComp[map.baseY[0]][map.baseX[0]];
    }

    private static isWaterTile(t: number): boolean {
        return (t >= 6 && t <= 8) || (t >= 25 && t <= 40) || (t >= 156 && t <= 172) || t >= 247;
    }

    /**
     * After the last tile repairs: open cells that the player cannot reach and that are not on an island (small gaps
     * left between trees, bushes or rocks) are filled with a bush, tree or boulder.
     */
    private fillDeadPockets(map: GeneratedMap, w: number, h: number): void {
        for (let pass = 0; pass < 2; pass++) {
            this.markReachable(map, w, h);
            let walk = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) walk[y][x] = map.overlay[y][x] === 0;
            const comps = MapGenerator.components(walk, w, h, Array.from({ length: h }, () => Array<number>(w).fill(0)));
            let changed = false;
            for (const cells of comps) {
                let cx0 = cells[0] % w, cy0 = div(cells[0], w);
                if (this.reachComp?.[cy0][cx0] === this.reachMain || cells.length >= 30) continue;
                let island = false;
                for (const c of cells) {
                    let x = c % w, y = div(c, w);
                    for (let dy = -1; dy <= 1 && !island; dy++) for (let dx = -1; dx <= 1; dx++) {
                        let nx = x + dx, ny = y + dy;
                        if (nx >= 0 && nx < w && ny >= 0 && ny < h && MapGenerator.isWaterTile(map.terrain[ny][nx] & 0xFF)) { island = true; break; }
                    }
                    if (island) break;
                }
                if (island) continue;
                for (const c of cells) {
                    let x = c % w, y = div(c, w);
                    if (this.trail !== null && this.trail[y][x]) continue;
                    if (this.placeObstacle(map, x, y)) changed = true;
                }
            }
            if (!changed) break;
        }
        this.markReachable(map, w, h);
    }

    /** Puts a bush, tree or boulder on plain ground (objects stand on a full grass or sand tile); false otherwise. */
    private placeObstacle(map: GeneratedMap, x: number, y: number): boolean {
        let t = map.terrain[y][x];
        if (WangTiles.solid(t, WangTiles.SAND)) {
            map.terrain[y][x] = MapGenerator.ROCK_SAND[this.nextInt(MapGenerator.ROCK_SAND.length)];
            map.overlay[y][x] = -125;
            return true;
        }
        if (!WangTiles.solid(t, WangTiles.GRASS)) return false;
        let r = this.nextInt(10);
        if (r < 6) {
            map.terrain[y][x] = MapGenerator.BUSH_TILES[this.nextInt(MapGenerator.BUSH_TILES.length)];
            map.overlay[y][x] = -126;
        } else if (r < 9) {
            map.terrain[y][x] = MapGenerator.TREE_TILES[this.nextInt(MapGenerator.TREE_TILES.length)];
            map.overlay[y][x] = -124;
        } else {
            map.terrain[y][x] = MapGenerator.ROCK_GRASS[this.nextInt(MapGenerator.ROCK_GRASS.length)];
            map.overlay[y][x] = -125;
        }
        return true;
    }

    private static carveDisk(grp: number[][], w: number, h: number, cx: number, cy: number, r: number, val: number): void {
        let r2 = r * r;
        for (let y = Math.max(1, cy - r); y <= Math.min(h - 2, cy + r); y++) {
            for (let x = Math.max(1, cx - r); x <= Math.min(w - 2, cx + r); x++) {
                let dx = x - cx, dy = y - cy;
                if (dx * dx + dy * dy <= r2) grp[y][x] = val;
            }
        }
    }

    private static hasNeighborGrp(grp: number[][], w: number, h: number, x: number, y: number, target: number, r: number): boolean {
        for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
                let nx = x + dx, ny = y + dy;
                if (nx >= 0 && nx < w && ny >= 0 && ny < h && grp[ny][nx] === target) return true;
            }
        }
        return false;
    }

    private static isGrp(grp: number[][], w: number, h: number, x: number, y: number, target: number): boolean {
        if (x < 0 || x >= w || y < 0 || y >= h) return false;
        return grp[y][x] === target;
    }

    private static clamp(v: number, lo: number, hi: number): number {
        return v < lo ? lo : (v > hi ? hi : v);
    }
}

export function generateMap(params: Parameters): GeneratedMap {
    for (const dimension of [params.width, params.height]) {
        if (!Number.isInteger(dimension) || dimension < 48 || dimension > 96) {
            throw new RangeError('Map dimensions must be integers from 48 to 96 tiles.');
        }
    }
    const ranges = [
        [params.biome, 0, 4], [params.layout, 0, 5], [params.factions, 0, 2],
        [params.resIdx, 0, 2], [params.diff, 0, 1], [params.seed, -0x80000000, 0x7fffffff],
    ];
    if (ranges.some(([value, min, max]) => !Number.isInteger(value) || value < min || value > max)) {
        throw new RangeError('Invalid map options.');
    }
    if ([...(params.baseX ?? []), ...(params.baseY ?? [])].some(value => !Number.isInteger(value))) {
        throw new RangeError('Base coordinates must be integers.');
    }
    return MapGenerator.generate(params);
}
