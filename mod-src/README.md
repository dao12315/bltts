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
