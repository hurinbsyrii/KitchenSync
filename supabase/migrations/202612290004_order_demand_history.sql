begin;

-- Daily accepted-order counts for demand planning. Only days with at least one
-- accepted order are returned; callers fill missing dates with zero so
-- weekday and event patterns are measured from real order history.
create or replace function public.ks_order_demand_history(p_days integer default 365)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  cid uuid := private.require_company();
  days integer := greatest(1, least(730, coalesce(p_days, 365)));
  cutoff timestamptz;
begin
  cutoff := (((now() at time zone 'Asia/Kuala_Lumpur')::date - (days - 1))::timestamp at time zone 'Asia/Kuala_Lumpur');
  return coalesce((
    select jsonb_agg(
      jsonb_build_object('date', d.date, 'acceptedOrders', d.accepted_orders)
      order by d.date
    )
    from (
      select (o.created_at at time zone 'Asia/Kuala_Lumpur')::date as date,
             count(*)::int as accepted_orders
      from public.orders o
      where o.company_id = cid
        and o.status in ('CONFIRMED','PREPARING','READY','COMPLETED')
        and o.created_at >= cutoff
      group by 1
    ) d
  ), '[]'::jsonb);
end $$;

revoke all on function public.ks_order_demand_history(integer) from public, anon, authenticated;
grant execute on function public.ks_order_demand_history(integer) to authenticated;
notify pgrst, 'reload schema';

commit;
