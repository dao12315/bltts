import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as tiles from '../src/bolac-port/wangTiles.ts';
import { fromShape } from '../src/bolac-port/genParams.ts';
import { generateMap } from '../src/bolac-port/mapGenerator.ts';
import { customMapParams, matchesSavedMap, prepareCustomTerrain } from '../src/bolac-port/customMapTerrain.ts';
import { clampHealthSegments, clampTextX, screenGeometry } from '../src/bolac-port/layout.ts';
import * as habitat from '../src/bolac-port/habitatTable.ts';
import { customMapSize, displayMapCode, packCustomMap, unpackCustomMap } from '../src/bolac-port/customMapConfig.ts';
import { appendMapTrailer, decodeMapList, encodeMapList, rememberMap, splitMapTrailer } from '../src/bolac-port/customMapStore.ts';

const jar = fileURLToPath(new URL('../public/bolac109.jar', import.meta.url));
const j2me = fileURLToPath(new URL('../public/runtime/freej2me-web.jar', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'verify-wang-tiles-'));
let expected;
try {
  const reference = join(folder, 'WangTilesReference.java');
  writeFileSync(reference, `
import java.util.Arrays;
import java.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;

class WangTilesReference {
    static String grid(byte[][] grid) {
        int width = grid[0].length;
        byte[] flat = new byte[width * grid.length];
        for (int row = 0; row < grid.length; row++) System.arraycopy(grid[row], 0, flat, row * width, width);
        return Base64.getEncoder().encodeToString(flat);
    }

    static void reference(int shape, int biome, int layout, int factions, int resources, int difficulty, int seed, boolean fixed) {
        GenParams p = GenParams.fromShape(shape, biome, layout, factions, resources, difficulty, seed);
        if (fixed) {
            p.baseX = new int[]{9, p.width - 10, 11, p.width - 12};
            p.baseY = new int[]{p.height - 10, 11, 12, p.height - 13};
        }
        GeneratedMap map = MapGenerator.generate(p);
        System.out.println("map|" + Arrays.toString(new int[]{shape, biome, layout, factions, resources, difficulty, seed})
                + "|" + Arrays.toString(p.baseX) + "|" + Arrays.toString(p.baseY)
                + "|" + Arrays.toString(WangTiles.countSeams(map.terrain, map.w, map.h))
                + "|" + grid(map.terrain) + "|" + grid(map.overlay) + "|" + grid(map.habitat)
                + "|" + Arrays.toString(map.baseX) + "|" + Arrays.toString(map.baseY)
                + "|" + Arrays.deepToString(map.deposits.toArray()) + "|" + Arrays.deepToString(map.animals.toArray())
                + "|" + map.grazingMeadows);
    }

    public static void main(String[] args) throws Exception {
        for (int mask = 0; mask < 16; mask++) {
            System.out.println("mask|" + Arrays.toString(WangTiles.sandTiles(mask)) + "|" + Arrays.toString(WangTiles.waterTiles(mask)));
        }
        for (int tile = 0; tile < 256; tile++) {
            int corners = WangTiles.corners(tile);
            System.out.println("tile|" + corners + "|" + WangTiles.nw(corners) + "|" + WangTiles.ne(corners)
                    + "|" + WangTiles.se(corners) + "|" + WangTiles.sw(corners) + "|" + WangTiles.solid(tile, 0)
                    + "|" + WangTiles.solid(tile, 1) + "|" + WangTiles.solid(tile, 2) + "|" + WangTiles.corners((byte) tile));
        }
        for (int biome = 0; biome < 5; biome++) {
            for (int layout = 0; layout < 6; layout++) {
                reference(GenParams.SHAPE_64X64, biome, layout, 1, 1, 0, 4242 + biome * 100 + layout, false);
            }
        }
        int[] seeds = {0, -1, Integer.MIN_VALUE, Integer.MAX_VALUE, 918273, 5317, -197};
        for (int shape = 0; shape < seeds.length; shape++) {
            reference(shape, shape % 5, shape % 6, shape % 3, (shape + 1) % 3, shape % 2, seeds[shape], false);
        }
        reference(GenParams.SHAPE_96X64, GenParams.BIOME_JUNGLE, GenParams.LAYOUT_SPLIT_RIVER, 2, 2, 1, 703, true);
        for (int biome = -1; biome <= 5; biome++) {
            for (int kind = -1; kind <= 3; kind++) {
                StringBuilder allowed = new StringBuilder();
                for (int habitat = 0; habitat < 8; habitat++) allowed.append(HabitatTable.isAllowed(biome, kind, habitat) ? '1' : '0');
                System.out.println("habitat|" + biome + "|" + kind + "|" + allowed + "|" + HabitatTable.meatValue(kind)
                        + "|" + HabitatTable.isHerbivore(kind) + "|" + HabitatTable.isPredator(kind)
                        + "|" + HabitatTable.minGrazingMeadows(biome) + "|" + HabitatTable.maxWaterDistForBiome(biome));
            }
        }
        java.lang.reflect.Method terrainParams = CustomMapTerrain.class.getDeclaredMethod("params",
                CustomMapConfig.class, int.class, int.class, int.class, int.class, int[].class, int[].class);
        terrainParams.setAccessible(true);
        for (int seed : new int[]{0, -1, 73, Integer.MIN_VALUE, Integer.MAX_VALUE}) {
            CustomMapConfig config = new CustomMapConfig();
            config.seed = seed;
            config.biome = 3;
            config.factions = 1;
            config.resIdx = 2;
            config.diff = 1;
            GenParams p = (GenParams)terrainParams.invoke(null, config, 96, 48, 12, 37, new int[]{32, 71}, new int[]{15, 24});
            System.out.println("params|" + seed + "|" + p.seed + "|" + p.layout
                    + "|" + Arrays.toString(p.baseX) + "|" + Arrays.toString(p.baseY));
        }
        java.lang.reflect.Field screenWidth = ModScreen.class.getDeclaredField("W");
        java.lang.reflect.Field screenHeight = ModScreen.class.getDeclaredField("H");
        screenWidth.setAccessible(true);
        screenHeight.setAccessible(true);
        for (int[] dimensions : new int[][]{{240, 320}, {608, 352}, {320, 240}, {2200, 2200}}) {
            int w = dimensions[0], h = dimensions[1];
            screenWidth.setInt(null, w);
            screenHeight.setInt(null, h);
            for (int x : new int[]{-2, 4, 180, w}) {
                for (int span : new int[]{0, 8, w - 9, w}) {
                    System.out.println("layout|" + w + "|" + h + "|" + x + "|" + span + "|"
                            + Arrays.toString(new int[]{ModScreen.cols(), ModScreen.rows0(), ModScreen.initViewH(),
                            ModScreen.bufW(), ModScreen.bufH(), ModScreen.menuOx(), ModScreen.menuOy(), TextLayout.clamp(x, span)}));
                }
            }
        }
        for (int value = -2; value <= 10; value++) System.out.println("health|" + value + "|" + HealthBarSize.clamp(value));
        for (int bits : new int[]{0, 409, 1023, -1, 506}) {
            for (int seed : new int[]{0, -1, 12345}) {
                CustomMapConfig c = CustomMapConfig.unpack(bits, seed);
                System.out.println("config|" + bits + "|" + seed + "|" + c.pack() + "|" + c.width() + "|" + c.displayCode());
                CustomMapGen.activeConfig = c;
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                output.write(new byte[]{10, 20, 30});
                CustomMapStore.afterSave(output, 1);
                byte[] saved = output.toByteArray();
                byte[] rest = CustomMapStore.beforeLoad(saved, 1);
                System.out.println("trailer|" + bits + "|" + seed + "|" + Base64.getEncoder().encodeToString(saved)
                        + "|" + Base64.getEncoder().encodeToString(rest) + "|" + CustomMapGen.pendingRestore.pack());
            }
        }
        ByteArrayOutputStream list = new ByteArrayOutputStream();
        DataOutputStream records = new DataOutputStream(list);
        records.writeShort(2);
        for (int bits : new int[]{1023, 409}) {
            CustomMapConfig c = CustomMapConfig.unpack(bits, -371);
            records.writeInt(c.pack());
            records.writeInt(c.seed);
        }
        System.out.println("list|" + Base64.getEncoder().encodeToString(list.toByteArray()));
    }
}
`);
  const separator = process.platform === 'win32' ? ';' : ':';
  const result = spawnSync('java', ['--class-path', [jar, j2me].join(separator), reference], {
    encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  expected = result.stdout;
} finally {
  rmSync(join(folder, 'WangTilesReference.java'), { force: true });
  rmdirSync(folder);
}

let mask = 0;
let tile = 0;
let maps = 0;
let otherChecks = 0;
for (const line of expected.trim().split(/\r?\n/)) {
  const [kind, ...values] = line.split('|');
  switch (kind) {
    case 'mask':
      assert.deepEqual(tiles.sandTiles(mask), JSON.parse(values[0]), `Sand mask ${mask}`);
      assert.deepEqual(tiles.waterTiles(mask), JSON.parse(values[1]), `Water mask ${mask}`);
      mask++;
      break;
    case 'tile': {
      const packed = tiles.corners(tile);
      assert.deepEqual([
        packed, tiles.northWest(packed), tiles.northEast(packed),
        tiles.southEast(packed), tiles.southWest(packed), tiles.solid(tile, tiles.GRASS),
        tiles.solid(tile, tiles.SAND), tiles.solid(tile, tiles.WATER), tiles.corners((tile << 24) >> 24),
      ], values.map(value => JSON.parse(value)), `Tile ${tile}`);
      tile++;
      break;
    }
    case 'map': {
      const params = fromShape(...JSON.parse(values[0]));
      params.baseX = JSON.parse(values[1]);
      params.baseY = JSON.parse(values[2]);
      const map = generateMap(params);
      for (const [index, grid] of [map.terrain, map.overlay, map.habitat].entries()) {
        const expected = Buffer.from(values[4 + index], 'base64');
        const actual = Buffer.concat(grid.map(row => Buffer.from(row.buffer, row.byteOffset, row.byteLength)));
        const mismatch = actual.findIndex((value, i) => value !== expected[i]);
        assert.equal(actual.length, expected.length, `Map ${maps} grid ${index} length`);
        assert.equal(mismatch, -1, `Map ${maps} grid ${index}, seed ${params.seed}, tile ${mismatch}`);
      }
      assert.deepEqual(tiles.countSeams(map.terrain, map.w, map.h), JSON.parse(values[3]), `Map ${maps} seams`);
      assert.deepEqual([map.baseX, map.baseY, map.deposits, map.animals, map.grazingMeadows],
        values.slice(7).map(value => JSON.parse(value)), `Map ${maps} metadata`);
      maps++;
      break;
    }
    case 'habitat': {
      const biome = Number(values[0]), kind = Number(values[1]);
      const allowed = Array.from({ length: 8 }, (_, cell) => Number(habitat.isAllowed(biome, kind, cell))).join('');
      assert.equal(allowed, values[2]);
      assert.deepEqual([
        habitat.meatValue(kind), habitat.isHerbivore(kind), habitat.isPredator(kind),
        habitat.minGrazingMeadows(biome), habitat.maxWaterDistForBiome(biome),
      ], values.slice(3).map(value => JSON.parse(value)));
      otherChecks++;
      break;
    }
    case 'params': {
      const params = customMapParams(
        { seed: Number(values[0]), biome: 3, factions: 1, resIdx: 2, diff: 1 }, 96, 48,
        [12, 37], [[32, 15], [71, 24]],
      );
      assert.deepEqual([params.seed, params.layout, params.baseX, params.baseY],
        values.slice(1).map(value => JSON.parse(value)));
      otherChecks++;
      break;
    }
    case 'layout': {
      const [width, height, x, span] = values.slice(0, 4).map(Number);
      const screen = screenGeometry(width, height);
      assert.deepEqual([
        screen.columns, screen.rows, screen.viewHeight, screen.bufferWidth, screen.bufferHeight,
        screen.menuOffsetX, screen.menuOffsetY, clampTextX(x, span, width),
      ], JSON.parse(values[4]));
      otherChecks++;
      break;
    }
    case 'health':
      assert.equal(clampHealthSegments(Number(values[0])), Number(values[1]));
      otherChecks++;
      break;
    case 'config': {
      const [bits, seed, packed, width, code] = values.map(Number);
      const config = unpackCustomMap(bits, seed);
      assert.deepEqual([packCustomMap(config), customMapSize(config.sizeIdx), displayMapCode(config.seed)],
        [packed, width, code]);
      otherChecks++;
      break;
    }
    case 'trailer': {
      const config = unpackCustomMap(Number(values[0]), Number(values[1]));
      const raw = Uint8Array.of(10, 20, 30);
      const saved = appendMapTrailer(raw, 1, config);
      assert.equal(Buffer.from(saved).toString('base64'), values[2]);
      const { payload, config: restored } = splitMapTrailer(saved, 1);
      assert.equal(Buffer.from(payload).toString('base64'), values[3]);
      assert.equal(packCustomMap(restored), Number(values[4]));
      assert.deepEqual(restored, config);
      assert.equal(splitMapTrailer(saved, 0).config, null);
      assert.equal(splitMapTrailer(saved.subarray(0, -1), 1).config, null);
      otherChecks++;
      break;
    }
    case 'list': {
      const configs = [1023, 409].map(bits => unpackCustomMap(bits, -371));
      const expected = Buffer.from(values[0], 'base64');
      assert.deepEqual(decodeMapList(expected), configs);
      assert.equal(Buffer.from(encodeMapList(configs)).toString('base64'), values[0]);
      assert.deepEqual(decodeMapList(expected.subarray(0, -1)), configs.slice(0, 1));
      assert.deepEqual(rememberMap(configs, configs[1]), configs.slice().reverse());
      otherChecks++;
      break;
    }
    default:
      throw new Error(`Unexpected reference output: ${line}`);
  }
}

assert.deepEqual([mask, tile, maps], [16, 256, 38]);
assert.equal(otherChecks, 148);
assert.throws(() => tiles.sandTiles(16), RangeError);
assert.throws(() => tiles.countSeams([new Uint8Array(1)], 2, 1), RangeError);
assert.throws(() => generateMap({ ...fromShape(), width: 0 }), RangeError);
const prepared = prepareCustomTerrain(fromShape());
assert.equal(prepared.kind, 'generated');
assert(matchesSavedMap(prepared.map, prepared.map.overlay));
assert(matchesSavedMap(prepared.map, prepared.map.overlay.map(row => Uint8Array.from(row))));
assert.equal(prepareCustomTerrain(fromShape(), []).kind, 'legacy-terrain-required');
for (const [, x, y] of prepared.map.deposits) assert.equal(prepared.collision[y][x], 0);
console.log(`Matched bolac109.jar across ${mask} corner masks, ${tile} tile values, ${maps} generated maps and ${otherChecks} additional checks.`);
