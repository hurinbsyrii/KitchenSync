begin;

alter table public.ingredients drop constraint if exists prepared_component_shape;
alter table public.ingredients add constraint prepared_component_shape
  check (
    kind = 'raw'
    or (
      supplier_id is null
      and (unit = 'pcs' or unit ~ '^part \([^()]{1,60}\)$')
    )
  );

create table if not exists public.preparation_split_runs (
  id uuid primary key,
  company_id uuid not null references public.companies(id),
  source_ingredient_id uuid not null,
  source_quantity numeric(16,4) not null check (source_quantity > 0 and source_quantity <= 1000000000),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  foreign key (company_id, source_ingredient_id) references public.ingredients(company_id, id)
);

create index if not exists preparation_split_runs_company
  on public.preparation_split_runs(company_id, created_at desc);

create table if not exists public.preparation_split_presets (
  company_id uuid not null references public.companies(id),
  source_ingredient_id uuid not null,
  parts jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (company_id, source_ingredient_id),
  foreign key (company_id, source_ingredient_id) references public.ingredients(company_id, id) on delete cascade
);

do $$ declare t text; begin
  foreach t in array array['preparation_split_runs', 'preparation_split_presets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy tenant_read on public.%I for select to authenticated using (company_id = (select private.company_id()))', t);
    execute format('revoke all on public.%I from public,anon,authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

create or replace function public.ks_prepare_split(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  cid uuid := private.require_company();
  old public.preparation_split_runs;
  src public.ingredients;
  src_id uuid := (p_data->>'sourceIngredientId')::uuid;
  src_qty numeric(16,4) := round(((p_data->>'sourceQuantity')::numeric), 4);
  expires timestamptz := (p_data->>'useBy')::timestamptz;
  total_parts numeric := 0;
  part_count integer;
  idx integer := 0;
  allocated_src numeric(16,4) := 0;
  part_src_share numeric(16,4);
  part_row jsonb;
  part_name text;
  part_qty numeric(16,4);
  part_price numeric(16,4);
  part_unit text;
  comp_name text;
  comp_id uuid;
  sub_run_id uuid;
  remaining numeric;
  taken numeric;
  b public.ingredient_batches;
  bid uuid;
  preset_parts jsonb := '[]'::jsonb;
  today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  perform 1 from public.companies where id = cid for update;
  select * into old from public.preparation_split_runs where id = p_id;
  if old.id is not null then
    if old.company_id <> cid or old.payload <> p_data then
      raise exception 'Split preparation request ID already used';
    end if;
    return old.id;
  end if;

  if p_id is null or src_id is null or src_qty is null or src_qty <= 0 or src_qty > 1000000000
    or expires is null or expires <= now() then
    raise exception 'Enter a positive raw quantity and a future use-by time';
  end if;

  select * into src from public.ingredients
    where id = src_id and company_id = cid and kind = 'raw';
  if src.id is null then
    raise exception 'Raw ingredient not found';
  end if;

  if jsonb_typeof(p_data->'parts') is distinct from 'array'
    or jsonb_array_length(p_data->'parts') not between 1 and 24 then
    raise exception 'Add 1–24 parts to split into';
  end if;

  if private.stock_available(cid, src_id) < src_qty then
    raise exception 'Insufficient unexpired, unreserved stock for %', src.name;
  end if;

  part_count := jsonb_array_length(p_data->'parts');
  for part_row in select value from jsonb_array_elements(p_data->'parts') loop
    part_name := regexp_replace(trim(coalesce(part_row->>'partName', '')), '\s+', ' ', 'g');
    part_qty := round(((part_row->>'quantity')::numeric), 4);
    part_price := round(((part_row->>'unitPrice')::numeric), 4);
    if part_name = '' or length(part_name) > 60 or part_name ~ '[()]' then
      raise exception 'Enter a valid part name without parentheses';
    end if;
    if part_qty is null or part_qty <= 0 or part_qty > 1000000000 then
      raise exception 'Enter positive quantities for every part';
    end if;
    if part_price is null or part_price < 0 or part_price > 1000000000 then
      raise exception 'Enter valid unit costs of zero or more';
    end if;
    total_parts := total_parts + part_qty;
  end loop;

  if (select count(distinct lower(regexp_replace(trim(value->>'partName'), '\s+', ' ', 'g')))
      from jsonb_array_elements(p_data->'parts')) <> part_count then
    raise exception 'Combine duplicate part names';
  end if;

  insert into public.preparation_split_runs(id, company_id, source_ingredient_id, source_quantity, payload, created_by)
    values (p_id, cid, src_id, src_qty, p_data, auth.uid());

  for part_row in select value from jsonb_array_elements(p_data->'parts') loop
    idx := idx + 1;
    part_name := regexp_replace(trim(part_row->>'partName'), '\s+', ' ', 'g');
    part_qty := round(((part_row->>'quantity')::numeric), 4);
    part_price := round(((part_row->>'unitPrice')::numeric), 4);
    part_unit := 'part (' || part_name || ')';
    comp_name := left(src.name || ' · ' || part_unit, 120);

    if idx = part_count then
      part_src_share := src_qty - allocated_src;
    else
      part_src_share := round((src_qty * (part_qty / total_parts))::numeric, 4);
      if part_src_share <= 0 then
        part_src_share := 0.0001;
      end if;
      if allocated_src + part_src_share >= src_qty then
        part_src_share := greatest(0.0001, src_qty - allocated_src - 0.0001 * (part_count - idx));
      end if;
      allocated_src := allocated_src + part_src_share;
    end if;

    select id into comp_id from public.ingredients
      where company_id = cid and kind = 'prepared'
        and lower(trim(name)) = lower(trim(comp_name))
      limit 1;

    if comp_id is null then
      insert into public.ingredients(company_id, supplier_id, name, unit, kind)
        values (cid, null, comp_name, part_unit, 'prepared')
        returning id into comp_id;
    else
      update public.ingredients set unit = part_unit where id = comp_id;
    end if;

    delete from public.preparation_recipes
      where component_id = comp_id and company_id = cid;
    insert into public.preparation_recipes(company_id, component_id, ingredient_id, quantity)
      values (cid, comp_id, src_id, greatest(0.0001, round((part_src_share / part_qty)::numeric, 4)));

    sub_run_id := gen_random_uuid();
    insert into public.preparation_runs(
      id, company_id, component_id, portions, expected_portions, use_by, created_by, payload
    ) values (
      sub_run_id, cid, comp_id, part_qty, part_qty, expires, auth.uid(),
      jsonb_build_object('splitRunId', p_id, 'sourceIngredientId', src_id, 'sourceShare', part_src_share, 'partName', part_name)
    );

    remaining := part_src_share;
    for b in select * from public.ingredient_batches
      where company_id = cid and ingredient_id = src_id and quantity > 0
        and (expiry_date is null or expiry_date >= today)
        and (use_by is null or use_by > now())
      order by expiry_date nulls last, received_date, id for update loop
      taken := least(remaining, b.quantity);
      update public.ingredient_batches set quantity = quantity - taken where id = b.id;
      insert into public.stock_movements(
        company_id, ingredient_id, batch_id, quantity, reason, note, created_by, preparation_id
      ) values (
        cid, src_id, b.id, -taken, 'preparation', 'Split into ' || part_unit, auth.uid(), sub_run_id
      );
      remaining := remaining - taken;
      exit when remaining = 0;
    end loop;
    if remaining > 0 then
      raise exception 'Insufficient stock for %', src.name;
    end if;

    insert into public.ingredient_batches(
      company_id, ingredient_id, quantity, unit_price, received_date, use_by, preparation_id
    ) values (
      cid, comp_id, part_qty, part_price, today, expires, sub_run_id
    ) returning id into bid;

    insert into public.stock_movements(
      company_id, ingredient_id, batch_id, quantity, reason, note, created_by, preparation_id
    ) values (
      cid, comp_id, bid, part_qty, 'preparation', 'Split from ' || src.name, auth.uid(), sub_run_id
    );

    preset_parts := preset_parts || jsonb_build_array(
      jsonb_build_object(
        'partName', part_name,
        'ratio', round((part_qty / total_parts)::numeric, 4)
      )
    );
  end loop;

  insert into public.preparation_split_presets(company_id, source_ingredient_id, parts, updated_at)
    values (cid, src_id, preset_parts, now())
    on conflict (company_id, source_ingredient_id)
    do update set parts = excluded.parts, updated_at = now();

  return p_id;
end $$;

revoke all on function public.ks_prepare_split(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ks_prepare_split(uuid, jsonb) to authenticated;

create or replace function public.ks_workspace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company(); result jsonb;
begin
  -- Keep the recent history window without dropping an order that still needs action.
  with recent_orders as (
    select * from public.orders where company_id=cid order by created_at desc,id desc limit 200
  ), workspace_orders as (
    select * from recent_orders
    union all
    select o.* from public.orders o
    where o.company_id=cid
      and (
        o.status in ('PENDING_CONFIRMATION','CONFIRMED','PREPARING','READY')
        or (o.status='COMPLETED' and o.fulfilment='dine-in' and o.counter_payment_required and o.paid_at is null)
      )
      and not exists (select 1 from recent_orders r where r.id=o.id)
  )
  select jsonb_build_object(
    'company',(select to_jsonb(c) from public.companies c where id=cid),
    'role',(select role from public.company_memberships where user_id=auth.uid()),
    'suppliers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'contactPerson',s.contact_person,'phone',s.phone,'email',s.email,'address',s.address) order by s.name) from public.suppliers s where company_id=cid),'[]'::jsonb),
    'ingredients',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'unit',i.unit,'unitAmount',i.unit_amount,'minimumStock',i.minimum_stock,'supplierId',coalesce(i.supplier_id::text,''),'kind',i.kind,'availableStock',private.stock_available(cid,i.id),'currentStock',(select coalesce(sum(quantity),0) from public.ingredient_batches b where b.ingredient_id=i.id)) order by i.name) from public.ingredients i where company_id=cid),'[]'::jsonb),
    'receipts',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'confirmed_at',r.confirmed_at,'receipt',r.receipt,'items',r.items,'notes',r.notes) order by r.confirmed_at desc) from (select * from public.receipts where company_id=cid order by confirmed_at desc limit 100) r),'[]'::jsonb),
    'menu',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('available_quantity',least(coalesce(m.remaining_quantity,1000000),private.menu_capacity(cid,m.id)),'recipes',coalesce((select jsonb_agg(jsonb_build_object('ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.recipes r where r.menu_item_id=m.id),'[]'::jsonb))) from public.menu_items m where company_id=cid),'[]'::jsonb),
    'tables',coalesce((select jsonb_agg(jsonb_build_object('label',t.label,'active',t.active) order by t.label)
      from public.restaurant_tables t where t.company_id=cid),'[]'::jsonb),
    'orders',coalesce((select jsonb_agg(private.order_json(o) order by o.created_at desc) from workspace_orders o),'[]'::jsonb),
    'batches',coalesce((select jsonb_agg(to_jsonb(b)) from public.ingredient_batches b where company_id=cid and quantity>0),'[]'::jsonb),
    'employees',case when private.is_owner() then coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',p.full_name,'email',u.email,'role',m.role,'active',m.active)) from public.company_memberships m join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id where m.company_id=cid),'[]'::jsonb) else '[]'::jsonb end
  ) into result;
  result := result || jsonb_build_object(
    'preparationRecipes',coalesce((select jsonb_agg(jsonb_build_object('componentId',r.component_id,'ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.preparation_recipes r where company_id=cid),'[]'::jsonb),
    'preparations',coalesce((select jsonb_agg(to_jsonb(x)-'payload') from (select p.*,pr.full_name as staff_name from public.preparation_runs p left join public.profiles pr on pr.id=p.created_by where p.company_id=cid order by p.created_at desc limit 100) x),'[]'::jsonb),
    'preparedBatches',coalesce((select jsonb_agg(to_jsonb(b) order by b.use_by,b.id) from public.ingredient_batches b join public.ingredients i on i.id=b.ingredient_id where b.company_id=cid and i.kind='prepared'),'[]'::jsonb),
    'preparationMovements',coalesce((select jsonb_agg(to_jsonb(x)) from (select s.*,p.full_name as staff_name from public.stock_movements s join public.ingredients i on i.id=s.ingredient_id left join public.profiles p on p.id=s.created_by where s.company_id=cid and (s.preparation_id is not null or (i.kind='prepared' and s.reason in ('waste','correction'))) order by s.created_at desc,s.id desc limit 300) x),'[]'::jsonb),
    'splitPresets',coalesce((select jsonb_agg(jsonb_build_object('sourceIngredientId',p.source_ingredient_id,'parts',p.parts)) from public.preparation_split_presets p where p.company_id=cid),'[]'::jsonb));
  return result;
end $$;

notify pgrst, 'reload schema';
commit;
