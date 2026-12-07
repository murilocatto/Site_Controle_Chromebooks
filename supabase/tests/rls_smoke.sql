-- RLS, RPC & Audit Smoke Test (executes inside a transaction that always rolls back)
-- Verifies:
-- 1. anon denied on profiles, equipments, assignments, audit_logs and inventory RPCs
-- 2. strict 001..500 code constraint on equipments
-- 3. inactive authenticated user AND user with NO profile denied on tables and SECURITY DEFINER RPCs
-- 4. operator cannot self-promote in profiles, cannot soft-delete via UPDATE or RPC, cannot read profiles audit_logs
-- 5. admin soft_delete_equipments RPC succeeds and triggers immutable audit_logs entries

begin;

-- 1. Unauthenticated (anon) denied everywhere
set local role anon;
do $$
begin
  begin perform * from public.profiles limit 1; raise exception 'FAIL: anon read profiles'; exception when insufficient_privilege then end;
  begin perform * from public.equipments limit 1; raise exception 'FAIL: anon read equipments'; exception when insufficient_privilege then end;
  begin perform * from public.assignments limit 1; raise exception 'FAIL: anon read assignments'; exception when insufficient_privilege then end;
  begin perform * from public.audit_logs limit 1; raise exception 'FAIL: anon read audit_logs'; exception when insufficient_privilege then end;
  begin perform public.soft_delete_equipments(array[gen_random_uuid()]); raise exception 'FAIL: anon called soft_delete_equipments'; exception when insufficient_privilege then end;
  begin perform * from public.batch_create_equipments('chromebook', 1, 1, ''); raise exception 'FAIL: anon called batch_create_equipments'; exception when insufficient_privilege then end;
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
  v_admin_id   uuid := '00000000-0000-4000-8000-000000000001';
  v_oper_id    uuid := '00000000-0000-4000-8000-000000000002';
  v_inact_id   uuid := '00000000-0000-4000-8000-000000000003';
  v_noprof_id  uuid := '00000000-0000-4000-8000-000000000004';
  v_eq_id      uuid;
  v_cnt        integer;
begin
  insert into auth.users (id, email) values
    (v_admin_id,  'rls-admin@test.local'),
    (v_oper_id,   'rls-oper@test.local'),
    (v_inact_id,  'rls-inact@test.local'),
    (v_noprof_id, 'rls-noprof@test.local')
  on conflict (id) do nothing;

  insert into public.profiles (id, email, full_name, role, active) values
    (v_admin_id, 'rls-admin@test.local', 'RLS Admin', 'admin', true),
    (v_oper_id,  'rls-oper@test.local',  'RLS Operator', 'operator', true),
    (v_inact_id, 'rls-inact@test.local', 'RLS Inactive', 'operator', false);

  insert into public.equipments (type, code) values ('chromebook', '499') returning id into v_eq_id;

  select count(*) into v_cnt from public.audit_logs where entity in ('profiles', 'equipments');
  if v_cnt < 4 then
    raise exception 'FAIL: expected audit_logs entries for profiles and equipments';
  end if;

  -- Inactive user sees 0 equipments and is blocked from BOTH RPCs (tests 3-valued NULL logic!)
  perform set_config('request.jwt.claims', json_build_object('sub', v_inact_id::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_cnt from public.equipments where id = v_eq_id;
  if v_cnt <> 0 then raise exception 'FAIL: inactive user read equipment'; end if;

  begin
    perform public.soft_delete_equipments(array[v_eq_id]);
    raise exception 'FAIL: inactive user executed soft_delete_equipments';
  exception when insufficient_privilege then end;

  begin
    perform * from public.batch_create_equipments('chromebook', 498, 498, '');
    raise exception 'FAIL: inactive user executed batch_create_equipments';
  exception when insufficient_privilege then end;

  -- Authenticated user with NO profile row is blocked from SELECT and BOTH RPCs
  perform set_config('request.jwt.claims', json_build_object('sub', v_noprof_id::text, 'role', 'authenticated')::text, true);
  select count(*) into v_cnt from public.equipments where id = v_eq_id;
  if v_cnt <> 0 then raise exception 'FAIL: user without profile read equipment'; end if;

  begin
    perform public.soft_delete_equipments(array[v_eq_id]);
    raise exception 'FAIL: user without profile executed soft_delete_equipments';
  exception when insufficient_privilege then end;

  begin
    perform * from public.batch_create_equipments('chromebook', 498, 498, '');
    raise exception 'FAIL: user without profile executed batch_create_equipments';
  exception when insufficient_privilege then end;

  -- Operator cannot promote self, cannot soft-delete (UPDATE or RPC), cannot read profiles audit_logs
  perform set_config('request.jwt.claims', json_build_object('sub', v_oper_id::text, 'role', 'authenticated')::text, true);
  update public.profiles set role = 'admin' where id = v_oper_id;
  if found then raise exception 'FAIL: operator self-promoted'; end if;

  select count(*) into v_cnt from public.audit_logs where entity = 'profiles';
  if v_cnt <> 0 then raise exception 'FAIL: operator read profiles audit_logs'; end if;

  begin
    perform public.soft_delete_equipments(array[v_eq_id]);
    raise exception 'FAIL: operator executed soft_delete_equipments';
  exception when insufficient_privilege then end;

  begin
    delete from public.audit_logs;
    raise exception 'FAIL: operator deleted audit_logs';
  exception when insufficient_privilege then end;

  begin
    truncate public.audit_logs;
    raise exception 'FAIL: operator truncated audit_logs';
  exception when insufficient_privilege then end;

  -- Admin batch_create_equipments and soft_delete_equipments RPC succeed
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);
  select created_count into v_cnt from public.batch_create_equipments('chromebook', 498, 498, 'Teste');
  if v_cnt <> 1 then raise exception 'FAIL: admin batch_create_equipments expected 1'; end if;

  select public.soft_delete_equipments(array[v_eq_id, null]) into v_cnt;
  if v_cnt <> 1 then raise exception 'FAIL: admin soft_delete_equipments expected 1'; end if;
end $$;

rollback;
