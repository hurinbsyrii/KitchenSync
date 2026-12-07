begin;

revoke execute on function public.ks_restaurant_payment_settings(uuid)
  from public, anon, authenticated;

create function public.ks_order_payment_details(p_order uuid, p_guest_key text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select private.restaurant_payment_json(o.company_id)
  from public.orders o
  where o.id = p_order
    and (
      o.customer_id = auth.uid()
      or (p_guest_key ~ '^[0-9a-f]{64}$' and o.guest_key = p_guest_key)
    )
    and o.fulfilment = 'dine-in'
    and o.counter_payment_required
    and o.paid_at is null
    and o.status in ('CONFIRMED', 'PREPARING', 'READY', 'COMPLETED')
    and o.request_payload->>'paymentMethod' in ('fpx', 'qr')
$$;

revoke all on function public.ks_order_payment_details(uuid, text) from public, anon, authenticated;
grant execute on function public.ks_order_payment_details(uuid, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
