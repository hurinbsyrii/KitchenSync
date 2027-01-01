begin;

-- The old review foreign key depended on unique(order_id, menu_item_id).
-- Reviews are already validated by ks_submit_review; keep tenant integrity.
alter table public.order_reviews
  drop constraint if exists order_reviews_purchased_item,
  drop constraint if exists order_reviews_menu_item_company,
  add constraint order_reviews_menu_item_company
    foreign key (company_id, menu_item_id)
    references public.menu_items(company_id, id);

-- A dish can now appear twice in one order: once at the promo price and once
-- at the normal price. Keep at most one promo line and one normal line per dish.
alter table public.order_items
  drop constraint if exists order_items_order_id_menu_item_id_key;

-- Limit how many servings of a menu item can be sold at the promo price.
alter table public.menu_items
  add column if not exists promo_servings_limit integer,
  add column if not exists promo_servings_used integer not null default 0,
  add column if not exists suggested_promo_servings integer;

alter table public.menu_items
  drop constraint if exists menu_items_promo_servings_limit_check,
  add constraint menu_items_promo_servings_limit_check
    check (promo_servings_limit is null or promo_servings_limit between 1 and 10000),
  drop constraint if exists menu_items_promo_servings_used_check,
  add constraint menu_items_promo_servings_used_check
    check (promo_servings_used >= 0),
  drop constraint if exists menu_items_suggested_promo_servings_check,
  add constraint menu_items_suggested_promo_servings_check
    check (suggested_promo_servings is null or suggested_promo_servings between 1 and 10000);

update public.menu_items
  set promo_servings_limit = null, promo_servings_used = 0
  where discount_percent = 0;

alter table public.order_items
  add column if not exists promo_servings integer not null default 0;

alter table public.order_items
  drop constraint if exists order_items_promo_servings_check,
  add constraint order_items_promo_servings_check
    check (promo_servings >= 0 and promo_servings <= quantity);

drop index if exists public.order_items_one_promo_line;
drop index if exists public.order_items_one_normal_line;
create unique index order_items_one_promo_line
  on public.order_items(order_id, menu_item_id) where promo_servings > 0;
create unique index order_items_one_normal_line
  on public.order_items(order_id, menu_item_id) where promo_servings = 0;

