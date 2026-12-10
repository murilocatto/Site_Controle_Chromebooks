-- Serialize use of each mutation ID before looking up an earlier result or
-- locking equipment rows. Parallel retries must resolve to one assignment.
alter function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text,
  timestamptz, uuid, integer, integer, boolean, text
) rename to apply_equipment_delivery;

revoke all on function public.apply_equipment_delivery(
  text, text, text, text, text, text, text, text, text, text, text, text,
  timestamptz, uuid, integer, integer, boolean, text
) from public, anon, authenticated, service_role;

create function public.deliver_equipment(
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
set search_path = ''
as $$
begin
  if public.is_active_staff() is not true then
    raise exception 'Apenas membros ativos da TI podem registrar entregas.'
      using errcode = '42501';
  end if;

  if p_client_mutation_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('chromebooks.delivery:' || p_client_mutation_id::text, 0)
    );
  end if;

  return public.apply_equipment_delivery(
    p_mode, p_equipment_code, p_charger_code, p_borrower_name, p_ra,
    p_class_or_sector, p_profile_type, p_reason, p_linked_fixed_code, p_notes,
    p_photo_path, p_signature_path, p_signature_timestamp, p_client_mutation_id,
    p_expected_equipment_version, p_expected_charger_version,
    p_delivery_contract_accepted, p_delivery_contract_version
  );
end;
$$;

revoke all on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text,
  timestamptz, uuid, integer, integer, boolean, text
) from public, anon;

grant execute on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text,
  timestamptz, uuid, integer, integer, boolean, text
) to authenticated, service_role;
