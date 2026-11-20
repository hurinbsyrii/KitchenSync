begin;

-- Kitchen completion is separate from orders.status = 'COMPLETED' (served).
-- Null timestamps keep existing orders compatible with the current Orders UI.
-- The first Trace Orders action enrolls an accepted order in kitchen tracking.
alter table public.orders
  add column kitchen_started_at timestamptz,
  add column kitchen_completed_at timestamptz,
  add column kitchen_completed_by uuid references auth.users(id);
alter table public.orders add constraint orders_kitchen_completion_shape check (
  (kitchen_completed_at is null and kitchen_completed_by is null)
  or (kitchen_started_at is not null and kitchen_completed_at is not null
      and kitchen_completed_by is not null)
);

alter table public.order_items
  add column kitchen_completed_quantity integer not null default 0,
  add constraint order_items_kitchen_quantity check (
    kitchen_completed_quantity between 0 and quantity
  );

-- Every action has a client-generated UUID. Repeating a request cannot complete
-- another portion; reusing its UUID for a different payload is rejected.
create table public.trace_order_actions (
  id uuid primary key,
  company_id uuid not null references public.companies(id),
  order_id uuid not null,
  created_by uuid not null references auth.users(id),
  action text not null check (action in ('complete_portion','complete_order','ready')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (company_id,order_id) references public.orders(company_id,id)
);
create index trace_order_actions_order_date
  on public.trace_order_actions(company_id,order_id,created_at,id);
create index orders_active_kitchen
  on public.orders(company_id,created_at,id)
  where status in ('CONFIRMED','PREPARING','READY') and guest_key is not null;

alter table public.trace_order_actions enable row level security;
revoke all on public.trace_order_actions from public,anon,authenticated;
grant select on public.trace_order_actions to authenticated;
create policy trace_actions_employee_read on public.trace_order_actions
  for select to authenticated using (
    exists (select 1 from public.company_memberships m
      where m.user_id = (select auth.uid()) and m.active
        and m.role = 'employee' and m.company_id = trace_order_actions.company_id)
  );

create function private.require_trace_employee() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid;
begin
  select company_id into cid from public.company_memberships
    where user_id = auth.uid() and active and role = 'employee';
  if cid is null then
    raise exception 'Trace Orders is available to active employees only' using errcode = '42501';
  end if;
  return cid;
end $$;
revoke all on function private.require_trace_employee() from public,anon,authenticated;

-- A dedicated kitchen response avoids exposing customer contact information.
-- Line IDs are order_items.id, not menu_item_id: callers must target this order.
create function private.trace_order_json(o public.orders) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id',o.id,'createdAt',o.created_at,'tableNumber',o.table_number,
    'fulfilment',o.fulfilment,'status',o.status,
    'stage',case when o.status = 'READY' then 'ready'
      when o.kitchen_completed_at is not null then 'completed' else 'progress' end,
    'startedAt',o.kitchen_started_at,'completedAt',o.kitchen_completed_at,
    'completedBy',o.kitchen_completed_by,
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
revoke all on function private.trace_order_json(public.orders) from public,anon,authenticated;

create function public.ks_trace_orders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_trace_employee();
begin
  return coalesce((select jsonb_agg(private.trace_order_json(o) order by o.created_at,o.id)
    from public.orders o where o.company_id = cid
      and o.status in ('CONFIRMED','PREPARING','READY')
      and o.guest_key is not null),'[]'::jsonb);
end $$;

-- Preserve existing untracked Orders workflows until the UI/API integration is
-- enabled. Once an order enters Trace Orders, even the existing status RPC must
-- respect its Completed milestone and its saved portion counts.
create function private.guard_traced_order_ready() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'READY' and old.status is distinct from new.status
    and old.kitchen_started_at is not null then
    if old.kitchen_completed_at is null
      or not exists (select 1 from public.order_items where order_id = old.id)
      or exists (select 1 from public.order_items
        where order_id = old.id and kitchen_completed_quantity <> quantity) then
      raise exception 'Complete every portion and mark the kitchen order Completed before Ready to serve';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_traced_order_ready() from public,anon,authenticated;
create trigger orders_guard_traced_ready
  before update of status on public.orders
  for each row execute function private.guard_traced_order_ready();

create function public.ks_trace_order_action(
  p_request_id uuid, p_order_id uuid, p_action text,
  p_item_id uuid default null, p_expected_completed integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_trace_employee(); o public.orders;
  previous public.trace_order_actions; line public.order_items; data jsonb;
begin
  if p_request_id is null or p_order_id is null or p_action is null
    or p_action not in ('complete_portion','complete_order','ready') then
    raise exception 'Invalid Trace Orders request';
  end if;
  if p_action = 'complete_portion' then
    if p_item_id is null or p_expected_completed is null or p_expected_completed < 0 then
      raise exception 'Choose an order item and its current completed quantity';
    end if;
  elsif p_item_id is not null or p_expected_completed is not null then
    raise exception 'Order actions do not accept a dish quantity';
  end if;

  -- Same lock ordering as acceptance, rejection, stock, and preparation RPCs.
  perform 1 from public.companies where id = cid for update;
  select * into o from public.orders where id = p_order_id and company_id = cid for update;
  if o.id is null or o.guest_key is null then raise exception 'Kitchen order not found'; end if;
  data := jsonb_build_object('orderId',p_order_id,'action',p_action,
    'itemId',p_item_id,'expectedCompleted',p_expected_completed);
  select * into previous from public.trace_order_actions where id = p_request_id;
  if previous.id is not null then
    if previous.company_id <> cid or previous.created_by <> auth.uid() or previous.payload <> data then
      raise exception 'Trace Orders request ID already used';
    end if;
    return private.trace_order_json(o);
  end if;
  if o.status not in ('CONFIRMED','PREPARING') then
    raise exception 'Only accepted orders still in preparation can be updated';
  end if;

  if p_action = 'complete_portion' then
    if o.kitchen_completed_at is not null then raise exception 'Kitchen order is already Completed'; end if;
    select * into line from public.order_items
      where id = p_item_id and order_id = p_order_id and company_id = cid for update;
    if line.id is null then raise exception 'Order item not found'; end if;
    if line.kitchen_completed_quantity <> p_expected_completed then
      raise exception 'Dish progress changed. Refresh before completing another portion';
    end if;
    if line.kitchen_completed_quantity >= line.quantity then
      raise exception 'All portions of this dish are already complete';
    end if;
    update public.order_items set kitchen_completed_quantity = kitchen_completed_quantity + 1
      where id = line.id;
    update public.orders set kitchen_started_at = coalesce(kitchen_started_at,now()),status = 'PREPARING'
      where id = o.id;
  elsif p_action = 'complete_order' then
    if not exists (select 1 from public.order_items where order_id = o.id)
      or exists (select 1 from public.order_items
        where order_id = o.id and kitchen_completed_quantity <> quantity) then
      raise exception 'Complete every portion before marking the kitchen order Completed';
    end if;
    update public.orders set kitchen_started_at = coalesce(kitchen_started_at,now()),
      kitchen_completed_at = coalesce(kitchen_completed_at,now()),
      kitchen_completed_by = coalesce(kitchen_completed_by,auth.uid()),status = 'PREPARING'
      where id = o.id;
  else
    if o.kitchen_completed_at is null then
      raise exception 'Mark the kitchen order Completed before Ready to serve';
    end if;
    -- Existing status transition and the trigger above both run here.
    -- Acceptance already consumed stock; no inventory mutation is performed.
    perform public.ks_order_status(o.id,'READY');
  end if;

  insert into public.trace_order_actions(id,company_id,order_id,created_by,action,payload)
    values(p_request_id,cid,o.id,auth.uid(),p_action,data);
  select * into o from public.orders where id = p_order_id and company_id = cid;
  return private.trace_order_json(o);
end $$;

revoke all on function public.ks_trace_orders(),
  public.ks_trace_order_action(uuid,uuid,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.ks_trace_orders(),
  public.ks_trace_order_action(uuid,uuid,text,uuid,integer) to authenticated;

notify pgrst, 'reload schema';
commit;
