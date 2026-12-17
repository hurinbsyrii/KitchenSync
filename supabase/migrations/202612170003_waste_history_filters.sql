begin;

create function public.ks_search_waste_history(
  p_page integer, p_ingredient text, p_reason text, p_from date, p_to date
)
returns table (
  id uuid, ingredient_name text, batch_id uuid, quantity numeric, unit text,
  reason text, recorded_at timestamptz, recorded_by text
)
language plpgsql stable security definer set search_path = '' as $$
declare
  cid uuid := private.require_company();
  ingredient_query text := nullif(lower(trim(p_ingredient)), '');
  reason_query text := nullif(lower(trim(p_reason)), '');
begin
  return query
    select m.id, i.name, m.batch_id, -m.quantity, i.unit,
      waste_reason.label, m.created_at, nullif(trim(p.full_name), '')
    from public.stock_movements m
    join public.ingredients i on i.company_id = m.company_id and i.id = m.ingredient_id
    left join public.profiles p on p.id = m.created_by
    cross join lateral (
      select case when m.note = 'Expired stock' then 'Expired' else nullif(trim(m.note), '') end as label
    ) waste_reason
    where m.company_id = cid and m.reason = 'waste' and m.quantity < 0
      and (ingredient_query is null or strpos(lower(i.name), ingredient_query) > 0)
      and (reason_query is null or strpos(lower(coalesce(waste_reason.label, 'Not recorded')), reason_query) > 0)
      and (p_from is null or m.created_at >= (p_from::timestamp at time zone 'Asia/Kuala_Lumpur'))
      and (p_to is null or m.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kuala_Lumpur'))
    order by m.created_at desc, m.id desc
    limit 26 offset (greatest(coalesce(p_page, 1), 1)::bigint - 1) * 25;
end $$;

create or replace function public.ks_waste_history(p_page integer default 1)
returns table (
  id uuid, ingredient_name text, batch_id uuid, quantity numeric, unit text,
  reason text, recorded_at timestamptz, recorded_by text
)
language sql stable security definer set search_path = '' as $$
  select * from public.ks_search_waste_history(p_page, null, null, null, null);
$$;

revoke all on function public.ks_search_waste_history(integer,text,text,date,date) from public,anon,authenticated;
grant execute on function public.ks_search_waste_history(integer,text,text,date,date) to authenticated;

commit;
