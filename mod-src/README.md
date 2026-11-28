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
in a Supabase table, one row per account. Create the table once in Supabase → SQL Editor:

```sql
create table if not exists public.bolac_saves (
  username   text primary key,
  bundle     jsonb not null,
  updated_at timestamptz not null default now()
);
-- No policies on purpose: only the server key used by the Vercel functions can read or write.
alter table public.bolac_saves enable row level security;
```

Then set these in Vercel → Settings → Environment Variables and redeploy:

| Variable | Value |
| --- | --- |
| `BOLAC_ACCOUNTS` | `user1:pass1,user2:pass2,user3:pass3` |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | secret key `sb_secret_...` (or the legacy `service_role` key as `SUPABASE_SERVICE_ROLE_KEY`) |
| `SUPABASE_SAVES_TABLE` (optional) | defaults to `bolac_saves` |
