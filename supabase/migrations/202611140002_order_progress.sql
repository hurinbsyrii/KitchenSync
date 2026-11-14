begin;
alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('PENDING_CONFIRMATION','CONFIRMED','PREPARING','READY','COMPLETED','REJECTED'));

create or replace function public.ks_order_status(p_id uuid,p_status text) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); o public.orders; need record; b public.ingredient_batches; remaining numeric; taken numeric;
begin
  perform 1 from public.companies where id=cid for update;
  select * into o from public.orders where id=p_id and company_id=cid for update;
  if o.id is null or p_status not in ('CONFIRMED','REJECTED','PREPARING','READY','COMPLETED') then raise exception 'Invalid order'; end if;
  if o.status=p_status then return; end if;
  if not ((o.status='PENDING_CONFIRMATION' and p_status in ('CONFIRMED','REJECTED')) or (o.status='CONFIRMED' and p_status='PREPARING') or (o.status='PREPARING' and p_status='READY') or (o.status='READY' and p_status='COMPLETED')) then raise exception 'Invalid order status transition'; end if;
  if o.status='PENDING_CONFIRMATION' and p_status='CONFIRMED' then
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
      if remaining>0 then raise exception 'Insufficient unexpired stock for %. Receive more stock before confirming.', (select name from public.ingredients where id=need.ingredient_id and company_id=cid); end if;
    end loop;
  end if;
  update public.orders set status=p_status,deducted_at=case when p_status='CONFIRMED' then now() else o.deducted_at end where id=p_id;
end $$;

create or replace function public.ks_forecast() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company(); days integer; cutoff timestamptz; result jsonb;
begin
  select greatest(1,least(28,((now() at time zone 'Asia/Kuala_Lumpur')::date-(created_at at time zone 'Asia/Kuala_Lumpur')::date)+1)) into days from public.companies where id=cid;
  cutoff := (((now() at time zone 'Asia/Kuala_Lumpur')::date-(days-1))::timestamp at time zone 'Asia/Kuala_Lumpur');
  select jsonb_build_object('days',days,'orders',(select count(*) from public.orders where company_id=cid and status in ('CONFIRMED','PREPARING','READY','COMPLETED') and created_at>=cutoff),
    'items',coalesce((select jsonb_agg(jsonb_build_object('name',i.name,'unit',i.unit,'daily',d.quantity/days,'nextSevenDays',d.quantity/days*7))
    from (select r.ingredient_id,sum(r.quantity) quantity from public.order_requirements r join public.orders o on o.id=r.order_id
      where o.company_id=cid and o.status in ('CONFIRMED','PREPARING','READY','COMPLETED') and o.created_at>=cutoff group by r.ingredient_id) d join public.ingredients i on i.id=d.ingredient_id),'[]'::jsonb)) into result;
  return result;
end $$;

commit;
