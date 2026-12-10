-- RLS, RPC & Audit Smoke Test (executes inside a transaction that always rolls back)
-- Verifies:
-- 1. anon denied on profiles, equipments, assignments, audit_logs and inventory/delivery RPCs
-- 2. free alphanumeric code constraint on equipments (ADR 0002)
-- 3. inactive authenticated user AND user with NO profile denied on tables and SECURITY DEFINER RPCs
-- 4. operator cannot self-promote in profiles, cannot soft-delete via UPDATE or RPC, cannot read profiles audit_logs
-- 5. operator can execute delivery, return, maintenance & update RPCs with 40001 optimistic locking and path validation
-- 6. operator is blocked (42501) from soft_delete_assignment, purge_expired_custody_media and anonymize_returned_assignment
-- 7. admin soft_delete_equipments, soft_delete_assignment, anonymize_returned_assignment and purge_expired_custody_media succeed
-- 8. 0008 RPCs: anon denied, operator can import/edit equipment (40001 optimistic lock) but denied soft_delete_returned_assignments, admin cleanup protects active contracts & preserves equipment status
-- 9. Operators keep their AAL1 workflows. Admin sessions need a signed AAL2 claim for custody and administrator actions.
-- 10. Operators cannot bypass the serialized delivery entry point.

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
  begin perform public.deliver_equipment('reserve', '001', null, 'Anon Teste'); raise exception 'FAIL: anon called deliver_equipment'; exception when insufficient_privilege then end;
  begin perform public.deliver_equipment('fixed', '001', null, 'Anon Teste', '', '', '', 'fixed_kit', null, '', null, null, null, null, null, null, true, 'v1.0'); raise exception 'FAIL: anon called deliver_equipment 18-param'; exception when insufficient_privilege then end;
  begin perform public.return_equipment(gen_random_uuid(), true, null); raise exception 'FAIL: anon called return_equipment'; exception when insufficient_privilege then end;
  begin perform public.return_equipment(gen_random_uuid(), true, null, 'good', true, '', true, 'v2.0', null, null, true); raise exception 'FAIL: anon called return_equipment 11-param'; exception when insufficient_privilege then end;
  begin perform public.send_to_maintenance(gen_random_uuid(), 'Teste', null); raise exception 'FAIL: anon called send_to_maintenance'; exception when insufficient_privilege then end;
  begin perform public.finish_maintenance(gen_random_uuid(), true, null); raise exception 'FAIL: anon called finish_maintenance'; exception when insufficient_privilege then end;
  begin perform * from public.update_assignment_details(gen_random_uuid(), 'Anon Teste'); raise exception 'FAIL: anon called update_assignment_details'; exception when insufficient_privilege then end;
  begin perform public.soft_delete_assignment(gen_random_uuid()); raise exception 'FAIL: anon called soft_delete_assignment'; exception when insufficient_privilege then end;
  begin perform public.purge_expired_custody_media(); raise exception 'FAIL: anon called purge_expired_custody_media'; exception when insufficient_privilege then end;
  begin perform public.anonymize_returned_assignment(gen_random_uuid()); raise exception 'FAIL: anon called anonymize_returned_assignment'; exception when insufficient_privilege then end;
  begin perform public.normalize_equipment_code('ab12'); raise exception 'FAIL: anon called normalize_equipment_code'; exception when insufficient_privilege then end;
  begin perform public.is_valid_equipment_code('AB12'); raise exception 'FAIL: anon called is_valid_equipment_code'; exception when insufficient_privilege then end;
  begin perform * from public.soft_delete_returned_assignments(array[gen_random_uuid()]); raise exception 'FAIL: anon called soft_delete_returned_assignments'; exception when insufficient_privilege then end;
  begin perform public.update_equipment_details(gen_random_uuid(), '', '', null); raise exception 'FAIL: anon called update_equipment_details'; exception when insufficient_privilege then end;
  begin perform * from public.import_equipments_batch('[{"type":"chromebook","code":"ANON1"}]'::jsonb); raise exception 'FAIL: anon called import_equipments_batch'; exception when insufficient_privilege then end;
