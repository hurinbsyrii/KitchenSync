begin;

-- Pending and active promotions are separate. Never derive the kitchen's
-- instructions from a mutable menu after a customer has ordered.
alter table public.menu_items
  add column suggested_batch_id uuid,
  add column promo_batch_id uuid,
  add column promo_cycle uuid,
  add foreign key (company_id, suggested_batch_id) references public.ingredient_batches(company_id,id),
  add foreign key (company_id, promo_batch_id) references public.ingredient_batches(company_id,id);

alter table public.order_items
  add column promo_batch_id uuid,
  add column promo_batch_quantity numeric,
  add column promo_cycle uuid,
  add foreign key (company_id, promo_batch_id) references public.ingredient_batches(company_id,id),
  add check ((promo_batch_id is null and promo_batch_quantity is null)
    or (promo_batch_id is not null and promo_batch_quantity is not null and promo_batch_quantity > 0 and promo_servings > 0));

create index order_items_batch_reservations on public.order_items(company_id,promo_batch_id,order_id)
  where promo_batch_id is not null;

-- Only pending tickets reserve stock. Confirmation converts the reservation
-- to an actual movement, rejection releases it without a stock adjustment.
create function private.batch_reserved(cid uuid, bid uuid, exclude_order uuid default null)
returns numeric language sql stable set search_path = '' as $$
  select coalesce(sum(l.promo_batch_quantity),0)
    from public.order_items l join public.orders o on o.company_id=l.company_id and o.id=l.order_id
    where l.company_id=cid and l.promo_batch_id=bid and o.status='PENDING_CONFIRMATION'
      and (exclude_order is null or o.id<>exclude_order)
$$;

create function private.batch_servings(cid uuid, mid uuid, bid uuid)
returns integer language sql stable set search_path = '' as $$
  select least(10000, greatest(0, floor(
      (b.quantity - private.batch_reserved(cid,b.id)) / nullif(r.quantity,0)
    )))::integer
  from public.ingredient_batches b join public.recipes r
    on r.company_id=b.company_id and r.ingredient_id=b.ingredient_id
  where b.company_id=cid and b.id=bid and r.menu_item_id=mid
    and (b.use_by is null or b.use_by>now())
    and (b.expiry_date is null or b.expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date)
$$;

-- Return zero for a missing recipe link, an expired batch or an empty batch.
create function private.promo_left(m public.menu_items)
returns integer language sql stable set search_path = '' as $$
  select least(greatest(m.promo_servings_limit - m.promo_servings_used,0),
    case when m.promo_batch_id is not null then
      coalesce(private.batch_servings(m.company_id,m.id,m.promo_batch_id),0) end)
$$;
revoke all on function private.batch_reserved(uuid,uuid,uuid), private.batch_servings(uuid,uuid,uuid),
  private.promo_left(public.menu_items) from public,anon,authenticated;

-- Compare the exact suggestion the staff member saw, under the company lock.
drop function public.ks_suggest_menu_discount(uuid,integer,integer);
create function public.ks_suggest_menu_discount(
  p_item uuid, p_discount integer, p_servings integer default null,
  p_batch uuid default null, p_expected_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); dish public.menu_items; stamp timestamptz;
begin
  perform 1 from public.companies where id=cid for update;
  select * into dish from public.menu_items where company_id=cid and id=p_item for update;
  if not found then raise exception 'Menu item not found'; end if;
  if dish.suggested_discount_at is distinct from p_expected_at then
    raise exception 'Suggestion changed. Refresh and review the latest suggestion before replacing it.';
  end if;
  if p_discount is null or p_discount not between 0 and 90 then
    raise exception 'Suggested discount must be a whole number from 0 to 90';
  end if;
  if p_servings is not null and p_servings not between 1 and 10000 then
    raise exception 'Suggested promo servings must be between 1 and 10000';
  end if;
  if p_batch is not null and (not dish.available or dish.sold_out or p_discount=0 or p_servings is null or
    p_servings > least(coalesce(private.batch_servings(cid,p_item,p_batch),0),
      private.menu_capacity(cid,p_item),dish.remaining_quantity)) then
    raise exception 'Batch or recipe stock is unavailable for this promo. Refresh recommendations.';
  end if;
  stamp := clock_timestamp();
  update public.menu_items set suggested_discount_percent=p_discount,
    suggested_promo_servings=p_servings, suggested_batch_id=p_batch,
    suggested_discount_at=stamp, suggested_discount_by=auth.uid()
    where company_id=cid and id=p_item;
  return jsonb_build_object('at',stamp);