create or replace function public.ks_save_menu(p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
  mid uuid := coalesce((p_data->>'id')::uuid, gen_random_uuid());
  r jsonb; requested_quantity integer; saved_quantity integer;
  requested_discount integer; requested_servings integer;
  servings_supplied boolean := false;
  old_discount integer; old_limit integer; new_discount integer; new_limit integer;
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
  if p_data ? 'promoServings' then
    servings_supplied := true;
    if p_data->>'promoServings' is not null then
      requested_servings := (p_data->>'promoServings')::integer;
    end if;
    if requested_servings is not null and requested_servings not between 1 and 10000 then
      raise exception 'Promo serving limit must be a whole number from 1 to 10000';
    end if;
  end if;
  select discount_percent, promo_servings_limit
    into old_discount, old_limit
    from public.menu_items where id = mid;
  new_discount := coalesce(requested_discount, old_discount, 0);
  new_limit := case
    when new_discount = 0 then null
    when servings_supplied then requested_servings
    else old_limit
  end;
  insert into public.menu_items(
    id, company_id, name, description, category, image, price_cents, available,
    remaining_quantity, discount_percent, promo_servings_limit
  ) values (
    mid, cid, trim(p_data->>'name'), left(coalesce(p_data->>'description',''),1000),
    p_data->>'category', coalesce(p_data->>'image','/images/customer/chicken-chop.webp'),
    (p_data->>'priceCents')::integer, (p_data->>'available')::boolean,
    requested_quantity, new_discount, new_limit
  ) on conflict(id) do update set
    name = excluded.name, description = excluded.description,
    category = excluded.category, image = excluded.image,
    price_cents = excluded.price_cents, available = excluded.available,
    remaining_quantity = case when p_data ? 'remainingQuantity'
      then excluded.remaining_quantity else public.menu_items.remaining_quantity end,
    discount_percent = excluded.discount_percent,
    promo_servings_limit = excluded.promo_servings_limit,
    promo_servings_used = case
      when excluded.discount_percent = 0 then 0
      when excluded.promo_servings_limit is null then 0
      when excluded.discount_percent <> public.menu_items.discount_percent then 0
      else public.menu_items.promo_servings_used
    end,
    suggested_discount_percent = null,
    suggested_discount_at = null,
    suggested_discount_by = null,
    suggested_promo_servings = null;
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

drop function if exists public.ks_suggest_menu_discount(uuid, integer);

create or replace function public.ks_suggest_menu_discount(
  p_item uuid,
  p_discount integer,
  p_servings integer default null
) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  if p_discount is null or p_discount not between 0 and 90 then
    raise exception 'Suggested discount must be a whole number from 0 to 90';
  end if;
  if p_servings is not null and p_servings not between 1 and 10000 then
    raise exception 'Suggested promo servings must be a whole number from 1 to 10000';
  end if;
  update public.menu_items
    set suggested_discount_percent = p_discount,
        suggested_promo_servings = p_servings,
        suggested_discount_at = now(),
        suggested_discount_by = auth.uid()
    where id = p_item and company_id = cid;
  if not found then
    raise exception 'Menu item not found';
  end if;
end $$;
revoke all on function public.ks_suggest_menu_discount(uuid, integer, integer)
  from public, anon, authenticated;
grant execute on function public.ks_suggest_menu_discount(uuid, integer, integer)
  to authenticated;

create or replace function public.ks_place_order(p_id uuid,p_guest_key text,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.companies; old public.orders; line jsonb; m public.menu_items;
  subtotal bigint := 0; qty integer; fee integer; customer_email text; need record;
  charge_lines jsonb; allocated jsonb := '[]'::jsonb;
  promo_qty integer; normal_qty integer; promo_price integer;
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
      where id = (line->>'itemId')::uuid and company_id = c.id and available
      for update;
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
    promo_price := private.menu_effective_price_cents(m.price_cents, m.discount_percent);
    if m.discount_percent > 0 and m.promo_servings_limit is not null then
      promo_qty := least(qty, greatest(m.promo_servings_limit - m.promo_servings_used, 0));
    elsif m.discount_percent > 0 then
      promo_qty := qty;
    else
      promo_qty := 0;
    end if;
    normal_qty := qty - promo_qty;
    if promo_qty > 0 and m.promo_servings_limit is not null then
      update public.menu_items
        set promo_servings_used = promo_servings_used + promo_qty
        where id = m.id;
    end if;
    subtotal := subtotal + promo_price::bigint * promo_qty
      + m.price_cents::bigint * normal_qty;
    allocated := allocated || jsonb_build_object(
      'itemId', m.id, 'qty', qty,
      'promoQty', promo_qty, 'normalQty', normal_qty,
      'promoPrice', promo_price, 'originalPrice', m.price_cents,
      'discountPercent', m.discount_percent
    );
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
  for line in select value from jsonb_array_elements(allocated) loop
    select * into m from public.menu_items
      where id = (line->>'itemId')::uuid and company_id = c.id;
    update public.menu_items set remaining_quantity = remaining_quantity - (line->>'qty')::integer
      where id = m.id and remaining_quantity is not null;
    if (line->>'promoQty')::integer > 0 then
      insert into public.order_items(
        company_id,order_id,menu_item_id,name,image,price_cents,
        original_price_cents,discount_percent,promo_servings,quantity
      ) values(c.id,p_id,m.id,m.name,m.image,
        (line->>'promoPrice')::integer,
        (line->>'originalPrice')::integer,
        (line->>'discountPercent')::integer,
        (line->>'promoQty')::integer,
        (line->>'promoQty')::integer);
    end if;
    if (line->>'normalQty')::integer > 0 then
      insert into public.order_items(
        company_id,order_id,menu_item_id,name,image,price_cents,
        original_price_cents,discount_percent,promo_servings,quantity
      ) values(c.id,p_id,m.id,m.name,m.image,
        (line->>'originalPrice')::integer,
        (line->>'originalPrice')::integer,
        0,0,
        (line->>'normalQty')::integer);
    end if;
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
      'promoServingsLeft',case when m.discount_percent > 0 and m.promo_servings_limit is not null
        then greatest(m.promo_servings_limit - m.promo_servings_used, 0) end,
      'available',(m.available and not m.sold_out),'remainingQuantity',least(coalesce(m.remaining_quantity,1000000),private.menu_capacity(c.id,m.id)),
      'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.menu_item_id=m.id),0),
      'reviews',(select count(*) from public.order_reviews r where r.menu_item_id=m.id),
      'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) order by r.created_at desc,r.id desc)
        from (select id,rating,comment,created_at from public.order_reviews where menu_item_id=m.id order by created_at desc,id desc limit 10) r),'[]'::jsonb))))
      from public.menu_items m where m.company_id=c.id and m.available
      and exists(select 1 from public.recipes r where r.menu_item_id=m.id)),'[]'::jsonb))),'[]'::jsonb) from public.companies c where c.published
$$;

create or replace function public.ks_order_status(p_id uuid,p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); o public.orders;
  need record; returned record; b public.ingredient_batches; remaining numeric; taken numeric;
