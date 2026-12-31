-- ══════════════════════════════════════════════════════════
-- MemoryBridge · Supabase schema
-- Run once in: Supabase Dashboard → SQL Editor → New query → Run
-- ══════════════════════════════════════════════════════════

-- Portal membership: which auth user belongs to which portal
create table if not exists portal_members (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  portal_code text not null,
  role        text not null default 'Family',
  name        text,
  email       text,
  created_at  timestamptz not null default now(),
  unique (user_id, portal_code)
);

-- The portal itself: all app data lives in one JSON document
create table if not exists portals (
  code       text primary key,
  name       text not null default 'My Portal',
  owner_id   uuid references auth.users(id) on delete set null,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Profiles for sign-in display (auth.users is not directly readable)
create table if not exists profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text,
  name       text,
  tfa        boolean not null default false,
  created_at timestamptz not null default now()
);
alter table profiles add column if not exists tfa boolean not null default false;

-- ── Grants for the API roles ──────────────────────────────
grant select, insert, update, delete on portals        to authenticated;
grant select, insert, update, delete on portal_members to authenticated;
grant select, insert, update, delete on profiles       to authenticated;

-- ── Row Level Security ────────────────────────────────────
alter table portal_members enable row level security;
alter table portals        enable row level security;
alter table profiles       enable row level security;

-- profiles: users see/edit only their own row
drop policy if exists "own profile" on profiles;
create policy "own profile" on profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

-- portal_members: pure access control — a user sees/manages only their own rows.
-- (The member list shown in the app lives inside the portal's JSON data.)
drop policy if exists "read own memberships" on portal_members;
drop policy if exists "join portal as self" on portal_members;
drop policy if exists "leave own membership" on portal_members;
create policy "read own memberships" on portal_members
  for select using (auth.uid() = user_id);
create policy "join portal as self" on portal_members
  for insert with check (auth.uid() = user_id);
create policy "leave own membership" on portal_members
  for delete using (auth.uid() = user_id);

-- portals: members can read + update portals they belong to;
-- any signed-in user can insert a new portal they own
drop policy if exists "members read portal" on portals;
drop policy if exists "create portal" on portals;
drop policy if exists "members update portal" on portals;
create policy "members read portal" on portals
  for select using (
    code in (select portal_code from portal_members where user_id = auth.uid())
  );
create policy "create portal" on portals
  for insert with check (auth.uid() = owner_id);
create policy "members update portal" on portals
  for update using (
    code in (select portal_code from portal_members where user_id = auth.uid())
  );

-- needed so the "join portal by invite code" lookup works
-- before the user is a member: allow reading just the code+name
create or replace function portal_invite_lookup(invite_code text)
returns table (code text, name text)
language sql security definer stable
as $$
  select code, name from portals where portals.code = upper(trim(invite_code));
$$;

grant execute on function portal_invite_lookup(text) to authenticated, anon;