end $$;
revoke all on function public.ks_suggest_menu_discount(uuid,integer,integer,uuid,timestamptz) from public,anon;
grant execute on function public.ks_suggest_menu_discount(uuid,integer,integer,uuid,timestamptz) to authenticated;

-- Other stock operations (waste, preparation, manual adjustments) must not
-- silently consume stock promised to a pending ticket.
create function private.guard_promo_reservation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.quantity < old.quantity and (old.use_by is null or old.use_by>now())
     and (old.expiry_date is null or old.expiry_date>=(now() at time zone 'Asia/Kuala_Lumpur')::date)
     and new.quantity < private.batch_reserved(old.company_id,old.id) then
    raise exception 'This batch is reserved for a pending promo order. Resolve that order first.';
  end if;
  return new;
end $$;
revoke all on function private.guard_promo_reservation() from public,anon,authenticated;
create trigger protect_pending_promo before update of quantity on public.ingredient_batches
  for each row execute function private.guard_promo_reservation();

create or replace function public.ks_save_menu(p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
  mid uuid := coalesce((p_data->>'id')::uuid, gen_random_uuid());
  r jsonb; requested_quantity integer; saved_quantity integer;
  requested_discount integer; requested_servings integer;
  servings_supplied boolean := false;
  old_discount integer; old_limit integer; new_discount integer; new_limit integer;
  previous public.menu_items;
  chosen uuid; applying boolean := coalesce((p_data->>'applyBatchSuggestion')::boolean,false);
  changes_batch boolean;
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
  select * into previous from public.menu_items where company_id=cid and id=mid for update;
  if (p_data ? 'expectedSuggestionAt' or applying or previous.suggested_batch_id is not null)
     and previous.suggested_discount_at is distinct from (p_data->>'expectedSuggestionAt')::timestamptz then
    raise exception 'Suggestion changed. Reopen this dish to review it.';
  end if;
  if previous.promo_batch_id is distinct from (p_data->>'expectedActiveBatchId')::uuid then
    raise exception 'Active promo changed. Reopen this dish to review it.';
  end if;
  if applying and previous.suggested_batch_id is null then
    raise exception 'Suggestion unavailable. Refresh Menu.';
  end if;
  chosen := case when applying then previous.suggested_batch_id else previous.promo_batch_id end;
  new_discount := coalesce(requested_discount, old_discount, 0);
  new_limit := case
    when new_discount = 0 then null
    when servings_supplied then requested_servings
    else old_limit
  end;
  if new_discount=0 then chosen := null; end if;
  if applying and new_discount=0 then raise exception 'Set a discount before applying the batch.'; end if;
  if chosen is not null and new_limit is null then
    raise exception 'A batch promo needs a serving limit. Set a limit or turn off the discount.';
  end if;
  changes_batch := applying or chosen is distinct from previous.promo_batch_id;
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
      when changes_batch or excluded.discount_percent = 0 then 0
      when excluded.promo_servings_limit is null then 0
      when excluded.discount_percent <> public.menu_items.discount_percent then 0
      else public.menu_items.promo_servings_used
    end,
    promo_batch_id = chosen,
    promo_cycle = case when changes_batch or new_discount<>old_discount then gen_random_uuid()
                       else public.menu_items.promo_cycle end,
    -- An unrelated edit must not discard a pending batch suggestion.
    suggested_discount_percent = case when not applying and public.menu_items.suggested_batch_id is not null then public.menu_items.suggested_discount_percent end,
    suggested_discount_at = case when not applying and public.menu_items.suggested_batch_id is not null then public.menu_items.suggested_discount_at end,
    suggested_discount_by = case when not applying and public.menu_items.suggested_batch_id is not null then public.menu_items.suggested_discount_by end,
    suggested_promo_servings = case when not applying and public.menu_items.suggested_batch_id is not null then public.menu_items.suggested_promo_servings end,
    suggested_batch_id = case when not applying then public.menu_items.suggested_batch_id end;
  delete from public.recipes where menu_item_id = mid;
  for r in select value from jsonb_array_elements(p_data->'recipes') loop
    insert into public.recipes(company_id, menu_item_id, ingredient_id, quantity)
      values(cid, mid, (r->>'ingredientId')::uuid, (r->>'quantity')::numeric);
  end loop;
  select remaining_quantity into saved_quantity from public.menu_items where id = mid;
  if saved_quantity > 0 then
    perform private.assert_menu_quantity_capacity(cid, mid, saved_quantity);
  end if;
  if chosen is not null then
    if not exists (select 1 from public.recipes r join public.ingredient_batches b
      on b.ingredient_id=r.ingredient_id and b.company_id=r.company_id
      where b.id=chosen and b.company_id=cid and r.menu_item_id=mid) then
      raise exception 'Promo ingredient removed. Turn off the discount before changing the recipe.';
    end if;
    if (applying or new_discount<>old_discount or new_limit>old_limit)
       and new_limit-(select promo_servings_used from public.menu_items where id=mid) > least(coalesce(private.batch_servings(cid,mid,chosen),0),
       private.menu_capacity(cid,mid),saved_quantity) then
      raise exception 'Batch expired or stock changed. Refresh the suggestion before saving.';
    end if;
  end if;
  return mid;
end $$;

create or replace function public.ks_place_order(p_id uuid,p_guest_key text,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.companies; old public.orders; line jsonb; m public.menu_items;
  subtotal bigint := 0; qty integer; fee integer; customer_email text; need record;
  charge_lines jsonb; allocated jsonb := '[]'::jsonb;
  batch_left integer; promo_qty integer; normal_qty integer; promo_price integer;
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
    if promo_qty>0 and m.promo_batch_id is not null then
      perform 1 from public.ingredient_batches where company_id=c.id and id=m.promo_batch_id for update;
      batch_left := coalesce(private.batch_servings(c.id,m.id,m.promo_batch_id),0);
      promo_qty := least(promo_qty,batch_left);
    end if;
    normal_qty := qty - promo_qty;
    if line ? 'quotedCents' and (line->>'quotedCents')::bigint is distinct from
       (promo_price::bigint * promo_qty + m.price_cents::bigint * normal_qty) then
      raise exception 'The promo or price changed. Review the updated total before ordering.';
    end if;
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
        original_price_cents,discount_percent,promo_servings,quantity,
        promo_cycle,promo_batch_id,promo_batch_quantity
      ) values(c.id,p_id,m.id,m.name,m.image,
        (line->>'promoPrice')::integer,
        (line->>'originalPrice')::integer,
        (line->>'discountPercent')::integer,
        (line->>'promoQty')::integer,
        (line->>'promoQty')::integer,m.promo_cycle,m.promo_batch_id,
        (select r.quantity * (line->>'promoQty')::integer from public.recipes r
          join public.ingredient_batches b on b.company_id=r.company_id and b.ingredient_id=r.ingredient_id
          where r.company_id=c.id and r.menu_item_id=m.id and b.id=m.promo_batch_id));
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
  -- Multiple dishes in one cart can target the same batch.
  if exists (select 1 from public.order_items l join public.ingredient_batches b
      on b.id=l.promo_batch_id and b.company_id=l.company_id
      where l.order_id=p_id and l.company_id=c.id and b.quantity<private.batch_reserved(c.id,b.id))
    then raise exception 'Not enough promo batch stock. Refresh the menu.'; end if;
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
      'priceCents',private.menu_effective_price_cents(m.price_cents,case when m.promo_batch_id is not null and private.promo_left(m)=0 then 0 else m.discount_percent end),
      'originalPriceCents',m.price_cents,
      'discountPercent',case when m.promo_batch_id is not null and private.promo_left(m)=0 then 0 else m.discount_percent end,
      'promoServingsLeft',case when m.discount_percent > 0 and m.promo_servings_limit is not null
        then private.promo_left(m) end,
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
  need record; pinned record; returned record; b public.ingredient_batches; remaining numeric; taken numeric;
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
        from (select menu_item_id,sum(quantity)::integer quantity from public.order_items where order_id=p_id group by menu_item_id) l
        where l.menu_item_id=m.id
          and m.company_id=cid and m.remaining_quantity is not null;
      update public.menu_items m
        set promo_servings_used = greatest(m.promo_servings_used - agg.promo, 0)
      from (
        select l.menu_item_id, l.promo_cycle, sum(l.promo_servings)::integer as promo
        from public.order_items l
        where l.order_id = p_id and l.promo_servings > 0
        group by l.menu_item_id,l.promo_cycle
      ) agg
      where m.id = agg.menu_item_id and m.company_id = cid and m.promo_cycle is not distinct from agg.promo_cycle;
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
    -- Release this ticket's reservation inside the transaction. Any error
    -- rolls the entire transition and every stock movement back.
    update public.orders set status='CONFIRMED' where id=p_id;
    for need in select ingredient_id,quantity from public.order_requirements
      where order_id = p_id and company_id = cid order by ingredient_id loop
      remaining := need.quantity;
      -- Allocate every promo line first, even when the same ingredient also
      -- appears in normal lines or in another dish on the ticket.
      for pinned in
        select l.promo_batch_id as batch_id,sum(l.promo_batch_quantity) as amount
        from public.order_items l join public.ingredient_batches batch
          on batch.company_id=l.company_id and batch.id=l.promo_batch_id
        where l.company_id=cid and l.order_id=p_id and batch.ingredient_id=need.ingredient_id
        group by l.promo_batch_id order by l.promo_batch_id
      loop
        update public.ingredient_batches set quantity=quantity-pinned.amount
          where company_id=cid and id=pinned.batch_id and ingredient_id=need.ingredient_id
          and quantity>=pinned.amount+private.batch_reserved(cid,pinned.batch_id)
          and (use_by is null or use_by>now())
          and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date);
        if not found then
          raise exception 'Promo batch % is expired or insufficient. Reject the order and review the promo in Menu.',right(pinned.batch_id::text,8);
        end if;
        insert into public.stock_movements(company_id,ingredient_id,batch_id,order_id,quantity,reason,created_by)
          values(cid,need.ingredient_id,pinned.batch_id,p_id,-pinned.amount,'order',auth.uid());
        remaining := remaining - pinned.amount;
      end loop;
      if remaining < 0 then raise exception 'Invalid promo recipe snapshot'; end if;
      continue when remaining=0;
      for b in select * from public.ingredient_batches
        where company_id = cid and ingredient_id = need.ingredient_id and quantity > 0
          and (use_by is null or use_by>now())
          and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date)
        order by coalesce(use_by,(expiry_date+1)::timestamp at time zone 'Asia/Kuala_Lumpur') nulls last,received_date,id for update loop
        taken := least(remaining,b.quantity-private.batch_reserved(cid,b.id));
        continue when taken<=0;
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
      from (select menu_item_id,sum(quantity)::integer quantity from public.order_items where order_id=p_id group by menu_item_id) l
      where l.menu_item_id = m.id
        and m.company_id = cid and m.remaining_quantity is not null;
    update public.menu_items m
      set promo_servings_used = greatest(m.promo_servings_used - agg.promo, 0)
    from (
      select l.menu_item_id, l.promo_cycle, sum(l.promo_servings)::integer as promo
      from public.order_items l
      where l.order_id = p_id and l.promo_servings > 0
      group by l.menu_item_id,l.promo_cycle
    ) agg
    where m.id = agg.menu_item_id and m.company_id = cid and m.promo_cycle is not distinct from agg.promo_cycle;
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

