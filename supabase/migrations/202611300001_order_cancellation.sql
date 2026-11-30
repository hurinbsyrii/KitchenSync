begin;

alter table public.orders drop constraint orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('PENDING_CONFIRMATION','CONFIRMED','PREPARING','READY','COMPLETED','REJECTED','CANCELLED'));

alter table public.stock_movements drop constraint stock_movements_reason_check;
alter table public.stock_movements add constraint stock_movements_reason_check
  check (reason in ('opening','receipt','order','waste','preparation','correction','order_return'));

-- Every allocated batch can be returned at most once per cancelled order.
create unique index stock_movements_order_return_once
  on public.stock_movements(order_id,batch_id) where reason='order_return';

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
    end if;
    update public.orders set status='CANCELLED' where id=p_id;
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
  end if;
  update public.orders set status = p_status,
    deducted_at = case when p_status = 'CONFIRMED' then now() else o.deducted_at end
    where id = p_id;
end $$;

notify pgrst, 'reload schema';
commit;
