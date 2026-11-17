begin;

-- Existing dishes stay untracked until the application sends a quantity.
-- Zero is reserved for automatic order depletion; staff set at least one.
alter table public.menu_items add column if not exists remaining_quantity integer;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'menu_items_remaining_quantity_check'
      and conrelid = 'public.menu_items'::regclass
  ) then
    alter table public.menu_items add constraint menu_items_remaining_quantity_check
      check (remaining_quantity between 0 and 1000000);
  end if;
end $$;

create or replace function private.assert_menu_quantity_capacity(
  p_company uuid, p_item uuid, p_quantity integer
) returns void language plpgsql security definer set search_path = '' as $$
declare need record; in_stock numeric; on_menus numeric; pending numeric; possible integer;
begin
  if p_quantity is null or p_quantity not between 1 and 1000000 then
    raise exception 'Set a whole-number quantity from 1 to 1000000';
  end if;
  if not exists (
    select 1 from public.recipes
    where company_id = p_company and menu_item_id = p_item
  ) then
    raise exception 'Add a recipe before setting quantity';
  end if;
  for need in
    select r.ingredient_id, r.quantity, i.name
    from public.recipes r
    join public.ingredients i on i.id = r.ingredient_id and i.company_id = r.company_id
    where r.company_id = p_company and r.menu_item_id = p_item
  loop
    select coalesce(sum(b.quantity), 0) into in_stock
    from public.ingredient_batches b
    where b.company_id = p_company and b.ingredient_id = need.ingredient_id
      and b.quantity > 0
      and (b.expiry_date is null or b.expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date);

    select coalesce(sum(r.quantity * m.remaining_quantity), 0) into on_menus
    from public.recipes r
    join public.menu_items m on m.id = r.menu_item_id and m.company_id = r.company_id
    where r.company_id = p_company and r.ingredient_id = need.ingredient_id
      and r.menu_item_id <> p_item and m.remaining_quantity is not null;

    select coalesce(sum(req.quantity), 0) into pending
    from public.order_requirements req
    join public.orders o on o.id = req.order_id and o.company_id = req.company_id
    where req.company_id = p_company and req.ingredient_id = need.ingredient_id
      and o.status = 'PENDING_CONFIRMATION';

    if in_stock < need.quantity * p_quantity + on_menus + pending then
      possible := greatest(0, floor((in_stock - on_menus - pending) / need.quantity))::integer;
      raise exception 'Only % portions can be supported by available %', possible, need.name;
    end if;
  end loop;
end $$;
revoke all on function private.assert_menu_quantity_capacity(uuid, uuid, integer)
  from public, anon, authenticated;

create or replace function public.ks_set_menu_quantity(p_item uuid, p_quantity integer)
returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  perform 1 from public.companies where id = cid for update;
  if not exists (select 1 from public.menu_items where id = p_item and company_id = cid) then
    raise exception 'Menu item not found';
  end if;
  perform private.assert_menu_quantity_capacity(cid, p_item, p_quantity);
  update public.menu_items set remaining_quantity = p_quantity
    where id = p_item and company_id = cid;
