begin;

-- Both menu editing and staff quantity updates call this helper while holding
-- the company row lock, so preparation/orders cannot race this validation.
-- Sales limits do not reserve stock; only pending orders reserve ingredients.
create or replace function private.assert_menu_quantity_capacity(
  p_company uuid, p_item uuid, p_quantity integer
) returns void language plpgsql security definer set search_path = '' as $$
declare capacity integer;
begin
  if p_quantity is null then return; end if;
  if p_quantity not between 0 and 1000000 then
    raise exception 'Set a whole-number sales limit from 0 to 1000000';
  end if;
  capacity := private.menu_capacity(p_company,p_item);
  if p_quantity > capacity then
    raise exception 'Sales limit cannot exceed % portions supported by available stock', capacity;
  end if;
end $$;
revoke all on function private.assert_menu_quantity_capacity(uuid,uuid,integer)
  from public,anon,authenticated;

notify pgrst, 'reload schema';
commit;
