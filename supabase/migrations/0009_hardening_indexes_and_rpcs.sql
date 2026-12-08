-- Anglo ChromeControl v1.1 - Hardening, Performance Indexes, Least-Privilege RPCs & State Integrity
-- Rollback script: supabase/rollbacks/0009_hardening_indexes_and_rpcs.down.sql
--
-- Fixes & Hardening:
-- 1. Performance indexes on audit_logs (entity+entity_id, created_at, actor_id) and assignments FKs/retention.
-- 2. Upgrade active-custody indexes on assignments to UNIQUE partial indexes (DB-enforced single active holder).
-- 3. Least privilege: add create_equipment SECURITY DEFINER RPC, revoke direct INSERT on public.equipments,
--    and revoke EXECUTE from public/anon on all helper & trigger functions.
-- 4. Column-specific custody media path validation (photo vs signature vs return_signature).
-- 5. Fix return_equipment to set/preserve 'maintenance' when returning damaged or already-in-maintenance Chromebooks
--    and lock paired charger rows FOR UPDATE.
-- 6. Fix soft_delete_assignment, update_assignment_details, and soft_delete_equipments state-corruption & locking bugs.
-- 7. Fix deliver_equipment client_mutation_id idempotency under soft-delete & concurrent retry (23505).
-- 8. Cast range arithmetic in batch_create_equipments to bigint to avoid 32-bit overflow.
-- 9. Mask signature_timestamp & return_signature_timestamp in audit_logs during LGPD anonymization.

-- ============================================================================
-- 1. Performance & Foreign-Key Indexes
-- ============================================================================
create index if not exists audit_logs_entity_entity_id_created_idx
  on public.audit_logs (entity, entity_id, created_at desc);

create index if not exists audit_logs_created_at_desc_idx
  on public.audit_logs (created_at desc);

create index if not exists audit_logs_actor_id_idx
  on public.audit_logs (actor_id)
  where actor_id is not null;

create index if not exists assignments_linked_fixed_idx
  on public.assignments (linked_fixed_equipment_id)
  where linked_fixed_equipment_id is not null and deleted_at is null;

create index if not exists assignments_delivered_by_idx
  on public.assignments (delivered_by);

create index if not exists assignments_returned_by_idx
  on public.assignments (returned_by)
  where returned_by is not null;

create index if not exists assignments_retention_purge_idx
  on public.assignments (retention_expires_at)
  where active = false
    and retention_expires_at is not null
    and (photo_path is not null or signature_path is not null or return_signature_path is not null);

create index if not exists assignments_active_list_created_idx
  on public.assignments (created_at desc)
  where deleted_at is null;

-- ============================================================================
-- 2. Enforce Single Active Holder per Equipment & Charger (UNIQUE partial indexes)
-- ============================================================================
drop index if exists public.assignments_equipment_active_idx;
create unique index if not exists assignments_equipment_active_uidx
  on public.assignments (equipment_id)
  where active = true and deleted_at is null;

drop index if exists public.assignments_charger_active_idx;
create unique index if not exists assignments_charger_active_uidx
  on public.assignments (charger_id)
  where active = true and deleted_at is null and charger_id is not null;

-- ============================================================================
-- 3. Least-Privilege Function & Table Revocations
-- ============================================================================
revoke all on function public.current_user_role() from public, anon;
grant execute on function public.current_user_role() to authenticated;

revoke all on function public.is_active_staff() from public, anon;
grant execute on function public.is_active_staff() to authenticated;

revoke all on function public.is_active_admin() from public, anon;
grant execute on function public.is_active_admin() to authenticated;

revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.bump_version_and_updated_at() from public, anon, authenticated;
revoke all on function public.prevent_delivered_by_change() from public, anon, authenticated;
revoke all on function public.record_audit_log() from public, anon, authenticated;

-- Revoke direct INSERT on public.equipments so all creations pass through validated RPCs
revoke insert on public.equipments from authenticated;

