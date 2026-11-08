begin;

create function public.ks_bootstrap() returns uuid language plpgsql security definer set search_path = '' as $$
declare u auth.users; cid uuid; inv public.employee_invitations; token text;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  select * into u from auth.users where id=auth.uid();
  if u.email_confirmed_at is null then raise exception 'Verify your email first' using errcode='42501'; end if;
  insert into public.profiles(id,full_name) values(u.id,left(coalesce(u.raw_user_meta_data->>'full_name',''),120)) on conflict do nothing;
  select company_id into cid from public.company_memberships where user_id=u.id;
  if cid is not null then return private.require_company(); end if;
  token := u.raw_user_meta_data->>'invite_token';
  if coalesce(token,'') <> '' then
    select * into inv from public.employee_invitations where token_hash=encode(sha256(convert_to(token,'UTF8')),'hex') for update;
    if inv.id is null or inv.accepted_at is not null or inv.expires_at < now() or lower(inv.email) <> lower(u.email) then
      raise exception 'Invitation is invalid, expired, or belongs to another email';
    end if;
    insert into public.company_memberships(user_id,company_id,role) values(u.id,inv.company_id,'employee');
    update public.profiles set full_name=inv.full_name,phone=inv.phone where id=u.id;
    update public.employee_invitations set accepted_at=now() where id=inv.id;
    return inv.company_id;
  end if;
  if u.raw_user_meta_data->>'signup_kind'='business' then
    if length(trim(coalesce(u.raw_user_meta_data->>'registration_number',''))) not between 1 and 120 then raise exception 'Business registration number is required'; end if;
    insert into public.companies(name,registration_number) values(trim(u.raw_user_meta_data->>'company_name'),trim(u.raw_user_meta_data->>'registration_number')) returning id into cid;
    insert into public.company_memberships(user_id,company_id,role) values(u.id,cid,'owner');
  end if;
  return cid;
end $$;

create function public.ks_invite_employee(p_email text,p_name text,p_phone text,p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); result uuid;
begin
  if length(p_token) <> 64 or length(trim(p_name)) not between 1 and 120 or p_email not like '%@%' then raise exception 'Invalid invitation'; end if;
  insert into public.employee_invitations(company_id,email,full_name,phone,token_hash)
    values(cid,lower(trim(p_email)),trim(p_name),left(p_phone,30),encode(sha256(convert_to(p_token,'UTF8')),'hex')) returning id into result;
  return result;
end $$;

