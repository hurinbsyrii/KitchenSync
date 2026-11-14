begin;

create or replace function public.ks_save_company(p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
begin
  update public.companies set name=trim(p_data->>'name'),address=left(p_data->>'address',500),description=left(p_data->>'description',1000),
    cuisine=p_data->>'cuisine',image=coalesce(nullif(p_data->>'image',''),image,'/images/customer/restaurant-interior.webp'),
    published=(p_data->>'published')::boolean where id=cid;
end $$;

create or replace function public.ks_catalog() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'address',c.address,'description',c.description,'cuisine',c.cuisine,
    'cuisineLabel',c.cuisine,'image',c.image,'rating',0,'reviews',0,'preparationMinutes','Ask the restaurant','halal',false,'available',true,
    'menu',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'category',m.category,
    'image',m.image,'priceCents',m.price_cents,'available',m.available)) from public.menu_items m where m.company_id=c.id and m.available
      and exists(select 1 from public.recipes r where r.menu_item_id=m.id)),'[]'::jsonb))),'[]'::jsonb) from public.companies c where c.published
$$;

create or replace function public.ks_place_order(p_id uuid,p_guest_key text,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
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
  fee := 0;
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

alter table public.companies drop column if exists delivery_fee_cents;

commit;