create function private.promo_batch_info(cid uuid,bid uuid) returns jsonb
language sql stable strict set search_path = '' as $$
  select jsonb_build_object('batchId',b.id,'ingredient',i.name,'expires',b.expiry_date,
    'useBy',b.use_by,'received',b.received_date)
  from public.ingredient_batches b join public.ingredients i on i.id=b.ingredient_id and i.company_id=b.company_id
  where b.company_id=cid and b.id=bid
$$;
revoke all on function private.promo_batch_info(uuid,uuid) from public,anon,authenticated;

create or replace function public.ks_workspace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company(); result jsonb; split_presets jsonb := '[]'::jsonb;
begin
  -- Keep the recent history window without dropping an order that still needs action.
  with recent_orders as (
    select * from public.orders where company_id=cid order by created_at desc,id desc limit 200
  ), workspace_orders as (
    select * from recent_orders
    union all
    select o.* from public.orders o
    where o.company_id=cid
      and (
        o.status in ('PENDING_CONFIRMATION','CONFIRMED','PREPARING','READY')
        or (o.status='COMPLETED' and o.fulfilment='dine-in' and o.counter_payment_required and o.paid_at is null)
      )
      and not exists (select 1 from recent_orders r where r.id=o.id)
  )
  select jsonb_build_object(
    'company',(select to_jsonb(c) from public.companies c where id=cid),
    'role',(select role from public.company_memberships where user_id=auth.uid()),
    'suppliers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'contactPerson',s.contact_person,'phone',s.phone,'email',s.email,'address',s.address) order by s.name) from public.suppliers s where company_id=cid),'[]'::jsonb),
    'ingredients',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'unit',i.unit,'unitAmount',i.unit_amount,'minimumStock',i.minimum_stock,'supplierId',coalesce(i.supplier_id::text,''),'kind',i.kind,'availableStock',private.stock_available(cid,i.id),'currentStock',(select coalesce(sum(quantity),0) from public.ingredient_batches b where b.ingredient_id=i.id)) order by i.name) from public.ingredients i where company_id=cid),'[]'::jsonb),
    'receipts',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'confirmed_at',r.confirmed_at,'receipt',r.receipt,'items',r.items,'notes',r.notes) order by r.confirmed_at desc) from (select * from public.receipts where company_id=cid order by confirmed_at desc limit 100) r),'[]'::jsonb),
    'menu',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('suggested_batch',private.promo_batch_info(cid,m.suggested_batch_id),
       'promo_batch',private.promo_batch_info(cid,m.promo_batch_id),
       'batch_promo_left',case when m.promo_batch_id is not null then private.promo_left(m) end,'available_quantity',least(coalesce(m.remaining_quantity,1000000),private.menu_capacity(cid,m.id)),'recipes',coalesce((select jsonb_agg(jsonb_build_object('ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.recipes r where r.menu_item_id=m.id),'[]'::jsonb))) from public.menu_items m where company_id=cid),'[]'::jsonb),
    'tables',coalesce((select jsonb_agg(jsonb_build_object('label',t.label,'active',t.active) order by t.label)
      from public.restaurant_tables t where t.company_id=cid),'[]'::jsonb),
    'orders',coalesce((select jsonb_agg(
      private.order_json(o) || jsonb_build_object(
        'promoBatches',(select jsonb_agg(jsonb_build_object(
          'batchId',b.id,'ingredient',i.name,'unit',i.unit,'quantity',l.promo_batch_quantity,
          'dish',l.name,'servings',l.promo_servings,'expires',b.expiry_date,'useBy',b.use_by,
          'received',b.received_date,'expired',(b.use_by<=now() or b.expiry_date<(now() at time zone 'Asia/Kuala_Lumpur')::date)
        ) order by l.id) from public.order_items l
          join public.ingredient_batches b on b.company_id=l.company_id and b.id=l.promo_batch_id
          join public.ingredients i on i.company_id=b.company_id and i.id=b.ingredient_id
          where l.order_id=o.id and l.company_id=cid),
        'handledBy',o.handled_by,
        'handledByName',private.staff_display_name(o.handled_by),
        'readyBy',o.ready_by,
        'readyByName',private.staff_display_name(o.ready_by),
        'completedBy',o.completed_by,
        'completedByName',private.staff_display_name(o.completed_by)
      ) order by o.created_at desc
    ) from workspace_orders o),'[]'::jsonb),
    'batches',coalesce((select jsonb_agg(to_jsonb(b)) from public.ingredient_batches b where company_id=cid and quantity>0),'[]'::jsonb),
    'employees',case when private.is_owner() then coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',p.full_name,'email',u.email,'role',m.role,'active',m.active)) from public.company_memberships m join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id where m.company_id=cid),'[]'::jsonb) else '[]'::jsonb end
  ) into result;
  if to_regclass('public.preparation_split_presets') is not null then
    execute $sql$
      select coalesce(
        jsonb_agg(jsonb_build_object('sourceIngredientId',p.source_ingredient_id,'parts',p.parts)),
        '[]'::jsonb
      )
      from public.preparation_split_presets p
      where p.company_id = $1
    $sql$ into split_presets using cid;
  end if;
  result := result || jsonb_build_object(
    'preparationRecipes',coalesce((select jsonb_agg(jsonb_build_object('componentId',r.component_id,'ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.preparation_recipes r where company_id=cid),'[]'::jsonb),
    'preparations',coalesce((select jsonb_agg(to_jsonb(x)-'payload') from (select p.*,pr.full_name as staff_name from public.preparation_runs p left join public.profiles pr on pr.id=p.created_by where p.company_id=cid and not (p.payload ? 'splitRunId') order by p.created_at desc limit 100) x),'[]'::jsonb),
    'preparedBatches',coalesce((select jsonb_agg(to_jsonb(b) order by b.use_by,b.id) from public.ingredient_batches b join public.ingredients i on i.id=b.ingredient_id where b.company_id=cid and i.kind='prepared'),'[]'::jsonb),
    'preparationMovements',coalesce((select jsonb_agg(to_jsonb(x)) from (select s.*,p.full_name as staff_name from public.stock_movements s join public.ingredients i on i.id=s.ingredient_id left join public.profiles p on p.id=s.created_by where s.company_id=cid and ((s.preparation_id is not null and not exists (select 1 from public.preparation_runs p where p.id=s.preparation_id and p.payload ? 'splitRunId')) or (i.kind='prepared' and s.reason in ('waste','correction'))) order by s.created_at desc,s.id desc limit 300) x),'[]'::jsonb),
    'splitPresets',coalesce(split_presets,'[]'::jsonb));
  return result;
end $$;

notify pgrst, 'reload schema';
commit;
