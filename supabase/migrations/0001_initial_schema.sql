-- Anglo ChromeControl v1 - Initial Schema, RLS (deny-by-default), Audit Triggers & Private Storage
-- Apply in Supabase SQL Editor or via Supabase CLI migrations.

create extension if not exists pgcrypto;

-- 1. Staff Profiles (linked to auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role text not null check (role in ('admin', 'operator')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Equipments (strict 001..500 codes, soft delete, optimistic locking version)
create table if not exists public.equipments (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('chromebook', 'charger')),
  code text not null check (code ~ '^(00[1-9]|0[1-9][0-9]|[1-4][0-9]{2}|500)$'),
  tag text generated always as (
    case when type = 'chromebook' then 'CB-' || code else 'CAR-' || code end
  ) stored,
  status text not null default 'available' check (
    status in ('available', 'fixed_in_use', 'reserve_in_use', 'maintenance')
  ),
  notes text not null default '',
  version integer not null default 1 check (version >= 1),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists equipments_active_type_code_uidx
  on public.equipments (type, code)
  where deleted_at is null;

-- 3. Assignments (custody records with private media paths, quick-delivery support and idempotency)
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipments(id),
  charger_id uuid references public.equipments(id),
  linked_fixed_equipment_id uuid references public.equipments(id),
  borrower_name text not null check (char_length(trim(borrower_name)) between 2 and 120),
  ra text not null default '' check (char_length(ra) <= 40),
  class_or_sector text not null default '' check (char_length(class_or_sector) <= 80),
  profile_type text not null default '' check (profile_type in ('student', 'teacher', 'staff', '')),
  mode text not null check (mode in ('fixed', 'reserve')),
  active boolean not null default true,
  photo_path text,
  signature_path text,
  signature_timestamp timestamptz,
  notes text not null default '',
  delivered_by uuid not null references auth.users(id),
  returned_at timestamptz,
  retention_expires_at timestamptz,
  client_mutation_id uuid unique,
  version integer not null default 1 check (version >= 1),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assignments_equipment_active_idx
  on public.assignments (equipment_id)
  where active = true and deleted_at is null;

create index if not exists assignments_charger_active_idx
  on public.assignments (charger_id)
  where active = true and deleted_at is null and charger_id is not null;

-- 4. Immutable Server-Side Audit Log
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  actor_email text,
  entity text not null,
  entity_id uuid not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'SOFT_DELETE')),
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

-- 5. Security Helper Functions (explicit search_path with pg_temp last)
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role
  from public.profiles
  where id = auth.uid()
    and active = true
  limit 1;
$$;

create or replace function public.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and active = true
  );
$$;

create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_user_role() = 'admin', false);
$$;

-- 6. Version, updated_at and immutability triggers
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.bump_version_and_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

create or replace function public.prevent_delivered_by_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.delivered_by is distinct from old.delivered_by then
    raise exception 'delivered_by is immutable after creation' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_equipments_version on public.equipments;
create trigger trg_equipments_version
  before update on public.equipments
  for each row execute function public.bump_version_and_updated_at();

drop trigger if exists trg_assignments_version on public.assignments;
create trigger trg_assignments_version
  before update on public.assignments
  for each row execute function public.bump_version_and_updated_at();

drop trigger if exists trg_assignments_immutable_delivered_by on public.assignments;
create trigger trg_assignments_immutable_delivered_by
  before update on public.assignments
  for each row execute function public.prevent_delivered_by_change();

-- 7. Automatic Immutable Audit Trigger (supports tables with or without deleted_at)
create or replace function public.record_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text;
  v_actor_email text;
  v_old_json jsonb;
  v_new_json jsonb;
begin
  select email into v_actor_email
  from public.profiles
  where id = auth.uid();

  v_new_json := pg_catalog.to_jsonb(new);

  if tg_op = 'INSERT' then
    v_action := 'INSERT';
    insert into public.audit_logs (actor_id, actor_email, entity, entity_id, action, before_data, after_data)
    values (auth.uid(), v_actor_email, tg_table_name, new.id, v_action, null, v_new_json);
    return new;
  elsif tg_op = 'UPDATE' then
    v_old_json := pg_catalog.to_jsonb(old);
    if (v_old_json->>'deleted_at') is null and (v_new_json->>'deleted_at') is not null then
      v_action := 'SOFT_DELETE';
    else
      v_action := 'UPDATE';
    end if;
    insert into public.audit_logs (actor_id, actor_email, entity, entity_id, action, before_data, after_data)
    values (auth.uid(), v_actor_email, tg_table_name, new.id, v_action, v_old_json, v_new_json);
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_profiles_audit on public.profiles;
create trigger trg_profiles_audit
  after insert or update on public.profiles
  for each row execute function public.record_audit_log();

