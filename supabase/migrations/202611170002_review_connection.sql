begin;

create or replace function public.ks_submit_review(p_order_id uuid, p_guest_key text, p_rating integer, p_comment text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders; r public.order_reviews;
begin
  if p_rating is null or p_rating not between 1 and 5 or length(trim(coalesce(p_comment, ''))) not between 1 and 1000 then
    raise exception 'Choose 1 to 5 stars and write a comment of up to 1000 characters';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null or not (
    coalesce(o.customer_id = auth.uid(), false) or
    (coalesce(p_guest_key ~ '^[0-9a-f]{64}$', false) and coalesce(o.guest_key = p_guest_key, false))
  ) then
    raise exception 'Order not found in your session' using errcode = '42501';
  end if;
  if o.status <> 'COMPLETED' then
    raise exception 'You can review an order once it is completed';
  end if;
  if exists (select 1 from public.order_reviews where order_id = p_order_id) then
    raise exception 'You have already reviewed this order';
  end if;
  insert into public.order_reviews(company_id, order_id, rating, comment)
    values(o.company_id, o.id, p_rating, trim(p_comment)) returning * into r;
  return jsonb_build_object('id', r.id, 'rating', r.rating,
    'comment', r.comment, 'createdAt', r.created_at);
end $$;

create or replace function private.order_json(o public.orders) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id',o.id,'restaurantId',o.company_id,'restaurantName',c.name,'createdAt',o.created_at,'status',o.status,'deductedAt',o.deducted_at,
    'fulfilment',o.fulfilment,'payment','cash-'||o.fulfilment,'address',o.address,'tableNumber',o.table_number,'customerEmail',o.customer_email,'customerName',o.customer_name,
    'subtotalCents',o.subtotal_cents,'serviceCents',o.service_cents,'deliveryCents',o.delivery_cents,'totalCents',o.total_cents,
    'review',(select jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) from public.order_reviews r where r.order_id=o.id),
    'lines',coalesce((select jsonb_agg(jsonb_build_object('itemId',l.menu_item_id,'name',l.name,'image',l.image,'priceCents',l.price_cents,'quantity',l.quantity)) from public.order_items l where l.order_id=o.id),'[]'::jsonb)) from public.companies c where c.id=o.company_id
$$;

create or replace function public.ks_catalog() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'address',c.address,'description',c.description,'cuisine',c.cuisine,
    'cuisineLabel',c.cuisine,'image',c.image,
    'rating',coalesce((select round(avg(r.rating),1) from public.order_reviews r where r.company_id=c.id),0),
    'reviews',(select count(*) from public.order_reviews r where r.company_id=c.id),
    'reviewEntries',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'createdAt',r.created_at) order by r.created_at desc,r.id desc)
      from (select id,rating,comment,created_at from public.order_reviews where company_id=c.id order by created_at desc,id desc limit 10) r),'[]'::jsonb),
    'preparationMinutes','Ask the restaurant','halal',false,'available',true,
    'menu',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'description',m.description,'category',m.category,
    'image',m.image,'priceCents',m.price_cents,'available',m.available)) from public.menu_items m where m.company_id=c.id and m.available
      and exists(select 1 from public.recipes r where r.menu_item_id=m.id)),'[]'::jsonb))),'[]'::jsonb) from public.companies c where c.published
$$;

revoke all on function public.ks_submit_review(uuid,text,integer,text) from public, anon, authenticated;
grant execute on function public.ks_submit_review(uuid,text,integer,text) to anon, authenticated;

commit;
