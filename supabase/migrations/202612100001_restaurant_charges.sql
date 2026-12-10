begin;

-- Each restaurant sets its own service charge rate and up to five extra
-- charges (percentage of subtotal or a fixed RM amount per order).
-- Restaurants without a saved row keep the original 5% service charge.
create table if not exists public.restaurant_charge_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  service_rate numeric(5,2) not null default 5 check (service_rate between 0 and 100),
  extra_charges jsonb not null default '[]'::jsonb check (
    jsonb_typeof(extra_charges) = 'array' and jsonb_array_length(extra_charges) <= 5
  )
);
alter table public.restaurant_charge_settings enable row level security;
revoke all on public.restaurant_charge_settings from public, anon, authenticated;

-- orders.service_cents now holds the total of every restaurant charge so
-- total_cents (subtotal + service + delivery) stays correct. The breakdown
-- captured at checkout is frozen in orders.charges.
alter table public.orders
  add column if not exists charges jsonb not null default '[]'::jsonb
  check (jsonb_typeof(charges) = 'array');

create or replace function private.restaurant_charges_json(p_company uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'serviceRate', coalesce(s.service_rate, 5),
    'extras', coalesce(s.extra_charges, '[]'::jsonb)
  )
  from (select p_company as id) c
  left join public.restaurant_charge_settings s on s.company_id = c.id
$$;
revoke all on function private.restaurant_charges_json(uuid) from public, anon, authenticated;

-- Charge lines for an order subtotal, in display order: service charge first.
create or replace function private.order_charge_lines(p_company uuid, p_subtotal bigint) returns jsonb
language sql stable set search_path = '' as $$
  with settings as (select private.restaurant_charges_json(p_company) as s),
  lines as (
    select 0::bigint as position, 'Service charge'::text as name, 'percent'::text as type,
      (s->>'serviceRate')::numeric as value
    from settings
    union all
    select e.position, e.item->>'name', e.item->>'type', (e.item->>'value')::numeric
    from settings, jsonb_array_elements(s->'extras') with ordinality as e(item, position)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', name, 'type', type, 'value', value,
    'cents', case when type = 'percent' then round(p_subtotal * value / 100)
      else round(value * 100) end
  ) order by position), '[]'::jsonb)
  from lines where value > 0
$$;
revoke all on function private.order_charge_lines(uuid, bigint) from public, anon, authenticated;

create or replace function public.ks_owner_charge_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.restaurant_charges_json(private.require_company(true))
$$;

create or replace function public.ks_save_charge_settings(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); rate numeric; item jsonb;
  extras jsonb := '[]'::jsonb; charge_name text; charge_type text; charge_value numeric;
