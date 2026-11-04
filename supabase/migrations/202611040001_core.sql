begin;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  registration_number text not null unique,
  address text not null default '',
  description text not null default '',
  cuisine text not null default 'Local' check (cuisine in ('Local','Western','Asian','Drinks')),
  image text not null default '/images/customer/restaurant-interior.webp',
  delivery_fee_cents integer not null default 0 check (delivery_fee_cents between 0 and 100000),
  published boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '', phone text not null default '', address text not null default ''
);
create table public.company_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id),
  role text not null check (role in ('owner','employee')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index memberships_company on public.company_memberships(company_id);
create table public.employee_invitations (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
  email text not null, full_name text not null, phone text not null default '',
  token_hash text not null unique, expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz, created_at timestamptz not null default now()
);
create table public.suppliers (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
  name text not null check (length(trim(name)) between 1 and 120),
  contact_person text not null default '', phone text not null default '', email text not null default '', address text not null default '',
  unique(company_id,id), unique(company_id,name)
);
create table public.ingredients (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
  supplier_id uuid not null, name text not null check (length(trim(name)) between 1 and 120),
  unit text not null check (unit in ('kg','g','litre','ml','pcs','pack')),
  unit_amount numeric(16,4) not null default 1 check (unit_amount > 0 and unit_amount <= 1000000000),
  minimum_stock numeric(16,4) not null default 0 check (minimum_stock between 0 and 1000000000),
  foreign key(company_id,supplier_id) references public.suppliers(company_id,id),
  unique(company_id,id), unique(company_id,name,unit,supplier_id)
);
create table public.receipts (
  id uuid primary key, company_id uuid not null references public.companies(id),
  created_by uuid not null references auth.users(id), confirmed_at timestamptz not null default now(),
  receipt jsonb not null, items jsonb not null, notes text not null default '', payload jsonb not null,
  unique(company_id,id)
);
create table public.ingredient_batches (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
  ingredient_id uuid not null, receipt_id uuid,
  quantity numeric(16,4) not null check (quantity between 0 and 1000000000),
  unit_price numeric(16,4) not null default 0 check (unit_price between 0 and 1000000000),
  received_date date not null default current_date, expiry_date date,
  check (expiry_date is null or expiry_date >= received_date),
  foreign key(company_id,ingredient_id) references public.ingredients(company_id,id),
  foreign key(company_id,receipt_id) references public.receipts(company_id,id),
  unique(company_id,id)
);
create index batches_allocation on public.ingredient_batches(company_id,ingredient_id,expiry_date,received_date);
create table public.menu_items (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references public.companies(id),
  name text not null check (length(trim(name)) between 1 and 120), description text not null default '',
  category text not null check (category in ('Main Course','Snacks','Drinks','Dessert')),
  image text not null default '/images/customer/chicken-chop.webp',
  price_cents integer not null check (price_cents between 0 and 10000000),
  available boolean not null default false, unique(company_id,id)
);
create table public.recipes (
  company_id uuid not null references public.companies(id), menu_item_id uuid not null, ingredient_id uuid not null,
  quantity numeric(16,4) not null check (quantity > 0 and quantity <= 1000000000),
  primary key(menu_item_id,ingredient_id),
  foreign key(company_id,menu_item_id) references public.menu_items(company_id,id) on delete cascade,
  foreign key(company_id,ingredient_id) references public.ingredients(company_id,id)
);
create table public.orders (
  id uuid primary key, company_id uuid not null references public.companies(id), customer_id uuid references auth.users(id),
  guest_key text, customer_name text not null default '', customer_email text not null default '',
  fulfilment text not null check (fulfilment in ('delivery','pickup','dine-in')),
  address text not null default '', table_number text not null default '',
  status text not null default 'PENDING_CONFIRMATION' check (status in ('PENDING_CONFIRMATION','CONFIRMED','REJECTED')),
  subtotal_cents bigint not null check (subtotal_cents >= 0), service_cents bigint not null check (service_cents >= 0),
  delivery_cents integer not null check (delivery_cents >= 0),
  total_cents bigint generated always as (subtotal_cents + service_cents + delivery_cents) stored,
  request_payload jsonb not null, created_at timestamptz not null default now(), deducted_at timestamptz,
  unique(company_id,id)
);
create index orders_company_date on public.orders(company_id,created_at);
create index orders_customer on public.orders(customer_id);
create index orders_guest on public.orders(guest_key);
create table public.order_items (
  id uuid primary key default gen_random_uuid(), company_id uuid not null, order_id uuid not null,
  menu_item_id uuid not null, name text not null, image text not null, price_cents integer not null check(price_cents >= 0),
  quantity integer not null check(quantity between 1 and 99),
  foreign key(company_id,order_id) references public.orders(company_id,id),
  foreign key(company_id,menu_item_id) references public.menu_items(company_id,id), unique(order_id,menu_item_id)
);
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(), company_id uuid not null, ingredient_id uuid not null, batch_id uuid not null,
  order_id uuid, receipt_id uuid, quantity numeric(16,4) not null check(quantity <> 0 and quantity between -1000000000 and 1000000000),
  reason text not null check(reason in ('opening','receipt','order','waste')),
  created_at timestamptz not null default now(), created_by uuid references auth.users(id),
  foreign key(company_id,ingredient_id) references public.ingredients(company_id,id),
  foreign key(company_id,batch_id) references public.ingredient_batches(company_id,id),
  foreign key(company_id,order_id) references public.orders(company_id,id),
  foreign key(company_id,receipt_id) references public.receipts(company_id,id)
);
create index movements_company on public.stock_movements(company_id,created_at);
create table public.order_requirements (
  company_id uuid not null, order_id uuid not null, ingredient_id uuid not null,
  quantity numeric(16,4) not null check(quantity > 0), primary key(order_id,ingredient_id),
  foreign key(company_id,order_id) references public.orders(company_id,id),
  foreign key(company_id,ingredient_id) references public.ingredients(company_id,id)
);
alter table public.order_requirements enable row level security;

