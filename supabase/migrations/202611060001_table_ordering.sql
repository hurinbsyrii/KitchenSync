create table public.restaurant_tables (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 20),
  active boolean not null default true
);
create unique index restaurant_tables_company_label
  on public.restaurant_tables(company_id, lower(label));
alter table public.restaurant_tables enable row level security;
revoke all on public.restaurant_tables from public, anon, authenticated;

create function public.ks_tables() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'active', active)
    order by label, id), '[]'::jsonb)
  from public.restaurant_tables where company_id = private.require_company(true)
$$;

create function public.ks_create_table(p_label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare table_id uuid;
begin
  insert into public.restaurant_tables(company_id, label)
    values (private.require_company(true), trim(p_label)) returning id into table_id;
  return table_id;
end $$;

create function public.ks_table_status(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.restaurant_tables set active = p_active
    where id = p_id and company_id = private.require_company(true);
  if not found then raise exception 'Table not found'; end if;
end $$;

create function public.ks_public_table(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('restaurantId', t.company_id, 'label', t.label)
  from public.restaurant_tables t
  join public.companies c on c.id = t.company_id
  where t.id = p_id and t.active and c.published
$$;

create function public.ks_place_table_order(p_id uuid, p_guest_key text, p_data jsonb, p_table uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare selected_table public.restaurant_tables;
begin
  select * into selected_table from public.restaurant_tables
    where id = p_table and company_id = (p_data->>'restaurantId')::uuid and active
    for share;
  if not found or p_data->>'fulfilment' is distinct from 'dine-in' then
    raise exception 'This table is unavailable. Scan the QR code at your table again.';
  end if;
  return public.ks_place_order(p_id, p_guest_key, p_data || jsonb_build_object(
    'tableNumber', selected_table.label, 'tableCode', p_table, 'address', ''
  ));
end $$;

revoke all on function public.ks_tables(), public.ks_create_table(text),
  public.ks_table_status(uuid, boolean), public.ks_public_table(uuid),
  public.ks_place_table_order(uuid, text, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.ks_tables(), public.ks_create_table(text),
  public.ks_table_status(uuid, boolean) to authenticated;
grant execute on function public.ks_public_table(uuid),
  public.ks_place_table_order(uuid, text, jsonb, uuid) to anon, authenticated;