drop trigger if exists trg_equipments_audit on public.equipments;
create trigger trg_equipments_audit
  after insert or update on public.equipments
  for each row execute function public.record_audit_log();

drop trigger if exists trg_assignments_audit on public.assignments;
create trigger trg_assignments_audit
  after insert or update on public.assignments
  for each row execute function public.record_audit_log();

-- 8. Row Level Security & Least-Privilege Grants (DENY BY DEFAULT)
alter table public.profiles enable row level security;
alter table public.profiles force row level security;

alter table public.equipments enable row level security;
alter table public.equipments force row level security;

alter table public.assignments enable row level security;
alter table public.assignments force row level security;

alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;

-- Revoke broad default privileges (including TRUNCATE/DELETE which bypass or break audit trail)
revoke all on public.profiles, public.equipments, public.assignments, public.audit_logs from public, anon, authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.equipments to authenticated;
grant select, insert, update on public.assignments to authenticated;
grant select on public.audit_logs to authenticated;

-- Policies: profiles
drop policy if exists "profiles_select_self_or_admin" on public.profiles;
create policy "profiles_select_self_or_admin"
  on public.profiles for select
  to authenticated
  using ((id = auth.uid() and active = true) or public.is_active_admin());

drop policy if exists "profiles_admin_insert" on public.profiles;
create policy "profiles_admin_insert"
  on public.profiles for insert
  to authenticated
  with check (public.is_active_admin());

drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update"
  on public.profiles for update
  to authenticated
  using (public.is_active_admin())
  with check (public.is_active_admin());

-- Policies: equipments (admin can see soft-deleted rows so UPDATE ... RETURNING succeeds)
drop policy if exists "equipments_staff_select" on public.equipments;
create policy "equipments_staff_select"
  on public.equipments for select
  to authenticated
  using (public.is_active_staff() and (deleted_at is null or public.is_active_admin()));

drop policy if exists "equipments_staff_insert" on public.equipments;
create policy "equipments_staff_insert"
  on public.equipments for insert
  to authenticated
  with check (public.is_active_staff() and deleted_at is null);

drop policy if exists "equipments_staff_update" on public.equipments;
create policy "equipments_staff_update"
  on public.equipments for update
  to authenticated
  using (public.is_active_staff() and deleted_at is null)
  with check (
    public.is_active_staff()
    and (deleted_at is null or public.is_active_admin())
  );

-- Policies: assignments (admin can see soft-deleted rows so UPDATE ... RETURNING succeeds)
drop policy if exists "assignments_staff_select" on public.assignments;
create policy "assignments_staff_select"
  on public.assignments for select
  to authenticated
  using (public.is_active_staff() and (deleted_at is null or public.is_active_admin()));

drop policy if exists "assignments_staff_insert" on public.assignments;
create policy "assignments_staff_insert"
  on public.assignments for insert
  to authenticated
  with check (
    public.is_active_staff()
    and deleted_at is null
    and delivered_by = auth.uid()
  );

drop policy if exists "assignments_staff_update" on public.assignments;
create policy "assignments_staff_update"
  on public.assignments for update
  to authenticated
  using (public.is_active_staff() and deleted_at is null)
  with check (
    public.is_active_staff()
    and (deleted_at is null or public.is_active_admin())
  );

-- Policies: audit_logs (strictly read-only for active staff; profiles audit restricted to admin)
drop policy if exists "audit_logs_staff_select" on public.audit_logs;
create policy "audit_logs_staff_select"
  on public.audit_logs for select
  to authenticated
  using (
    public.is_active_staff()
    and (entity <> 'profiles' or public.is_active_admin())
  );

-- 9. Private Storage Bucket for Custody Media (Photos & Signatures - LGPD)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'custody-media',
  'custody-media',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "custody_media_staff_select" on storage.objects;
create policy "custody_media_staff_select"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'custody-media' and public.is_active_staff());

drop policy if exists "custody_media_staff_insert" on storage.objects;
create policy "custody_media_staff_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'custody-media' and public.is_active_staff());

drop policy if exists "custody_media_admin_delete" on storage.objects;
create policy "custody_media_admin_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'custody-media' and public.is_active_admin());
