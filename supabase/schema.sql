-- Bộ Lạc web player – online accounts & saves.
-- Run in Supabase → SQL Editor. Safe to run again: it only creates what is missing and never deletes data.
--
-- Only the Vercel functions (using the secret / service_role key) touch these tables:
-- row level security is on with no policies, so the public anon key can neither read nor write them.

-- Accounts created by /api/register. Passwords are scrypt hashes made by the server, never plain text.
create table if not exists public.bolac_accounts (
  username      text primary key
                check (username ~ '^[a-z0-9_-]{3,32}$'),
  password_hash text not null,
  created_at    timestamptz not null default now()
);

-- One save per account: the game's RecordStore files (progress + custom map list "BLTSCustomMaps").
create table if not exists public.bolac_saves (
  username   text primary key,
  bundle     jsonb not null,
  updated_at timestamptz not null default now()
);

-- Link saves to accounts so deleting an account deletes its save. NOT VALID keeps any older rows untouched
-- and only checks new writes.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bolac_saves_username_fkey') then
    alter table public.bolac_saves
      add constraint bolac_saves_username_fkey
      foreign key (username) references public.bolac_accounts (username) on delete cascade not valid;
  end if;
end $$;

alter table public.bolac_accounts enable row level security;
alter table public.bolac_saves enable row level security;

-- The Vercel functions use the secret key, i.e. the service_role. Projects that do not auto-grant new tables to
-- the Data API roles need this explicitly; anon and authenticated get nothing.
grant select, insert, update, delete on public.bolac_accounts, public.bolac_saves to service_role;

-- ---------------------------------------------------------------------------
-- Admin snippets (run on their own when needed):
--
-- List accounts and when they last saved:
--   select a.username, a.created_at, s.updated_at as last_save
--     from public.bolac_accounts a left join public.bolac_saves s using (username)
--    order by a.created_at desc;
--
-- Reset a password (keeps the save): generate the hash with `node scripts/hash-password.mjs "new password"`, then
--   update public.bolac_accounts set password_hash = '<printed hash>' where username = 'ten_tai_khoan';
--
-- Delete an account and its save:
--   delete from public.bolac_accounts where username = 'ten_tai_khoan';