create function public.ks_save_profile(p_name text,p_phone text,p_address text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
  if length(trim(p_name)) not between 1 and 120 or length(p_address)>500 or length(p_phone)>30 then raise exception 'Invalid profile'; end if;
  insert into public.profiles(id,full_name,phone,address) values(auth.uid(),trim(p_name),p_phone,p_address)
    on conflict(id) do update set full_name=excluded.full_name,phone=excluded.phone,address=excluded.address;
end $$;

create function public.ks_save_supplier(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); sid uuid := coalesce((p_data->>'id')::uuid,gen_random_uuid());
begin
  perform 1 from public.companies where id=cid for update;
  if exists(select 1 from public.suppliers where id=sid and company_id<>cid) then raise exception 'Supplier not found' using errcode='42501'; end if;
  insert into public.suppliers(id,company_id,name,contact_person,phone,email,address)
    values(sid,cid,trim(p_data->>'name'),left(coalesce(p_data->>'contactPerson',''),120),left(coalesce(p_data->>'phone',''),30),left(coalesce(p_data->>'email',''),254),left(coalesce(p_data->>'address',''),500))
    on conflict(id) do update set name=excluded.name,contact_person=excluded.contact_person,phone=excluded.phone,email=excluded.email,address=excluded.address;
  return sid;
end $$;

create function public.ks_save_ingredient(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); iid uuid := coalesce((p_data->>'id')::uuid,gen_random_uuid()); existing public.ingredients;
  qty numeric := (p_data->>'currentStock')::numeric; balance numeric; bid uuid; b public.ingredient_batches; remaining numeric; taken numeric;
begin
  perform 1 from public.companies where id=cid for update;
  select * into existing from public.ingredients where id=iid;
  if existing.id is not null and existing.company_id<>cid then raise exception 'Ingredient not found' using errcode='42501'; end if;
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

create function public.ks_delete_setup(p_kind text,p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
begin
  perform 1 from public.companies where id=cid for update;
  if p_kind='suppliers' then delete from public.suppliers where id=p_id and company_id=cid;
  elsif p_kind='ingredients' then delete from public.ingredients where id=p_id and company_id=cid;
  else raise exception 'Invalid record type'; end if;
  if not found then raise exception 'Record not found'; end if;
end $$;

create function public.ks_confirm_receipt(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); old public.receipts; item jsonb; sid uuid; iid uuid; bid uuid; qty numeric;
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
  insert into public.receipts(id,company_id,created_by,receipt,items,notes,payload)
    values(p_id,cid,auth.uid(),p_data->'receipt',p_data->'items',left(coalesce(p_data->>'notes',''),2000),p_data);
  for item in select value from jsonb_array_elements(p_data->'items') loop
    qty := (item->>'quantity')::numeric; unit_name := item->>'unit'; received := (item->>'received_date')::date; expires := (item->>'expiry_date')::date;
    if qty is null or qty<=0 or qty>1000000000 or received is null or expires is null or received>today or received<purchase or expires<received
       or (item->>'unit_price')::numeric is null or (item->>'unit_price')::numeric<0 then raise exception 'Invalid receipt item quantity, price, or dates'; end if;
    insert into public.suppliers(company_id,name) values(cid,trim(item->>'supplier')) on conflict(company_id,name) do update set name=excluded.name returning id into sid;
    insert into public.ingredients(company_id,supplier_id,name,unit) values(cid,sid,trim(item->>'ingredient_name'),unit_name)
      on conflict(company_id,name,unit,supplier_id) do update set name=excluded.name returning id into iid;
    insert into public.ingredient_batches(company_id,ingredient_id,receipt_id,quantity,unit_price,received_date,expiry_date)
      values(cid,iid,p_id,qty,(item->>'unit_price')::numeric,received,expires) returning id into bid;
    insert into public.stock_movements(company_id,ingredient_id,batch_id,receipt_id,quantity,reason,created_by)
      values(cid,iid,bid,p_id,qty,'receipt',auth.uid());
  end loop;
  return p_id;
end $$;

create function public.ks_save_menu(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); mid uuid := coalesce((p_data->>'id')::uuid,gen_random_uuid()); r jsonb;
begin
  perform 1 from public.companies where id=cid for update;
  if exists(select 1 from public.menu_items where id=mid and company_id<>cid) then raise exception 'Menu item not found' using errcode='42501'; end if;
  if jsonb_typeof(p_data->'recipes')<>'array' or jsonb_array_length(p_data->'recipes') not between 1 and 100 then raise exception 'Add a recipe before selling this item'; end if;
  insert into public.menu_items(id,company_id,name,description,category,image,price_cents,available)
    values(mid,cid,trim(p_data->>'name'),left(coalesce(p_data->>'description',''),1000),p_data->>'category',coalesce(p_data->>'image','/images/customer/chicken-chop.webp'),(p_data->>'priceCents')::integer,(p_data->>'available')::boolean)
    on conflict(id) do update set name=excluded.name,description=excluded.description,category=excluded.category,image=excluded.image,price_cents=excluded.price_cents,available=excluded.available;
  delete from public.recipes where menu_item_id=mid;
  for r in select value from jsonb_array_elements(p_data->'recipes') loop
    insert into public.recipes(company_id,menu_item_id,ingredient_id,quantity) values(cid,mid,(r->>'ingredientId')::uuid,(r->>'quantity')::numeric);
  end loop;
  return mid;
end $$;

create function public.ks_save_company(p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
begin
  update public.companies set name=trim(p_data->>'name'),address=left(p_data->>'address',500),description=left(p_data->>'description',1000),
    cuisine=p_data->>'cuisine',image=coalesce(nullif(p_data->>'image',''),image,'/images/customer/restaurant-interior.webp'),
    delivery_fee_cents=(p_data->>'deliveryFeeCents')::integer,published=(p_data->>'published')::boolean where id=cid;
end $$;

create function public.ks_catalog() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'address',c.address,'description',c.description,'cuisine',c.cuisine,
    'cuisineLabel',c.cuisine,'image',c.image,'rating',0,'reviews',0,'preparationMinutes','Ask the restaurant','halal',false,'available',true,
    'deliveryFeeCents',c.delivery_fee_cents,'menu',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'category',m.category,
    'image',m.image,'priceCents',m.price_cents,'available',m.available)) from public.menu_items m where m.company_id=c.id and m.available
      and exists(select 1 from public.recipes r where r.menu_item_id=m.id)),'[]'::jsonb))),'[]'::jsonb) from public.companies c where c.published
