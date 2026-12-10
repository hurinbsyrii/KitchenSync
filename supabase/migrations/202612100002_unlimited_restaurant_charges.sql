begin;

-- Existing installations receive the same unlimited charge support as fresh setups.
alter table public.restaurant_charge_settings
  drop constraint if exists restaurant_charge_settings_extra_charges_check;
alter table public.restaurant_charge_settings
  add constraint restaurant_charge_settings_extra_charges_check
  check (jsonb_typeof(extra_charges) = 'array');

create or replace function public.ks_save_charge_settings(p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); rate numeric; item jsonb;
  extras jsonb := '[]'::jsonb; charge_name text; charge_type text; charge_value numeric;
begin
  rate := round((p_data->>'serviceRate')::numeric, 2);
  if rate is null or rate < 0 or rate > 100 then
    raise exception 'Service charge must be between 0%% and 100%%';
  end if;
  if jsonb_typeof(coalesce(p_data->'extras', '[]'::jsonb)) <> 'array' then
    raise exception 'Extra charges must be an array';
  end if;
  for item in select value from jsonb_array_elements(coalesce(p_data->'extras', '[]'::jsonb)) loop
    charge_name := trim(coalesce(item->>'name', ''));
    charge_type := item->>'type';
    charge_value := round((item->>'value')::numeric, 2);
    if length(charge_name) not between 1 and 40 then
      raise exception 'Each extra charge needs a name of up to 40 characters';
    end if;
    if charge_type is null or charge_type not in ('percent', 'fixed') then
      raise exception 'Choose percent or fixed amount for %', charge_name;
    end if;
    if charge_value is null or charge_value <= 0
      or (charge_type = 'percent' and charge_value > 100)
      or (charge_type = 'fixed' and charge_value > 1000) then
      raise exception 'Enter a valid amount for %', charge_name;
    end if;
    extras := extras || jsonb_build_array(jsonb_build_object(
      'name', charge_name, 'type', charge_type, 'value', charge_value));
  end loop;
  insert into public.restaurant_charge_settings(company_id, service_rate, extra_charges)
  values (cid, rate, extras)
  on conflict (company_id) do update set
    service_rate = excluded.service_rate,
    extra_charges = excluded.extra_charges;
  return private.restaurant_charges_json(cid);
end $$;

notify pgrst, 'reload schema';
commit;