end $$;
reset role;

-- 2. Free alphanumeric code check constraint (accepts NXH8YAL001, 1024; rejects empty, -5, =CMD, >40 chars)
do $$
begin
  insert into public.equipments (type, code, wmac) values ('chromebook', 'NXH8YAL001', 'AA:BB:CC:DD:EE:FF');
  insert into public.equipments (type, code) values ('chromebook', '1024');

  begin
    insert into public.equipments (type, code, wmac) values ('chromebook', 'WMAC41', repeat('A', 41));
    raise exception 'FAIL: >40 chars wmac accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code, wmac) values ('chromebook', 'WMACBAD1', '-BAD');
    raise exception 'FAIL: leading hyphen wmac accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code, wmac) values ('chromebook', 'WMACBAD2', '=CMD');
    raise exception 'FAIL: formula leading wmac accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code, wmac) values ('chromebook', 'WMACBAD3', 'AA..BB');
    raise exception 'FAIL: traversal sequence .. wmac accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code, wmac) values ('chromebook', 'WMACBAD4', 'aa:bb');
    raise exception 'FAIL: unnormalized lowercase wmac accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code) values ('chromebook', '');
    raise exception 'FAIL: empty code accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code) values ('chromebook', '-5');
    raise exception 'FAIL: leading hyphen code accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code) values ('chromebook', '=CMD');
    raise exception 'FAIL: formula leading code accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code) values ('chromebook', repeat('A', 41));
    raise exception 'FAIL: >40 chars code accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code) values ('chromebook', 'A/../B');
    raise exception 'FAIL: path traversal sequence .. accepted';
  exception when check_violation then end;

  begin
    insert into public.equipments (type, code) values ('chromebook', 'lowercase123');
    raise exception 'FAIL: unnormalized lowercase code accepted';
  exception when check_violation then end;
end $$;

