begin;

alter table public.orders
  add column counter_payment_required boolean not null default false,
  add column paid_at timestamptz,
  add column paid_by uuid references auth.users(id) on delete set null,
  add constraint orders_counter_payment_valid check (
    paid_at is null or (counter_payment_required and fulfilment = 'dine-in' and status = 'COMPLETED')
  );

-- Adopt open dine-in orders. Keep historical invoices accessible without
-- recording a payment that staff never confirmed.
update public.orders set counter_payment_required = true
where fulfilment = 'dine-in'
  and status in ('PENDING_CONFIRMATION', 'CONFIRMED', 'PREPARING', 'READY');
alter table public.orders alter column counter_payment_required set default true;

create function public.ks_confirm_counter_payment(p_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); o public.orders;
begin
  select * into o from public.orders where company_id = cid and id = p_id for update;
  if not found then
    raise exception 'Order not found in your workspace' using errcode = '42501';
  end if;
  if o.fulfilment <> 'dine-in' or not o.counter_payment_required or o.status <> 'COMPLETED' then
    raise exception 'Counter payment can only be confirmed for a served dine-in order';
  end if;
  if o.paid_at is null then
    update public.orders set paid_at = now(), paid_by = auth.uid()
      where id = o.id returning paid_at into o.paid_at;
  end if;
  return o.paid_at;
end $$;
revoke all on function public.ks_confirm_counter_payment(uuid) from public, anon, authenticated;
grant execute on function public.ks_confirm_counter_payment(uuid) to authenticated;

create or replace function private.order_json(o public.orders) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',o.id,'restaurantId',o.company_id,'restaurantName',c.name,'createdAt',o.created_at,'status',o.status,'deductedAt',o.deducted_at,'reviewable',o.guest_key is not null,
    'fulfilment',o.fulfilment,'payment','cash-'||o.fulfilment,'address',o.address,'tableNumber',o.table_number,'customerEmail',o.customer_email,'customerName',o.customer_name,
    'paymentStatus',case when o.fulfilment='dine-in' and o.counter_payment_required then
      case when o.paid_at is null then 'UNPAID' else 'PAID' end end,
    'subtotalCents',o.subtotal_cents,'serviceCents',o.service_cents,'deliveryCents',o.delivery_cents,'totalCents',o.total_cents,
    'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id is null),
    'lines',coalesce((select jsonb_agg(jsonb_build_object('itemId',l.menu_item_id,'name',l.name,'image',l.image,'priceCents',l.price_cents,'quantity',l.quantity,
      'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id=l.menu_item_id)))
      from public.order_items l where l.order_id=o.id),'[]'::jsonb)) from public.companies c where c.id=o.company_id
$$;

create or replace function public.ks_order_invoice(p_order_id uuid, p_guest_key text default null, p_workspace boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o public.orders; result jsonb;
begin
  select * into o from public.orders where id=p_order_id;
  if o.id is null or not (case when p_workspace then
    coalesce(o.company_id=private.company_id(), false)
  else
    coalesce(o.customer_id=auth.uid(), false) or
    (coalesce(p_guest_key ~ '^[0-9a-f]{64}$', false) and coalesce(o.guest_key=p_guest_key, false))
  end) then
    raise exception 'Order not found in your session' using errcode='42501';
  end if;
  if o.status <> 'COMPLETED' then
    raise exception 'Invoices are available after the order is completed';
  end if;
  if o.fulfilment = 'dine-in' and o.counter_payment_required and o.paid_at is null then
    raise exception 'Invoices are available after staff confirm payment';
  end if;
  select snapshot into result from public.order_invoices where order_id=o.id;
  if result is null then raise exception 'Invoice is unavailable. Please contact the restaurant'; end if;
  return result;
end $$;

commit;
