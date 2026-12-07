-- Anglo ChromeControl v1 - Slice 2: Atomic Inventory RPCs & NULL-safe Admin Check
-- Fixes 3-valued logic in is_active_admin(), validates array inputs, and ensures atomic soft-delete + batch create.

create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.current_user_role() = 'admin', false);
$$;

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

  -- 1. Release chargers currently paired with active assignments of deleted chromebooks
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

  -- 2. Detach deleted chargers or linked fixed chromebooks from remaining active assignments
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

  -- 3. Close and soft-delete ONLY active assignments of deleted chromebooks (preserve historical inactive records)
  update public.assignments a
  set active = false,
      returned_at = coalesce(a.returned_at, v_now),
      deleted_at = v_now
  where a.deleted_at is null
    and a.active = true
    and a.equipment_id = any(v_ids);

  -- 4. Soft-delete target equipments (audit trigger records SOFT_DELETE automatically)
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

-- Atomic batch create for 001..500 respecting partial unique index (where deleted_at is null)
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

  if p_start_num is null or p_end_num is null or p_start_num < 1 or p_end_num > 500 or p_start_num > p_end_num then
    raise exception 'Intervalo de etiquetas deve estar estritamente entre 001 e 500.'
      using errcode = '22023';
  end if;

  v_total := p_end_num - p_start_num + 1;

  insert into public.equipments (type, code, status, notes)
  select
    p_type,
    lpad(n::text, 3, '0'),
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
