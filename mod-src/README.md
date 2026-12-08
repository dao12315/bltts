# Mod sources

Java sources for mod classes patched into `public/bolac109.jar` (the root `bolac109.jar` is kept as an identical copy).

```bash
bash mod-src/build-jar.sh   # needs a JDK: compiles with --release 8 and updates both jar copies
```

- `custommap/CustomMapBridge.java` – wraps the original bytecode bridge (renamed to `CustomMapBridgeRaw` on the first
  build) and fixes generated maps: counts spawned units/buildings and leaves the game's loading state, otherwise the
  match was won instantly.
- `custommap/CustomMapTerrain.java` – terrain of the in-game random map. `tools/PatchMapGen.java` redirects both calls
  of `CustomMapGen.generateTerrain` (new map, restoring a save) to it, so the game uses `MapGenerator` with the bases
  where `CustomMapGen` builds them. A game saved with the old generator is detected from its collision layer and keeps
  the old terrain (`generateTerrain` is made public for that).
- `stubs/f.java` – compile-only stub of the obfuscated game class; never packaged.
- `tools/RenameClass.java` – renames a class inside its own `.class` file.
- `tools/PatchMapGen.java` – the `CustomMapGen.class` bytecode patch above (only appends constants; no-op once applied).

The other `CustomMap*` classes in the jar (`Menu`, `Store`, `Config`, `Gen`) have no sources here.

The generator core in `custommap/` (`MapGenerator`, `GenParams`, `GeneratedMap`, `HabitatTable`, `WangTiles`) is
packaged into the jar and also runs on a desktop JVM with `MapValidator`, `MapRenderer` and `PassabilityAudit`.
Tiles are picked from the materials at their four corners (dual grid, see `custommap/TILES.md` section 4), so
neighbouring tiles always join. In the game trees, bushes, cliffs and boulders can never be removed, so the generator
lays out trails, forest passages and rock passes itself; `PassabilityAudit` measures that on 450 maps (reachable land,
enclosed clearings, route width, unreachable deposits) and `MapValidator` checks seams, water, bases and animals:

```bash
cd mod-src/custommap && javac -d /tmp/mapgen GenParams.java GeneratedMap.java HabitatTable.java WangTiles.java MapGenerator.java MapValidator.java PassabilityAudit.java
java -cp /tmp/mapgen PassabilityAudit 5 && java -cp /tmp/mapgen MapValidator 2
```

`TileRules.java` holds the tile adjacencies seen in the 12 original maps; it is reference data and no longer used
by the generator or the validator.

## Terrain scroll profiling

Open the web player with `?terrainPerf=1`, pan the map, then run `gameTerrainPerf()` in the browser console.
Use `?terrainPerf=legacy` to repeat the same drag with the original full redraw behavior for diagonal and multi-tile
scrolls. The game reports cumulative `modRefreshMap()` calls during touch pan, total and maximum time in milliseconds,
strip passes, full redraws and scheduled terrain tiles. The browser counts drawing commands, pixel readbacks and
pixels read across the session. Take snapshots before and after each gesture to isolate its bridge activity.

## Pixel-art palettes

`pi0` and `pi9` in the game JAR contain the tuned shoreline, foliage and unit palettes. The palette tool changes
PNG palette entries in place, preserving the indexed pixels, transparent areas and sprite coordinates. The regular
JAR build keeps these packs. To regenerate them from an original JAR with JDK 17 or newer, run:

```bash
java mod-src/tools/TuneSpritePalette.java path/to/original.jar out/palettes
jar uf public/bolac109.jar -C out/palettes pi0 -C out/palettes pi9
bash mod-src/build-jar.sh
```

## Web audio and background tabs

The MIDI engine loads on the first MIDI request or when the player explicitly enables sound. While the tab is
hidden, the emulator limits regular Java repaint requests to one per second, pauses LCD presentation and
suspends audio. Game logic and the existing local and cloud save flows continue independently of rendering.

## Online saves (Vercel)

Players sign up in the settings panel (`api/register.js`), sign in (`api/login.js`) and sync their save bundle,
including the custom map list `BLTSCustomMaps` (`api/save.js`). Accounts and saves live in Supabase: run
`supabase/schema.sql` once in Supabase → SQL Editor (it is safe to run again), then set these in Vercel →
Settings → Environment Variables and redeploy:

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | secret key `sb_secret_...` (or the legacy `service_role` key as `SUPABASE_SERVICE_ROLE_KEY`) |
| `BOLAC_INVITE_CODE` (optional) | when set, sign-up asks for this code |

Reset a password: `node scripts/hash-password.mjs "new password"`, then run the `update` shown at the end of
`supabase/schema.sql`.
