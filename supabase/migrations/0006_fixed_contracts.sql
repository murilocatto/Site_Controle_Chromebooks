-- Anglo ChromeControl v1 - Slice B: Fixed Chromebook Delivery & Return Contracts
-- Adds delivery/return contract acceptance, physical condition inspection, return signature media,
-- LGPD masking/purge/anonymization coverage for return_signature_path & return_notes, and updated RPCs.

-- 1. Extend public.assignments with contract and return inspection columns
alter table public.assignments
  add column if not exists delivery_contract_accepted boolean not null default false,
  add column if not exists delivery_contract_version text not null default ''
    check (char_length(delivery_contract_version) <= 20),
  add column if not exists return_condition text not null default ''
    check (return_condition in ('', 'good', 'damaged', 'missing_charger', 'damaged_and_missing_charger')),
  add column if not exists return_charger_returned boolean,
  add column if not exists return_notes text not null default ''
    check (char_length(return_notes) <= 500),
  add column if not exists return_contract_accepted boolean not null default false,
  add column if not exists return_contract_version text not null default ''
    check (char_length(return_contract_version) <= 20),
  add column if not exists return_signature_path text,
  add column if not exists return_signature_timestamp timestamptz,
  add column if not exists returned_by uuid references auth.users(id);

-- 2. Extend custody media path validator and Storage reference check to support return_signature
create or replace function public.is_valid_custody_media_path(p_path text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_path is null
    or p_path ~ '^assignments/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(photo|signature|return_signature)\.(jpg|png|webp)$';
$$;

revoke all on function public.is_valid_custody_media_path(text) from public, anon;
grant execute on function public.is_valid_custody_media_path(text) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'assignments_valid_return_signature_path_check'
  ) then
    alter table public.assignments
      add constraint assignments_valid_return_signature_path_check
      check (public.is_valid_custody_media_path(return_signature_path));
  end if;
end $$;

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
       or a.return_signature_path = p_path
  );
$$;

revoke all on function public.is_custody_media_referenced(text) from public, anon;
grant execute on function public.is_custody_media_referenced(text) to authenticated;

-- 3. Update audit trigger & LGPD purge/anonymization routines to cover return_notes & return_signature_path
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
    'return_notes', '',
    'photo_path', null,
    'signature_path', null,
    'return_signature_path', null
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
    select a.id, a.photo_path, a.signature_path, a.return_signature_path
    from public.assignments a
    where a.active = false
      and a.retention_expires_at is not null
      and a.retention_expires_at <= now()
      and (
        a.photo_path is not null
        or a.signature_path is not null
        or a.return_signature_path is not null
      )
    for update
  loop
    v_ids := array_append(v_ids, v_row.id);
    if v_row.photo_path is not null then
      v_paths := array_append(v_paths, v_row.photo_path);
    end if;
    if v_row.signature_path is not null then
      v_paths := array_append(v_paths, v_row.signature_path);
    end if;
    if v_row.return_signature_path is not null then
      v_paths := array_append(v_paths, v_row.return_signature_path);
    end if;
  end loop;

  if cardinality(v_ids) > 0 then
    update public.assignments
    set photo_path = null,
        signature_path = null,
        return_signature_path = null
    where id = any(v_ids);
  end if;

  return v_paths;
end;
$$;

revoke all on function public.purge_expired_custody_media() from public, anon;
grant execute on function public.purge_expired_custody_media() to authenticated;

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
  if v_asg.return_signature_path is not null then
    v_paths := array_append(v_paths, v_asg.return_signature_path);
  end if;

  perform set_config('app.anonymizing_assignment', 'true', true);

  update public.assignments
  set borrower_name = 'TITULAR ANONIMIZADO',
      ra = '',
      class_or_sector = '',
      notes = '',
      return_notes = '',
      photo_path = null,
      signature_path = null,
      signature_timestamp = null,
      return_signature_path = null,
      return_signature_timestamp = null
  where id = v_asg.id;

  perform set_config('app.anonymizing_assignment', 'false', true);

  update public.audit_logs
  set before_data = case when before_data is not null then before_data || jsonb_build_object(
        'borrower_name', 'TITULAR ANONIMIZADO',
        'ra', '',
        'class_or_sector', '',
        'notes', '',
        'return_notes', '',
        'photo_path', null,
        'signature_path', null,
        'return_signature_path', null
      ) else null end,
      after_data = case when after_data is not null then after_data || jsonb_build_object(
        'borrower_name', 'TITULAR ANONIMIZADO',
        'ra', '',
        'class_or_sector', '',
        'notes', '',
        'return_notes', '',
        'photo_path', null,
        'signature_path', null,
        'return_signature_path', null
      ) else null end
  where entity = 'assignments'
    and entity_id = p_assignment_id;

  return v_paths;
end;
$$;

revoke all on function public.anonymize_returned_assignment(uuid) from public, anon;
grant execute on function public.anonymize_returned_assignment(uuid) to authenticated;

