begin;

-- Preserve the pre-promo price and discount at order time so invoices can show
-- the promotion explicitly without changing historical orders when prices change.
alter table public.order_items
  add column if not exists original_price_cents integer,
  add column if not exists discount_percent integer not null default 0;

update public.order_items
  set original_price_cents = price_cents
  where original_price_cents is null;

alter table public.order_items
  alter column original_price_cents set not null,
  drop constraint if exists order_items_discount_percent_check,
  add constraint order_items_discount_percent_check
    check (discount_percent between 0 and 90),
  drop constraint if exists order_items_promo_price_check,
  add constraint order_items_promo_price_check
    check (original_price_cents >= price_cents);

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
    subtotal := subtotal + private.menu_effective_price_cents(m.price_cents, m.discount_percent)::bigint * qty;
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
    insert into public.order_items(
      company_id,order_id,menu_item_id,name,image,price_cents,
      original_price_cents,discount_percent,quantity
    )
      values(c.id,p_id,m.id,m.name,m.image,
        private.menu_effective_price_cents(m.price_cents, m.discount_percent),
        m.price_cents,m.discount_percent,(line->>'quantity')::integer);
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
    'discountCents', coalesce((select sum(
      greatest(coalesce(l.original_price_cents, l.price_cents) - l.price_cents, 0) * l.quantity
    ) from public.order_items l where l.order_id=o.id), 0),
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
      'name', l.name,
      'quantity', l.quantity,
      'priceCents', l.price_cents,
      'originalPriceCents', coalesce(l.original_price_cents, l.price_cents),
      'discountPercent', coalesce(l.discount_percent, 0),
      'discountCents', greatest(coalesce(l.original_price_cents, l.price_cents) - l.price_cents, 0) * l.quantity
    ) order by l.id) from public.order_items l where l.order_id=o.id), '[]'::jsonb)
  ) from public.companies c where c.id=o.company_id
  on conflict (order_id) do nothing;
end $$;
revoke all on function private.issue_order_invoice(public.orders) from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
