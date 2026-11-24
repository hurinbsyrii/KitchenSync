begin;

alter table public.employee_invitations add column if not exists profile_picture text;
alter table public.company_memberships add column if not exists profile_picture text;

do $$
declare
  table_name text;
  check_name text;
begin
  foreach table_name in array array['employee_invitations', 'company_memberships'] loop
    check_name := table_name || '_profile_picture_check';
    if not exists (
      select 1 from pg_constraint
      where conrelid = to_regclass(format('public.%I', table_name))
        and conname = check_name
    ) then
      execute format(
        'alter table public.%I add constraint %I check (length(profile_picture) <= 60000 and profile_picture ~ %L)',
        table_name, check_name, '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$'
      );
    end if;
  end loop;
end $$;

create or replace function public.ks_invite_employee(
  p_email text, p_name text, p_phone text, p_token text, p_picture text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare invitation_id uuid;
begin
  invitation_id := public.ks_invite_employee(p_email, p_name, p_phone, p_token);
  update public.employee_invitations
  set profile_picture = p_picture
  where id = invitation_id;
  return invitation_id;
end $$;

-- Both employee signup and explicit invitation acceptance create the membership
-- before marking the invitation accepted.
create or replace function private.save_employee_profile_picture()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.company_memberships
  set profile_picture = new.profile_picture
  where user_id = auth.uid() and company_id = new.company_id and role = 'employee';
  if not found then
    raise exception 'Employee membership not found';
  end if;
  new.profile_picture := null;
  return new;
end $$;

create or replace trigger save_employee_profile_picture
before update of accepted_at on public.employee_invitations
for each row when (
  old.accepted_at is null and new.accepted_at is not null
  and new.profile_picture is not null
)
execute function private.save_employee_profile_picture();

revoke all on function private.save_employee_profile_picture() from public, anon, authenticated;
revoke all on function public.ks_invite_employee(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ks_invite_employee(text, text, text, text, text) to authenticated;

commit;