-- 4. Update deliver_equipment (drop 16-param, create 18-param with delivery contract acceptance & version)
drop function if exists public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, uuid, integer, integer
);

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
  p_expected_charger_version integer default null,
  p_delivery_contract_accepted boolean default false,
  p_delivery_contract_version text default ''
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
  v_equipment_code text;
  v_charger_code text;
  v_charger_id uuid := null;
  v_linked_fixed_code text;
  v_linked_fixed_id uuid := null;
  v_target_status text;
  v_reason text;
  v_borrower_name text;
  v_profile_type text;
  v_contract_version text;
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

  v_equipment_code := public.normalize_equipment_code(p_equipment_code);
  if not public.is_valid_equipment_code(v_equipment_code) then
    raise exception 'Código de Chromebook inválido. Use até 40 caracteres alfanuméricos seguros.'
      using errcode = '22023';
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

  v_contract_version := trim(coalesce(p_delivery_contract_version, ''));
  if char_length(v_contract_version) > 20 then
    raise exception 'Versão do termo de entrega inválida.' using errcode = '22023';
  end if;

  if p_mode = 'fixed' and (
    coalesce(p_delivery_contract_accepted, false) is not true
    or trim(coalesce(p_delivery_contract_version, '')) = ''
  ) then
    raise exception 'Aceite e versão do Termo de Entrega são obrigatórios para Kits Fixos.'
      using errcode = '22023';
  end if;

  if not public.is_valid_custody_media_path(p_photo_path)
     or not public.is_valid_custody_media_path(p_signature_path) then
    raise exception 'Caminho de mídia inválido.' using errcode = '22023';
  end if;

  v_target_status := case when p_mode = 'fixed' then 'fixed_in_use' else 'reserve_in_use' end;

  if p_expected_equipment_version is null then
    insert into public.equipments (type, code, status, notes)
    values ('chromebook', v_equipment_code, 'available', '')
    on conflict (type, code) where deleted_at is null do nothing;
  end if;

  select * into v_eq
  from public.equipments e
  where e.type = 'chromebook'
    and e.code = v_equipment_code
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

  v_charger_code := nullif(public.normalize_equipment_code(p_charger_code), '');
  if v_charger_code is not null then
    if not public.is_valid_equipment_code(v_charger_code) then
      raise exception 'Código de carregador inválido. Use até 40 caracteres alfanuméricos seguros.'
        using errcode = '22023';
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
    v_linked_fixed_code := nullif(public.normalize_equipment_code(p_linked_fixed_code), '');
    if v_linked_fixed_code is null
       or not public.is_valid_equipment_code(v_linked_fixed_code) then
      raise exception 'Código do Chromebook Fixo vinculado é obrigatório e deve ser válido.'
        using errcode = '22023';
    end if;

    if v_linked_fixed_code = v_equipment_code then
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
    client_mutation_id,
    delivery_contract_accepted,
    delivery_contract_version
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
    p_client_mutation_id,
    coalesce(p_delivery_contract_accepted, false),
    v_contract_version
  )
  returning id into v_asg_id;

  return v_asg_id;
end;
$$;

revoke all on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, uuid, integer, integer, boolean, text
) from public, anon;
grant execute on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, uuid, integer, integer, boolean, text
) to authenticated;

-- 5. Update return_equipment (drop 3-param, create 10-param with return contract, inspection & return signature)
drop function if exists public.return_equipment(uuid, boolean, integer);

create or replace function public.return_equipment(
  p_equipment_id uuid,
  p_restore_fixed boolean default true,
  p_expected_version integer default null,
  p_return_condition text default '',
  p_return_charger_returned boolean default null,
  p_return_notes text default '',
  p_return_contract_accepted boolean default false,
  p_return_contract_version text default '',
  p_return_signature_path text default null,
  p_return_signature_timestamp timestamptz default null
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
  v_return_condition text;
  v_return_contract_version text;
  v_now timestamptz := now();
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem registrar devoluções.'
      using errcode = '42501';
  end if;

  if p_equipment_id is null then
    raise exception 'Identificador do equipamento inválido.' using errcode = '22023';
  end if;

  v_return_condition := coalesce(p_return_condition, '');
  if v_return_condition not in ('', 'good', 'damaged', 'missing_charger', 'damaged_and_missing_charger') then
    raise exception 'Condição de devolução inválida.' using errcode = '22023';
  end if;

  v_return_contract_version := trim(coalesce(p_return_contract_version, ''));
  if char_length(v_return_contract_version) > 20 then
    raise exception 'Versão do termo de devolução inválida.' using errcode = '22023';
  end if;

  if not public.is_valid_custody_media_path(p_return_signature_path) then
    raise exception 'Caminho de mídia inválido.' using errcode = '22023';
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

  if v_asg.mode = 'fixed' and (
    coalesce(p_return_contract_accepted, false) is not true
    or trim(coalesce(p_return_contract_version, '')) = ''
    or v_return_condition = ''
  ) then
    raise exception 'Termo de Devolução, versão e conferência de estado são obrigatórios para Chromebooks Fixos.'
      using errcode = '22023';
  end if;

  update public.assignments
  set active = false,
      returned_at = v_now,
      returned_by = auth.uid(),
      retention_expires_at = v_now + interval '180 days',
      return_condition = v_return_condition,
      return_charger_returned = p_return_charger_returned,
      return_notes = left(trim(coalesce(p_return_notes, '')), 500),
      return_contract_accepted = coalesce(p_return_contract_accepted, false),
      return_contract_version = v_return_contract_version,
      return_signature_path = p_return_signature_path,
      return_signature_timestamp = case
        when p_return_signature_path is not null then coalesce(p_return_signature_timestamp, v_now)
        else null
      end
  where id = v_asg.id;

  update public.equipments
  set status = 'available'
  where id = v_eq.id;

  if v_asg.charger_id is not null then
    if p_return_charger_returned is false then
      update public.equipments c
      set status = 'maintenance',
          notes = case
            when trim(coalesce(c.notes, '')) = '' then 'Carregador não devolvido no encerramento do vínculo.'
            when char_length(c.notes) <= 440 then c.notes || E'\nCarregador não devolvido no encerramento do vínculo.'
            else c.notes
          end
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
    else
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

revoke all on function public.return_equipment(
  uuid, boolean, integer, text, boolean, text, boolean, text, text, timestamptz
) from public, anon;
grant execute on function public.return_equipment(
  uuid, boolean, integer, text, boolean, text, boolean, text, text, timestamptz
) to authenticated;
