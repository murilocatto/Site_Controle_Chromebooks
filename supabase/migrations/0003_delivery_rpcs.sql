-- Anglo ChromeControl v1 - Slice 3: Atomic Delivery RPCs, Custody Media Path Validation & LGPD Purge/Anonymization
-- All state-changing custody operations execute server-side with row-level locks (FOR UPDATE),
-- optimistic locking checks (errcode 40001), and strict least-privilege grants.

alter table public.assignments
  add column if not exists reason text not null default 'class_single'
  check (reason in ('fixed_kit', 'fixed_broken', 'forgot_home', 'class_single'));

-- Strict path validator: allows NULL or assignments/<uuid>/(photo|signature).(jpg|png|webp)
-- Blocks path traversal (..), query strings, and external URLs.
create or replace function public.is_valid_custody_media_path(p_path text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_path is null
    or p_path ~ '^assignments/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(photo|signature)\.(jpg|png|webp)$';
$$;

revoke all on function public.is_valid_custody_media_path(text) from public, anon;
grant execute on function public.is_valid_custody_media_path(text) to authenticated;

-- 0a. Revoke direct table writes on assignments/equipments so all custody mutations flow through atomic RPCs
revoke insert, update on public.assignments from authenticated;
revoke update on public.equipments from authenticated;
drop policy if exists "assignments_staff_insert" on public.assignments;
drop policy if exists "assignments_staff_update" on public.assignments;
drop policy if exists "equipments_staff_update" on public.equipments;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'assignments_valid_photo_path_check'
  ) then
    alter table public.assignments
      add constraint assignments_valid_photo_path_check
      check (public.is_valid_custody_media_path(photo_path));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'assignments_valid_signature_path_check'
  ) then
    alter table public.assignments
      add constraint assignments_valid_signature_path_check
      check (public.is_valid_custody_media_path(signature_path));
  end if;
end $$;

-- 0b. Hardened private Storage policies (enforce non-null safe path format on insert; allow staff to delete only own unreferenced files, including soft-deleted rows)
create or replace function public.is_custody_media_referenced(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.assignments a
    where a.photo_path = p_path
       or a.signature_path = p_path
  );
$$;

revoke all on function public.is_custody_media_referenced(text) from public, anon;
grant execute on function public.is_custody_media_referenced(text) to authenticated;

drop policy if exists "custody_media_staff_insert" on storage.objects;
create policy "custody_media_staff_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'custody-media'
    and public.is_active_staff()
    and name is not null
    and public.is_valid_custody_media_path(name)
  );

drop policy if exists "custody_media_staff_delete_unreferenced" on storage.objects;
create policy "custody_media_staff_delete_unreferenced"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'custody-media'
    and public.is_active_staff()
    and owner = auth.uid()
    and not public.is_custody_media_referenced(name)
  );

-- 0c. Mask personal fields in audit trigger when LGPD anonymization is running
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
  v_anonymizing boolean := false;
  v_masked_fields jsonb := jsonb_build_object(
    'borrower_name', 'TITULAR ANONIMIZADO',
    'ra', '',
    'class_or_sector', '',
    'notes', '',
    'photo_path', null,
    'signature_path', null
  );
begin
  select email into v_actor_email
  from public.profiles
  where id = auth.uid();

  v_new_json := pg_catalog.to_jsonb(new);
  v_anonymizing := (
    tg_table_name = 'assignments'
    and current_setting('app.anonymizing_assignment', true) = 'true'
  );

  if v_anonymizing then
    v_new_json := v_new_json || v_masked_fields;
  end if;

  if tg_op = 'INSERT' then
    v_action := 'INSERT';
    insert into public.audit_logs (actor_id, actor_email, entity, entity_id, action, before_data, after_data)
    values (auth.uid(), v_actor_email, tg_table_name, new.id, v_action, null, v_new_json);
    return new;
  elsif tg_op = 'UPDATE' then
    v_old_json := pg_catalog.to_jsonb(old);
    if v_anonymizing then
      v_old_json := v_old_json || v_masked_fields;
    end if;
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

