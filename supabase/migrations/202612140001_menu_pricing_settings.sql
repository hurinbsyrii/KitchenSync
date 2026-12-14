begin;

alter table public.companies
  add column menu_overhead_percent numeric not null default 15
    check (menu_overhead_percent between 0 and 100
      and menu_overhead_percent = round(menu_overhead_percent, 2)),
  add column menu_profit_margin_percent numeric not null default 25
    check (menu_profit_margin_percent between 0 and 99.99
      and menu_profit_margin_percent = round(menu_profit_margin_percent, 2));

create function public.ks_save_menu_pricing_settings(
  p_overhead_percent numeric,
  p_profit_margin_percent numeric
) returns void
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
begin
  update public.companies
  set menu_overhead_percent = p_overhead_percent,
      menu_profit_margin_percent = p_profit_margin_percent
  where id = cid;
end $$;

revoke all on function public.ks_save_menu_pricing_settings(numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.ks_save_menu_pricing_settings(numeric, numeric)
  to authenticated;

notify pgrst, 'reload schema';
commit;
