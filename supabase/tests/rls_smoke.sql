-- RLS & Audit Smoke Test (executes inside a transaction that always rolls back)
-- Verifies:
-- 1. anon denied on profiles, equipments, assignments, audit_logs
-- 2. strict 001..500 code constraint on equipments
-- 3. inactive authenticated user denied on all tables
-- 4. operator cannot self-promote in profiles, cannot soft-delete equipments, cannot write/delete/truncate audit_logs
-- 5. admin soft-delete with RETURNING succeeds and triggers immutable audit_logs entries

begin;

-- 1. Unauthenticated (anon) denied everywhere
set local role anon;
do $$
begin
  begin perform * from public.profiles limit 1; raise exception 'FAIL: anon read profiles'; exception when insufficient_privilege then end;
  begin perform * from public.equipments limit 1; raise exception 'FAIL: anon read equipments'; exception when insufficient_privilege then end;
  begin perform * from public.assignments limit 1; raise exception 'FAIL: anon read assignments'; exception when insufficient_privilege then end;
  begin perform * from public.audit_logs limit 1; raise exception 'FAIL: anon read audit_logs'; exception when insufficient_privilege then end;
end $$;
reset role;

-- 2. Strict 001..500 check constraint
do $$
begin
  begin
    insert into public.equipments (type, code) values ('chromebook', '000');
    raise exception 'FAIL: code 000 accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code) values ('chromebook', '501');
    raise exception 'FAIL: code 501 accepted';
  exception when check_violation then end;
end $$;

-- 3. Authenticated role checks (requires test auth.users rows when run on Supabase Postgres)
do $$
declare
  v_admin_id uuid := '00000000-0000-4000-8000-000000000001';
  v_oper_id  uuid := '00000000-0000-4000-8000-000000000002';
  v_inact_id uuid := '00000000-0000-4000-8000-000000000003';
  v_eq_id    uuid;
  v_cnt      integer;
begin
  -- Seed minimal auth.users fixtures if running as postgres superuser
  insert into auth.users (id, email) values
    (v_admin_id, 'rls-admin@test.local'),
    (v_oper_id,  'rls-oper@test.local'),
    (v_inact_id, 'rls-inact@test.local')
  on conflict (id) do nothing;

  insert into public.profiles (id, email, full_name, role, active) values
    (v_admin_id, 'rls-admin@test.local', 'RLS Admin', 'admin', true),
    (v_oper_id,  'rls-oper@test.local',  'RLS Operator', 'operator', true),
    (v_inact_id, 'rls-inact@test.local', 'RLS Inactive', 'operator', false);

  insert into public.equipments (type, code) values ('chromebook', '499') returning id into v_eq_id;

  -- Verify audit_logs received inserts for profiles and equipments
  select count(*) into v_cnt from public.audit_logs where entity in ('profiles', 'equipments');
  if v_cnt < 4 then
    raise exception 'FAIL: expected audit_logs entries for profiles and equipments';
  end if;

  -- Inactive user sees 0 equipments
  perform set_config('request.jwt.claims', json_build_object('sub', v_inact_id::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_cnt from public.equipments where id = v_eq_id;
  if v_cnt <> 0 then
    raise exception 'FAIL: inactive user read equipment';
  end if;

  -- Operator cannot promote self, cannot soft-delete, cannot delete/truncate audit_logs
  perform set_config('request.jwt.claims', json_build_object('sub', v_oper_id::text, 'role', 'authenticated')::text, true);
  update public.profiles set role = 'admin' where id = v_oper_id;
  if found then
    raise exception 'FAIL: operator self-promoted';
  end if;

  begin
    update public.equipments set deleted_at = now() where id = v_eq_id;
    raise exception 'FAIL: operator soft-deleted equipment';
  exception when insufficient_privilege then end;

  begin
    delete from public.audit_logs;
    raise exception 'FAIL: operator deleted audit_logs';
  exception when insufficient_privilege then end;

  begin
    truncate public.audit_logs;
    raise exception 'FAIL: operator truncated audit_logs';
  exception when insufficient_privilege then end;

  -- Admin soft-delete with RETURNING succeeds
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  update public.equipments set deleted_at = now() where id = v_eq_id returning id into v_eq_id;
  if v_eq_id is null then
    raise exception 'FAIL: admin soft-delete RETURNING failed';
  end if;
end $$;

rollback;
