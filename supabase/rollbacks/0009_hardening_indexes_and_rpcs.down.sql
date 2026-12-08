-- Rollback for 0009_hardening_indexes_and_rpcs.sql
-- Execute only if reverting migration 0009 in staging/production after DB backup.

drop index if exists public.audit_logs_entity_entity_id_created_idx;
drop index if exists public.audit_logs_created_at_desc_idx;
drop index if exists public.audit_logs_actor_id_idx;
drop index if exists public.assignments_linked_fixed_idx;
drop index if exists public.assignments_delivered_by_idx;
drop index if exists public.assignments_returned_by_idx;
drop index if exists public.assignments_retention_purge_idx;
drop index if exists public.assignments_active_list_created_idx;

drop index if exists public.assignments_equipment_active_uidx;
create index if not exists assignments_equipment_active_idx
  on public.assignments (equipment_id)
  where active = true and deleted_at is null;

drop index if exists public.assignments_charger_active_uidx;
create index if not exists assignments_charger_active_idx
  on public.assignments (charger_id)
  where active = true and deleted_at is null and charger_id is not null;

alter table public.assignments drop constraint if exists assignments_photo_path_kind_check;
alter table public.assignments drop constraint if exists assignments_signature_path_kind_check;
alter table public.assignments drop constraint if exists assignments_return_signature_path_kind_check;

drop function if exists public.is_valid_custody_media_path_for_kind(text, text);
drop function if exists public.create_equipment(text, text, text, text);

grant insert on public.equipments to authenticated;
-- Note: to revert RPC bodies to pre-0009 versions, re-apply 0005, 0006, 0007, and 0008.