begin
  perform 1 from public.companies where id = cid for update;
  select * into o from public.orders where id = p_id and company_id = cid for update;
  if o.id is null or p_status is null or p_status not in ('CONFIRMED','REJECTED','PREPARING','READY','COMPLETED','CANCELLED') then
    raise exception 'Invalid order';
  end if;
  if o.status = p_status then return; end if;
  if not (
    (p_status = 'CANCELLED' and o.status in ('PENDING_CONFIRMATION','CONFIRMED','PREPARING','READY'))
    or (o.status = 'PENDING_CONFIRMATION' and p_status in ('CONFIRMED','REJECTED'))
    or (o.status = 'CONFIRMED' and p_status = 'PREPARING')
    or (o.status = 'PREPARING' and p_status = 'READY')
    or (o.status = 'READY' and p_status = 'COMPLETED')
  ) then raise exception 'Invalid order status transition'; end if;
  if p_status = 'CANCELLED' then
    -- Reverse the actual allocation, never the current recipe or a newly dated batch.
    if o.deducted_at is not null and not exists (
      select 1 from public.stock_movements
      where company_id=cid and order_id=p_id and reason='order' and quantity<0
    ) then raise exception 'Order stock allocation is missing; cannot return stock'; end if;
    for returned in
      select ingredient_id,batch_id,-sum(quantity) as quantity
      from public.stock_movements
      where company_id=cid and order_id=p_id and reason='order' and quantity<0
      group by ingredient_id,batch_id order by ingredient_id,batch_id
    loop
      update public.ingredient_batches set quantity=quantity+returned.quantity
        where id=returned.batch_id and company_id=cid and ingredient_id=returned.ingredient_id;
      if not found then raise exception 'Original stock batch is missing'; end if;
      insert into public.stock_movements(company_id,ingredient_id,batch_id,order_id,quantity,reason,note,created_by)
        values(cid,returned.ingredient_id,returned.batch_id,p_id,returned.quantity,'order_return','Order cancelled; returned to original batch',auth.uid());
    end loop;
    -- Customer placement reserves the menu limit; manual recipe deductions do not.
    if o.request_payload ? 'restaurantId' then
      update public.menu_items m set remaining_quantity=least(1000000,m.remaining_quantity+l.quantity)
        from public.order_items l
        where l.order_id=p_id and l.menu_item_id=m.id
          and m.company_id=cid and m.remaining_quantity is not null;
      update public.menu_items m
        set promo_servings_used = greatest(m.promo_servings_used - agg.promo, 0)
      from (
        select l.menu_item_id, sum(l.promo_servings)::integer as promo
        from public.order_items l
        where l.order_id = p_id and l.promo_servings > 0
        group by l.menu_item_id
      ) agg
      where m.id = agg.menu_item_id and m.company_id = cid;
    end if;
    update public.orders
      set status = 'CANCELLED',
          handled_by = coalesce(o.handled_by, auth.uid())
      where id = p_id;
    return;
  end if;
  if o.status = 'PENDING_CONFIRMATION' and p_status = 'CONFIRMED' then
    if not exists (select 1 from public.order_requirements where order_id = p_id) then
      raise exception 'Order recipe snapshot is missing';
    end if;
    for need in select ingredient_id,quantity from public.order_requirements
      where order_id = p_id and company_id = cid order by ingredient_id loop
      remaining := need.quantity;
      for b in select * from public.ingredient_batches
        where company_id = cid and ingredient_id = need.ingredient_id and quantity > 0
          and (use_by is null or use_by>now())
          and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date)
        order by coalesce(use_by,(expiry_date+1)::timestamp at time zone 'Asia/Kuala_Lumpur') nulls last,received_date,id for update loop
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
    update public.menu_items m
      set promo_servings_used = greatest(m.promo_servings_used - agg.promo, 0)
    from (
      select l.menu_item_id, sum(l.promo_servings)::integer as promo
      from public.order_items l
      where l.order_id = p_id and l.promo_servings > 0
      group by l.menu_item_id
    ) agg
    where m.id = agg.menu_item_id and m.company_id = cid;
  end if;
  update public.orders set status = p_status,
    deducted_at = case when p_status = 'CONFIRMED' then now() else o.deducted_at end,
    handled_by = case
      when o.status = 'PENDING_CONFIRMATION' and p_status in ('CONFIRMED','REJECTED')
        then coalesce(o.handled_by, auth.uid())
      else o.handled_by
    end,
    ready_by = case
      when p_status = 'READY' and o.status is distinct from 'READY'
        then coalesce(o.ready_by, auth.uid())
      else o.ready_by
    end,
    completed_by = case
      when p_status = 'COMPLETED' and o.status is distinct from 'COMPLETED'
        then coalesce(o.completed_by, auth.uid())
      else o.completed_by
    end
    where id = p_id;
end $$;

notify pgrst, 'reload schema';

commit;
