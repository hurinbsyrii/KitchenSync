begin;

-- Record which staff members marked an order ready and completed alongside
-- the staff member who started/accepted it.
alter table public.orders
  add column if not exists ready_by uuid references auth.users(id),
  add column if not exists completed_by uuid references auth.users(id);

update public.orders o
set ready_by = a.created_by
from (
  select distinct on (order_id) order_id, created_by
  from public.trace_order_actions
  where action = 'ready'
  order by order_id, created_at desc, id desc
) a
where o.id = a.order_id
  and o.ready_by is null;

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
    'menu',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('available_quantity',least(coalesce(m.remaining_quantity,1000000),private.menu_capacity(cid,m.id)),'recipes',coalesce((select jsonb_agg(jsonb_build_object('ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.recipes r where r.menu_item_id=m.id),'[]'::jsonb))) from public.menu_items m where company_id=cid),'[]'::jsonb),
    'tables',coalesce((select jsonb_agg(jsonb_build_object('label',t.label,'active',t.active) order by t.label)
      from public.restaurant_tables t where t.company_id=cid),'[]'::jsonb),
    'orders',coalesce((select jsonb_agg(
      private.order_json(o) || jsonb_build_object(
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
    'preparations',coalesce((select jsonb_agg(to_jsonb(x)-'payload') from (select p.*,pr.full_name as staff_name from public.preparation_runs p left join public.profiles pr on pr.id=p.created_by where p.company_id=cid order by p.created_at desc limit 100) x),'[]'::jsonb),
    'preparedBatches',coalesce((select jsonb_agg(to_jsonb(b) order by b.use_by,b.id) from public.ingredient_batches b join public.ingredients i on i.id=b.ingredient_id where b.company_id=cid and i.kind='prepared'),'[]'::jsonb),
    'preparationMovements',coalesce((select jsonb_agg(to_jsonb(x)) from (select s.*,p.full_name as staff_name from public.stock_movements s join public.ingredients i on i.id=s.ingredient_id left join public.profiles p on p.id=s.created_by where s.company_id=cid and (s.preparation_id is not null or (i.kind='prepared' and s.reason in ('waste','correction'))) order by s.created_at desc,s.id desc limit 300) x),'[]'::jsonb),
    'splitPresets',coalesce(split_presets,'[]'::jsonb));
  return result;
end $$;

create or replace function private.trace_order_json(o public.orders) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id',o.id,'createdAt',o.created_at,'tableNumber',o.table_number,
    'fulfilment',o.fulfilment,'status',o.status,
    'stage',case when o.status = 'READY' then 'ready'
      when o.kitchen_completed_at is not null then 'completed' else 'progress' end,
    'startedAt',o.kitchen_started_at,'completedAt',o.kitchen_completed_at,
    'completedBy',o.kitchen_completed_by,
    'kitchenCompletedByName',private.staff_display_name(o.kitchen_completed_by),
    'handledBy',o.handled_by,
    'handledByName',private.staff_display_name(o.handled_by),
    'readyBy',o.ready_by,
    'readyByName',private.staff_display_name(o.ready_by),
    'orderCompletedBy',o.completed_by,
    'orderCompletedByName',private.staff_display_name(o.completed_by),
    'subtotalCents',o.subtotal_cents,'serviceCents',o.service_cents,'totalCents',o.total_cents,
    'lines',coalesce((select jsonb_agg(jsonb_build_object(
      'id',l.id,'itemId',l.menu_item_id,'name',l.name,'quantity',l.quantity,
      'priceCents',l.price_cents,
      'completedQuantity',case
        when o.status in ('READY','COMPLETED') and o.kitchen_started_at is null
          then l.quantity -- historical orders were already marked ready
        else l.kitchen_completed_quantity end
    ) order by l.id) from public.order_items l
      where l.order_id = o.id and l.company_id = o.company_id),'[]'::jsonb)
  )
$$;

notify pgrst, 'reload schema';
commit;
