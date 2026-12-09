-- Operators, including a dedicated kiosk account, keep the existing staff workflows.
-- Administrator sessions require MFA before reaching custody data or admin RPCs.
create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.current_user_role() = 'admin' and auth.jwt()->>'aal' = 'aal2',
    false
  );
$$;

create or replace function public.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    case public.current_user_role()
      when 'operator' then true
      when 'admin' then auth.jwt()->>'aal' = 'aal2'
      else false
    end,
    false
  );
$$;

revoke all on function public.is_active_admin() from public, anon;
revoke all on function public.is_active_staff() from public, anon;
grant execute on function public.is_active_admin() to authenticated;
grant execute on function public.is_active_staff() to authenticated;
