-- Anglo ChromeControl v1 - Slice A: Free Normalized Alphanumeric Equipment Codes (ADR 0002)
-- Replaces the strict 001..500 code restriction with normalized alphanumeric codes (1..40 safe chars),
-- keeps internal (type, code) uniqueness, and caps batch creation at 500 items per operation.

-- 1. Canonical normalization & safe code validation helpers
create or replace function public.normalize_equipment_code(p_raw text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select upper(regexp_replace(btrim(coalesce(p_raw, '')), '\s+', ' ', 'g'));
$$;

revoke all on function public.normalize_equipment_code(text) from public, anon;
grant execute on function public.normalize_equipment_code(text) to authenticated;

create or replace function public.is_valid_equipment_code(p_code text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_code is not null
    and p_code = public.normalize_equipment_code(p_code)
    and char_length(p_code) between 1 and 40
    and position('..' in p_code) = 0
    and p_code ~ '^[A-Z0-9][A-Z0-9._/ -]{0,39}$';
$$;

revoke all on function public.is_valid_equipment_code(text) from public, anon;
grant execute on function public.is_valid_equipment_code(text) to authenticated;

-- 2. Drop legacy 001..500 CHECK constraint(s) on public.equipments and add free code constraint
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.equipments'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~* '500'
      and pg_get_constraintdef(oid) ~* 'code'
  loop
    execute format('alter table public.equipments drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.equipments drop constraint if exists equipments_free_code_check;
alter table public.equipments
  add constraint equipments_free_code_check
  check (
    code = upper(regexp_replace(btrim(code), '\s+', ' ', 'g'))
    and char_length(code) between 1 and 40
    and position('..' in code) = 0
    and code ~ '^[A-Z0-9][A-Z0-9._/ -]{0,39}$'
  );

-- 3. Replace batch_create_equipments (any positive integer range, max 500 items per batch, no zero-padding)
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
     or (p_end_num - p_start_num + 1) > 500 then
    raise exception 'Informe um intervalo inteiro positivo válido (máximo de 500 itens por lote).'
      using errcode = '22023';
  end if;

  v_total := p_end_num - p_start_num + 1;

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

-- 4. Replace deliver_equipment with normalized free-code validation (exact 16-param signature)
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
  v_equipment_code text;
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

-- 5. Replace update_assignment_details with normalized free-code validation (exact 11-param signature)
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
