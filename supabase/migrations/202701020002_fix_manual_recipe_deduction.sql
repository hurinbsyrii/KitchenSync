begin;

-- Manual recipe deductions insert order items without promo columns, but
-- original_price_cents is required by the promo invoice migration.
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
    insert into public.order_items(
      company_id,order_id,menu_item_id,name,image,price_cents,
      original_price_cents,discount_percent,promo_servings,quantity
    ) values(
      cid,p_id,m.id,m.name,m.image,m.price_cents,
      m.price_cents,0,0,(line->>'quantity')::integer
    );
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

notify pgrst, 'reload schema';

commit;
