# Mod sources

Java sources for mod classes patched into `public/bolac109.jar` (the root `bolac109.jar` is kept as an identical copy).

```bash
bash mod-src/build-jar.sh   # needs a JDK: compiles with --release 8 and updates both jar copies
```

- `custommap/CustomMapBridge.java` – wraps the original bytecode bridge (renamed to `CustomMapBridgeRaw` on the first
  build) and fixes generated maps: counts spawned units/buildings and leaves the game's loading state, otherwise the
  match was won instantly.
- `stubs/f.java` – compile-only stub of the obfuscated game class; never packaged.
- `tools/RenameClass.java` – renames a class inside its own `.class` file.

The other `CustomMap*` classes in the jar have no sources here.

## Online saves (Vercel)

`api/login.js` and `api/save.js` store each account's save bundle (including the custom map list `BLTSCustomMaps`)
as `saves/<user>.json` on the `game-data` branch of the repository. Set these in Vercel → Settings → Environment
Variables, then redeploy:

| Variable | Value |
| --- | --- |
| `BOLAC_ACCOUNTS` | `user1:pass1,user2:pass2,user3:pass3` |
| `GITHUB_TOKEN` | fine-grained token, repository `dao12315/bltts`, permission *Contents: Read and write* |
| `GITHUB_REPO` (optional) | defaults to `dao12315/bltts` |
| `GITHUB_DATA_BRANCH` (optional) | defaults to `game-data` (not deployed, see `vercel.json`) |
