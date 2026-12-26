begin;

-- Expose the stored promo snapshot in order details without affecting old orders.
create or replace function private.order_json(o public.orders) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',o.id,'restaurantId',o.company_id,'restaurantName',c.name,'createdAt',o.created_at,'status',o.status,'deductedAt',o.deducted_at,'reviewable',o.guest_key is not null,
    'fulfilment',o.fulfilment,'payment',case
      when o.fulfilment = 'dine-in' and o.request_payload->>'paymentMethod' in ('fpx', 'qr')
        then o.request_payload->>'paymentMethod'
      else 'cash-'||o.fulfilment end,'address',o.address,'tableNumber',o.table_number,'tableVisitId',o.table_visit_id,'customerEmail',o.customer_email,'customerName',o.customer_name,
    'paymentStatus',case when o.fulfilment='dine-in' and o.counter_payment_required then
      case when o.paid_at is null then 'UNPAID' else 'PAID' end end,
    'subtotalCents',o.subtotal_cents,'serviceCents',o.service_cents,'deliveryCents',o.delivery_cents,'totalCents',o.total_cents,
    'discountCents',coalesce((select sum(greatest(coalesce(l.original_price_cents,l.price_cents)-l.price_cents,0)*l.quantity) from public.order_items l where l.order_id=o.id),0),
    'charges',o.charges,
    'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id is null),
    'lines',coalesce((select jsonb_agg(jsonb_build_object('itemId',l.menu_item_id,'name',l.name,'image',l.image,'priceCents',l.price_cents,'quantity',l.quantity,
      'originalPriceCents',coalesce(l.original_price_cents,l.price_cents),
      'discountPercent',coalesce(l.discount_percent,0),
      'discountCents',greatest(coalesce(l.original_price_cents,l.price_cents)-l.price_cents,0)*l.quantity,
      'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id and r.menu_item_id=l.menu_item_id)))
      from public.order_items l where l.order_id=o.id),'[]'::jsonb)) from public.companies c where c.id=o.company_id
$$;
revoke all on function private.order_json(public.orders) from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
