begin;

alter table public.menu_items
  add column if not exists discount_percent integer not null default 0,
  add column if not exists suggested_discount_percent integer,
  add column if not exists suggested_discount_at timestamptz,
  add column if not exists suggested_discount_by uuid references auth.users(id);

alter table public.menu_items
  drop constraint if exists menu_items_discount_percent_check,
  add constraint menu_items_discount_percent_check
    check (discount_percent between 0 and 90),
  drop constraint if exists menu_items_suggested_discount_percent_check,
  add constraint menu_items_suggested_discount_percent_check
    check (suggested_discount_percent is null or suggested_discount_percent between 0 and 90);

create or replace function private.menu_effective_price_cents(
  p_price integer,
  p_discount integer
) returns integer
language sql immutable set search_path = '' as $$
  select round(
    p_price::numeric *
    (100 - least(greatest(coalesce(p_discount, 0), 0), 90)) / 100.0
  )::integer
$$;
revoke all on function private.menu_effective_price_cents(integer, integer)
  from public, anon, authenticated;

create or replace function public.ks_save_menu(p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
  mid uuid := coalesce((p_data->>'id')::uuid, gen_random_uuid());
  r jsonb; requested_quantity integer; saved_quantity integer;
  requested_discount integer;
begin
  perform 1 from public.companies where id = cid for update;
  if exists (select 1 from public.menu_items where id = mid and company_id <> cid) then
    raise exception 'Menu item not found' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data->'recipes') <> 'array'
    or jsonb_array_length(p_data->'recipes') not between 1 and 100 then
    raise exception 'Add a recipe before selling this item';
  end if;
  if p_data ? 'remainingQuantity' then
    requested_quantity := (p_data->>'remainingQuantity')::integer;
    if requested_quantity is not null and requested_quantity not between 0 and 1000000 then
      raise exception 'Set a whole-number quantity from 1 to 1000000';
    end if;
  end if;
  if p_data ? 'discountPercent' then
    requested_discount := coalesce((p_data->>'discountPercent')::integer, 0);
    if requested_discount not between 0 and 90 then
      raise exception 'Promo discount must be a whole number from 0 to 90';
    end if;
  end if;
  insert into public.menu_items(
    id, company_id, name, description, category, image, price_cents, available,
    remaining_quantity, discount_percent
  ) values (
    mid, cid, trim(p_data->>'name'), left(coalesce(p_data->>'description',''),1000),
    p_data->>'category', coalesce(p_data->>'image','/images/customer/chicken-chop.webp'),
    (p_data->>'priceCents')::integer, (p_data->>'available')::boolean,
    requested_quantity, coalesce(requested_discount, 0)
  ) on conflict(id) do update set
    name = excluded.name, description = excluded.description,
    category = excluded.category, image = excluded.image,
    price_cents = excluded.price_cents, available = excluded.available,
    remaining_quantity = case when p_data ? 'remainingQuantity'
      then excluded.remaining_quantity else public.menu_items.remaining_quantity end,
    discount_percent = case when p_data ? 'discountPercent'
      then excluded.discount_percent else public.menu_items.discount_percent end,
    suggested_discount_percent = null,
    suggested_discount_at = null,
    suggested_discount_by = null;
  delete from public.recipes where menu_item_id = mid;
  for r in select value from jsonb_array_elements(p_data->'recipes') loop
    insert into public.recipes(company_id, menu_item_id, ingredient_id, quantity)
      values(cid, mid, (r->>'ingredientId')::uuid, (r->>'quantity')::numeric);
  end loop;
  select remaining_quantity into saved_quantity from public.menu_items where id = mid;
  if saved_quantity > 0 then
    perform private.assert_menu_quantity_capacity(cid, mid, saved_quantity);
  end if;
  return mid;
end $$;

create or replace function public.ks_suggest_menu_discount(
  p_item uuid,
  p_discount integer
) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  if p_discount is null or p_discount not between 0 and 90 then
    raise exception 'Suggested discount must be a whole number from 0 to 90';
  end if;
  update public.menu_items
    set suggested_discount_percent = p_discount,
        suggested_discount_at = now(),
        suggested_discount_by = auth.uid()
    where id = p_item and company_id = cid;
  if not found then
    raise exception 'Menu item not found';
  end if;
end $$;
revoke all on function public.ks_suggest_menu_discount(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.ks_suggest_menu_discount(uuid, integer)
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
    insert into public.order_items(company_id,order_id,menu_item_id,name,image,price_cents,quantity)
      values(c.id,p_id,m.id,m.name,m.image,
        private.menu_effective_price_cents(m.price_cents, m.discount_percent),
        (line->>'quantity')::integer);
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
      'image',m.image,
      'priceCents',private.menu_effective_price_cents(m.price_cents,m.discount_percent),
      'originalPriceCents',m.price_cents,
      'discountPercent',m.discount_percent,
      'available',(m.available and not m.sold_out),'remainingQuantity',least(coalesce(m.remaining_quantity,1000000),private.menu_capacity(c.id,m.id)),
      'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.menu_item_id=m.id),0),
      'reviews',(select count(*) from public.order_reviews r where r.menu_item_id=m.id),
      'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) order by r.created_at desc,r.id desc)
        from (select id,rating,comment,created_at from public.order_reviews where menu_item_id=m.id order by created_at desc,id desc limit 10) r),'[]'::jsonb))))
      from public.menu_items m where m.company_id=c.id and m.available
      and exists(select 1 from public.recipes r where r.menu_item_id=m.id)),'[]'::jsonb))),'[]'::jsonb) from public.companies c where c.published
$$;

notify pgrst, 'reload schema';

commit;
