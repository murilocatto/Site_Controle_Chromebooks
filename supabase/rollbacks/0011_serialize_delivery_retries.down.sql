drop function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text,
  timestamptz, uuid, integer, integer, boolean, text
);

alter function public.apply_equipment_delivery(
  text, text, text, text, text, text, text, text, text, text, text, text,
  timestamptz, uuid, integer, integer, boolean, text
) rename to deliver_equipment;

grant execute on function public.deliver_equipment(
  text, text, text, text, text, text, text, text, text, text, text, text,
  timestamptz, uuid, integer, integer, boolean, text
) to authenticated, service_role;
