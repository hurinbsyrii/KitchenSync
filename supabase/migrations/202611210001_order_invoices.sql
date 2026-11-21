begin;

-- Freeze the commercial details once the order is served. Downloading a PDF
-- never issues another invoice or reads today's menu prices/company details.
create table public.order_invoices (
  order_id uuid primary key,
  company_id uuid not null,
  number text not null unique,
  issued_at timestamptz not null,
  snapshot jsonb not null,
  foreign key (company_id, order_id) references public.orders(company_id, id)
);
alter table public.order_invoices enable row level security;
revoke all on public.order_invoices from public, anon, authenticated;

create function private.issue_order_invoice(o public.orders) returns void
language plpgsql security definer set search_path = '' as $$
declare issued timestamptz := now(); invoice_number text;
begin
  if o.status <> 'COMPLETED' then return; end if;
  invoice_number := 'INV-' || to_char(issued at time zone 'Asia/Kuala_Lumpur', 'YYYYMMDD') || '-' || upper(o.id::text);
  insert into public.order_invoices(order_id, company_id, number, issued_at, snapshot)
  select o.id, o.company_id, invoice_number, issued, jsonb_build_object(
    'number', invoice_number, 'issuedAt', issued, 'orderId', o.id,
    'orderedAt', o.created_at, 'currency', 'MYR',
    'seller', jsonb_build_object('name', c.name, 'registrationNumber', c.registration_number, 'address', c.address),
    'buyer', jsonb_build_object('name', coalesce(nullif(o.customer_name,''),'Guest'), 'email', o.customer_email,
      'address', case when o.fulfilment='delivery' then o.address else '' end),
    'fulfilment', o.fulfilment, 'tableNumber', o.table_number,
    'subtotalCents', o.subtotal_cents, 'serviceCents', o.service_cents,
    'deliveryCents', o.delivery_cents, 'totalCents', o.total_cents,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'quantity', l.quantity,
      'priceCents', l.price_cents) order by l.id) from public.order_items l where l.order_id=o.id), '[]'::jsonb)
  ) from public.companies c where c.id=o.company_id
  on conflict (order_id) do nothing;
end $$;
revoke all on function private.issue_order_invoice(public.orders) from public, anon, authenticated;

create function private.order_invoice_on_completion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.issue_order_invoice(new);
  return new;
end $$;
revoke all on function private.order_invoice_on_completion() from public, anon, authenticated;
create trigger order_invoice_on_completion after update of status on public.orders
for each row when (new.status='COMPLETED' and old.status is distinct from new.status)
execute function private.order_invoice_on_completion();

-- Existing completed orders receive an invoice issued at migration time.
do $$ declare o public.orders; begin
  for o in select * from public.orders where status='COMPLETED' loop
    perform private.issue_order_invoice(o);
  end loop;
end $$;

create function public.ks_order_invoice(p_order_id uuid, p_guest_key text default null, p_workspace boolean default false)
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
  select snapshot into result from public.order_invoices where order_id=o.id;
  if result is null then raise exception 'Invoice is unavailable. Please contact the restaurant'; end if;
  return result;
end $$;
revoke all on function public.ks_order_invoice(uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.ks_order_invoice(uuid,text,boolean) to anon, authenticated;

commit;
