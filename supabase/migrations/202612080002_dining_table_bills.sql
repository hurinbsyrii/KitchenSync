begin;

alter table public.dining_table_visits
  add column bill_payment_method text check (bill_payment_method in ('counter', 'fpx', 'qr')),
  add column bill_payment_details jsonb,
  add column bill_paid_at timestamptz;

create function private.dining_bill(p_visit uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'status', case
      when totals.in_progress > 0 or totals.completed = 0 then 'ordering'
      when totals.unpaid = 0 then 'paid'
      when v.bill_payment_method is null then 'ready'
      else 'paying' end,
    'amountDueCents', totals.due,
    'unpaidCount', totals.unpaid,
    'paymentMethod', v.bill_payment_method,
    'paymentDetails', case when totals.unpaid > 0 then v.bill_payment_details end
  )
  from public.dining_table_visits v
  cross join lateral (
    select count(*) filter (where status in ('PENDING_CONFIRMATION','CONFIRMED','PREPARING','READY')) as in_progress,
      count(*) filter (where status = 'COMPLETED') as completed,
      count(*) filter (where status = 'COMPLETED' and counter_payment_required and paid_at is null) as unpaid,
      coalesce(sum(total_cents) filter (
        where status = 'COMPLETED' and counter_payment_required and paid_at is null
      ), 0) as due
    from public.orders where table_visit_id = v.id
  ) totals
  where v.id = p_visit
$$;
revoke all on function private.dining_bill(uuid) from public, anon, authenticated;

create function public.ks_customer_dining_bill(p_visit uuid, p_guest_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.dining_bill(p_visit)
  where public.ks_table_has_access(p_visit, p_guest_key)
$$;

create function public.ks_start_dining_bill(p_visit uuid, p_guest_key text, p_method text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; bill jsonb; details jsonb;
begin
  select t.company_id into cid
  from public.dining_table_visits v join public.restaurant_tables t on t.id = v.table_id
  where v.id = p_visit;
  if cid is null then raise exception 'Table bill is unavailable' using errcode = '42501'; end if;
  -- Share the order placement and status-update lock before reading the bill.
  perform 1 from public.companies where id = cid for update;
  if not public.ks_table_has_access(p_visit, p_guest_key) then
    raise exception 'Table bill is unavailable' using errcode = '42501';
  end if;
  bill := private.dining_bill(p_visit);
  if bill->>'status' = 'paying' or bill->>'status' = 'paid' then return bill; end if;
  if bill->>'status' <> 'ready' then raise exception 'Wait until all orders are served'; end if;
  if p_method is null or p_method not in ('counter','fpx','qr') then
    raise exception 'Choose a payment method';
  end if;

  if p_method <> 'counter' then
    details := private.restaurant_payment_json(cid);
    if p_method = 'fpx' and coalesce(details->>'accountNumber', '') = '' then
      raise exception 'This restaurant has not set up bank transfers. Choose another payment method.';
    elsif p_method = 'qr' and coalesce(details->>'qrImage', '') = '' then
      raise exception 'This restaurant has not set up a payment QR. Choose another payment method.';
    end if;
  end if;
  -- Freeze the visit while customers settle this amount, including on other devices.
  update public.dining_table_visits set bill_payment_method = p_method, bill_payment_details = details
  where id = p_visit;
  return private.dining_bill(p_visit);
end $$;

create function public.ks_confirm_dining_bill(p_visit uuid, p_amount_cents bigint) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); v public.dining_table_visits; bill jsonb; confirmed_at timestamptz;
begin
  perform 1 from public.companies where id = cid for update;
  select d.* into v from public.dining_table_visits d
    join public.restaurant_tables t on t.id = d.table_id
    where d.id = p_visit and t.company_id = cid;
  if not found then raise exception 'Table bill is unavailable' using errcode = '42501'; end if;
  if v.bill_paid_at is not null then return v.bill_paid_at; end if;
  if v.cleared_at is not null then raise exception 'This table visit has ended'; end if;
  bill := private.dining_bill(v.id);
  if bill->>'status' not in ('ready','paying') then
    raise exception 'There is no served bill to confirm';
  end if;
  if (bill->>'amountDueCents')::bigint is distinct from p_amount_cents then
    raise exception 'The table bill changed. Check the current amount before confirming.';
  end if;

  confirmed_at := clock_timestamp();
  update public.orders set paid_at = confirmed_at, paid_by = auth.uid()
  where table_visit_id = v.id and status = 'COMPLETED' and counter_payment_required and paid_at is null;
  update public.dining_table_visits set bill_paid_at = confirmed_at,
    bill_payment_method = coalesce(bill_payment_method, 'counter')
  where id = v.id;
  return confirmed_at;
end $$;

create function private.block_orders_after_dining_bill() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.dining_table_visits
    where id = new.table_visit_id and bill_payment_method is not null
  ) then raise exception 'This table bill is being settled. Ask staff to start a new visit.'; end if;
  return new;