-- 3. Authenticated role checks (requires test auth.users rows when run on Supabase Postgres)
do $$
declare
  v_admin_id      uuid := '00000000-0000-4000-8000-000000000001';
  v_oper_id       uuid := '00000000-0000-4000-8000-000000000002';
  v_inact_id      uuid := '00000000-0000-4000-8000-000000000003';
  v_noprof_id     uuid := '00000000-0000-4000-8000-000000000004';
  v_eq_id         uuid;
  v_fixed_eq_id   uuid;
  v_res_eq_id     uuid;
  v_charger_id    uuid;
  v_fixed_asg_id  uuid;
  v_res_asg_id    uuid;
  v_extra_asg_id  uuid;
  v_contract_asg_id uuid;
  v_cleanup_eq_id uuid;
  v_cleanup_asg_id uuid;
  v_imp_eq_id     uuid;
  v_status        text;
  v_version       integer;
  v_next_version  integer;
  v_borrower      text;
  v_wmac          text;
  v_notes         text;
  v_paths         text[];
  v_cnt           integer;
  v_skipped       integer;
  v_email         text;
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

  -- Inactive user sees 0 equipments and is blocked from inventory & delivery RPCs (tests 3-valued NULL logic!)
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

  begin
    perform public.deliver_equipment('reserve', '490', null, 'Aluno Inativo');
    raise exception 'FAIL: inactive user executed deliver_equipment';
  exception when insufficient_privilege then end;

  -- Authenticated user with NO profile row is blocked from SELECT and RPCs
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

  begin
    perform public.deliver_equipment('reserve', '490', null, 'Sem Perfil');
    raise exception 'FAIL: user without profile executed deliver_equipment';
  exception when insufficient_privilege then end;

  -- A password-only admin session cannot read custody data or use staff and admin RPCs.
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if public.is_active_admin() or public.is_active_staff() then
    raise exception 'FAIL: AAL1 admin session received staff permissions';
  end if;

  select count(*) into v_cnt from public.equipments where id = v_eq_id;
  if v_cnt <> 0 then raise exception 'FAIL: AAL1 admin read equipment'; end if;

  begin
    perform public.create_equipment('chromebook', 'AAL1-DENIED', '', '');
    raise exception 'FAIL: AAL1 admin executed create_equipment';
  exception when insufficient_privilege then end;

  begin
    perform public.soft_delete_equipments(array[v_eq_id]);
    raise exception 'FAIL: AAL1 admin executed soft_delete_equipments';
  exception when insufficient_privilege then end;

  -- Operator cannot promote self, cannot soft-delete (UPDATE or RPC), cannot read profiles audit_logs
  perform set_config('request.jwt.claims', json_build_object('sub', v_oper_id::text, 'role', 'authenticated', 'aal', 'aal1')::text, true);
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

  -- Operator cannot INSERT directly into assignments or UPDATE directly on equipments
  begin
    insert into public.assignments (equipment_id, borrower_name, mode, delivered_by)
    values (v_eq_id, 'Insercao Direta', 'reserve', v_oper_id);
    raise exception 'FAIL: operator inserted directly into assignments';
  exception when insufficient_privilege then end;

  begin
    update public.equipments set status = 'maintenance' where id = v_eq_id;
    raise exception 'FAIL: operator updated equipments directly';
  exception when insufficient_privilege then end;

  -- Operator cannot pass path traversal or external URL to deliver_equipment
  begin
    perform public.deliver_equipment('fixed', '497', null, 'Maria Silva', '1234', '9A', 'student', 'fixed_kit', null, '', '../secret.png', null, null, null, null, null, true, 'v1.0');
    raise exception 'FAIL: operator delivered with traversal path';
  exception when invalid_parameter_value then end;

  begin
    perform public.deliver_equipment('fixed', '497', null, 'Maria Silva', '1234', '9A', 'student', 'fixed_kit', null, '', 'https://evil.test/photo.png', null, null, null, null, null, true, 'v1.0');
    raise exception 'FAIL: operator delivered with external URL';
  exception when invalid_parameter_value then end;

  -- Fixed kit delivery requires contract acceptance and non-empty version (22023)
  begin
    perform public.deliver_equipment('fixed', '497', '496', 'Maria Silva', '2026001', '9A', 'student', 'fixed_kit', null, 'Kit entregue');
    raise exception 'FAIL: fixed deliver_equipment succeeded without delivery contract acceptance';
  exception when invalid_parameter_value then end;

  begin
    perform public.deliver_equipment('fixed', '497', '496', 'Maria Silva', '2026001', '9A', 'student', 'fixed_kit', null, 'Kit entregue', null, null, null, null, null, null, true, '   ');
    raise exception 'FAIL: fixed deliver_equipment succeeded without delivery contract version';
  exception when invalid_parameter_value then end;

  -- Operator delivers fixed kit (CB-497 + CAR-496) with valid media path
  v_fixed_asg_id := public.deliver_equipment(
    'fixed',
    '497',
    '496',
    'Maria Silva',
    '2026001',
    '9A',
    'student',
    'fixed_kit',
    null,
    'Kit entregue',
    'assignments/11111111-1111-4111-8111-111111111111/photo.png',
    'assignments/11111111-1111-4111-8111-111111111111/signature.png',
    now(),
    '22222222-2222-4222-8222-222222222222',
    null,
    null,
    true,
    'v1.0'
  );

  -- Idempotency check: same client_mutation_id returns existing assignment id
  if public.deliver_equipment('fixed', '497', '496', 'Maria Silva', '2026001', '9A', 'student', 'fixed_kit', null, 'Kit entregue', null, null, null, '22222222-2222-4222-8222-222222222222', null, null, true, 'v1.0') <> v_fixed_asg_id then
    raise exception 'FAIL: idempotent deliver_equipment did not return same id';
  end if;

  begin
    perform public.apply_equipment_delivery('reserve', '499', null, 'Balcão de teste');
    raise exception 'FAIL: operator bypassed serialized delivery entry point';
  exception when insufficient_privilege then end;

  select id, status, version into v_fixed_eq_id, v_status, v_version
  from public.equipments where type = 'chromebook' and code = '497' and deleted_at is null;
  if v_status <> 'fixed_in_use' then raise exception 'FAIL: CB-497 expected fixed_in_use'; end if;

  -- Operator delivers reserve (CB-495) replacing broken fixed (CB-497 -> maintenance)
  v_res_asg_id := public.deliver_equipment(
    'reserve',
    '495',
    '494',
    'Maria Silva',
    '2026001',
    '9A',
    'student',
    'fixed_broken',
    '497',
    'Tela quebrada'
  );

  select status into v_status from public.equipments where id = v_fixed_eq_id;
  if v_status <> 'maintenance' then raise exception 'FAIL: CB-497 expected maintenance after fixed_broken'; end if;

  select id, version into v_res_eq_id, v_version
  from public.equipments where type = 'chromebook' and code = '495' and deleted_at is null;

  -- Stale version on return_equipment triggers 40001 (serialization_failure)
  begin
    perform public.return_equipment(v_res_eq_id, true, v_version - 1);
    raise exception 'FAIL: stale expected version did not raise 40001 on return_equipment';
  exception when serialization_failure then end;

  -- Valid return_equipment closes reserve assignment, frees charger 494, restores CB-497 to fixed_in_use
  if public.return_equipment(v_res_eq_id, true, v_version) <> v_res_asg_id then
    raise exception 'FAIL: return_equipment returned unexpected id';
  end if;

  select status into v_status from public.equipments where id = v_res_eq_id;
  if v_status <> 'available' then raise exception 'FAIL: CB-495 expected available after return'; end if;

  select id, status into v_charger_id, v_status from public.equipments where type = 'charger' and code = '494' and deleted_at is null;
  if v_status <> 'available' then raise exception 'FAIL: CAR-494 expected available after return'; end if;

  select status, version into v_status, v_version from public.equipments where id = v_fixed_eq_id;
  if v_status <> 'fixed_in_use' then raise exception 'FAIL: CB-497 expected fixed_in_use after restore'; end if;

  -- Stale version on send_to_maintenance triggers 40001
  begin
    perform public.send_to_maintenance(v_fixed_eq_id, 'Teclado', v_version + 99);
    raise exception 'FAIL: stale version did not raise 40001 on send_to_maintenance';
  exception when serialization_failure then end;

  -- Operator sends CB-497 to maintenance (preserving active fixed assignment) and finishes maintenance
  perform public.send_to_maintenance(v_fixed_eq_id, 'Teclado falhando', v_version);
  select status, version into v_status, v_version from public.equipments where id = v_fixed_eq_id;
  if v_status <> 'maintenance' then raise exception 'FAIL: CB-497 expected maintenance'; end if;

  perform public.finish_maintenance(v_fixed_eq_id, true, v_version);
  select status into v_status from public.equipments where id = v_fixed_eq_id;
  if v_status <> 'fixed_in_use' then raise exception 'FAIL: CB-497 expected fixed_in_use after finish_maintenance'; end if;

  -- Operator cannot UPDATE directly on assignments
  begin
    update public.assignments set borrower_name = 'Update Direto' where id = v_fixed_asg_id;
    raise exception 'FAIL: operator updated assignments directly';
  exception when insufficient_privilege then end;

  -- Operator is BLOCKED from admin-only RPCs: soft_delete_assignment, purge_expired_custody_media, anonymize_returned_assignment
  begin
    perform public.soft_delete_assignment(v_fixed_asg_id);
    raise exception 'FAIL: operator executed soft_delete_assignment';
  exception when insufficient_privilege then end;

  begin
    perform public.purge_expired_custody_media();
    raise exception 'FAIL: operator executed purge_expired_custody_media';
  exception when insufficient_privilege then end;

  begin
    perform public.anonymize_returned_assignment(v_res_asg_id);
    raise exception 'FAIL: operator executed anonymize_returned_assignment';
  exception when insufficient_privilege then end;

  begin
    perform * from public.soft_delete_returned_assignments(array[v_res_asg_id]);
    raise exception 'FAIL: operator executed soft_delete_returned_assignments';
  exception when insufficient_privilege then end;

  -- Operator can import_equipments_batch (1 new, 1 duplicate skipped) and update_equipment_details with 40001 check
  select created_count, skipped_count into v_cnt, v_skipped
  from public.import_equipments_batch(
    jsonb_build_array(
      jsonb_build_object('type', 'chromebook', 'code', 'imp01', 'wmac', 'aa:bb:cc:11:22:33', 'notes', 'Modelo: Acer C733'),
      jsonb_build_object('type', 'chromebook', 'code', '497', 'wmac', '', 'notes', 'Duplicado')
    )
  );
  if v_cnt <> 1 or v_skipped <> 1 then
    raise exception 'FAIL: operator import_equipments_batch expected 1 created / 1 skipped, got % / %', v_cnt, v_skipped;
  end if;

  select id, version into v_imp_eq_id, v_version
  from public.equipments
  where type = 'chromebook' and code = 'IMP01' and deleted_at is null;

  begin
    perform public.update_equipment_details(v_imp_eq_id, '11:22:33:44:55:66', 'Modelo: Acer C733\nRevisado', v_version - 1);
    raise exception 'FAIL: stale version did not raise 40001 on update_equipment_details';
  exception when serialization_failure then end;

  v_next_version := public.update_equipment_details(
    v_imp_eq_id,
    '  11:22:33:44:55:66 ',
    'Modelo: Acer C733' || E'\n' || 'Revisado',
    v_version
  );
  if v_next_version <> v_version + 1 then
    raise exception 'FAIL: update_equipment_details expected version %, got %', v_version + 1, v_next_version;
  end if;

  select wmac, notes into v_wmac, v_notes from public.equipments where id = v_imp_eq_id;
  if v_wmac <> '11:22:33:44:55:66' or v_notes not like '%Revisado%' then
    raise exception 'FAIL: update_equipment_details did not persist normalized wmac/notes';
  end if;

  -- Admin batch_create_equipments, soft_delete_equipments, soft_delete_assignment, anonymize & purge succeed
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select created_count into v_cnt from public.batch_create_equipments('chromebook', 498, 498, 'Teste');
  if v_cnt <> 1 then raise exception 'FAIL: admin batch_create_equipments expected 1'; end if;

  select public.soft_delete_equipments(array[v_eq_id, null]) into v_cnt;
  if v_cnt <> 1 then raise exception 'FAIL: admin soft_delete_equipments expected 1'; end if;

  -- Admin cannot anonymize an active assignment (40001)
  begin
    perform public.anonymize_returned_assignment(v_fixed_asg_id);
    raise exception 'FAIL: anonymize_returned_assignment accepted active assignment';
  exception when serialization_failure then end;

  -- Admin delivers and returns an extra assignment with media, then anonymizes it
  v_extra_asg_id := public.deliver_equipment(
    'reserve',
    '493',
    null,
    'Aluno LGPD',
    '9999',
    '8B',
    'student',
    'forgot_home',
    null,
    'Obs sensível',
    'assignments/33333333-3333-4333-8333-333333333333/photo.jpg',
    null,
    null
  );
  perform public.return_equipment((select id from public.equipments where type = 'chromebook' and code = '493' and deleted_at is null), true, null);
  v_paths := public.anonymize_returned_assignment(v_extra_asg_id);
  if array_length(v_paths, 1) <> 1 or v_paths[1] <> 'assignments/33333333-3333-4333-8333-333333333333/photo.jpg' then
    raise exception 'FAIL: anonymize_returned_assignment did not return expected media path';
  end if;
  select borrower_name into v_borrower from public.assignments where id = v_extra_asg_id;
  if v_borrower <> 'TITULAR ANONIMIZADO' then raise exception 'FAIL: expected TITULAR ANONIMIZADO'; end if;

  -- Contract & return_signature path validation, return_equipment with missing charger -> maintenance, and anonymization clearing return_signature_path
  if not public.is_valid_custody_media_path('assignments/44444444-4444-4444-8444-444444444444/return_signature.png') then
    raise exception 'FAIL: is_valid_custody_media_path rejected valid return_signature.png';
  end if;
  if public.is_valid_custody_media_path('assignments/44444444-4444-4444-8444-444444444444/../return_signature.png') then
    raise exception 'FAIL: is_valid_custody_media_path accepted traversal return_signature';
  end if;

  v_contract_asg_id := public.deliver_equipment(
    'fixed',
    '492',
    '491',
    'Aluno Contrato',
    '8888',
    '3EM',
    'student',
    'fixed_kit',
    null,
    '',
    null,
    'assignments/44444444-4444-4444-8444-444444444444/signature.png',
    now(),
    null,
    null,
    null,
    true,
    'v1.0'
  );

  -- Fixed return_equipment requires contract acceptance, version and return_condition (22023)
  begin
    perform public.return_equipment(
      (select id from public.equipments where type = 'chromebook' and code = '492' and deleted_at is null),
      false,
      null,
      'good',
      true,
      '',
      false,
      'v1.0',
      null,
      null
    );
    raise exception 'FAIL: fixed return_equipment succeeded without return contract acceptance';
  exception when invalid_parameter_value then end;

  begin
    perform public.return_equipment(
      (select id from public.equipments where type = 'chromebook' and code = '492' and deleted_at is null),
      false,
      null,
      'good',
      true,
      '',
      true,
      '   ',
      null,
      null
    );
    raise exception 'FAIL: fixed return_equipment succeeded without return contract version';
  exception when invalid_parameter_value then end;

  begin
    perform public.return_equipment(
      (select id from public.equipments where type = 'chromebook' and code = '492' and deleted_at is null),
      false,
      null,
      '',
      true,
      '',
      true,
      'v1.0',
      null,
      null
    );
    raise exception 'FAIL: fixed return_equipment succeeded without return_condition';
  exception when invalid_parameter_value then end;

  perform public.return_equipment(
    (select id from public.equipments where type = 'chromebook' and code = '492' and deleted_at is null),
    false,
    null,
    'missing_charger',
    false,
    'Carregador ficou em casa',
    true,
    'v2.0',
    'assignments/44444444-4444-4444-8444-444444444444/return_signature.png',
    now(),
    p_return_box_returned => true
  );
  select count(*) into v_cnt
  from public.assignments
  where id = v_contract_asg_id
    and return_box_returned = true;
  if v_cnt <> 1 then
    raise exception 'FAIL: return_equipment did not persist return_box_returned = true';
  end if;
  select status into v_status from public.equipments where type = 'charger' and code = '491' and deleted_at is null;
  if v_status <> 'maintenance' then
    raise exception 'FAIL: charger 491 expected maintenance when return_charger_returned = false';
  end if;
  v_paths := public.anonymize_returned_assignment(v_contract_asg_id);
  if array_length(v_paths, 1) <> 2 then
    raise exception 'FAIL: anonymize_returned_assignment expected 2 signature paths, got %', coalesce(array_length(v_paths, 1), 0);
  end if;
  select count(*) into v_cnt
  from public.assignments
  where id = v_contract_asg_id
    and return_signature_path is null
    and return_notes = '';
  if v_cnt <> 1 then
    raise exception 'FAIL: anonymize_returned_assignment did not clear return_signature_path and return_notes';
  end if;

  select count(*) into v_cnt
  from public.audit_logs
  where entity = 'assignments'
    and entity_id = v_extra_asg_id
    and (
      coalesce(before_data->>'borrower_name', '') like '%Aluno LGPD%'
      or coalesce(after_data->>'borrower_name', '') like '%Aluno LGPD%'
      or coalesce(before_data->>'ra', '') = '9999'
      or coalesce(after_data->>'ra', '') = '9999'
    );
  if v_cnt <> 0 then
    raise exception 'FAIL: audit_logs retained original personal data for v_extra_asg_id after anonymize_returned_assignment';
  end if;

  select count(*) into v_cnt
  from public.audit_logs
  where entity = 'assignments'
    and entity_id = v_contract_asg_id
    and (
      coalesce(before_data->>'borrower_name', '') like '%Aluno Contrato%'
      or coalesce(after_data->>'borrower_name', '') like '%Aluno Contrato%'
      or coalesce(before_data->>'ra', '') = '8888'
      or coalesce(after_data->>'ra', '') = '8888'
      or coalesce(before_data->>'return_notes', '') like '%Carregador ficou em casa%'
      or coalesce(after_data->>'return_notes', '') like '%Carregador ficou em casa%'
      or coalesce(before_data->>'return_signature_path', '') like '%return_signature.png%'
      or coalesce(after_data->>'return_signature_path', '') like '%return_signature.png%'
    );
  if v_cnt <> 0 then
    raise exception 'FAIL: audit_logs retained original contract personal data for v_contract_asg_id after anonymize_returned_assignment';
  end if;

  select count(*) into v_cnt
  from public.audit_logs
  where entity = 'assignments'
    and entity_id = v_extra_asg_id
    and after_data->>'borrower_name' = 'TITULAR ANONIMIZADO';
  if v_cnt < 1 then
    raise exception 'FAIL: expected masked audit_logs entries for anonymized v_extra_asg_id';
  end if;

  select count(*) into v_cnt
  from public.audit_logs
  where entity = 'assignments'
    and entity_id = v_contract_asg_id
    and after_data->>'borrower_name' = 'TITULAR ANONIMIZADO';
  if v_cnt < 1 then
    raise exception 'FAIL: expected masked audit_logs entries for anonymized v_contract_asg_id';
  end if;

  -- Admin soft_delete_assignment releases CB-497 back to available
  perform public.soft_delete_assignment(v_fixed_asg_id);
  select status into v_status from public.equipments where id = v_fixed_eq_id;
  if v_status <> 'available' then raise exception 'FAIL: CB-497 expected available after soft_delete_assignment'; end if;

  -- Admin purge_expired_custody_media clears expired media paths and returns them
  reset role;
  update public.assignments
  set retention_expires_at = now() - interval '1 day'
  where id = v_fixed_asg_id;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  v_paths := public.purge_expired_custody_media();
  if array_length(v_paths, 1) <> 2 then
    raise exception 'FAIL: purge_expired_custody_media expected 2 paths, got %', coalesce(array_length(v_paths, 1), 0);
  end if;

  -- Admin soft_delete_returned_assignments: blocks active assignments (40001), cleans returned ones + returns media WITHOUT changing equipment status
  v_cleanup_asg_id := public.deliver_equipment(
    'reserve',
    '489',
    null,
    'Aluno Limpeza',
    '7777',
    '7A',
    'student',
    'class_single',
    null,
    '',
    'assignments/55555555-5555-4555-8555-555555555555/photo.png',
    'assignments/55555555-5555-4555-8555-555555555555/signature.png',
    now()
  );

  begin
    perform * from public.soft_delete_returned_assignments(array[v_cleanup_asg_id]);
    raise exception 'FAIL: soft_delete_returned_assignments accepted active assignment';
  exception when serialization_failure then end;

  select id into v_cleanup_eq_id from public.equipments where type = 'chromebook' and code = '489' and deleted_at is null;
  perform public.return_equipment(v_cleanup_eq_id, true, null);
  perform public.send_to_maintenance(v_cleanup_eq_id, 'Tela em análise', null);

  select deleted_count, media_paths into v_cnt, v_paths
  from public.soft_delete_returned_assignments(array[v_cleanup_asg_id]);
  if v_cnt <> 1 or array_length(v_paths, 1) <> 2 then
    raise exception 'FAIL: soft_delete_returned_assignments expected 1 deleted and 2 media paths, got % / %', v_cnt, coalesce(array_length(v_paths, 1), 0);
  end if;

  select status into v_status from public.equipments where id = v_cleanup_eq_id;
  if v_status <> 'maintenance' then
    raise exception 'FAIL: soft_delete_returned_assignments altered equipment status (expected maintenance, got %)', v_status;
  end if;

  select count(*) into v_cnt
  from public.assignments
  where id = v_cleanup_asg_id
    and deleted_at is not null
    and photo_path is null
    and signature_path is null
    and return_signature_path is null;
  if v_cnt <> 1 then
    raise exception 'FAIL: soft_delete_returned_assignments did not soft-delete assignment and clear media paths';
  end if;

  -- Auth email update syncs public.profiles.email and writes audit_logs; operator still cannot update profiles directly
  reset role;
  update auth.users
  set email = '  Rls-Oper-Updated@Test.Local  '
  where id = v_oper_id;

  select email into v_email
  from public.profiles
  where id = v_oper_id;
  if v_email <> 'rls-oper-updated@test.local' then
    raise exception 'FAIL: auth.users email update did not sync public.profiles.email (got %)', coalesce(v_email, '<null>');
  end if;

  select count(*) into v_cnt
  from public.audit_logs
  where entity = 'profiles'
    and entity_id = v_oper_id
    and action = 'UPDATE'
    and after_data->>'email' = 'rls-oper-updated@test.local';
  if v_cnt < 1 then
    raise exception 'FAIL: profile email sync did not record UPDATE in audit_logs';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_oper_id::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.profiles set email = 'hijack@test.local' where id = v_oper_id;
  if found then
    raise exception 'FAIL: operator updated public.profiles directly';
  end if;

  -- Migration 0009 hardening checks:
  -- 1. Direct INSERT on public.equipments is revoked for authenticated (must use create_equipment RPC)
  begin
    insert into public.equipments (type, code, status, notes)
    values ('chromebook', 'BYPASS-001', 'fixed_in_use', 'should fail');
    raise exception 'FAIL: authenticated performed direct INSERT on public.equipments';
  exception
    when insufficient_privilege then null;
  end;

  -- 2. create_equipment RPC creates available equipment and strips wmac on chargers
  perform public.create_equipment('charger', 'chg-0009', 'AA:BB:CC:DD:EE:FF', 'Fonte 0009');
  select status into v_status from public.equipments where type = 'charger' and code = 'CHG-0009' and deleted_at is null;
  if v_status <> 'available' then
    raise exception 'FAIL: create_equipment charger status expected available, got %', v_status;
  end if;

  -- 3. Returning a damaged fixed Chromebook sets status = 'maintenance' (never 'available')
  perform public.create_equipment('chromebook', 'dmg-0009', 'AA:BB:CC:11:22:33', '');
  perform public.deliver_equipment(
    'fixed',
    'DMG-0009',
    null,
    'Aluno Dano 0009',
    '2026999',
    '8B',
    'student',
    'fixed_kit',
    null,
    '',
    null,
    null,
    null,
    null,
    null,
    null,
    true,
    'v2.0'
  );
  select id into v_cleanup_eq_id from public.equipments where type = 'chromebook' and code = 'DMG-0009' and deleted_at is null;
  perform public.return_equipment(
    v_cleanup_eq_id,
    false,
    null,
    'damaged',
    true,
    'Tela trincada na devolução',
    true,
    'v2.0',
    null,
    null,
    true
  );
  select status into v_status from public.equipments where id = v_cleanup_eq_id;
  if v_status <> 'maintenance' then
    raise exception 'FAIL: damaged fixed return did not move Chromebook to maintenance (got %)', v_status;
  end if;

  -- 4. Anon cannot execute security helper functions
  reset role;
  execute 'set local role anon';
  begin
    perform public.is_active_admin();
    raise exception 'FAIL: anon executed is_active_admin()';
  exception
    when insufficient_privilege then null;
  end;

  reset role;
end $$;

rollback;