-- NOTE (Admin MFA AAL2 enforcement - seguranca-dev.md #3):
-- After all admin accounts enroll TOTP MFA in "Minha Conta -> Segurança (2FA)",
-- tighten public.is_active_admin() with:
--   and coalesce(auth.jwt()->>'aal', '') = 'aal2'
-- Kept opt-in here so existing admins can enroll TOTP without immediate lockout.

-- ============================================================================
-- 4. Column-Specific Custody Media Path Validators
-- ============================================================================
create or replace function public.is_valid_custody_media_path_for_kind(
  p_path text,
  p_kind text
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_path is null
    or (
      p_kind in ('photo', 'signature', 'return_signature')
      and p_path ~ ('^assignments/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/' || p_kind || '\.(jpg|png|webp)$')
    );
$$;

revoke all on function public.is_valid_custody_media_path_for_kind(text, text) from public, anon;
grant execute on function public.is_valid_custody_media_path_for_kind(text, text) to authenticated;

alter table public.assignments drop constraint if exists assignments_photo_path_kind_check;
alter table public.assignments
  add constraint assignments_photo_path_kind_check
  check (public.is_valid_custody_media_path_for_kind(photo_path, 'photo'));

alter table public.assignments drop constraint if exists assignments_signature_path_kind_check;
alter table public.assignments
  add constraint assignments_signature_path_kind_check
  check (public.is_valid_custody_media_path_for_kind(signature_path, 'signature'));

alter table public.assignments drop constraint if exists assignments_return_signature_path_kind_check;
alter table public.assignments
  add constraint assignments_return_signature_path_kind_check
  check (public.is_valid_custody_media_path_for_kind(return_signature_path, 'return_signature'));

-- ============================================================================
-- 5. Safe Single-Equipment Creation RPC (Replaces Direct INSERT)
-- ============================================================================
create or replace function public.create_equipment(
  p_type text,
  p_code text,
  p_wmac text default '',
  p_notes text default ''
)
returns public.equipments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_type text;
  v_code text;
  v_wmac text;
  v_notes text;
  v_created public.equipments%rowtype;
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem cadastrar equipamentos.'
      using errcode = '42501';
  end if;

  v_type := lower(btrim(coalesce(p_type, '')));
  if v_type not in ('chromebook', 'charger') then
    raise exception 'Tipo de equipamento inválido.' using errcode = '22023';
  end if;

  v_code := public.normalize_equipment_code(p_code);
  if not public.is_valid_equipment_code(v_code) then
    raise exception 'Código de equipamento inválido. Use até 40 caracteres alfanuméricos seguros.'
      using errcode = '22023';
  end if;

  v_wmac := case
    when v_type = 'chromebook' then upper(btrim(coalesce(p_wmac, '')))
    else ''
  end;

  if not (
    v_wmac = ''
    or (
      char_length(v_wmac) <= 40
      and position('..' in v_wmac) = 0
      and v_wmac ~ '^[A-Z0-9][A-Z0-9:._ -]{0,39}$'
    )
  ) then
    raise exception 'Endereço MAC (WMAC) inválido.' using errcode = '22023';
  end if;

  v_notes := left(
    btrim(
      regexp_replace(
        coalesce(p_notes, ''),
        E'[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]',
        '',
        'g'
      )
    ),
    500
  );

  insert into public.equipments (type, code, status, wmac, notes)
  values (v_type, v_code, 'available', v_wmac, v_notes)
  returning * into v_created;

  return v_created;
end;
$$;

revoke all on function public.create_equipment(text, text, text, text) from public, anon;
grant execute on function public.create_equipment(text, text, text, text) to authenticated;

-- ============================================================================
-- 6. Harden batch_create_equipments (bigint arithmetic prevents 32-bit overflow)
-- ============================================================================
create or replace function public.batch_create_equipments(
  p_type text,
  p_start_num integer,
  p_end_num integer,
  p_notes text default ''
)
returns table (created_count integer, skipped_count integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
  v_created integer := 0;
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem cadastrar equipamentos.'
      using errcode = '42501';
  end if;

  if p_type is null or p_type not in ('chromebook', 'charger') then
    raise exception 'Tipo de equipamento inválido.' using errcode = '22023';
  end if;

  if p_start_num is null
     or p_end_num is null
     or p_start_num < 1
     or p_end_num < p_start_num
     or (p_end_num::bigint - p_start_num::bigint + 1) > 500 then
    raise exception 'Informe um intervalo inteiro positivo válido (máximo de 500 itens por lote).'
      using errcode = '22023';
  end if;

  v_total := (p_end_num::bigint - p_start_num::bigint + 1)::integer;

  insert into public.equipments (type, code, status, notes)
  select
    p_type,
    n::text,
    'available',
    coalesce(left(trim(p_notes), 500), '')
  from generate_series(p_start_num, p_end_num) as n
  on conflict (type, code) where deleted_at is null do nothing;

  get diagnostics v_created = row_count;
  return query select v_created, (v_total - v_created);
end;
$$;

revoke all on function public.batch_create_equipments(text, integer, integer, text) from public, anon;
grant execute on function public.batch_create_equipments(text, integer, integer, text) to authenticated;

-- ============================================================================
-- 7. Harden Audit Trigger & LGPD Anonymization (mask timestamps too)
-- ============================================================================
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
    'signature_timestamp', null,
    'return_signature_path', null,
    'return_signature_timestamp', null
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

revoke all on function public.record_audit_log() from public, anon, authenticated;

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
  v_mask jsonb := jsonb_build_object(
    'borrower_name', 'TITULAR ANONIMIZADO',
    'ra', '',
    'class_or_sector', '',
    'notes', '',
    'return_notes', '',
    'photo_path', null,
    'signature_path', null,
    'signature_timestamp', null,
    'return_signature_path', null,
    'return_signature_timestamp', null
  );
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
  set before_data = case when before_data is not null then before_data || v_mask else null end,
      after_data = case when after_data is not null then after_data || v_mask else null end
  where entity = 'assignments'
    and entity_id = p_assignment_id;

  return v_paths;
end;
$$;

revoke all on function public.anonymize_returned_assignment(uuid) from public, anon;
grant execute on function public.anonymize_returned_assignment(uuid) to authenticated;

-- ============================================================================
-- 8. Harden deliver_equipment (idempotency with soft-delete + kind-specific media check)
-- ============================================================================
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
    -- Check across all rows (including soft-deleted) so retries never hit 23505 on client_mutation_id
    select a.id into v_existing_asg_id
    from public.assignments a
    where a.client_mutation_id = p_client_mutation_id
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

  if not public.is_valid_custody_media_path_for_kind(p_photo_path, 'photo')
     or not public.is_valid_custody_media_path_for_kind(p_signature_path, 'signature') then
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

  begin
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
  exception
    when unique_violation then
      if p_client_mutation_id is not null then
        select a.id into v_existing_asg_id
        from public.assignments a
        where a.client_mutation_id = p_client_mutation_id
        limit 1;
        if v_existing_asg_id is not null then
          return v_existing_asg_id;
        end if;
      end if;
      raise exception 'CONFLICT: equipamento ou carregador já possui vínculo ativo.'
        using errcode = '40001';
  end;

  return v_asg_id;
end;
$$;

revoke all on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, uuid, integer, integer, boolean, text
) from public, anon;
grant execute on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text, timestamptz, uuid, integer, integer, boolean, text
) to authenticated;

-- ============================================================================
-- 9. Fix return_equipment (damaged/maintenance stays in 'maintenance', lock charger)
-- ============================================================================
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
  p_return_signature_timestamp timestamptz default null,
  p_return_box_returned boolean default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_eq public.equipments%rowtype;
  v_asg public.assignments%rowtype;
  v_ch public.equipments%rowtype;
  v_fixed_eq public.equipments%rowtype;
  v_has_fixed_owner boolean := false;
  v_return_condition text;
  v_return_contract_version text;
  v_next_eq_status text;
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

  if not public.is_valid_custody_media_path_for_kind(p_return_signature_path, 'return_signature') then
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
      return_box_returned = p_return_box_returned,
      return_notes = left(trim(coalesce(p_return_notes, '')), 500),
      return_contract_accepted = coalesce(p_return_contract_accepted, false),
      return_contract_version = v_return_contract_version,
      return_signature_path = p_return_signature_path,
      return_signature_timestamp = case
        when p_return_signature_path is not null then coalesce(p_return_signature_timestamp, v_now)
        else null
      end
  where id = v_asg.id;

  -- Preserve/set maintenance status if device was returned damaged or was already in maintenance
  v_next_eq_status := case
    when v_return_condition in ('damaged', 'damaged_and_missing_charger') or v_eq.status = 'maintenance'
      then 'maintenance'
    else 'available'
  end;

  update public.equipments
  set status = v_next_eq_status,
      notes = case
        when v_return_condition in ('damaged', 'damaged_and_missing_charger') then
          case
            when trim(coalesce(notes, '')) = '' then 'Devolvido com avaria registrada no Termo de Devolução.'
            when char_length(notes) <= 440 then notes || E'\nDevolvido com avaria registrada no Termo de Devolução.'
            else notes
          end
        else notes
      end
  where id = v_eq.id;

  if v_asg.charger_id is not null then
    select * into v_ch
    from public.equipments c
    where c.id = v_asg.charger_id
      and c.deleted_at is null
    for update;

    if found and not exists (
      select 1
      from public.assignments other_a
      where other_a.id <> v_asg.id
        and other_a.charger_id = v_ch.id
        and other_a.active = true
        and other_a.deleted_at is null
    ) then
      if p_return_charger_returned is false then
        update public.equipments c
        set status = 'maintenance',
            notes = case
              when trim(coalesce(c.notes, '')) = '' then 'Carregador não devolvido no encerramento do vínculo.'
              when char_length(c.notes) <= 440 then c.notes || E'\nCarregador não devolvido no encerramento do vínculo.'
              else c.notes
            end
        where c.id = v_ch.id;
      elsif v_ch.status <> 'maintenance' then
        update public.equipments c
        set status = 'available'
        where c.id = v_ch.id;
      end if;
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
  uuid, boolean, integer, text, boolean, text, boolean, text, text, timestamptz, boolean
) from public, anon;
grant execute on function public.return_equipment(
  uuid, boolean, integer, text, boolean, text, boolean, text, text, timestamptz, boolean
) to authenticated;

