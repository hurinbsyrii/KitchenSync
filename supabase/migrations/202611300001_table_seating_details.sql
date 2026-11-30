begin;

alter table public.restaurant_tables
  add column capacity integer check (capacity > 0),
  add column area text check (length(trim(area)) between 1 and 60);

create or replace function public.ks_tables() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'label', label, 'active', active, 'capacity', capacity, 'area', area
  ) order by label, id), '[]'::jsonb)
  from public.restaurant_tables where company_id = private.require_company(true)
$$;

create function public.ks_create_table(p_label text, p_capacity integer, p_area text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare table_id uuid;
begin
  insert into public.restaurant_tables(company_id, label, capacity, area)
    values (private.require_company(true), trim(p_label), p_capacity, nullif(trim(p_area), ''))
    returning id into table_id;
  return table_id;
end $$;

-- Older clients can still create a table before its capacity is known.
create or replace function public.ks_create_table(p_label text) returns uuid
language sql security definer set search_path = '' as $$
  select public.ks_create_table(p_label, null, null)
$$;

create function public.ks_update_table_details(p_id uuid, p_capacity integer, p_area text) returns void
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
begin
  if p_capacity is null or p_capacity < 1 then
    raise exception 'Enter a positive seating capacity';
  end if;
  update public.restaurant_tables
    set capacity = p_capacity, area = nullif(trim(p_area), '')
    where id = p_id and company_id = cid;
  if not found then raise exception 'Table not found'; end if;
end $$;

revoke all on function public.ks_create_table(text, integer, text),
  public.ks_update_table_details(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.ks_create_table(text, integer, text),
  public.ks_update_table_details(uuid, integer, text) to authenticated;

create or replace function public.ks_dining_floor() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'label', t.label, 'active', t.active,
    'capacity', t.capacity, 'area', t.area, 'visitId', v.id, 'pin', v.pin,
    'openOrders', counts.open_orders, 'awaitingPayment', counts.awaiting_payment,
    'status', case
      when v.id is null then 'available'
      when counts.total > 0 and counts.open_orders = 0 then 'ready-to-clear'
      else 'occupied'
    end
  ) order by t.label, t.id), '[]'::jsonb)
  from public.restaurant_tables t
  left join public.dining_table_visits v on v.table_id = t.id and v.cleared_at is null
  cross join lateral (
    select count(*) as total,
      count(*) filter (where private.dining_order_is_open(o)) as open_orders,
      count(*) filter (where o.status = 'COMPLETED' and private.dining_order_is_open(o)) as awaiting_payment
    from public.orders o where o.table_visit_id = v.id
  ) counts
  where t.company_id = cid and (t.active or v.id is not null));
end
$$;

notify pgrst, 'reload schema';
commit;
