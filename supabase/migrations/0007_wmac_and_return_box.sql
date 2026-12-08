-- Anglo ChromeControl v1 - WMAC on equipments & original return box tracking
-- Adds wmac column on public.equipments, return_box_returned on public.assignments,
-- and updates public.return_equipment from 10-param to 11-param preserving all security hardening.

-- 1. Add WMAC column to public.equipments
alter table public.equipments
  add column if not exists wmac text not null default '';

alter table public.equipments drop constraint if exists equipments_valid_wmac_check;
alter table public.equipments
  add constraint equipments_valid_wmac_check
  check (
    wmac = ''
    or (
      wmac = upper(btrim(wmac))
      and char_length(wmac) <= 40
      and position('..' in wmac) = 0
      and wmac ~ '^[A-Z0-9][A-Z0-9:._ -]{0,39}$'
    )
  );

-- 2. Add return_box_returned column to public.assignments
alter table public.assignments
  add column if not exists return_box_returned boolean;

-- 3. Update return_equipment (drop exact 10-param, recreate as 11-param with p_return_box_returned)
drop function if exists public.return_equipment(
  uuid, boolean, integer, text, boolean, text, boolean, text, text, timestamptz
);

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
  uuid, boolean, integer, text, boolean, text, boolean, text, text, timestamptz, boolean
) from public, anon;
grant execute on function public.return_equipment(
  uuid, boolean, integer, text, boolean, text, boolean, text, text, timestamptz, boolean
) to authenticated;