$$;

create function public.ks_place_order(p_id uuid,p_guest_key text,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.companies; old public.orders; line jsonb; m public.menu_items; subtotal bigint := 0; qty integer; fee integer; customer_email text;
begin
  if p_guest_key is null or p_guest_key !~ '^[0-9a-f]{64}$' then raise exception 'Invalid customer session'; end if;
  select * into c from public.companies where id=(p_data->>'restaurantId')::uuid and published for update;
  if c.id is null then raise exception 'Restaurant is unavailable'; end if;
  select * into old from public.orders where id=p_id;
  if old.id is not null then
    if old.guest_key<>p_guest_key or old.request_payload<>p_data then raise exception 'Order request ID already used'; end if;
    return old.id;
  end if;
  if (select count(*) from public.orders where guest_key=p_guest_key and created_at>now()-interval '1 hour')>=20 then raise exception 'Too many orders. Try again later'; end if;
  if jsonb_typeof(p_data->'lines')<>'array' or jsonb_array_length(p_data->'lines') not between 1 and 50 then raise exception 'Add 1–50 items'; end if;
  if (p_data->>'fulfilment'='delivery' and length(trim(coalesce(p_data->>'address','')))<10)
    or (p_data->>'fulfilment'='dine-in' and length(trim(coalesce(p_data->>'tableNumber','')))=0) then raise exception 'Delivery address or table number is required'; end if;
  for line in select value from jsonb_array_elements(p_data->'lines') loop
    qty := (line->>'quantity')::integer;
    select * into m from public.menu_items where id=(line->>'itemId')::uuid and company_id=c.id and available;
    if m.id is null or qty is null or qty not between 1 and 99 or not exists(select 1 from public.recipes where menu_item_id=m.id) then raise exception 'A menu item is unavailable'; end if;
    subtotal := subtotal + m.price_cents::bigint*qty;
  end loop;
  fee := case when p_data->>'fulfilment'='delivery' then c.delivery_fee_cents else 0 end;
  select email into customer_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
  insert into public.orders(id,company_id,customer_id,guest_key,customer_name,customer_email,fulfilment,address,table_number,subtotal_cents,service_cents,delivery_cents,request_payload)
    values(p_id,c.id,auth.uid(),p_guest_key,left(coalesce(p_data->>'customerName','Guest'),120),coalesce(customer_email,''),p_data->>'fulfilment',
      case when p_data->>'fulfilment'='delivery' then left(p_data->>'address',500) else c.address end,left(coalesce(p_data->>'tableNumber',''),30),subtotal,round(subtotal*0.05),fee,p_data);
  for line in select value from jsonb_array_elements(p_data->'lines') loop
    select * into m from public.menu_items where id=(line->>'itemId')::uuid and company_id=c.id;
    insert into public.order_items(company_id,order_id,menu_item_id,name,image,price_cents,quantity) values(c.id,p_id,m.id,m.name,m.image,m.price_cents,(line->>'quantity')::integer);
  end loop;
  insert into public.order_requirements(company_id,order_id,ingredient_id,quantity)
    select c.id,p_id,r.ingredient_id,sum(r.quantity*l.quantity) from public.order_items l
    join public.recipes r on r.menu_item_id=l.menu_item_id and r.company_id=c.id where l.order_id=p_id group by r.ingredient_id;
  return p_id;
end $$;

create function private.order_json(o public.orders) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',o.id,'restaurantId',o.company_id,'restaurantName',c.name,'createdAt',o.created_at,'status',o.status,'deductedAt',o.deducted_at,
    'fulfilment',o.fulfilment,'payment','cash-'||o.fulfilment,'address',o.address,'tableNumber',o.table_number,'customerEmail',o.customer_email,'customerName',o.customer_name,
    'subtotalCents',o.subtotal_cents,'serviceCents',o.service_cents,'deliveryCents',o.delivery_cents,'totalCents',o.total_cents,
    'lines',coalesce((select jsonb_agg(jsonb_build_object('itemId',l.menu_item_id,'name',l.name,'image',l.image,'priceCents',l.price_cents,'quantity',l.quantity)) from public.order_items l where l.order_id=o.id),'[]'::jsonb)) from public.companies c where c.id=o.company_id
