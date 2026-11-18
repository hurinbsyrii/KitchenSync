begin;

-- Prepared components share the stock ledger with raw ingredients so mixed
-- recipes consume each component once, without expanding preparation recipes.
alter table public.ingredients add column kind text not null default 'raw'
  check (kind in ('raw','prepared'));
alter table public.ingredients alter column supplier_id drop not null;
alter table public.ingredients add constraint prepared_component_shape
  check (kind = 'raw' or (supplier_id is null and unit = 'pcs'));
alter table public.ingredient_batches add column use_by timestamptz;
alter table public.stock_movements drop constraint stock_movements_reason_check;
alter table public.stock_movements add constraint stock_movements_reason_check
  check (reason in ('opening','receipt','order','waste','preparation','correction'));
alter table public.stock_movements add column note text not null default '';

create table public.preparation_recipes (
  company_id uuid not null, component_id uuid not null, ingredient_id uuid not null,
  quantity numeric(16,4) not null check (quantity > 0 and quantity <= 1000000000),
  primary key(component_id,ingredient_id),
  foreign key(company_id,component_id) references public.ingredients(company_id,id),
  foreign key(company_id,ingredient_id) references public.ingredients(company_id,id)
);
create table public.preparation_runs (
  id uuid primary key, company_id uuid not null, component_id uuid not null,
  portions numeric(16,4) not null check (portions > 0 and portions <= 1000000000),
  expected_portions numeric(16,4) not null check (expected_portions > 0),
  use_by timestamptz not null, created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id), payload jsonb not null,
  foreign key(company_id,component_id) references public.ingredients(company_id,id)
);
alter table public.stock_movements add column preparation_id uuid references public.preparation_runs(id);
alter table public.ingredient_batches add column preparation_id uuid references public.preparation_runs(id);
create index preparation_runs_company on public.preparation_runs(company_id,created_at);
create table public.stock_corrections (
  id uuid primary key, company_id uuid not null references public.companies(id),
  payload jsonb not null, created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id)
);
do $$ declare t text; begin
  foreach t in array array['preparation_recipes','preparation_runs','stock_corrections'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy tenant_read on public.%I for select to authenticated using (company_id = (select private.company_id()))',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
  end loop;
end $$;

-- Pending order snapshots, rather than editable menu recipes, reserve stock.
create function private.stock_available(p_company uuid,p_ingredient uuid,p_exclude uuid default null)
returns numeric language sql stable set search_path = '' as $$
  select greatest(0,
    (select coalesce(sum(b.quantity),0) from public.ingredient_batches b
      where b.company_id=p_company and b.ingredient_id=p_ingredient
        and (b.expiry_date is null or b.expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date)
        and (b.use_by is null or b.use_by > now()))
    - (select coalesce(sum(r.quantity),0) from public.order_requirements r
      join public.orders o on o.id=r.order_id and o.company_id=r.company_id
      where r.company_id=p_company and r.ingredient_id=p_ingredient
        and o.status='PENDING_CONFIRMATION' and (p_exclude is null or o.id<>p_exclude)))
$$;
create function private.menu_capacity(p_company uuid,p_item uuid)
returns integer language sql stable set search_path = '' as $$
  select coalesce(least(1000000, floor(min(private.stock_available(p_company,r.ingredient_id) / r.quantity)))::integer,0)
    from public.recipes r where r.company_id=p_company and r.menu_item_id=p_item
$$;
revoke all on function private.stock_available(uuid,uuid,uuid),private.menu_capacity(uuid,uuid) from public,anon,authenticated;

create or replace function private.assert_menu_quantity_capacity(p_company uuid,p_item uuid,p_quantity integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Quantity is now an optional sales limit, not a second stock reservation.
  if p_quantity is not null and p_quantity not between 0 and 1000000 then
    raise exception 'Set a whole-number sales limit from 0 to 1000000';
  end if;
end $$;

create function public.ks_save_component(p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); iid uuid := coalesce((p_data->>'id')::uuid,gen_random_uuid()); r jsonb;
begin
  perform 1 from public.companies where id=cid for update;
  if exists(select 1 from public.ingredients where id=iid and (company_id<>cid or kind<>'prepared')) then
    raise exception 'Prepared component not found';
  end if;
  if jsonb_typeof(p_data->'recipes') is distinct from 'array'
    or jsonb_array_length(p_data->'recipes') not between 1 and 100 then raise exception 'Add raw ingredients'; end if;
  insert into public.ingredients(id,company_id,supplier_id,name,unit,kind)
    values(iid,cid,null,trim(p_data->>'name'),'pcs','prepared')
    on conflict(id) do update set name=excluded.name;
  delete from public.preparation_recipes where component_id=iid and company_id=cid;
  for r in select value from jsonb_array_elements(p_data->'recipes') loop
    if not exists(select 1 from public.ingredients where id=(r->>'ingredientId')::uuid and company_id=cid and kind='raw') then
      raise exception 'Preparation recipes can only use raw ingredients from this workspace';
    end if;
    insert into public.preparation_recipes(company_id,component_id,ingredient_id,quantity)
      values(cid,iid,(r->>'ingredientId')::uuid,(r->>'quantity')::numeric);
  end loop;
  return iid;
end $$;

create function public.ks_prepare_batch(p_id uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); old public.preparation_runs; iid uuid := (p_data->>'componentId')::uuid;
  portions numeric := (p_data->>'portions')::numeric; expected numeric := (p_data->>'expectedPortions')::numeric;
  expires timestamptz := (p_data->>'useBy')::timestamptz; r jsonb; need numeric; remaining numeric;
  b public.ingredient_batches; taken numeric; bid uuid;
begin
  perform 1 from public.companies where id=cid for update;
  select * into old from public.preparation_runs where id=p_id;
  if old.id is not null then
    if old.company_id<>cid or old.payload<>p_data then raise exception 'Preparation request ID already used'; end if;
    return old.id;
  end if;
  if p_id is null or portions is null or portions<=0 or portions>1000000000
    or expected is null or expected<=0 or expected>1000000000 or expires is null or expires<=now() then
    raise exception 'Enter positive portions and a future use-by time';
  end if;
  if not exists(select 1 from public.ingredients where id=iid and company_id=cid and kind='prepared') then
    raise exception 'Prepared component not found';
  end if;
  if jsonb_typeof(p_data->'ingredients') is distinct from 'array' or jsonb_array_length(p_data->'ingredients') not between 1 and 100 then
    raise exception 'Review ingredients used';
  end if;
  -- Require every recipe ingredient exactly once; accept actual measured usage.
  if exists(select ingredient_id from public.preparation_recipes where component_id=iid
    except select (value->>'ingredientId')::uuid from jsonb_array_elements(p_data->'ingredients'))
    or exists(select (value->>'ingredientId')::uuid from jsonb_array_elements(p_data->'ingredients')
      except select ingredient_id from public.preparation_recipes where component_id=iid)
    or (select count(*)<>count(distinct value->>'ingredientId') from jsonb_array_elements(p_data->'ingredients')) then
    raise exception 'Preparation recipe changed. Review the ingredients again';
  end if;
  insert into public.preparation_runs(id,company_id,component_id,portions,expected_portions,use_by,created_by,payload)
    values(p_id,cid,iid,portions,expected,expires,auth.uid(),p_data);
  for r in select value from jsonb_array_elements(p_data->'ingredients') order by value->>'ingredientId' loop
    need := (r->>'quantity')::numeric;
    if need is null or need<=0 or need>1000000000 then raise exception 'Invalid ingredient usage'; end if;
    if private.stock_available(cid,(r->>'ingredientId')::uuid)<need then
      raise exception 'Insufficient unexpired, unreserved stock for %',
        (select name from public.ingredients where id=(r->>'ingredientId')::uuid and company_id=cid);
    end if;
    remaining := need;
    for b in select * from public.ingredient_batches
      where company_id=cid and ingredient_id=(r->>'ingredientId')::uuid and quantity>0
        and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date)
        and (use_by is null or use_by>now())
      order by expiry_date nulls last,received_date,id for update loop
      taken := least(remaining,b.quantity);
      update public.ingredient_batches set quantity=quantity-taken where id=b.id;
      insert into public.stock_movements(company_id,ingredient_id,batch_id,quantity,reason,created_by,preparation_id)
        values(cid,b.ingredient_id,b.id,-taken,'preparation',auth.uid(),p_id);
      remaining := remaining-taken;
      exit when remaining=0;
    end loop;
    if remaining>0 then raise exception 'Insufficient stock'; end if;
  end loop;
  insert into public.ingredient_batches(company_id,ingredient_id,quantity,received_date,use_by,preparation_id)
    values(cid,iid,portions,(now() at time zone 'Asia/Kuala_Lumpur')::date,expires,p_id) returning id into bid;
  insert into public.stock_movements(company_id,ingredient_id,batch_id,quantity,reason,created_by,preparation_id)
    values(cid,iid,bid,portions,'preparation',auth.uid(),p_id);
  return p_id;
end $$;

-- Corrections and waste target a specific prepared batch and always leave a reason.
create function public.ks_adjust_prepared_batch(p_id uuid,p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); old public.stock_corrections; b public.ingredient_batches;
  target numeric := (p_data->>'quantity')::numeric; delta numeric; reason text := p_data->>'reason';
begin
  perform 1 from public.companies where id=cid for update;
  select * into old from public.stock_corrections where id=p_id;
  if old.id is not null then
    if old.company_id<>cid or old.payload<>p_data then raise exception 'Adjustment request ID already used'; end if;
    return;
  end if;
  select b0.* into b from public.ingredient_batches b0 join public.ingredients i on i.id=b0.ingredient_id
    where b0.id=(p_data->>'batchId')::uuid and b0.company_id=cid and i.kind='prepared' for update of b0;
  if b.id is null or target is null or target<0 or target>1000000000
    or length(trim(coalesce(p_data->>'note',''))) not between 1 and 500
    or reason not in ('waste','correction') or reason is null then raise exception 'Choose a batch, valid quantity, and reason'; end if;
  delta := target-b.quantity;
  if reason='waste' and delta>=0 then raise exception 'Waste must reduce the remaining quantity'; end if;
  -- Waste can reduce reserved stock: spoiled food must be recorded honestly.
  -- Pending orders will need new stock or rejection before they can be accepted.
  if delta>0 and (b.use_by<=now() or (b.expiry_date is not null and b.expiry_date<(now() at time zone 'Asia/Kuala_Lumpur')::date)) then
    raise exception 'Cannot increase an expired batch';
  end if;
  insert into public.stock_corrections(id,company_id,payload,created_by) values(p_id,cid,p_data,auth.uid());
  update public.ingredient_batches set quantity=target where id=b.id;
  if delta<>0 then
    insert into public.stock_movements(id,company_id,ingredient_id,batch_id,quantity,reason,note,created_by)
      values(p_id,cid,b.ingredient_id,b.id,delta,reason,trim(p_data->>'note'),auth.uid());
  end if;
end $$;
revoke all on function public.ks_save_component(jsonb), public.ks_prepare_batch(uuid,jsonb),public.ks_adjust_prepared_batch(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ks_save_component(jsonb),public.ks_prepare_batch(uuid,jsonb),public.ks_adjust_prepared_batch(uuid,jsonb) to authenticated;

create or replace function public.ks_save_ingredient(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); iid uuid := coalesce((p_data->>'id')::uuid,gen_random_uuid()); existing public.ingredients;
  qty numeric := (p_data->>'currentStock')::numeric; balance numeric; bid uuid; b public.ingredient_batches; remaining numeric; taken numeric;
begin
  perform 1 from public.companies where id=cid for update;
  select * into existing from public.ingredients where id=iid;
  if existing.id is not null and existing.company_id<>cid then raise exception 'Ingredient not found' using errcode='42501'; end if;
  if existing.kind='prepared' then raise exception 'Use Kitchen preparation to update prepared stock'; end if;
  if qty is null or qty<0 or qty>1000000000 then raise exception 'Invalid stock quantity'; end if;
  insert into public.ingredients(id,company_id,supplier_id,name,unit,unit_amount,minimum_stock)
    values(iid,cid,(p_data->>'supplierId')::uuid,trim(p_data->>'name'),p_data->>'unit',(p_data->>'unitAmount')::numeric,(p_data->>'minimumStock')::numeric)
    on conflict(id) do update set name=excluded.name,supplier_id=excluded.supplier_id,unit=excluded.unit,unit_amount=excluded.unit_amount,minimum_stock=excluded.minimum_stock;
  if existing.id is null then
    if qty>0 then
      insert into public.ingredient_batches(company_id,ingredient_id,quantity) values(cid,iid,qty) returning id into bid;
      insert into public.stock_movements(company_id,ingredient_id,batch_id,quantity,reason,created_by) values(cid,iid,bid,qty,'opening',auth.uid());
    end if;
  else
    select coalesce(sum(quantity),0) into balance from public.ingredient_batches where ingredient_id=iid;
    if qty>balance then
      insert into public.ingredient_batches(company_id,ingredient_id,quantity) values(cid,iid,qty-balance) returning id into bid;
      insert into public.stock_movements(company_id,ingredient_id,batch_id,quantity,reason,created_by) values(cid,iid,bid,qty-balance,'opening',auth.uid());
    elsif qty<balance then
      remaining := balance-qty;
      for b in select * from public.ingredient_batches where company_id=cid and ingredient_id=iid and quantity>0
        order by expiry_date nulls last,received_date,id for update loop
        taken := least(remaining,b.quantity);
        update public.ingredient_batches set quantity=quantity-taken where id=b.id;
        insert into public.stock_movements(company_id,ingredient_id,batch_id,quantity,reason,created_by) values(cid,iid,b.id,-taken,'waste',auth.uid());
        remaining := remaining-taken;
        exit when remaining=0;
      end loop;
    end if;
  end if;
  return iid;
end $$;

create or replace function public.ks_confirm_receipt(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); old public.receipts; item jsonb; sid uuid; iid uuid; bid uuid; qty numeric;
  receipt_supplier uuid; alias_name text;
  unit_name text; received date; expires date; purchase date; today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  perform 1 from public.companies where id=cid for update;
  select * into old from public.receipts where id=p_id;
  if old.id is not null then
    if old.company_id<>cid or old.payload<>p_data then raise exception 'Receipt request ID already used'; end if;
    return old.id;
  end if;
  if jsonb_typeof(p_data->'items')<>'array' or jsonb_array_length(p_data->'items') not between 1 and 150 then raise exception 'Add 1–150 receipt items'; end if;
  if coalesce(p_data->'receipt'->>'currency','') !~ '^[A-Z]{3}$' then raise exception 'Invalid currency'; end if;
  purchase := nullif(p_data->'receipt'->>'purchase_date','')::date;
  if purchase>today then raise exception 'Purchase date cannot be in the future'; end if;
  receipt_supplier := (p_data->'receipt'->>'supplier_id')::uuid;
  if receipt_supplier is not null and not exists (
    select 1 from public.suppliers s
    where s.company_id=cid and s.id=receipt_supplier and s.name=p_data->'receipt'->>'supplier'
  ) then raise exception 'Receipt supplier is unavailable or has changed'; end if;
  insert into public.receipts(id,company_id,created_by,receipt,items,notes,payload)
    values(p_id,cid,auth.uid(),p_data->'receipt',p_data->'items',left(coalesce(p_data->>'notes',''),2000),p_data);
  for item in select value from jsonb_array_elements(p_data->'items') loop
    qty := (item->>'quantity')::numeric; unit_name := item->>'unit'; received := (item->>'received_date')::date; expires := (item->>'expiry_date')::date;
    if qty is null or qty<=0 or qty>1000000000 or received is null or expires is null or received>today or received<purchase or expires<received
       or (item->>'unit_price')::numeric is null or (item->>'unit_price')::numeric<0 then raise exception 'Invalid receipt item quantity, price, or dates'; end if;
    if receipt_supplier is null then
      insert into public.suppliers(company_id,name) values(cid,trim(item->>'supplier'))
        on conflict(company_id,name) do update set name=excluded.name returning id into sid;
    else
      sid := receipt_supplier;
      if (item->>'supplier') is distinct from (p_data->'receipt'->>'supplier')
        then raise exception 'Receipt item supplier does not match the selected supplier'; end if;
    end if;

    iid := (item->>'ingredient_id')::uuid;
    if iid is null then
      insert into public.ingredients(company_id,supplier_id,name,unit) values(cid,sid,trim(item->>'ingredient_name'),unit_name)
        on conflict(company_id,name,unit,supplier_id) do update set name=excluded.name returning id into iid;
    elsif not exists (
      select 1 from public.ingredients i
      where i.company_id=cid and i.id=iid and i.kind='raw' and i.name=item->>'ingredient_name' and i.unit=unit_name
    ) then raise exception 'Receipt ingredient is unavailable or its name or unit has changed'; end if;

    alias_name := lower(trim(regexp_replace(item->>'receipt_item_name','[[:space:]]+',' ','g')));
    if alias_name <> '' then
      insert into public.receipt_ingredient_aliases(company_id,supplier_id,receipt_item_name,ingredient_id)
        values(cid,sid,alias_name,iid)
        on conflict(company_id,supplier_id,receipt_item_name) do update set ingredient_id=excluded.ingredient_id;
    end if;

    insert into public.ingredient_batches(company_id,ingredient_id,receipt_id,quantity,unit_price,received_date,expiry_date)
      values(cid,iid,p_id,qty,(item->>'unit_price')::numeric,received,expires) returning id into bid;
    insert into public.stock_movements(company_id,ingredient_id,batch_id,receipt_id,quantity,reason,created_by)
      values(cid,iid,bid,p_id,qty,'receipt',auth.uid());
  end loop;
  return p_id;
end $$;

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
    if requested_quantity is not null and requested_quantity not between 0 and 1000000 then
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

create or replace function public.ks_place_order(p_id uuid,p_guest_key text,p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.companies; old public.orders; line jsonb; m public.menu_items;
  subtotal bigint := 0; qty integer; fee integer; customer_email text; need record;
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
  for need in select ingredient_id,quantity from public.order_requirements where order_id=p_id loop
    if private.stock_available(c.id,need.ingredient_id,p_id)<need.quantity then
      raise exception 'Insufficient available stock for %',
        (select name from public.ingredients where id=need.ingredient_id and company_id=c.id);
    end if;
  end loop;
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
  end if;
  update public.orders set status = p_status,
    deducted_at = case when p_status = 'CONFIRMED' then now() else o.deducted_at end
    where id = p_id;
end $$;

create or replace function public.ks_deduct_recipes(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); old public.orders; line jsonb; m public.menu_items; subtotal bigint := 0; qty integer;
  need record; b public.ingredient_batches; remaining numeric; taken numeric;
begin
  perform 1 from public.companies where id=cid for update;
  select * into old from public.orders where id=p_id;
  if old.id is not null then
    if old.company_id<>cid or old.request_payload<>p_data then raise exception 'Deduction request ID already used'; end if;
    return old.id;
  end if;
  if jsonb_typeof(p_data->'lines')<>'array' or jsonb_array_length(p_data->'lines') not between 1 and 50 then raise exception 'Select 1–50 menu items'; end if;
  for line in select value from jsonb_array_elements(p_data->'lines') loop
    qty := (line->>'quantity')::integer;
    select * into m from public.menu_items where id=(line->>'itemId')::uuid and company_id=cid;
    if m.id is null or qty is null or qty not between 1 and 99 or not exists(select 1 from public.recipes where menu_item_id=m.id) then
      raise exception 'A selected menu item or recipe is unavailable';
    end if;
    subtotal := subtotal + m.price_cents::bigint*qty;
  end loop;
  insert into public.orders(id,company_id,customer_id,customer_name,fulfilment,table_number,status,subtotal_cents,service_cents,delivery_cents,request_payload,deducted_at)
    values(p_id,cid,auth.uid(),'Kitchen Recipe Deduction','dine-in','Kitchen','CONFIRMED',subtotal,0,0,p_data,now());
  for line in select value from jsonb_array_elements(p_data->'lines') loop
    select * into m from public.menu_items where id=(line->>'itemId')::uuid and company_id=cid;
    insert into public.order_items(company_id,order_id,menu_item_id,name,image,price_cents,quantity)
      values(cid,p_id,m.id,m.name,m.image,m.price_cents,(line->>'quantity')::integer);
  end loop;
  insert into public.order_requirements(company_id,order_id,ingredient_id,quantity)
    select cid,p_id,r.ingredient_id,sum(r.quantity*l.quantity) from public.order_items l
    join public.recipes r on r.menu_item_id=l.menu_item_id and r.company_id=cid where l.order_id=p_id group by r.ingredient_id;
  for need in select ingredient_id,quantity from public.order_requirements where order_id=p_id and company_id=cid order by ingredient_id loop
    if private.stock_available(cid,need.ingredient_id)<need.quantity then raise exception 'Insufficient unreserved stock'; end if;
    remaining := need.quantity;
    for b in select * from public.ingredient_batches where company_id=cid and ingredient_id=need.ingredient_id and quantity>0
      and (use_by is null or use_by>now()) and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date) order by coalesce(use_by,(expiry_date+1)::timestamp at time zone 'Asia/Kuala_Lumpur') nulls last,received_date,id for update loop
      taken := least(remaining,b.quantity);
      update public.ingredient_batches set quantity=quantity-taken where id=b.id;
      insert into public.stock_movements(company_id,ingredient_id,batch_id,order_id,quantity,reason,created_by)
        values(cid,need.ingredient_id,b.id,p_id,-taken,'order',auth.uid());
      remaining := remaining-taken;
      exit when remaining=0;
    end loop;
    if remaining>0 then raise exception 'Insufficient unexpired stock. Receive more stock before confirming'; end if;
  end loop;
  return p_id;
end $$;

create or replace function public.ks_workspace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company(); result jsonb;
begin
  select jsonb_build_object(
    'company',(select to_jsonb(c) from public.companies c where id=cid),
    'role',(select role from public.company_memberships where user_id=auth.uid()),
    'suppliers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'contactPerson',s.contact_person,'phone',s.phone,'email',s.email,'address',s.address) order by s.name) from public.suppliers s where company_id=cid),'[]'::jsonb),
    'ingredients',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'unit',i.unit,'unitAmount',i.unit_amount,'minimumStock',i.minimum_stock,'supplierId',coalesce(i.supplier_id::text,''),'kind',i.kind,'availableStock',private.stock_available(cid,i.id),'currentStock',(select coalesce(sum(quantity),0) from public.ingredient_batches b where b.ingredient_id=i.id)) order by i.name) from public.ingredients i where company_id=cid),'[]'::jsonb),
    'receipts',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'confirmed_at',r.confirmed_at,'receipt',r.receipt,'items',r.items,'notes',r.notes) order by r.confirmed_at desc) from (select * from public.receipts where company_id=cid order by confirmed_at desc limit 100) r),'[]'::jsonb),
    'menu',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('available_quantity',least(coalesce(m.remaining_quantity,1000000),private.menu_capacity(cid,m.id)),'recipes',coalesce((select jsonb_agg(jsonb_build_object('ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.recipes r where r.menu_item_id=m.id),'[]'::jsonb))) from public.menu_items m where company_id=cid),'[]'::jsonb),
    'orders',coalesce((select jsonb_agg(private.order_json(o) order by o.created_at desc) from (select * from public.orders where company_id=cid order by created_at desc limit 200) o),'[]'::jsonb),
    'batches',coalesce((select jsonb_agg(to_jsonb(b)) from public.ingredient_batches b where company_id=cid and quantity>0),'[]'::jsonb),
    'employees',case when private.is_owner() then coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',p.full_name,'email',u.email,'role',m.role,'active',m.active)) from public.company_memberships m join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id where m.company_id=cid),'[]'::jsonb) else '[]'::jsonb end
  ) into result;
  result := result || jsonb_build_object(
    'preparationRecipes',coalesce((select jsonb_agg(jsonb_build_object('componentId',r.component_id,'ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.preparation_recipes r where company_id=cid),'[]'::jsonb),
    'preparations',coalesce((select jsonb_agg(to_jsonb(x)-'payload') from (select p.*,pr.full_name as staff_name from public.preparation_runs p left join public.profiles pr on pr.id=p.created_by where p.company_id=cid order by p.created_at desc limit 100) x),'[]'::jsonb),
    'preparedBatches',coalesce((select jsonb_agg(to_jsonb(b) order by b.use_by,b.id) from public.ingredient_batches b join public.ingredients i on i.id=b.ingredient_id where b.company_id=cid and i.kind='prepared'),'[]'::jsonb),
    'preparationMovements',coalesce((select jsonb_agg(to_jsonb(x)) from (select s.*,p.full_name as staff_name from public.stock_movements s join public.ingredients i on i.id=s.ingredient_id left join public.profiles p on p.id=s.created_by where s.company_id=cid and (s.preparation_id is not null or (i.kind='prepared' and s.reason in ('waste','correction'))) order by s.created_at desc,s.id desc limit 300) x),'[]'::jsonb));
  return result;
end $$;

create or replace function public.ks_catalog() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'address',c.address,'description',c.description,'cuisine',c.cuisine,
    'cuisineLabel',c.cuisine,'image',c.image,
    'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.company_id=c.id),0),
    'reviews',(select count(*) from public.order_reviews r where r.company_id=c.id),
    'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at,'itemName',m.name) order by r.created_at desc,r.id desc)
      from (select id,menu_item_id,rating,comment,created_at from public.order_reviews where company_id=c.id order by created_at desc,id desc limit 10) r
      left join public.menu_items m on m.id=r.menu_item_id),'[]'::jsonb),
    'preparationMinutes','Ask the restaurant','halal',false,'available',c.kitchen_open,
    'menu',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'category',m.category,
      'image',m.image,'priceCents',m.price_cents,'available',m.available,'remainingQuantity',least(coalesce(m.remaining_quantity,1000000),private.menu_capacity(c.id,m.id)),
      'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.menu_item_id=m.id),0),
      'reviews',(select count(*) from public.order_reviews r where r.menu_item_id=m.id),
      'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) order by r.created_at desc,r.id desc)
        from (select id,rating,comment,created_at from public.order_reviews where menu_item_id=m.id order by created_at desc,id desc limit 10) r),'[]'::jsonb))))
      from public.menu_items m where m.company_id=c.id and m.available
      and exists(select 1 from public.recipes r where r.menu_item_id=m.id)),'[]'::jsonb))),'[]'::jsonb) from public.companies c where c.published
$$;

create or replace function public.ks_record_waste(p_id uuid,p_quantity numeric,p_request_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); b public.ingredient_batches; old public.stock_movements;
begin
  perform 1 from public.companies where id=cid for update;
  if p_request_id is null then raise exception 'Waste request ID is required'; end if;
  select * into old from public.stock_movements where id=p_request_id;
  if old.id is not null then
    if old.company_id<>cid or old.batch_id<>p_id or old.quantity<>-p_quantity or old.reason<>'waste' then raise exception 'Waste request ID already used'; end if;
    return;
  end if;
  select * into b from public.ingredient_batches where id=p_id and company_id=cid for update;
  if b.id is null or p_quantity is null or p_quantity<=0 or p_quantity>b.quantity then raise exception 'Invalid waste quantity'; end if;
  if b.use_by is not null then raise exception 'Record prepared waste with a reason in Kitchen preparation'; end if;
  update public.ingredient_batches set quantity=quantity-p_quantity where id=b.id;
  insert into public.stock_movements(id,company_id,ingredient_id,batch_id,quantity,reason,created_by) values(p_request_id,cid,b.ingredient_id,b.id,-p_quantity,'waste',auth.uid());
end $$;

notify pgrst, 'reload schema';
commit;
