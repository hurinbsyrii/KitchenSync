begin;

create or replace function public.ks_submit_review(p_order_id uuid, p_guest_key text, p_menu_item_id uuid, p_rating integer, p_comment text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.orders; r public.order_reviews;
begin
  if p_rating is null or p_rating not between 1 and 5 or length(trim(coalesce(p_comment, ''))) not between 1 and 1000 then
    raise exception 'Choose 1 to 5 stars and write a comment of up to 1000 characters';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null or o.guest_key is null or not (
    coalesce(o.customer_id = auth.uid(), false) or
    (coalesce(p_guest_key ~ '^[0-9a-f]{64}$', false) and coalesce(o.guest_key = p_guest_key, false))
  ) then
    raise exception 'Order not found in your session' using errcode = '42501';
  end if;
  if o.status <> 'COMPLETED' then
    raise exception 'You can review food once the order is completed';
  end if;
  if p_menu_item_id is null then
    if exists (select 1 from public.order_reviews where order_id = o.id and menu_item_id is null) then
      raise exception 'You have already reviewed this order';
    end if;
  else
    if not exists (select 1 from public.order_items where order_id = o.id and menu_item_id = p_menu_item_id) then
      raise exception 'This food was not in your order';
    end if;
    if exists (select 1 from public.order_reviews where order_id = o.id and menu_item_id = p_menu_item_id) then
      raise exception 'You have already reviewed this food in this order';
    end if;
  end if;
  insert into public.order_reviews(company_id, order_id, menu_item_id, rating, comment)
    values(o.company_id, o.id, p_menu_item_id, p_rating, trim(p_comment)) returning * into r;
  return jsonb_build_object('id', r.id, 'rating', r.rating,
    'comment', r.comment, 'createdAt', r.created_at);
end $$;
revoke all on function public.ks_submit_review(uuid,text,uuid,integer,text) from public, anon, authenticated;
grant execute on function public.ks_submit_review(uuid,text,uuid,integer,text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