end $$;
revoke all on function private.block_orders_after_dining_bill() from public, anon, authenticated;
-- This runs after bind_dining_order_visit populates the visit ID.
create trigger check_dining_bill_before_order before insert on public.orders
for each row execute function private.block_orders_after_dining_bill();

-- Preserve legacy individual confirmation for orders outside a table visit.
create or replace function public.ks_confirm_counter_payment(p_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); o public.orders;
begin
  perform 1 from public.companies where id = cid for update;
  select * into o from public.orders where company_id = cid and id = p_id for update;
  if not found then raise exception 'Order not found in your workspace' using errcode = '42501'; end if;
  if o.fulfilment <> 'dine-in' or not o.counter_payment_required or o.status <> 'COMPLETED' then
    raise exception 'Counter payment can only be confirmed for a served dine-in order';
  end if;
  if o.paid_at is not null then return o.paid_at; end if;
  if exists (select 1 from public.dining_table_visits where id = o.table_visit_id and bill_payment_method is not null) then
    raise exception 'Confirm payment for the whole table bill';
  end if;
  update public.orders set paid_at = now(), paid_by = auth.uid()
    where id = o.id returning paid_at into o.paid_at;
  return o.paid_at;
end $$;

-- Individual order payment details were replaced by the PIN-scoped table bill.
revoke execute on function public.ks_order_payment_details(uuid, text) from public, anon, authenticated;

revoke all on function public.ks_customer_dining_bill(uuid, text), public.ks_start_dining_bill(uuid, text, text),
  public.ks_confirm_dining_bill(uuid, bigint) from public, anon, authenticated;
grant execute on function public.ks_customer_dining_bill(uuid, text), public.ks_start_dining_bill(uuid, text, text)
  to anon, authenticated;
grant execute on function public.ks_confirm_dining_bill(uuid, bigint) to authenticated;

create or replace function public.ks_dining_floor() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'label', t.label, 'active', t.active,
    'capacity', t.capacity, 'area', t.area, 'visitId', v.id, 'pin', v.pin,
    'openOrders', counts.open_orders, 'awaitingPayment', counts.awaiting_payment,
    'billPaymentMethod', v.bill_payment_method,
    'billAmountCents', case when counts.awaiting_payment > 0 and counts.open_orders = counts.awaiting_payment
      then counts.bill_amount end,
    'status', case
      when v.id is null then 'available'
      when counts.total > 0 and counts.open_orders = 0 then 'ready-to-clear'
      else 'occupied'
    end
  ) order by t.label, t.id), '[]'::jsonb)
  from public.restaurant_tables t
  left join public.dining_table_visits v on v.table_id = t.id and v.cleared_at is null
  cross join lateral (
    select count(*) as total,
      count(*) filter (where private.dining_order_is_open(o)) as open_orders,
      count(*) filter (where o.status = 'COMPLETED' and private.dining_order_is_open(o)) as awaiting_payment,
      coalesce(sum(o.total_cents) filter (
        where o.status = 'COMPLETED' and o.counter_payment_required and o.paid_at is null
      ), 0) as bill_amount
    from public.orders o where o.table_visit_id = v.id
  ) counts
  where t.company_id = cid and (t.active or v.id is not null));
end
$$;

notify pgrst, 'reload schema';
commit;
