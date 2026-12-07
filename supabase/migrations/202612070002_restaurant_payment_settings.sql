begin;

create table public.restaurant_payment_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  bank_name text not null default '' check (length(bank_name) <= 120),
  account_name text not null default '' check (length(account_name) <= 120),
  account_number text not null default '' check (account_number ~ '^([0-9][0-9 -]{1,38}[0-9])?$'),
  qr_image text not null default '' check (
    length(qr_image) <= 60000 and
    (qr_image = '' or qr_image ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')
  ),
  check (
    (bank_name = '' and account_name = '' and account_number = '') or
    (bank_name <> '' and account_name <> '' and account_number <> '')
  )
);
alter table public.restaurant_payment_settings enable row level security;
revoke all on public.restaurant_payment_settings from public, anon, authenticated;

create function private.restaurant_payment_json(p_company uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'bankName', coalesce(s.bank_name, ''),
    'accountName', coalesce(s.account_name, ''),
    'accountNumber', coalesce(s.account_number, ''),
    'qrImage', coalesce(s.qr_image, '')
  )
  from (select p_company as id) c
  left join public.restaurant_payment_settings s on s.company_id = c.id
$$;
revoke all on function private.restaurant_payment_json(uuid) from public, anon, authenticated;

create function public.ks_owner_payment_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.restaurant_payment_json(private.require_company(true))
$$;

create function public.ks_save_payment_settings(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
begin
  insert into public.restaurant_payment_settings(company_id, bank_name, account_name, account_number, qr_image)
  values(cid, trim(p_data->>'bankName'), trim(p_data->>'accountName'), trim(p_data->>'accountNumber'), p_data->>'qrImage')
  on conflict (company_id) do update set
    bank_name = excluded.bank_name,
    account_name = excluded.account_name,
    account_number = excluded.account_number,
    qr_image = excluded.qr_image;
  return private.restaurant_payment_json(cid);
end $$;

create function public.ks_restaurant_payment_settings(p_company uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.restaurant_payment_json(c.id)
  from public.companies c where c.id = p_company and c.published
$$;

revoke all on function public.ks_owner_payment_settings(), public.ks_save_payment_settings(jsonb),
  public.ks_restaurant_payment_settings(uuid) from public, anon, authenticated;
grant execute on function public.ks_owner_payment_settings(), public.ks_save_payment_settings(jsonb) to authenticated;
grant execute on function public.ks_restaurant_payment_settings(uuid) to anon, authenticated;

create or replace function private.order_json(o public.orders) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',o.id,'restaurantId',o.company_id,'restaurantName',c.name,'createdAt',o.created_at,'status',o.status,'deductedAt',o.deducted_at,'reviewable',o.guest_key is not null,
    'fulfilment',o.fulfilment,'payment',case
      when o.fulfilment = 'dine-in' and o.request_payload->>'paymentMethod' in ('fpx', 'qr')
        then o.request_payload->>'paymentMethod'
      else 'cash-'||o.fulfilment end,'address',o.address,'tableNumber',o.table_number,'tableVisitId',o.table_visit_id,'customerEmail',o.customer_email,'customerName',o.customer_name,
    'paymentStatus',case when o.fulfilment='dine-in' and o.counter_payment_required then
      case when o.paid_at is null then 'UNPAID' else 'PAID' end end,
    'subtotalCents',o.subtotal_cents,'serviceCents',o.service_cents,'deliveryCents',o.delivery_cents,'totalCents',o.total_cents,
    'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id is null),
    'lines',coalesce((select jsonb_agg(jsonb_build_object('itemId',l.menu_item_id,'name',l.name,'image',l.image,'priceCents',l.price_cents,'quantity',l.quantity,
      'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id=l.menu_item_id)))
      from public.order_items l where l.order_id=o.id),'[]'::jsonb)) from public.companies c where c.id=o.company_id
$$;


notify pgrst, 'reload schema';
commit;