-- ============================================================================
-- 10. Fix update_assignment_details (block anonymized edits, guard charger maintenance)
-- ============================================================================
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
  v_old_ch public.equipments%rowtype;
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

  if v_asg.borrower_name = 'TITULAR ANONIMIZADO' then
    raise exception 'CONFLICT: registros anonimizados conforme LGPD não podem ser editados.'
      using errcode = '40001';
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

  if not public.is_valid_custody_media_path_for_kind(p_photo_path, 'photo')
     or not public.is_valid_custody_media_path_for_kind(p_signature_path, 'signature') then
    raise exception 'Caminho de mídia inválido.' using errcode = '22023';
  end if;

  v_charger_code := nullif(public.normalize_equipment_code(p_charger_code), '');
  if v_charger_code is not null then
    if not public.is_valid_equipment_code(v_charger_code) then
      raise exception 'Código de carregador inválido. Use até 40 caracteres alfanuméricos seguros.'
        using errcode = '22023';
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

    if v_asg.active and (
      (v_new_ch.status <> 'available' and v_new_ch.id is distinct from v_asg.charger_id)
      or exists (
        select 1
        from public.assignments other_a
        where other_a.id <> v_asg.id
          and other_a.charger_id = v_new_ch.id
          and other_a.active = true
          and other_a.deleted_at is null
      )
    ) then
      raise exception 'CONFLICT: carregador já está vinculado a outro atendimento.' using errcode = '40001';
    end if;

    v_next_charger_id := v_new_ch.id;
  end if;

  -- Only update charger status when the assignment is still active and charger is not in maintenance
  if v_asg.active and v_asg.charger_id is not null and v_asg.charger_id is distinct from v_next_charger_id then
    select * into v_old_ch
    from public.equipments c
    where c.id = v_asg.charger_id
      and c.deleted_at is null
    for update;

    if found and v_old_ch.status <> 'maintenance' and not exists (
      select 1
      from public.assignments other_a
      where other_a.id <> v_asg.id
        and other_a.charger_id = v_old_ch.id
        and other_a.active = true
        and other_a.deleted_at is null
    ) then
      update public.equipments
      set status = 'available'
      where id = v_old_ch.id;
    end if;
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

