begin;

create or replace function public.ks_employee_details(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare company uuid := private.require_company(true);
  details jsonb;
begin
  select jsonb_build_object(
    'fullName', coalesce(p.full_name, ''),
    'phone', coalesce(p.phone, ''),
    'profilePicture', m.profile_picture
  ) into details
  from public.company_memberships m
  left join public.profiles p on p.id = m.user_id
  where m.user_id = p_id and m.company_id = company
    and (m.role = 'employee' or m.user_id = auth.uid());
  if not found then
    raise exception 'Employee not found';
  end if;
  return details;
end $$;

create or replace function public.ks_update_employee_details(
  p_id uuid, p_name text, p_phone text, p_picture text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare company uuid := private.require_company(true);
begin
  if p_name is null or length(trim(p_name)) not between 1 and 120
    or p_phone is null or length(trim(p_phone)) > 30 then
    raise exception 'Enter a valid employee name and phone number';
  end if;

  update public.company_memberships m
  set profile_picture = p_picture
  where m.user_id = p_id and m.company_id = company
    and (m.role = 'employee' or m.user_id = auth.uid());
  if not found then
    raise exception 'Employee not found';
  end if;

  insert into public.profiles (id, full_name, phone)
  values (p_id, trim(p_name), trim(p_phone))
  on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone;

  return jsonb_build_object(
    'fullName', trim(p_name),
    'phone', trim(p_phone),
    'profilePicture', p_picture
  );
end $$;

revoke all on function public.ks_employee_details(uuid) from public, anon, authenticated;
revoke all on function public.ks_update_employee_details(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.ks_employee_details(uuid) to authenticated;
grant execute on function public.ks_update_employee_details(uuid, text, text, text) to authenticated;

commit;