create function private.company_id() returns uuid language sql stable security definer set search_path = '' as $$
  select company_id from public.company_memberships where user_id = auth.uid() and active
$$;
create function private.is_owner() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.company_memberships where user_id = auth.uid() and active and role='owner')
$$;
create function private.require_company(owner_only boolean default false) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  cid := private.company_id();
  if cid is null or (owner_only and not private.is_owner()) then raise exception 'Workspace access denied' using errcode='42501'; end if;
  return cid;
end $$;
revoke all on all functions in schema private from public;
grant execute on function private.company_id(), private.is_owner() to authenticated;

alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.company_memberships enable row level security;
create policy company_read on public.companies for select to authenticated using (id = (select private.company_id()));
create policy profile_read on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy membership_read on public.company_memberships for select to authenticated using (user_id = (select auth.uid()) or (company_id = (select private.company_id()) and (select private.is_owner())));
do $$ declare t text; begin
  foreach t in array array['employee_invitations','suppliers','ingredients','receipts','ingredient_batches','menu_items','recipes','orders','order_items','stock_movements'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy tenant_read on public.%I for select to authenticated using (company_id = (select private.company_id()))',t);
  end loop;
end $$;
-- Mutations use narrow transactional RPCs. Public clients never write tables directly.
revoke all on public.companies, public.profiles, public.company_memberships, public.employee_invitations,
 public.suppliers, public.ingredients, public.receipts, public.ingredient_batches, public.menu_items,
 public.recipes, public.orders, public.order_items, public.stock_movements from public, anon, authenticated;
grant select on public.companies, public.profiles, public.company_memberships, public.suppliers, public.ingredients,
 public.receipts, public.ingredient_batches, public.menu_items, public.recipes, public.orders, public.order_items, public.stock_movements to authenticated;
-- Invitation hashes and guest capabilities are not exposed through table SELECT.
revoke select on public.orders from authenticated;
revoke all on public.order_requirements from public,anon,authenticated;

commit;