$$;
revoke all on function private.order_json(public.orders) from public;

create function public.ks_customer_orders(p_guest_key text) returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(private.order_json(o) order by o.created_at desc),'[]'::jsonb) from
   (select * from public.orders where (customer_id=auth.uid() or (length(p_guest_key)=64 and guest_key=p_guest_key)) order by created_at desc limit 100) o
$$;

create function public.ks_order_status(p_id uuid,p_status text) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); o public.orders; need record; b public.ingredient_batches; remaining numeric; taken numeric;
begin
  perform 1 from public.companies where id=cid for update;
  select * into o from public.orders where id=p_id and company_id=cid for update;
  if o.id is null or p_status not in ('CONFIRMED','REJECTED') then raise exception 'Invalid order'; end if;
  if o.status=p_status then return; end if;
  if o.status<>'PENDING_CONFIRMATION' then raise exception 'This order has already been processed'; end if;
  if p_status='CONFIRMED' then
    if not exists(select 1 from public.order_requirements where order_id=p_id) then raise exception 'Order recipe snapshot is missing'; end if;
    for need in select ingredient_id,quantity from public.order_requirements where order_id=p_id and company_id=cid order by ingredient_id loop
      remaining := need.quantity;
      for b in select * from public.ingredient_batches where company_id=cid and ingredient_id=need.ingredient_id and quantity>0
        and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date) order by expiry_date nulls last,received_date,id for update loop
        taken := least(remaining,b.quantity);
        update public.ingredient_batches set quantity=quantity-taken where id=b.id;
        insert into public.stock_movements(company_id,ingredient_id,batch_id,order_id,quantity,reason,created_by) values(cid,need.ingredient_id,b.id,p_id,-taken,'order',auth.uid());
        remaining := remaining-taken;
        exit when remaining=0;
      end loop;
      if remaining>0 then raise exception 'Insufficient unexpired stock. Receive more stock before confirming'; end if;
    end loop;
  end if;
  update public.orders set status=p_status,deducted_at=case when p_status='CONFIRMED' then now() else null end where id=p_id;
end $$;

create function public.ks_record_waste(p_id uuid,p_quantity numeric,p_request_id uuid) returns void language plpgsql security definer set search_path = '' as $$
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
  update public.ingredient_batches set quantity=quantity-p_quantity where id=b.id;
  insert into public.stock_movements(id,company_id,ingredient_id,batch_id,quantity,reason,created_by) values(p_request_id,cid,b.ingredient_id,b.id,-p_quantity,'waste',auth.uid());
end $$;