begin
  rate := round((p_data->>'serviceRate')::numeric, 2);
  if rate is null or rate < 0 or rate > 100 then
    raise exception 'Service charge must be between 0%% and 100%%';
  end if;
  if jsonb_typeof(coalesce(p_data->'extras', '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_data->'extras', '[]'::jsonb)) > 5 then
    raise exception 'Add up to 5 extra charges';
  end if;
  for item in select value from jsonb_array_elements(coalesce(p_data->'extras', '[]'::jsonb)) loop
    charge_name := trim(coalesce(item->>'name', ''));
    charge_type := item->>'type';
    charge_value := round((item->>'value')::numeric, 2);
    if length(charge_name) not between 1 and 40 then
      raise exception 'Each extra charge needs a name of up to 40 characters';
    end if;
    if charge_type is null or charge_type not in ('percent', 'fixed') then
      raise exception 'Choose percent or fixed amount for %', charge_name;
    end if;
    if charge_value is null or charge_value <= 0
      or (charge_type = 'percent' and charge_value > 100)
      or (charge_type = 'fixed' and charge_value > 1000) then
      raise exception 'Enter a valid amount for %', charge_name;
    end if;
    extras := extras || jsonb_build_array(jsonb_build_object(
      'name', charge_name, 'type', charge_type, 'value', charge_value));
  end loop;
  insert into public.restaurant_charge_settings(company_id, service_rate, extra_charges)
  values (cid, rate, extras)
  on conflict (company_id) do update set
    service_rate = excluded.service_rate,
    extra_charges = excluded.extra_charges;
  return private.restaurant_charges_json(cid);
end $$;

revoke all on function public.ks_owner_charge_settings(), public.ks_save_charge_settings(jsonb)
  from public, anon, authenticated;
grant execute on function public.ks_owner_charge_settings(), public.ks_save_charge_settings(jsonb)
  to authenticated;

create or replace function public.ks_place_order(p_id uuid,p_guest_key text,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.companies; old public.orders; line jsonb; m public.menu_items;
  subtotal bigint := 0; qty integer; fee integer; customer_email text; need record;
  charge_lines jsonb;
begin
  if p_guest_key is null or p_guest_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid customer session';
  end if;
  select * into c from public.companies
    where id = (p_data->>'restaurantId')::uuid and published for update;
  if c.id is null then raise exception 'Restaurant is unavailable'; end if;
  select * into old from public.orders where id = p_id;
  if old.id is not null then
    if old.guest_key <> p_guest_key or old.request_payload <> p_data then
      raise exception 'Order request ID already used';
    end if;
    return old.id;
  end if;
  if not c.kitchen_open then
    raise exception 'Kitchen closed. Please wait until the kitchen reopens.';
  end if;
  if (select count(*) from public.orders
      where guest_key = p_guest_key and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many orders. Try again later';
  end if;
  if jsonb_typeof(p_data->'lines') <> 'array'
    or jsonb_array_length(p_data->'lines') not between 1 and 50 then
    raise exception 'Add 1-50 items';
  end if;
  if (p_data->>'fulfilment' = 'delivery' and length(trim(coalesce(p_data->>'address',''))) < 10)
    or (p_data->>'fulfilment' = 'dine-in' and length(trim(coalesce(p_data->>'tableNumber',''))) = 0) then
    raise exception 'Delivery address or table number is required';
  end if;
  for line in select value from jsonb_array_elements(p_data->'lines') loop
    qty := (line->>'quantity')::integer;
    select * into m from public.menu_items
      where id = (line->>'itemId')::uuid and company_id = c.id and available;
    if m.id is null or qty is null or qty not between 1 and 99
      or not exists (select 1 from public.recipes where menu_item_id = m.id) then
      raise exception 'A menu item is unavailable';
    end if;
    if m.sold_out then
      raise exception '% is temporarily sold out', m.name;
    end if;
    if m.remaining_quantity is not null and m.remaining_quantity < qty then
      raise exception 'Only % portions remain for %', m.remaining_quantity, m.name;
    end if;
    subtotal := subtotal + m.price_cents::bigint * qty;
  end loop;
  fee := 0;
  charge_lines := private.order_charge_lines(c.id, subtotal);
  select email into customer_email from auth.users
    where id = auth.uid() and email_confirmed_at is not null;
  insert into public.orders(
    id,company_id,customer_id,guest_key,customer_name,customer_email,
    fulfilment,address,table_number,subtotal_cents,service_cents,
    delivery_cents,request_payload,charges
  ) values (
    p_id,c.id,auth.uid(),p_guest_key,
    left(coalesce(p_data->>'customerName','Guest'),120),coalesce(customer_email,''),
    p_data->>'fulfilment',
    case when p_data->>'fulfilment' = 'delivery'
      then left(p_data->>'address',500) else c.address end,
    left(coalesce(p_data->>'tableNumber',''),30),subtotal,
    coalesce((select sum((x->>'cents')::bigint) from jsonb_array_elements(charge_lines) x),0),
    fee,p_data,charge_lines
  );
  for line in select value from jsonb_array_elements(p_data->'lines') loop
    select * into m from public.menu_items
      where id = (line->>'itemId')::uuid and company_id = c.id;
    update public.menu_items set remaining_quantity = remaining_quantity - (line->>'quantity')::integer
      where id = m.id and remaining_quantity is not null;
    insert into public.order_items(company_id,order_id,menu_item_id,name,image,price_cents,quantity)
      values(c.id,p_id,m.id,m.name,m.image,m.price_cents,(line->>'quantity')::integer);
  end loop;
  insert into public.order_requirements(company_id,order_id,ingredient_id,quantity)
    select c.id,p_id,r.ingredient_id,sum(r.quantity*l.quantity)
    from public.order_items l
    join public.recipes r on r.menu_item_id = l.menu_item_id and r.company_id = c.id
    where l.order_id = p_id group by r.ingredient_id;
  for need in select ingredient_id,quantity from public.order_requirements where order_id=p_id loop
    if private.stock_available(c.id,need.ingredient_id,p_id)<need.quantity then
      raise exception 'Insufficient available stock for %',
        (select name from public.ingredients where id=need.ingredient_id and company_id=c.id);
    end if;
  end loop;
  return p_id;
end $$;

create or replace function public.ks_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'address',c.address,'description',c.description,'cuisine',c.cuisine,
    'cuisineLabel',c.cuisine,'image',c.image,
    'charges',private.restaurant_charges_json(c.id),
    'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.company_id=c.id),0),
    'reviews',(select count(*) from public.order_reviews r where r.company_id=c.id),
    'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at,'itemName',m.name) order by r.created_at desc,r.id desc)
      from (select id,menu_item_id,rating,comment,created_at from public.order_reviews where company_id=c.id order by created_at desc,id desc limit 10) r
      left join public.menu_items m on m.id=r.menu_item_id),'[]'::jsonb),
    'preparationMinutes','Ask the restaurant','halal',false,'available',c.kitchen_open,
    'menu',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'category',m.category,
      'image',m.image,'priceCents',m.price_cents,'available',(m.available and not m.sold_out),'remainingQuantity',least(coalesce(m.remaining_quantity,1000000),private.menu_capacity(c.id,m.id)),
      'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.menu_item_id=m.id),0),
      'reviews',(select count(*) from public.order_reviews r where r.menu_item_id=m.id),
      'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) order by r.created_at desc,r.id desc)
        from (select id,rating,comment,created_at from public.order_reviews where menu_item_id=m.id order by created_at desc,id desc limit 10) r),'[]'::jsonb))))
      from public.menu_items m where m.company_id=c.id and m.available
      and exists(select 1 from public.recipes r where r.menu_item_id=m.id)),'[]'::jsonb))),'[]'::jsonb) from public.companies c where c.published
