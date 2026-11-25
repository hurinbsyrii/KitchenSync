begin;

create table public.dining_table_visits (
  id uuid primary key,
  table_id uuid not null references public.restaurant_tables(id),
  seated_at timestamptz not null default now(),
  cleared_at timestamptz
);
create unique index dining_table_one_open_visit
  on public.dining_table_visits(table_id) where cleared_at is null;
alter table public.dining_table_visits enable row level security;
revoke all on public.dining_table_visits from public, anon, authenticated;

alter table public.orders add column table_visit_id uuid references public.dining_table_visits(id);
create index orders_table_visit on public.orders(table_visit_id) where table_visit_id is not null;

create function private.dining_order_is_open(o public.orders) returns boolean
language sql immutable set search_path = '' as $$
  select o.status in ('PENDING_CONFIRMATION', 'CONFIRMED', 'PREPARING', 'READY')
    or (o.status = 'COMPLETED' and o.counter_payment_required and o.paid_at is null)
$$;
revoke all on function private.dining_order_is_open(public.orders) from public, anon, authenticated;

-- Keep in-flight dine-in orders together across the upgrade.
insert into public.dining_table_visits(id, table_id)
select gen_random_uuid(), t.id from public.restaurant_tables t
where exists (
  select 1 from public.orders o
  where o.company_id = t.company_id and o.fulfilment = 'dine-in'
    and lower(trim(o.table_number)) = lower(t.label)
    and private.dining_order_is_open(o)
);
update public.orders o set table_visit_id = v.id
from public.dining_table_visits v join public.restaurant_tables t on t.id = v.table_id
where o.company_id = t.company_id and o.fulfilment = 'dine-in'
  and lower(trim(o.table_number)) = lower(t.label)
  and private.dining_order_is_open(o);

create function public.ks_dining_floor() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'label', t.label, 'active', t.active, 'visitId', v.id,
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

create function public.ks_update_table_visit(p_table uuid, p_visit uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); t public.restaurant_tables; v public.dining_table_visits;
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
      insert into public.dining_table_visits(id, table_id) values(p_visit, t.id);
    when 'clear' then
      if v.id is null then raise exception 'This visit could not be found'; end if;
      if v.cleared_at is not null then return; end if;
      if exists (select 1 from public.orders o where o.table_visit_id = v.id and private.dining_order_is_open(o))
        then raise exception 'Finish all orders and collect payment before clearing this table'; end if;
      update public.dining_table_visits set cleared_at = now() where id = v.id;
    else raise exception 'Invalid table action';
  end case;
end $$;

create or replace function public.ks_public_table(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('restaurantId', t.company_id, 'label', t.label, 'visitId', v.id)
  from public.restaurant_tables t
  join public.companies c on c.id = t.company_id
  left join public.dining_table_visits v on v.table_id = t.id and v.cleared_at is null
  where t.id = p_id and t.active and c.published
$$;

create or replace function public.ks_place_table_order(p_id uuid, p_guest_key text, p_data jsonb, p_table uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.restaurant_tables;
begin
  -- Match the lock order used by visit updates and ordinary order placement.
  perform 1 from public.companies where id = (p_data->>'restaurantId')::uuid and published for update;
  select * into t from public.restaurant_tables
    where id = p_table and company_id = (p_data->>'restaurantId')::uuid and active for share;
  if not found or p_data->>'fulfilment' is distinct from 'dine-in' then
    raise exception 'This table is unavailable. Scan the QR code at your table again.';
  end if;
  return public.ks_place_order(p_id, p_guest_key, p_data || jsonb_build_object(
    'tableNumber', t.label, 'tableCode', t.id, 'address', ''
  ));
end $$;

-- Validate here as well so the general customer order RPC cannot bypass the table visit.
-- The order RPC finds idempotent retries before inserting, even after a table is cleared.
create function private.bind_dining_order_visit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.restaurant_tables; visit uuid;
begin
  if new.fulfilment <> 'dine-in' or new.guest_key is null then return new; end if;
  select * into t from public.restaurant_tables
    where company_id = new.company_id and lower(label) = lower(trim(new.table_number)) for share;
  if not found then return new; end if;
  if not t.active or new.request_payload->>'tableCode' is distinct from t.id::text then
    raise exception 'Scan the QR code at your table to order.';
  end if;
  select id into visit from public.dining_table_visits where table_id = t.id and cleared_at is null;
  if visit is null then raise exception 'Ask staff to seat your party before placing an order.'; end if;
  if new.request_payload->>'tableVisitId' is distinct from visit::text then
    raise exception 'This table visit has changed. Reopen the menu from your table QR code.';
  end if;
  new.table_visit_id := visit;
  return new;
end $$;
revoke all on function private.bind_dining_order_visit() from public, anon, authenticated;
create trigger bind_dining_order_visit before insert on public.orders
for each row execute function private.bind_dining_order_visit();

revoke all on function public.ks_dining_floor(), public.ks_update_table_visit(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.ks_dining_floor(), public.ks_update_table_visit(uuid, uuid, text)
  to authenticated;

create or replace function private.order_json(o public.orders) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',o.id,'restaurantId',o.company_id,'restaurantName',c.name,'createdAt',o.created_at,'status',o.status,'deductedAt',o.deducted_at,'reviewable',o.guest_key is not null,
    'fulfilment',o.fulfilment,'payment','cash-'||o.fulfilment,'address',o.address,'tableNumber',o.table_number,'tableVisitId',o.table_visit_id,'customerEmail',o.customer_email,'customerName',o.customer_name,
    'paymentStatus',case when o.fulfilment='dine-in' and o.counter_payment_required then
      case when o.paid_at is null then 'UNPAID' else 'PAID' end end,
    'subtotalCents',o.subtotal_cents,'serviceCents',o.service_cents,'deliveryCents',o.delivery_cents,'totalCents',o.total_cents,
    'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id is null),
    'lines',coalesce((select jsonb_agg(jsonb_build_object('itemId',l.menu_item_id,'name',l.name,'image',l.image,'priceCents',l.price_cents,'quantity',l.quantity,
      'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id=l.menu_item_id)))
      from public.order_items l where l.order_id=o.id),'[]'::jsonb)) from public.companies c where c.id=o.company_id
$$;

notify pgrst, 'reload schema';
commit;
