-- Anglo ChromeControl v1 - Operational Cleanup, Equipment Edit & Spreadsheet Batch Import
-- Adds:
-- 1. public.soft_delete_returned_assignments(uuid[]) -> admin-only soft-delete for returned contracts ONLY (never touches equipments)
-- 2. public.update_equipment_details(uuid, text, text, integer) -> active staff edit of WMAC & notes with 40001 optimistic locking
-- 3. public.import_equipments_batch(jsonb) -> active staff batch import up to 500 items with strict code & WMAC validation

-- 1. Admin-only cleanup of returned assignments (never modifies public.equipments)
create or replace function public.soft_delete_returned_assignments(
  p_assignment_ids uuid[]
)
returns table (deleted_count integer, media_paths text[])
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
  v_locked_ids uuid[] := array[]::uuid[];
  v_paths text[] := array[]::text[];
  v_row record;
  v_deleted_count integer := 0;
  v_now timestamptz := now();
begin
  if public.is_active_admin() is not true then
    raise exception 'Apenas administradores ativos podem excluir contratos devolvidos.'
      using errcode = '42501';
  end if;

  if p_assignment_ids is null or cardinality(p_assignment_ids) = 0 then
    return query select 0, array[]::text[];
    return;
  end if;

  if array_ndims(p_assignment_ids) is distinct from 1 then
    raise exception 'Lista de contratos deve ser unidimensional.'
      using errcode = '22023';
  end if;

  v_ids := array_remove(p_assignment_ids, null);
  if cardinality(v_ids) is null or cardinality(v_ids) = 0 then
    return query select 0, array[]::text[];
    return;
  end if;

  if cardinality(v_ids) > 500 then
    raise exception 'Limite máximo de 500 contratos por limpeza.'
      using errcode = '22023';
  end if;

  for v_row in
    select a.id, a.active, a.returned_at, a.photo_path, a.signature_path, a.return_signature_path
    from public.assignments a
    where a.id = any(v_ids)
      and a.deleted_at is null
    order by a.id
    for update
  loop
    if v_row.active is true or v_row.returned_at is null then
      raise exception 'CONFLICT: apenas contratos já devolvidos podem ser excluídos. Contratos ativos permanecem protegidos.'
        using errcode = '40001';
    end if;

    v_locked_ids := array_append(v_locked_ids, v_row.id);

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

  if cardinality(v_locked_ids) > 0 then
    update public.assignments
    set deleted_at = v_now,
        photo_path = null,
        signature_path = null,
        return_signature_path = null
    where id = any(v_locked_ids)
      and deleted_at is null
      and active is false
      and returned_at is not null;

    get diagnostics v_deleted_count = row_count;
  end if;

  return query select v_deleted_count, v_paths;
end;
$$;

revoke all on function public.soft_delete_returned_assignments(uuid[]) from public, anon;
grant execute on function public.soft_delete_returned_assignments(uuid[]) to authenticated;

-- 2. Staff edit of equipment WMAC & notes (model + user notes) with optimistic locking
create or replace function public.update_equipment_details(
  p_equipment_id uuid,
  p_wmac text default '',
  p_notes text default '',
  p_expected_version integer default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_eq public.equipments%rowtype;
  v_wmac text;
  v_notes text;
  v_next_version integer;
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem editar equipamentos.'
      using errcode = '42501';
  end if;

  if p_equipment_id is null then
    raise exception 'Identificador do equipamento inválido.'
      using errcode = '22023';
  end if;

  select * into v_eq
  from public.equipments e
  where e.id = p_equipment_id
    and e.deleted_at is null
  for update;

  if not found then
    raise exception 'Equipamento não encontrado.'
      using errcode = 'P0002';
  end if;

  if p_expected_version is not null and v_eq.version <> p_expected_version then
    raise exception 'CONFLICT: equipamento alterado por outro operador.'
      using errcode = '40001';
  end if;

  v_wmac := case
    when v_eq.type = 'chromebook' then upper(btrim(coalesce(p_wmac, '')))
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
    raise exception 'Endereço MAC (WMAC) inválido.'
      using errcode = '22023';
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

  update public.equipments
  set wmac = v_wmac,
      notes = v_notes
  where id = v_eq.id
  returning version into v_next_version;

  return v_next_version;
end;
$$;

revoke all on function public.update_equipment_details(uuid, text, text, integer) from public, anon;
grant execute on function public.update_equipment_details(uuid, text, text, integer) to authenticated;

-- 3. Staff batch import from spreadsheet (1..500 items, ON CONFLICT DO NOTHING on active type+code)
create or replace function public.import_equipments_batch(
  p_items jsonb
)
returns table (created_count integer, skipped_count integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_type text;
  v_code text;
  v_wmac text;
  v_notes text;
  v_created integer := 0;
  v_skipped integer := 0;
  v_row_count integer := 0;
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem importar equipamentos.'
      using errcode = '42501';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 500 then
    raise exception 'Envie uma lista entre 1 e 500 equipamentos por importação.'
      using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Item inválido na lista de importação.'
        using errcode = '22023';
    end if;

    v_type := lower(btrim(coalesce(v_item->>'type', '')));
    if v_type not in ('chromebook', 'charger') then
      raise exception 'Tipo de equipamento inválido na importação.'
        using errcode = '22023';
    end if;

    v_code := public.normalize_equipment_code(v_item->>'code');
    if not public.is_valid_equipment_code(v_code) then
      raise exception 'Código de equipamento inválido na importação.'
        using errcode = '22023';
    end if;

    v_wmac := case
      when v_type = 'chromebook' then upper(btrim(coalesce(v_item->>'wmac', '')))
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
      raise exception 'Endereço MAC (WMAC) inválido na importação.'
        using errcode = '22023';
    end if;

    v_notes := left(
      btrim(
        regexp_replace(
          coalesce(v_item->>'notes', ''),
          E'[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]',
          '',
          'g'
        )
      ),
      500
    );

    insert into public.equipments (type, code, status, wmac, notes)
    values (v_type, v_code, 'available', v_wmac, v_notes)
    on conflict (type, code) where deleted_at is null do nothing;

    get diagnostics v_row_count = row_count;
    if v_row_count > 0 then
      v_created := v_created + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  return query select v_created, v_skipped;
end;
$$;

revoke all on function public.import_equipments_batch(jsonb) from public, anon;
grant execute on function public.import_equipments_batch(jsonb) to authenticated;