end $$;
revoke all on function public.ks_set_menu_quantity(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.ks_set_menu_quantity(uuid, integer) to authenticated;

create or replace function public.ks_save_menu(p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
  mid uuid := coalesce((p_data->>'id')::uuid, gen_random_uuid());
  r jsonb; requested_quantity integer; saved_quantity integer;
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
    if requested_quantity is null or requested_quantity not between 1 and 1000000 then
      raise exception 'Set a whole-number quantity from 1 to 1000000';
    end if;
  end if;
  insert into public.menu_items(
    id, company_id, name, description, category, image, price_cents, available,
    remaining_quantity
  ) values (
    mid, cid, trim(p_data->>'name'), left(coalesce(p_data->>'description',''),1000),
    p_data->>'category', coalesce(p_data->>'image','/images/customer/chicken-chop.webp'),
    (p_data->>'priceCents')::integer, (p_data->>'available')::boolean,
    requested_quantity
  ) on conflict(id) do update set
    name = excluded.name, description = excluded.description,
    category = excluded.category, image = excluded.image,
    price_cents = excluded.price_cents, available = excluded.available,
    remaining_quantity = case when p_data ? 'remainingQuantity'
      then excluded.remaining_quantity else public.menu_items.remaining_quantity end;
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

create or replace function public.ks_place_order(p_id uuid,p_guest_key text,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.companies; old public.orders; line jsonb; m public.menu_items;
  subtotal bigint := 0; qty integer; fee integer; customer_email text;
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
    if m.remaining_quantity is not null and m.remaining_quantity < qty then
      raise exception 'Only % portions remain for %', m.remaining_quantity, m.name;
    end if;
    subtotal := subtotal + m.price_cents::bigint * qty;
  end loop;
  fee := 0;
  select email into customer_email from auth.users
    where id = auth.uid() and email_confirmed_at is not null;
  insert into public.orders(
    id,company_id,customer_id,guest_key,customer_name,customer_email,
    fulfilment,address,table_number,subtotal_cents,service_cents,
    delivery_cents,request_payload
  ) values (
    p_id,c.id,auth.uid(),p_guest_key,
    left(coalesce(p_data->>'customerName','Guest'),120),coalesce(customer_email,''),
    p_data->>'fulfilment',
    case when p_data->>'fulfilment' = 'delivery'
      then left(p_data->>'address',500) else c.address end,
    left(coalesce(p_data->>'tableNumber',''),30),subtotal,round(subtotal*0.05),fee,p_data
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
  return p_id;
end $$;

create or replace function public.ks_order_status(p_id uuid,p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); o public.orders;
  need record; b public.ingredient_batches; remaining numeric; taken numeric;
begin
  perform 1 from public.companies where id = cid for update;
  select * into o from public.orders where id = p_id and company_id = cid for update;
  if o.id is null or p_status not in ('CONFIRMED','REJECTED','PREPARING','READY','COMPLETED') then
    raise exception 'Invalid order';
  end if;
  if o.status = p_status then return; end if;
  if not (
    (o.status = 'PENDING_CONFIRMATION' and p_status in ('CONFIRMED','REJECTED'))
    or (o.status = 'CONFIRMED' and p_status = 'PREPARING')
    or (o.status = 'PREPARING' and p_status = 'READY')
    or (o.status = 'READY' and p_status = 'COMPLETED')
  ) then raise exception 'Invalid order status transition'; end if;
  if o.status = 'PENDING_CONFIRMATION' and p_status = 'CONFIRMED' then
    if not exists (select 1 from public.order_requirements where order_id = p_id) then
      raise exception 'Order recipe snapshot is missing';
    end if;
    for need in select ingredient_id,quantity from public.order_requirements
      where order_id = p_id and company_id = cid order by ingredient_id loop
      remaining := need.quantity;
      for b in select * from public.ingredient_batches
        where company_id = cid and ingredient_id = need.ingredient_id and quantity > 0
          and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date)
        order by expiry_date nulls last,received_date,id for update loop
        taken := least(remaining,b.quantity);
        update public.ingredient_batches set quantity = quantity - taken where id = b.id;
        insert into public.stock_movements(
          company_id,ingredient_id,batch_id,order_id,quantity,reason,created_by
        ) values(cid,need.ingredient_id,b.id,p_id,-taken,'order',auth.uid());
        remaining := remaining - taken;
        exit when remaining = 0;
      end loop;
      if remaining > 0 then
        raise exception 'Insufficient unexpired stock for %. Receive more stock before confirming',
          (select name from public.ingredients where id = need.ingredient_id and company_id = cid);
      end if;
    end loop;
  end if;
  if o.status = 'PENDING_CONFIRMATION' and p_status = 'REJECTED' then
    update public.menu_items m set remaining_quantity = least(1000000, m.remaining_quantity + l.quantity)
      from public.order_items l
      where l.order_id = p_id and l.menu_item_id = m.id
        and m.company_id = cid and m.remaining_quantity is not null;
  end if;
  update public.orders set status = p_status,
    deducted_at = case when p_status = 'CONFIRMED' then now() else o.deducted_at end
    where id = p_id;
end $$;

-- Keep review data and show sold-out items in the customer catalog.
create or replace function public.ks_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'address',c.address,'description',c.description,'cuisine',c.cuisine,
    'cuisineLabel',c.cuisine,'image',c.image,
    'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.company_id=c.id),0),
    'reviews',(select count(*) from public.order_reviews r where r.company_id=c.id),
    'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at,'itemName',m.name) order by r.created_at desc,r.id desc)
      from (select id,menu_item_id,rating,comment,created_at from public.order_reviews where company_id=c.id order by created_at desc,id desc limit 10) r
      left join public.menu_items m on m.id=r.menu_item_id),'[]'::jsonb),
    'preparationMinutes','Ask the restaurant','halal',false,'available',true,
    'menu',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'category',m.category,
      'image',m.image,'priceCents',m.price_cents,'available',m.available,'remainingQuantity',m.remaining_quantity,
      'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.menu_item_id=m.id),0),
      'reviews',(select count(*) from public.order_reviews r where r.menu_item_id=m.id),
      'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) order by r.created_at desc,r.id desc)
        from (select id,rating,comment,created_at from public.order_reviews where menu_item_id=m.id order by created_at desc,id desc limit 10) r),'[]'::jsonb))))
      from public.menu_items m where m.company_id=c.id and m.available
      and exists(select 1 from public.recipes r where r.menu_item_id=m.id)),'[]'::jsonb))),'[]'::jsonb) from public.companies c where c.published
$$;

commit;
