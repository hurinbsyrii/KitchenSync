begin;

create function private.new_dining_pin(p_previous text) returns text
language plpgsql volatile set search_path = '' as $$
declare pin text; random_value bigint;
begin
  loop
    random_value := ('x' || left(gen_random_uuid()::text, 8))::bit(32)::bigint;
    pin := lpad((random_value % 10000)::text, 4, '0');
    if pin is distinct from p_previous then return pin; end if;
  end loop;
end $$;
revoke all on function private.new_dining_pin(text) from public, anon, authenticated;

alter table public.dining_table_visits
  add column pin text,
  add column pin_failures integer not null default 0,
  add column pin_window_start timestamptz;
update public.dining_table_visits set pin = private.new_dining_pin(null) where cleared_at is null;
alter table public.dining_table_visits add constraint dining_visit_pin_valid
  check ((pin is not null and pin ~ '^[0-9]{4}$') or (pin is null and cleared_at is not null));
create index dining_table_pin_history
  on public.dining_table_visits(table_id, seated_at desc, id desc) where pin is not null;

create table public.dining_table_visit_access (
  visit_id uuid not null references public.dining_table_visits(id) on delete cascade,
  guest_key text not null check (guest_key ~ '^[0-9a-f]{64}$'),
  primary key (visit_id, guest_key)
);
alter table public.dining_table_visit_access enable row level security;
revoke all on public.dining_table_visit_access from public, anon, authenticated;

-- Existing diners who have already placed an order can finish that visit.
insert into public.dining_table_visit_access(visit_id, guest_key)
select distinct o.table_visit_id, o.guest_key
from public.orders o join public.dining_table_visits v on v.id = o.table_visit_id
where v.cleared_at is null and o.guest_key ~ '^[0-9a-f]{64}$';

create function public.ks_table_has_access(p_visit uuid, p_guest_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.dining_table_visit_access a
    join public.dining_table_visits v on v.id = a.visit_id
    join public.restaurant_tables t on t.id = v.table_id
    join public.companies c on c.id = t.company_id
    where a.visit_id = p_visit and a.guest_key = p_guest_key
      and v.cleared_at is null and t.active and c.published
  )
$$;

create function public.ks_verify_table_pin(p_table uuid, p_visit uuid, p_pin text, p_guest_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.dining_table_visits; failures integer; window_start timestamptz; checked_at timestamptz;
begin
  if p_guest_key is null or p_guest_key !~ '^[0-9a-f]{64}$' then raise exception 'Invalid customer session'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then raise exception 'Enter the four-digit table PIN'; end if;
  -- Lock the table before its visit, like seating and clearing.
  perform 1 from public.restaurant_tables t
    join public.companies c on c.id = t.company_id
    where t.id = p_table and t.active and c.published for share of t;
  if not found then return 'closed'; end if;
  select * into v from public.dining_table_visits
    where id = p_visit and table_id = p_table and cleared_at is null for update;
  if not found then return 'closed'; end if;
  if exists (
    select 1 from public.dining_table_visit_access a
    where a.visit_id = v.id and a.guest_key = p_guest_key
  ) then return 'granted'; end if;

  checked_at := clock_timestamp();
  window_start := v.pin_window_start;
  failures := v.pin_failures;
  if window_start is null or window_start + interval '5 minutes' <= checked_at then
    failures := 0;
    window_start := checked_at;
  end if;
  if failures >= 10 then return 'limited'; end if;

  if v.pin = p_pin then
    insert into public.dining_table_visit_access(visit_id, guest_key) values(v.id, p_guest_key);
    return 'granted';
  end if;
  -- Returning a status commits the counter, unlike raising a SQL exception.
  update public.dining_table_visits
    set pin_failures = failures + 1, pin_window_start = window_start where id = v.id;
  return 'incorrect';
end $$;

revoke all on function public.ks_table_has_access(uuid, text),
  public.ks_verify_table_pin(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ks_table_has_access(uuid, text),
  public.ks_verify_table_pin(uuid, uuid, text, text) to anon, authenticated;

create or replace function public.ks_dining_floor() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'label', t.label, 'active', t.active, 'visitId', v.id, 'pin', v.pin,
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

create or replace function public.ks_update_table_visit(p_table uuid, p_visit uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); t public.restaurant_tables; v public.dining_table_visits; previous_pin text;
begin
  if p_table is null or p_visit is null then raise exception 'A table and visit are required'; end if;
  -- Serialize with order placement and status transitions for this company.
  perform 1 from public.companies where id = cid for update;
  select * into t from public.restaurant_tables where id = p_table and company_id = cid for update;
  if not found then raise exception 'Table not found' using errcode = '42501'; end if;
  select * into v from public.dining_table_visits where id = p_visit and table_id = t.id;

  case p_action
    when 'seat' then
      if v.id is not null then return; end if;
      if not t.active then raise exception 'Enable this table before seating guests'; end if;
      if exists (select 1 from public.dining_table_visits where table_id = t.id and cleared_at is null)
        then raise exception 'This table is already occupied'; end if;
      select pin into previous_pin from public.dining_table_visits
        where table_id = t.id and pin is not null order by seated_at desc, id desc limit 1;
      insert into public.dining_table_visits(id, table_id, seated_at, pin)
        values(p_visit, t.id, clock_timestamp(), private.new_dining_pin(previous_pin));
    when 'clear' then
      if v.id is null then raise exception 'This visit could not be found'; end if;
      if v.cleared_at is not null then return; end if;
      if exists (select 1 from public.orders o where o.table_visit_id = v.id and private.dining_order_is_open(o))
        then raise exception 'Finish all orders and collect payment before clearing this table'; end if;
      update public.dining_table_visits set cleared_at = now() where id = v.id;
      delete from public.dining_table_visit_access where visit_id = v.id;
    else raise exception 'Invalid table action';
  end case;
end $$;

create or replace function public.ks_public_table(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('restaurantId', t.company_id, 'label', t.label, 'visitId', v.id, 'pinRequired', true)
  from public.restaurant_tables t
  join public.companies c on c.id = t.company_id
  left join public.dining_table_visits v on v.table_id = t.id and v.cleared_at is null
  where t.id = p_id and t.active and c.published
$$;

create or replace function private.bind_dining_order_visit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.restaurant_tables; visit uuid;
begin
  if new.fulfilment <> 'dine-in' or new.guest_key is null then return new; end if;
  select * into t from public.restaurant_tables
    where company_id = new.company_id and lower(label) = lower(trim(new.table_number)) for share;
  if not found then
    -- Preserve legacy dine-in ordering for restaurants without QR tables.
    if exists (select 1 from public.restaurant_tables where company_id = new.company_id)
      then raise exception 'Scan the QR code at your table to order.'; end if;
    return new;
  end if;
  if not t.active or new.request_payload->>'tableCode' is distinct from t.id::text then
    raise exception 'Scan the QR code at your table to order.';
  end if;
  select id into visit from public.dining_table_visits where table_id = t.id and cleared_at is null;
  if visit is null then raise exception 'Ask staff to seat your party before placing an order.'; end if;
  if new.request_payload->>'tableVisitId' is distinct from visit::text then
    raise exception 'This table visit has changed. Reopen the menu from your table QR code.';
  end if;
  if not exists (
    select 1 from public.dining_table_visit_access a where a.visit_id = visit and a.guest_key = new.guest_key
  ) then raise exception 'Enter the table PIN before placing an order.'; end if;
  new.table_visit_id := visit;
  return new;
end $$;

notify pgrst, 'reload schema';
commit;