create function public.ks_deduct_recipes(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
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
    remaining := need.quantity;
    for b in select * from public.ingredient_batches where company_id=cid and ingredient_id=need.ingredient_id and quantity>0
      and (expiry_date is null or expiry_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date) order by expiry_date nulls last,received_date,id for update loop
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

create function public.ks_workspace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company(); result jsonb;
begin
  select jsonb_build_object(
    'company',(select to_jsonb(c) from public.companies c where id=cid),
    'role',(select role from public.company_memberships where user_id=auth.uid()),
    'suppliers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'contactPerson',s.contact_person,'phone',s.phone,'email',s.email,'address',s.address) order by s.name) from public.suppliers s where company_id=cid),'[]'::jsonb),
    'ingredients',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'unit',i.unit,'unitAmount',i.unit_amount,'minimumStock',i.minimum_stock,'supplierId',i.supplier_id,'currentStock',(select coalesce(sum(quantity),0) from public.ingredient_batches b where b.ingredient_id=i.id)) order by i.name) from public.ingredients i where company_id=cid),'[]'::jsonb),
    'receipts',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'confirmed_at',r.confirmed_at,'receipt',r.receipt,'items',r.items,'notes',r.notes) order by r.confirmed_at desc) from (select * from public.receipts where company_id=cid order by confirmed_at desc limit 100) r),'[]'::jsonb),
    'menu',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('recipes',coalesce((select jsonb_agg(jsonb_build_object('ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.recipes r where r.menu_item_id=m.id),'[]'::jsonb))) from public.menu_items m where company_id=cid),'[]'::jsonb),
    'orders',coalesce((select jsonb_agg(private.order_json(o) order by o.created_at desc) from (select * from public.orders where company_id=cid order by created_at desc limit 200) o),'[]'::jsonb),
    'batches',coalesce((select jsonb_agg(to_jsonb(b)) from public.ingredient_batches b where company_id=cid and quantity>0),'[]'::jsonb),
    'employees',case when private.is_owner() then coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',p.full_name,'email',u.email,'role',m.role,'active',m.active)) from public.company_memberships m join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id where m.company_id=cid),'[]'::jsonb) else '[]'::jsonb end
  ) into result;
  return result;
end $$;

-- Explicit grants prevent default PUBLIC execution of SECURITY DEFINER functions.
create function public.ks_employee_status(p_id uuid,p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
begin
  update public.company_memberships set active=p_active where user_id=p_id and company_id=cid and role='employee';
  if not found then raise exception 'Employee not found'; end if;
end $$;

create function public.ks_accept_invite(p_token text) returns uuid language plpgsql security definer set search_path = '' as $$
declare u auth.users; inv public.employee_invitations;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  select * into u from auth.users where id=auth.uid();
  if u.email_confirmed_at is null then raise exception 'Verify your email first'; end if;
  select * into inv from public.employee_invitations where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') for update;
  if inv.id is null or inv.expires_at<now() or lower(inv.email)<>lower(u.email) then raise exception 'Invitation is invalid, expired, or belongs to another email'; end if;
  if inv.accepted_at is not null and exists(select 1 from public.company_memberships where user_id=u.id and company_id=inv.company_id and active) then return inv.company_id; end if;
  if inv.accepted_at is not null or exists(select 1 from public.company_memberships where user_id=u.id) then raise exception 'Account already belongs to a workspace'; end if;
  insert into public.profiles(id,full_name,phone) values(u.id,inv.full_name,inv.phone) on conflict(id) do update set full_name=excluded.full_name,phone=excluded.phone;
  insert into public.company_memberships(user_id,company_id,role) values(u.id,inv.company_id,'employee');
  update public.employee_invitations set accepted_at=now() where id=inv.id;
  return inv.company_id;
end $$;

create function public.ks_forecast() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company(); days integer; cutoff timestamptz; result jsonb;
begin
  select greatest(1,least(28,((now() at time zone 'Asia/Kuala_Lumpur')::date-(created_at at time zone 'Asia/Kuala_Lumpur')::date)+1)) into days from public.companies where id=cid;
  cutoff := (((now() at time zone 'Asia/Kuala_Lumpur')::date-(days-1))::timestamp at time zone 'Asia/Kuala_Lumpur');
  select jsonb_build_object('days',days,'orders',(select count(*) from public.orders where company_id=cid and status='CONFIRMED' and created_at>=cutoff),
    'items',coalesce((select jsonb_agg(jsonb_build_object('name',i.name,'unit',i.unit,'daily',d.quantity/days,'nextSevenDays',d.quantity/days*7))
    from (select r.ingredient_id,sum(r.quantity) quantity from public.order_requirements r join public.orders o on o.id=r.order_id
      where o.company_id=cid and o.status='CONFIRMED' and o.created_at>=cutoff group by r.ingredient_id) d join public.ingredients i on i.id=d.ingredient_id),'[]'::jsonb)) into result;
  return result;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'ks_%' loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    execute format('grant execute on function %s to authenticated',f.signature);
  end loop;
end $$;
grant execute on function public.ks_catalog(),public.ks_place_order(uuid,text,jsonb),public.ks_customer_orders(text) to anon;

commit;