-- ============================================================================
-- 11. Fix soft_delete_assignment (never alter equipment when deleting returned row or maintenance item)
-- ============================================================================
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

  -- Lock related equipments in deterministic UUID order before mutating
  perform 1
  from public.equipments e
  where e.id in (v_asg.equipment_id, v_asg.charger_id, v_asg.linked_fixed_equipment_id)
    and e.deleted_at is null
  order by e.id
  for update;

  update public.assignments
  set active = false,
      returned_at = coalesce(returned_at, v_now),
      retention_expires_at = coalesce(retention_expires_at, v_now + interval '180 days'),
      deleted_at = v_now
  where id = v_asg.id;

  -- Only release equipments if the assignment was actually active
  if v_asg.active is true then
    update public.equipments e
    set status = 'available'
    where e.id = v_asg.equipment_id
      and e.deleted_at is null
      and e.status <> 'maintenance'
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
        and c.status <> 'maintenance'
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
        and f.deleted_at is null;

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
  end if;

  return v_asg.id;
end;
$$;

revoke all on function public.soft_delete_assignment(uuid) from public, anon;
grant execute on function public.soft_delete_assignment(uuid) to authenticated;

-- ============================================================================
-- 12. Fix soft_delete_equipments (FOR UPDATE locking, guard chargers, restore linked fixed)
-- ============================================================================
create or replace function public.soft_delete_equipments(p_equipment_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
  v_linked_fixed_ids uuid[];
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

  -- Lock target equipments in deterministic order
  perform 1
  from public.equipments e
  where e.id = any(v_ids)
    and e.deleted_at is null
  order by e.id
  for update;

  -- Lock active assignments referencing any target equipment
  perform 1
  from public.assignments a
  where a.deleted_at is null
    and a.active = true
    and (
      a.equipment_id = any(v_ids)
      or a.charger_id = any(v_ids)
      or a.linked_fixed_equipment_id = any(v_ids)
    )
  order by a.id
  for update;

  -- Capture linked fixed Chromebooks from active reserve assignments being soft-deleted
  select coalesce(array_agg(distinct a.linked_fixed_equipment_id), array[]::uuid[])
  into v_linked_fixed_ids
  from public.assignments a
  where a.deleted_at is null
    and a.active = true
    and a.equipment_id = any(v_ids)
    and a.linked_fixed_equipment_id is not null
    and not (a.linked_fixed_equipment_id = any(v_ids));

  -- Soft-delete active assignments owned by deleted equipments first
  update public.assignments a
  set active = false,
      returned_at = coalesce(a.returned_at, v_now),
      retention_expires_at = coalesce(a.retention_expires_at, v_now + interval '180 days'),
      deleted_at = v_now
  where a.deleted_at is null
    and a.active = true
    and a.equipment_id = any(v_ids);

  -- Release paired chargers only if not in maintenance and not used by any other active assignment
  update public.equipments c
  set status = 'available'
  where c.deleted_at is null
    and c.type = 'charger'
    and c.status <> 'maintenance'
    and not (c.id = any(v_ids))
    and exists (
      select 1
      from public.assignments a
      where a.deleted_at = v_now
        and a.equipment_id = any(v_ids)
        and a.charger_id = c.id
    )
    and not exists (
      select 1
      from public.assignments other_a
      where other_a.deleted_at is null
        and other_a.active = true
        and other_a.charger_id = c.id
    );

  -- Unlink deleted chargers/fixed refs from remaining active assignments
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

  -- Restore linked fixed Chromebooks whose reserve substitute was deleted
  if cardinality(v_linked_fixed_ids) > 0 then
    update public.equipments f
    set status = case
      when exists (
        select 1
        from public.assignments fa
        where fa.equipment_id = f.id
          and fa.mode = 'fixed'
          and fa.active = true
          and fa.deleted_at is null
      ) then 'fixed_in_use'
      else 'available'
    end
    where f.id = any(v_linked_fixed_ids)
      and f.deleted_at is null
      and f.status = 'maintenance';
  end if;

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
