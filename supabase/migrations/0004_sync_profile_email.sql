-- Sync public.profiles.email whenever auth.users.email is confirmed/updated
create or replace function public.sync_profile_email_from_auth()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email is not null
     and lower(trim(new.email)) is distinct from lower(trim(coalesce(old.email, ''))) then
    update public.profiles
    set email = lower(trim(new.email))
    where id = new.id
      and lower(email) is distinct from lower(trim(new.email));
  end if;
  return new;
end;
$$;

revoke all on function public.sync_profile_email_from_auth() from public, anon, authenticated;

drop trigger if exists trg_auth_users_sync_profile_email on auth.users;
create trigger trg_auth_users_sync_profile_email
  after update of email on auth.users
  for each row execute function public.sync_profile_email_from_auth();