-- 1. Atomic Equipment Delivery (Fixed or Reserve, optional Charger, optional Fixed->Maintenance swap)
create or replace function public.deliver_equipment(
  p_mode text,
  p_equipment_code text,
  p_charger_code text default null,
  p_borrower_name text default '',
  p_ra text default '',
  p_class_or_sector text default '',
  p_profile_type text default '',
  p_reason text default 'class_single',
  p_linked_fixed_code text default null,
  p_notes text default '',
  p_photo_path text default null,
  p_signature_path text default null,
  p_signature_timestamp timestamptz default null,
  p_client_mutation_id uuid default null,
  p_expected_equipment_version integer default null,
  p_expected_charger_version integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing_asg_id uuid;
  v_eq public.equipments%rowtype;
  v_ch public.equipments%rowtype;
  v_fixed_eq public.equipments%rowtype;
  v_charger_code text;
  v_charger_id uuid := null;
  v_linked_fixed_code text;
  v_linked_fixed_id uuid := null;
  v_target_status text;
  v_reason text;
  v_borrower_name text;
  v_profile_type text;
  v_asg_id uuid;
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem registrar entregas.'
      using errcode = '42501';
  end if;

  if p_client_mutation_id is not null then
    select a.id into v_existing_asg_id
    from public.assignments a
    where a.client_mutation_id = p_client_mutation_id
      and a.deleted_at is null
    limit 1;

    if v_existing_asg_id is not null then
      return v_existing_asg_id;
    end if;
  end if;

  if p_mode is null or p_mode not in ('fixed', 'reserve') then
    raise exception 'Modo de entrega inválido.' using errcode = '22023';
  end if;

  if p_equipment_code is null or p_equipment_code !~ '^(00[1-9]|0[1-9][0-9]|[1-4][0-9]{2}|500)$' then
    raise exception 'Código de Chromebook inválido (permitido 001 a 500).' using errcode = '22023';
  end if;

  v_borrower_name := trim(coalesce(p_borrower_name, ''));
  if char_length(v_borrower_name) not between 2 and 120 then
    raise exception 'Nome do solicitante deve ter entre 2 e 120 caracteres.' using errcode = '22023';
  end if;

  v_profile_type := coalesce(p_profile_type, '');
  if v_profile_type not in ('student', 'teacher', 'staff', '') then
    raise exception 'Tipo de perfil inválido.' using errcode = '22023';
  end if;

  v_reason := coalesce(p_reason, 'class_single');
  if v_reason not in ('fixed_kit', 'fixed_broken', 'forgot_home', 'class_single') then
    raise exception 'Motivo do empréstimo inválido.' using errcode = '22023';
  end if;

  if not public.is_valid_custody_media_path(p_photo_path)
     or not public.is_valid_custody_media_path(p_signature_path) then
    raise exception 'Caminho de mídia inválido.' using errcode = '22023';
  end if;

  v_target_status := case when p_mode = 'fixed' then 'fixed_in_use' else 'reserve_in_use' end;

  if p_expected_equipment_version is null then
    insert into public.equipments (type, code, status, notes)
    values ('chromebook', p_equipment_code, 'available', '')
    on conflict (type, code) where deleted_at is null do nothing;
  end if;

  select * into v_eq
  from public.equipments e
  where e.type = 'chromebook'
    and e.code = p_equipment_code
    and e.deleted_at is null
  for update;

  if not found then
    raise exception 'CONFLICT: equipamento não encontrado ou alterado.' using errcode = '40001';
  end if;

  if p_expected_equipment_version is not null and v_eq.version <> p_expected_equipment_version then
    raise exception 'CONFLICT: equipamento alterado por outro operador.' using errcode = '40001';
  end if;

  if v_eq.status <> 'available' then
    raise exception 'CONFLICT: equipamento não está disponível.' using errcode = '40001';
  end if;

  v_charger_code := nullif(trim(coalesce(p_charger_code, '')), '');
  if v_charger_code is not null then
    if v_charger_code !~ '^(00[1-9]|0[1-9][0-9]|[1-4][0-9]{2}|500)$' then
      raise exception 'Código de carregador inválido (permitido 001 a 500).' using errcode = '22023';
    end if;

    if p_expected_charger_version is null then
      insert into public.equipments (type, code, status, notes)
      values ('charger', v_charger_code, 'available', '')
      on conflict (type, code) where deleted_at is null do nothing;
    end if;

    select * into v_ch
    from public.equipments e
    where e.type = 'charger'
      and e.code = v_charger_code
      and e.deleted_at is null
    for update;

    if not found then
      raise exception 'CONFLICT: carregador não encontrado ou alterado.' using errcode = '40001';
    end if;

    if p_expected_charger_version is not null and v_ch.version <> p_expected_charger_version then
      raise exception 'CONFLICT: carregador alterado por outro operador.' using errcode = '40001';
    end if;

    if v_ch.status <> 'available' then
      raise exception 'CONFLICT: carregador não está disponível.' using errcode = '40001';
    end if;

    update public.equipments
    set status = v_target_status
    where id = v_ch.id;

    v_charger_id := v_ch.id;
  end if;

  if p_mode = 'reserve' and v_reason = 'fixed_broken' then
    v_linked_fixed_code := nullif(trim(coalesce(p_linked_fixed_code, '')), '');
    if v_linked_fixed_code is null
       or v_linked_fixed_code !~ '^(00[1-9]|0[1-9][0-9]|[1-4][0-9]{2}|500)$' then
      raise exception 'Código do Chromebook Fixo vinculado é obrigatório e deve estar entre 001 e 500.'
        using errcode = '22023';
    end if;

    if v_linked_fixed_code = p_equipment_code then
      raise exception 'O Chromebook Reserva não pode ter o mesmo código do Chromebook Fixo.'
        using errcode = '22023';
    end if;

    select * into v_fixed_eq
    from public.equipments e
    where e.type = 'chromebook'
      and e.code = v_linked_fixed_code
      and e.deleted_at is null
    for update;

    if not found then
      raise exception 'CONFLICT: Chromebook Fixo vinculado não encontrado.' using errcode = '40001';
    end if;

    if v_fixed_eq.status <> 'fixed_in_use' then
      raise exception 'CONFLICT: Chromebook Fixo vinculado não está em uso fixo.' using errcode = '40001';
    end if;

    update public.equipments
    set status = 'maintenance'
    where id = v_fixed_eq.id;

    v_linked_fixed_id := v_fixed_eq.id;
  end if;

  update public.equipments
  set status = v_target_status
  where id = v_eq.id;

  insert into public.assignments (
    equipment_id,
    charger_id,
    linked_fixed_equipment_id,
    borrower_name,
    ra,
    class_or_sector,
    profile_type,
    mode,
    reason,
    active,
    photo_path,
    signature_path,
    signature_timestamp,
    notes,
    delivered_by,
    retention_expires_at,
    client_mutation_id
  )
  values (
    v_eq.id,
    v_charger_id,
    v_linked_fixed_id,
    v_borrower_name,
    left(trim(coalesce(p_ra, '')), 40),
    left(trim(coalesce(p_class_or_sector, '')), 80),
    v_profile_type,
    p_mode,
    case when p_mode = 'fixed' then 'fixed_kit' else v_reason end,
    true,
    p_photo_path,
    p_signature_path,
    case
      when p_signature_path is not null then coalesce(p_signature_timestamp, now())
      else null
    end,
    left(trim(coalesce(p_notes, '')), 500),
    auth.uid(),
    null,
    p_client_mutation_id
  )
  returning id into v_asg_id;

  return v_asg_id;
end;
$$;

revoke all on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, uuid, integer, integer
) from public, anon;
grant execute on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, uuid, integer, integer
) to authenticated;