$$;

create or replace function private.order_json(o public.orders) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',o.id,'restaurantId',o.company_id,'restaurantName',c.name,'createdAt',o.created_at,'status',o.status,'deductedAt',o.deducted_at,'reviewable',o.guest_key is not null,
    'fulfilment',o.fulfilment,'payment',case
      when o.fulfilment = 'dine-in' and o.request_payload->>'paymentMethod' in ('fpx', 'qr')
        then o.request_payload->>'paymentMethod'
      else 'cash-'||o.fulfilment end,'address',o.address,'tableNumber',o.table_number,'tableVisitId',o.table_visit_id,'customerEmail',o.customer_email,'customerName',o.customer_name,
    'paymentStatus',case when o.fulfilment='dine-in' and o.counter_payment_required then
      case when o.paid_at is null then 'UNPAID' else 'PAID' end end,
    'subtotalCents',o.subtotal_cents,'serviceCents',o.service_cents,'deliveryCents',o.delivery_cents,'totalCents',o.total_cents,
    'charges',o.charges,
    'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id is null),
    'lines',coalesce((select jsonb_agg(jsonb_build_object('itemId',l.menu_item_id,'name',l.name,'image',l.image,'priceCents',l.price_cents,'quantity',l.quantity,
      'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id=l.menu_item_id)))
      from public.order_items l where l.order_id=o.id),'[]'::jsonb)) from public.companies c where c.id=o.company_id
$$;

create or replace function private.issue_order_invoice(o public.orders) returns void
language plpgsql security definer set search_path = '' as $$
declare issued timestamptz := now(); invoice_number text;
begin
  if o.status <> 'COMPLETED' then return; end if;
  invoice_number := 'INV-' || to_char(issued at time zone 'Asia/Kuala_Lumpur', 'YYYYMMDD') || '-' || upper(o.id::text);
  insert into public.order_invoices(order_id, company_id, number, issued_at, snapshot)
  select o.id, o.company_id, invoice_number, issued, jsonb_build_object(
    'number', invoice_number, 'issuedAt', issued, 'orderId', o.id,
    'orderedAt', o.created_at, 'currency', 'MYR',
    'seller', jsonb_build_object('name', c.name, 'registrationNumber', c.registration_number, 'address', c.address),
    'buyer', jsonb_build_object('name', coalesce(nullif(o.customer_name,''),'Guest'), 'email', o.customer_email,
      'address', case when o.fulfilment='delivery' then o.address else '' end),
    'fulfilment', o.fulfilment, 'tableNumber', o.table_number,
    'subtotalCents', o.subtotal_cents, 'serviceCents', o.service_cents,
    'deliveryCents', o.delivery_cents, 'totalCents', o.total_cents,
    'charges', o.charges,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'quantity', l.quantity,
      'priceCents', l.price_cents) order by l.id) from public.order_items l where l.order_id=o.id), '[]'::jsonb)
  ) from public.companies c where c.id=o.company_id
  on conflict (order_id) do nothing;
end $$;
revoke all on function private.issue_order_invoice(public.orders) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