-- 2. Atomic Equipment Return (releases equipment + charger, optionally restores linked fixed owner)
create or replace function public.return_equipment(
  p_equipment_id uuid,
  p_restore_fixed boolean default true,
  p_expected_version integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_eq public.equipments%rowtype;
  v_asg public.assignments%rowtype;
  v_fixed_eq public.equipments%rowtype;
  v_has_fixed_owner boolean := false;
  v_now timestamptz := now();
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem registrar devoluções.'
      using errcode = '42501';
  end if;

  if p_equipment_id is null then
    raise exception 'Identificador do equipamento inválido.' using errcode = '22023';
  end if;

  select * into v_eq
  from public.equipments e
  where e.id = p_equipment_id
    and e.deleted_at is null
  for update;

  if not found then
    raise exception 'Equipamento não encontrado.' using errcode = 'P0002';
  end if;

  if p_expected_version is not null and v_eq.version <> p_expected_version then
    raise exception 'CONFLICT: equipamento alterado por outro operador.' using errcode = '40001';
  end if;

  select * into v_asg
  from public.assignments a
  where a.equipment_id = p_equipment_id
    and a.active = true
    and a.deleted_at is null
  order by a.created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'Vínculo ativo não encontrado.' using errcode = 'P0002';
  end if;

  update public.assignments
  set active = false,
      returned_at = v_now,
      retention_expires_at = v_now + interval '180 days'
  where id = v_asg.id;

  update public.equipments
  set status = 'available'
  where id = v_eq.id;

  if v_asg.charger_id is not null then
    update public.equipments c
    set status = 'available'
    where c.id = v_asg.charger_id
      and c.deleted_at is null
      and not exists (
        select 1
        from public.assignments other_a
        where other_a.id <> v_asg.id
          and other_a.charger_id = c.id
          and other_a.active = true
          and other_a.deleted_at is null
      );
  end if;

  if coalesce(p_restore_fixed, true) is true and v_asg.linked_fixed_equipment_id is not null then
    select * into v_fixed_eq
    from public.equipments f
    where f.id = v_asg.linked_fixed_equipment_id
      and f.deleted_at is null
    for update;

    if found and v_fixed_eq.status = 'maintenance' then
      select exists (
        select 1
        from public.assignments fa
        where fa.equipment_id = v_fixed_eq.id
          and fa.mode = 'fixed'
          and fa.active = true
          and fa.deleted_at is null
      ) into v_has_fixed_owner;

      update public.equipments
      set status = case when v_has_fixed_owner then 'fixed_in_use' else 'available' end
      where id = v_fixed_eq.id;
    end if;
  end if;

  return v_asg.id;
end;
$$;

revoke all on function public.return_equipment(uuid, boolean, integer) from public, anon;
grant execute on function public.return_equipment(uuid, boolean, integer) to authenticated;

-- 3. Atomic Send to Maintenance
create or replace function public.send_to_maintenance(
  p_equipment_id uuid,
  p_reason_note text default '',
  p_expected_version integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_eq public.equipments%rowtype;
  v_asg record;
  v_note text;
  v_now timestamptz := now();
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem enviar equipamentos para manutenção.'
      using errcode = '42501';
  end if;

  if p_equipment_id is null then
    raise exception 'Identificador do equipamento inválido.' using errcode = '22023';
  end if;

  select * into v_eq
  from public.equipments e
  where e.id = p_equipment_id
    and e.deleted_at is null
  for update;

  if not found then
    raise exception 'Equipamento não encontrado.' using errcode = 'P0002';
  end if;

  if p_expected_version is not null and v_eq.version <> p_expected_version then
    raise exception 'CONFLICT: equipamento alterado por outro operador.' using errcode = '40001';
  end if;

  if v_eq.status = 'maintenance' then
    raise exception 'CONFLICT: equipamento já está em manutenção.' using errcode = '40001';
  end if;

  if v_eq.status = 'reserve_in_use' then
    for v_asg in
      select a.id, a.charger_id
      from public.assignments a
      where a.equipment_id = v_eq.id
        and a.active = true
        and a.deleted_at is null
      for update
    loop
      update public.assignments
      set active = false,
          returned_at = v_now,
          retention_expires_at = v_now + interval '180 days'
      where id = v_asg.id;

      if v_asg.charger_id is not null then
        update public.equipments c
        set status = 'available'
        where c.id = v_asg.charger_id
          and c.deleted_at is null
          and not exists (
            select 1
            from public.assignments other_a
            where other_a.id <> v_asg.id
              and other_a.charger_id = c.id
              and other_a.active = true
              and other_a.deleted_at is null
          );
      end if;
    end loop;
  end if;

  if v_eq.type = 'charger' then
    update public.assignments
    set charger_id = null
    where deleted_at is null
      and active = true
      and charger_id = v_eq.id;
  end if;

  v_note := trim(coalesce(p_reason_note, ''));

  update public.equipments
  set status = 'maintenance',
      notes = case when v_note <> '' then left(v_note, 500) else notes end
  where id = v_eq.id;

  return v_eq.id;
end;
$$;

revoke all on function public.send_to_maintenance(uuid, text, integer) from public, anon;
grant execute on function public.send_to_maintenance(uuid, text, integer) to authenticated;

-- 4. Atomic Finish Maintenance
create or replace function public.finish_maintenance(
  p_equipment_id uuid,
  p_return_to_fixed_owner boolean default true,
  p_expected_version integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_eq public.equipments%rowtype;
  v_has_fixed_owner boolean := false;
  v_asg record;
  v_now timestamptz := now();
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem finalizar manutenção.'
      using errcode = '42501';
  end if;

  if p_equipment_id is null then
    raise exception 'Identificador do equipamento inválido.' using errcode = '22023';
  end if;

  select * into v_eq
  from public.equipments e
  where e.id = p_equipment_id
    and e.deleted_at is null
  for update;

  if not found then
    raise exception 'Equipamento não encontrado.' using errcode = 'P0002';
  end if;

  if p_expected_version is not null and v_eq.version <> p_expected_version then
    raise exception 'CONFLICT: equipamento alterado por outro operador.' using errcode = '40001';
  end if;

  if v_eq.status <> 'maintenance' then
    raise exception 'CONFLICT: equipamento não está em manutenção.' using errcode = '40001';
  end if;

  select exists (
    select 1
    from public.assignments a
    where a.equipment_id = v_eq.id
      and a.mode = 'fixed'
      and a.active = true
      and a.deleted_at is null
  ) into v_has_fixed_owner;

  if coalesce(p_return_to_fixed_owner, true) is true and v_has_fixed_owner then
    update public.equipments
    set status = 'fixed_in_use'
    where id = v_eq.id;
  else
    update public.equipments
    set status = 'available'
    where id = v_eq.id;

    for v_asg in
      select a.id, a.charger_id
      from public.assignments a
      where a.equipment_id = v_eq.id
        and a.mode = 'fixed'
        and a.active = true
        and a.deleted_at is null
      for update
    loop
      update public.assignments
      set active = false,
          returned_at = v_now,
          retention_expires_at = v_now + interval '180 days'
      where id = v_asg.id;

      if v_asg.charger_id is not null then
        update public.equipments c
        set status = 'available'
        where c.id = v_asg.charger_id
          and c.deleted_at is null
          and not exists (
            select 1
            from public.assignments other_a
            where other_a.id <> v_asg.id
              and other_a.charger_id = c.id
              and other_a.active = true
              and other_a.deleted_at is null
          );
      end if;
    end loop;
  end if;

  return v_eq.id;
end;
$$;

revoke all on function public.finish_maintenance(uuid, boolean, integer) from public, anon;
grant execute on function public.finish_maintenance(uuid, boolean, integer) to authenticated;

-- 5. Atomic Assignment Update (reconciles borrower fields, media paths and paired charger)
drop function if exists public.update_assignment_details(
  uuid, text, text, text, text, text, text, text, text, timestamptz, integer
);

create or replace function public.update_assignment_details(
  p_assignment_id uuid,
  p_borrower_name text,
  p_ra text default '',
  p_class_or_sector text default '',
  p_profile_type text default '',
  p_charger_code text default null,
  p_notes text default '',
  p_photo_path text default null,
  p_signature_path text default null,
  p_signature_timestamp timestamptz default null,
  p_expected_version integer default null
)
returns table (assignment_id uuid, replaced_paths text[])
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_asg public.assignments%rowtype;
  v_new_ch public.equipments%rowtype;
  v_borrower_name text;
  v_profile_type text;
  v_charger_code text;
  v_next_charger_id uuid := null;
  v_charger_status text;
  v_replaced_paths text[] := array[]::text[];
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem atualizar vínculos.'
      using errcode = '42501';
  end if;

  if p_assignment_id is null then
    raise exception 'Identificador do vínculo inválido.' using errcode = '22023';
  end if;

  select * into v_asg
  from public.assignments a
  where a.id = p_assignment_id
    and a.deleted_at is null
  for update;

  if not found then
    raise exception 'Vínculo não encontrado.' using errcode = 'P0002';
  end if;

  if p_expected_version is not null and v_asg.version <> p_expected_version then
    raise exception 'CONFLICT: vínculo alterado por outro operador.' using errcode = '40001';
  end if;

  v_borrower_name := trim(coalesce(p_borrower_name, ''));
  if char_length(v_borrower_name) not between 2 and 120 then
    raise exception 'Nome do solicitante deve ter entre 2 e 120 caracteres.' using errcode = '22023';
  end if;

  v_profile_type := coalesce(p_profile_type, '');
  if v_profile_type not in ('student', 'teacher', 'staff', '') then
    raise exception 'Tipo de perfil inválido.' using errcode = '22023';
  end if;

  if not public.is_valid_custody_media_path(p_photo_path)
     or not public.is_valid_custody_media_path(p_signature_path) then
    raise exception 'Caminho de mídia inválido.' using errcode = '22023';
  end if;

  v_charger_code := nullif(trim(coalesce(p_charger_code, '')), '');
  if v_charger_code is not null then
    if v_charger_code !~ '^(00[1-9]|0[1-9][0-9]|[1-4][0-9]{2}|500)$' then
      raise exception 'Código de carregador inválido (permitido 001 a 500).' using errcode = '22023';
    end if;

    insert into public.equipments (type, code, status, notes)
    values ('charger', v_charger_code, 'available', '')
    on conflict (type, code) where deleted_at is null do nothing;

    select * into v_new_ch
    from public.equipments e
    where e.type = 'charger'
      and e.code = v_charger_code
      and e.deleted_at is null
    for update;

    if (v_new_ch.status <> 'available' and v_new_ch.id is distinct from v_asg.charger_id)
       or exists (
         select 1
         from public.assignments other_a
         where other_a.id <> v_asg.id
           and other_a.charger_id = v_new_ch.id
           and other_a.active = true
           and other_a.deleted_at is null
       ) then
      raise exception 'CONFLICT: carregador já está vinculado a outro atendimento.' using errcode = '40001';
    end if;

    v_next_charger_id := v_new_ch.id;
  end if;

  if v_asg.charger_id is not null and v_asg.charger_id is distinct from v_next_charger_id then
    update public.equipments c
    set status = 'available'
    where c.id = v_asg.charger_id
      and c.deleted_at is null
      and not exists (
        select 1
        from public.assignments other_a
        where other_a.id <> v_asg.id
          and other_a.charger_id = c.id
          and other_a.active = true
          and other_a.deleted_at is null
      );
  end if;

  if v_next_charger_id is not null and v_asg.active then
    v_charger_status := case when v_asg.mode = 'fixed' then 'fixed_in_use' else 'reserve_in_use' end;
    update public.equipments
    set status = v_charger_status
    where id = v_next_charger_id;
  end if;

  if v_asg.photo_path is not null and v_asg.photo_path is distinct from p_photo_path then
    v_replaced_paths := array_append(v_replaced_paths, v_asg.photo_path);
  end if;
  if v_asg.signature_path is not null and v_asg.signature_path is distinct from p_signature_path then
    v_replaced_paths := array_append(v_replaced_paths, v_asg.signature_path);
  end if;

  update public.assignments
  set borrower_name = v_borrower_name,
      ra = left(trim(coalesce(p_ra, '')), 40),
      class_or_sector = left(trim(coalesce(p_class_or_sector, '')), 80),
      profile_type = v_profile_type,
      charger_id = v_next_charger_id,
      notes = left(trim(coalesce(p_notes, '')), 500),
      photo_path = p_photo_path,
      signature_path = p_signature_path,
      signature_timestamp = case
        when p_signature_path is not null then coalesce(p_signature_timestamp, signature_timestamp, now())
        else null
      end
  where id = v_asg.id;

  return query select v_asg.id, v_replaced_paths;
end;
$$;

revoke all on function public.update_assignment_details(
  uuid, text, text, text, text, text, text, text, text, timestamptz, integer
) from public, anon;
grant execute on function public.update_assignment_details(
  uuid, text, text, text, text, text, text, text, text, timestamptz, integer
) to authenticated;

-- 6. Admin-only Soft Delete Assignment
create or replace function public.soft_delete_assignment(
  p_assignment_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_asg public.assignments%rowtype;
  v_fixed_eq public.equipments%rowtype;
  v_now timestamptz := now();
begin
  if public.is_active_admin() is not true then
    raise exception 'Apenas administradores ativos podem excluir vínculos.'
      using errcode = '42501';
  end if;

  if p_assignment_id is null then
    raise exception 'Identificador do vínculo inválido.' using errcode = '22023';
  end if;

  select * into v_asg
  from public.assignments a
  where a.id = p_assignment_id
    and a.deleted_at is null
  for update;

  if not found then
    raise exception 'Vínculo não encontrado.' using errcode = 'P0002';
  end if;

  update public.assignments
  set active = false,
      returned_at = coalesce(returned_at, v_now),
      retention_expires_at = v_now + interval '180 days',
      deleted_at = v_now
  where id = v_asg.id;

  update public.equipments e
  set status = 'available'
  where e.id = v_asg.equipment_id
    and e.deleted_at is null
    and not exists (
      select 1
      from public.assignments other_a
      where other_a.id <> v_asg.id
        and other_a.equipment_id = e.id
        and other_a.active = true
        and other_a.deleted_at is null
    );

  if v_asg.charger_id is not null then
    update public.equipments c
    set status = 'available'
    where c.id = v_asg.charger_id
      and c.deleted_at is null
      and not exists (
        select 1
        from public.assignments other_a
        where other_a.id <> v_asg.id
          and other_a.charger_id = c.id
          and other_a.active = true
          and other_a.deleted_at is null
      );
  end if;

  if v_asg.linked_fixed_equipment_id is not null then
    select * into v_fixed_eq
    from public.equipments f
    where f.id = v_asg.linked_fixed_equipment_id
      and f.deleted_at is null
    for update;

    if found and v_fixed_eq.status = 'maintenance' and exists (
      select 1
      from public.assignments fa
      where fa.equipment_id = v_fixed_eq.id
        and fa.mode = 'fixed'
        and fa.active = true
        and fa.deleted_at is null
    ) then
      update public.equipments
      set status = 'fixed_in_use'
      where id = v_fixed_eq.id;
    end if;
  end if;

  return v_asg.id;
end;
$$;

revoke all on function public.soft_delete_assignment(uuid) from public, anon;
grant execute on function public.soft_delete_assignment(uuid) to authenticated;

-- 7a. Admin-only LGPD Purge of Expired Custody Media (returns storage paths to delete)
create or replace function public.purge_expired_custody_media()
returns text[]
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_paths text[] := '{}'::text[];
  v_row record;
  v_ids uuid[] := '{}'::uuid[];
begin
  if public.is_active_admin() is not true then
    raise exception 'Apenas administradores ativos podem expurgar mídias expiradas.'
      using errcode = '42501';
  end if;

  for v_row in
    select a.id, a.photo_path, a.signature_path
    from public.assignments a
    where a.active = false
      and a.retention_expires_at is not null
      and a.retention_expires_at <= now()
      and (a.photo_path is not null or a.signature_path is not null)
    for update
  loop
    v_ids := array_append(v_ids, v_row.id);
    if v_row.photo_path is not null then
      v_paths := array_append(v_paths, v_row.photo_path);
    end if;
    if v_row.signature_path is not null then
      v_paths := array_append(v_paths, v_row.signature_path);
    end if;
  end loop;

  if cardinality(v_ids) > 0 then
    update public.assignments
    set photo_path = null,
        signature_path = null
    where id = any(v_ids);
  end if;

  return v_paths;
end;
$$;

revoke all on function public.purge_expired_custody_media() from public, anon;
grant execute on function public.purge_expired_custody_media() to authenticated;

-- 7b. Admin-only LGPD Anonymization of a Returned Assignment (returns storage paths to delete)
create or replace function public.anonymize_returned_assignment(
  p_assignment_id uuid
)
returns text[]
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_asg public.assignments%rowtype;
  v_paths text[] := '{}'::text[];
begin
  if public.is_active_admin() is not true then
    raise exception 'Apenas administradores ativos podem anonimizar registros.'
      using errcode = '42501';
  end if;

  if p_assignment_id is null then
    raise exception 'Identificador do vínculo inválido.' using errcode = '22023';
  end if;

  select * into v_asg
  from public.assignments a
  where a.id = p_assignment_id
  for update;

  if not found then
    raise exception 'Vínculo não encontrado.' using errcode = 'P0002';
  end if;

  if v_asg.active is true then
    raise exception 'CONFLICT: não é possível anonimizar um vínculo ainda ativo.'
      using errcode = '40001';
  end if;

  if v_asg.photo_path is not null then
    v_paths := array_append(v_paths, v_asg.photo_path);
  end if;
  if v_asg.signature_path is not null then
    v_paths := array_append(v_paths, v_asg.signature_path);
  end if;

  perform set_config('app.anonymizing_assignment', 'true', true);

  update public.assignments
  set borrower_name = 'TITULAR ANONIMIZADO',
      ra = '',
      class_or_sector = '',
      notes = '',
      photo_path = null,
      signature_path = null,
      signature_timestamp = null
  where id = v_asg.id;

  perform set_config('app.anonymizing_assignment', 'false', true);

  update public.audit_logs
  set before_data = case when before_data is not null then before_data || jsonb_build_object(
        'borrower_name', 'TITULAR ANONIMIZADO',
        'ra', '',
        'class_or_sector', '',
        'notes', '',
        'photo_path', null,
        'signature_path', null
      ) else null end,
      after_data = case when after_data is not null then after_data || jsonb_build_object(
        'borrower_name', 'TITULAR ANONIMIZADO',
        'ra', '',
        'class_or_sector', '',
        'notes', '',
        'photo_path', null,
        'signature_path', null
      ) else null end
  where entity = 'assignments'
    and entity_id = p_assignment_id;

  return v_paths;
end;
$$;

revoke all on function public.anonymize_returned_assignment(uuid) from public, anon;
grant execute on function public.anonymize_returned_assignment(uuid) to authenticated;

-- 9. Update soft_delete_equipments to also set 180-day LGPD retention_expires_at on closed assignments
create or replace function public.soft_delete_equipments(p_equipment_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
  v_deleted_count integer := 0;
  v_now timestamptz := now();
begin
  if public.is_active_admin() is not true then
    raise exception 'Apenas administradores ativos podem excluir equipamentos.'
      using errcode = '42501';
  end if;

  if p_equipment_ids is null then
    return 0;
  end if;

  if array_ndims(p_equipment_ids) is distinct from 1 then
    raise exception 'Lista de equipamentos deve ser unidimensional.' using errcode = '22023';
  end if;

  v_ids := array_remove(p_equipment_ids, null);
  if cardinality(v_ids) is null or cardinality(v_ids) = 0 then
    return 0;
  end if;

  if cardinality(v_ids) > 1000 then
    raise exception 'Limite máximo de 1000 equipamentos por exclusão.' using errcode = '22023';
  end if;

  update public.equipments c
  set status = 'available',
      updated_at = v_now
  where c.deleted_at is null
    and c.type = 'charger'
    and not (c.id = any(v_ids))
    and exists (
      select 1
      from public.assignments a
      where a.deleted_at is null
        and a.active = true
        and a.equipment_id = any(v_ids)
        and a.charger_id = c.id
    );

  update public.assignments a
  set charger_id = case when a.charger_id = any(v_ids) then null else a.charger_id end,
      linked_fixed_equipment_id = case
        when a.linked_fixed_equipment_id = any(v_ids) then null
        else a.linked_fixed_equipment_id
      end
  where a.deleted_at is null
    and a.active = true
    and not (a.equipment_id = any(v_ids))
    and (
      a.charger_id = any(v_ids)
      or a.linked_fixed_equipment_id = any(v_ids)
    );

  update public.assignments a
  set active = false,
      returned_at = coalesce(a.returned_at, v_now),
      retention_expires_at = coalesce(a.retention_expires_at, v_now + interval '180 days'),
      deleted_at = v_now
  where a.deleted_at is null
    and a.active = true
    and a.equipment_id = any(v_ids);

  update public.equipments e
  set deleted_at = v_now
  where e.deleted_at is null
    and e.id = any(v_ids);

  get diagnostics v_deleted_count = row_count;
  return v_deleted_count;
end;
$$;

revoke all on function public.soft_delete_equipments(uuid[]) from public, anon;
grant execute on function public.soft_delete_equipments(uuid[]) to authenticated;
