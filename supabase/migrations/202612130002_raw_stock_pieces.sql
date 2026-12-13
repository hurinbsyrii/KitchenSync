begin;

-- Retain the ingredient ID for a split-only item, including its menu recipes
-- and pending requirements. If a legacy item was also cooked, keep that
-- cooked ingredient and move only the batches and audit records from splits.
do $$
declare
  component record;
  raw_id uuid;
begin
  for component in
    select i.* from public.ingredients i
    where i.kind = 'prepared' and exists (
      select 1 from public.preparation_runs p
      where p.company_id = i.company_id and p.component_id = i.id
        and p.payload ? 'splitRunId'
    )
  loop
    if exists (
      select 1 from public.preparation_runs p
      where p.company_id = component.company_id and p.component_id = component.id
        and not (p.payload ? 'splitRunId')
    ) or exists (
      select 1 from public.ingredient_batches b
      where b.company_id = component.company_id and b.ingredient_id = component.id
        and not exists (
          select 1 from public.preparation_runs p
          where p.id = b.preparation_id and p.company_id = b.company_id
            and p.payload ? 'splitRunId'
        )
    ) then
      insert into public.ingredients(company_id, name, unit, unit_amount, minimum_stock, kind)
        values (component.company_id, component.name, component.unit, component.unit_amount,
          component.minimum_stock, 'raw') returning id into raw_id;
      update public.ingredient_batches b set ingredient_id = raw_id
        from public.preparation_runs p
        where b.company_id = component.company_id and b.ingredient_id = component.id
          and p.company_id = b.company_id and p.id = b.preparation_id
          and p.payload ? 'splitRunId';
      update public.stock_movements m set ingredient_id = raw_id
        from public.ingredient_batches b
        where b.company_id = component.company_id and b.ingredient_id = raw_id
          and m.company_id = b.company_id and m.batch_id = b.id;
      update public.preparation_runs p set component_id = raw_id
        where p.company_id = component.company_id and p.component_id = component.id
          and p.payload ? 'splitRunId';
    else
      update public.ingredients set kind = 'raw' where id = component.id;
    end if;
  end loop;
end $$;

create or replace function public.ks_prepare_split(p_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  cid uuid := private.require_company();
  old public.preparation_split_runs;
  src public.ingredients;
  source_batch public.ingredient_batches;
  selected_batch_id uuid := (p_data->>'sourceBatchId')::uuid;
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
    or (selected_batch_id is null and (expires is null or expires <= now())) then
    raise exception 'Enter a positive raw quantity and a future use-by time';
  end if;

  select * into src from public.ingredients
    where id = src_id and company_id = cid and kind = 'raw' and supplier_id is not null;
  if src.id is null then
    raise exception 'Raw ingredient not found';
  end if;

  if selected_batch_id is not null then
    select * into source_batch from public.ingredient_batches
      where id = selected_batch_id and company_id = cid and ingredient_id = src_id
      for update;
    if source_batch.id is null or source_batch.quantity < src_qty
      or source_batch.expiry_date < today or source_batch.use_by <= now() then
      raise exception 'Choose a raw batch with enough unexpired stock';
    end if;
    expires := least(source_batch.use_by,
      (source_batch.expiry_date + 1)::timestamp at time zone 'Asia/Kuala_Lumpur');
  end if;

  if jsonb_typeof(p_data->'parts') is distinct from 'array'
    or jsonb_array_length(p_data->'parts') not between 1 and 24 then
    raise exception 'Add 1–24 parts to split into';
  end if;

  if private.stock_available(cid, src_id) < src_qty then
    raise exception 'Insufficient unexpired, unreserved stock for %', src.name;
  end if;

  part_count := jsonb_array_length(p_data->'parts');
  if src_qty < 0.0001 * part_count then
    raise exception 'Enter enough raw stock for each output';
  end if;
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
    comp_name := left(src.name, 117 - char_length(part_unit)) || ' · ' || part_unit;

    if idx = part_count then
      part_src_share := src_qty - allocated_src;
    else
      part_src_share := least(
        greatest(0.0001, round((src_qty * (part_qty / total_parts))::numeric, 4)),
        src_qty - allocated_src - 0.0001 * (part_count - idx)
      );
      allocated_src := allocated_src + part_src_share;
    end if;

    select id into comp_id from public.ingredients
      where company_id = cid and kind = 'raw' and supplier_id is null
        and unit = part_unit and lower(trim(name)) = lower(trim(comp_name))
      limit 1;

    if comp_id is null then
      insert into public.ingredients(company_id, supplier_id, name, unit, kind)
        values (cid, null, comp_name, part_unit, 'raw')
        returning id into comp_id;
    end if;

    sub_run_id := gen_random_uuid();
    insert into public.preparation_runs(
      id, company_id, component_id, portions, expected_portions, use_by, created_by, payload
    ) values (
      sub_run_id, cid, comp_id, part_qty, part_qty, coalesce(expires, 'infinity'::timestamptz), auth.uid(),
      jsonb_build_object('splitRunId', p_id, 'sourceIngredientId', src_id, 'sourceShare', part_src_share, 'partName', part_name)
    );

    remaining := part_src_share;
    for b in select * from public.ingredient_batches
      where company_id = cid and ingredient_id = src_id and quantity > 0
        and (selected_batch_id is null or id = selected_batch_id)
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
      company_id, ingredient_id, quantity, unit_price, receipt_id, received_date,
      expiry_date, use_by, preparation_id, source_batch_id
    ) values (
      cid, comp_id, part_qty, part_price, source_batch.receipt_id,
      coalesce(source_batch.received_date, today), source_batch.expiry_date,
      case when selected_batch_id is null then expires else source_batch.use_by end,
      sub_run_id, selected_batch_id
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

create or replace function public.ks_confirm_receipt(p_id uuid,p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); old public.receipts; item jsonb; sid uuid; iid uuid; bid uuid; qty numeric;
  receipt_supplier uuid; alias_name text;
  unit_name text; received date; expires date; purchase date; today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  perform 1 from public.companies where id=cid for update;
  select * into old from public.receipts where id=p_id;
  if old.id is not null then
    if old.company_id<>cid or old.payload<>p_data then raise exception 'Receipt request ID already used'; end if;
    return old.id;
  end if;
  if jsonb_typeof(p_data->'items')<>'array' or jsonb_array_length(p_data->'items') not between 1 and 150 then raise exception 'Add 1–150 receipt items'; end if;
  if coalesce(p_data->'receipt'->>'currency','') !~ '^[A-Z]{3}$' then raise exception 'Invalid currency'; end if;
  purchase := nullif(p_data->'receipt'->>'purchase_date','')::date;
  if purchase>today then raise exception 'Purchase date cannot be in the future'; end if;
  receipt_supplier := (p_data->'receipt'->>'supplier_id')::uuid;
  if receipt_supplier is not null and not exists (
    select 1 from public.suppliers s
    where s.company_id=cid and s.id=receipt_supplier and s.name=p_data->'receipt'->>'supplier'
  ) then raise exception 'Receipt supplier is unavailable or has changed'; end if;
  insert into public.receipts(id,company_id,created_by,receipt,items,notes,payload)
    values(p_id,cid,auth.uid(),p_data->'receipt',p_data->'items',left(coalesce(p_data->>'notes',''),2000),p_data);
  for item in select value from jsonb_array_elements(p_data->'items') loop
    qty := (item->>'quantity')::numeric; unit_name := item->>'unit'; received := (item->>'received_date')::date; expires := (item->>'expiry_date')::date;
    if qty is null or qty<=0 or qty>1000000000 or received is null or expires is null or received>today or received<purchase or expires<received
       or (item->>'unit_price')::numeric is null or (item->>'unit_price')::numeric<0 then raise exception 'Invalid receipt item quantity, price, or dates'; end if;
    if receipt_supplier is null then
      insert into public.suppliers(company_id,name) values(cid,trim(item->>'supplier'))
        on conflict(company_id,name) do update set name=excluded.name returning id into sid;
    else
      sid := receipt_supplier;
      if (item->>'supplier') is distinct from (p_data->'receipt'->>'supplier')
        then raise exception 'Receipt item supplier does not match the selected supplier'; end if;
    end if;

    iid := (item->>'ingredient_id')::uuid;
    if iid is null then
      insert into public.ingredients(company_id,supplier_id,name,unit) values(cid,sid,trim(item->>'ingredient_name'),unit_name)
        on conflict(company_id,name,unit,supplier_id) do update set name=excluded.name returning id into iid;
    elsif not exists (
      select 1 from public.ingredients i
      where i.company_id=cid and i.id=iid and i.kind='raw' and i.supplier_id is not null
        and i.name=item->>'ingredient_name' and i.unit=unit_name
    ) then raise exception 'Receipt ingredient is unavailable or its name or unit has changed'; end if;

    alias_name := lower(trim(regexp_replace(item->>'receipt_item_name','[[:space:]]+',' ','g')));
    if alias_name <> '' then
      insert into public.receipt_ingredient_aliases(company_id,supplier_id,receipt_item_name,ingredient_id)
        values(cid,sid,alias_name,iid)
        on conflict(company_id,supplier_id,receipt_item_name) do update set ingredient_id=excluded.ingredient_id;
    end if;

    insert into public.ingredient_batches(company_id,ingredient_id,receipt_id,quantity,unit_price,received_date,expiry_date)
      values(cid,iid,p_id,qty,(item->>'unit_price')::numeric,received,expires) returning id into bid;
    insert into public.stock_movements(company_id,ingredient_id,batch_id,receipt_id,quantity,reason,created_by)
      values(cid,iid,bid,p_id,qty,'receipt',auth.uid());
    if item ? 'conversion' then
      perform public.ks_prepare_split(gen_random_uuid(),
        (item->'conversion') || jsonb_build_object('sourceIngredientId',iid,'sourceBatchId',bid));
    end if;
  end loop;
  return p_id;
end $$;

create or replace function public.ks_save_ingredient(p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true); iid uuid := coalesce((p_data->>'id')::uuid,gen_random_uuid()); existing public.ingredients;
  qty numeric := (p_data->>'currentStock')::numeric; balance numeric; bid uuid; b public.ingredient_batches; remaining numeric; taken numeric;
begin
  perform 1 from public.companies where id=cid for update;
  select * into existing from public.ingredients where id=iid;
  if existing.id is not null and existing.company_id<>cid then raise exception 'Ingredient not found' using errcode='42501'; end if;
  if existing.kind='prepared' then raise exception 'Use Kitchen preparation to update prepared stock'; end if;
  if existing.kind='raw' and existing.supplier_id is null and existing.unit like 'part (%)' then
    raise exception 'Use Stock & expiry to manage converted raw stock';
  end if;
  if qty is null or qty<0 or qty>1000000000 then raise exception 'Invalid stock quantity'; end if;
  insert into public.ingredients(id,company_id,supplier_id,name,unit,unit_amount,minimum_stock)
    values(iid,cid,(p_data->>'supplierId')::uuid,trim(p_data->>'name'),p_data->>'unit',(p_data->>'unitAmount')::numeric,(p_data->>'minimumStock')::numeric)
    on conflict(id) do update set name=excluded.name,supplier_id=excluded.supplier_id,unit=excluded.unit,unit_amount=excluded.unit_amount,minimum_stock=excluded.minimum_stock;
  if existing.id is null then
    if qty>0 then
      insert into public.ingredient_batches(company_id,ingredient_id,quantity) values(cid,iid,qty) returning id into bid;
      insert into public.stock_movements(company_id,ingredient_id,batch_id,quantity,reason,created_by) values(cid,iid,bid,qty,'opening',auth.uid());
    end if;
  else
    select coalesce(sum(quantity),0) into balance from public.ingredient_batches where ingredient_id=iid;
    if qty>balance then
      insert into public.ingredient_batches(company_id,ingredient_id,quantity) values(cid,iid,qty-balance) returning id into bid;
      insert into public.stock_movements(company_id,ingredient_id,batch_id,quantity,reason,created_by) values(cid,iid,bid,qty-balance,'opening',auth.uid());
    elsif qty<balance then
      remaining := balance-qty;
      for b in select * from public.ingredient_batches where company_id=cid and ingredient_id=iid and quantity>0
        order by expiry_date nulls last,received_date,id for update loop
        taken := least(remaining,b.quantity);
        update public.ingredient_batches set quantity=quantity-taken where id=b.id;
        insert into public.stock_movements(company_id,ingredient_id,batch_id,quantity,reason,created_by) values(cid,iid,b.id,-taken,'waste',auth.uid());
        remaining := remaining-taken;
        exit when remaining=0;
      end loop;
    end if;
  end if;
  return iid;
end $$;

create or replace function public.ks_record_waste(p_id uuid,p_quantity numeric,p_request_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(); b public.ingredient_batches; old public.stock_movements;
begin
  perform 1 from public.companies where id=cid for update;
  if p_request_id is null then raise exception 'Waste request ID is required'; end if;
  select * into old from public.stock_movements where id=p_request_id;
  if old.id is not null then
    if old.company_id<>cid or old.batch_id<>p_id or old.quantity<>-p_quantity or old.reason<>'waste' then raise exception 'Waste request ID already used'; end if;
    return;
  end if;
  select * into b from public.ingredient_batches where id=p_id and company_id=cid for update;
  if b.id is null or p_quantity is null or p_quantity<=0 or p_quantity>b.quantity then raise exception 'Invalid waste quantity'; end if;
  if exists (select 1 from public.ingredients i
    where i.id=b.ingredient_id and i.company_id=cid and i.kind='prepared') then
    raise exception 'Record prepared waste with a reason in Kitchen preparation';
  end if;
  update public.ingredient_batches set quantity=quantity-p_quantity where id=b.id;
  insert into public.stock_movements(id,company_id,ingredient_id,batch_id,quantity,reason,created_by) values(p_request_id,cid,b.ingredient_id,b.id,-p_quantity,'waste',auth.uid());
end $$;

create or replace function public.ks_workspace() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company(); result jsonb; split_presets jsonb := '[]'::jsonb;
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
    'orders',coalesce((select jsonb_agg(
      private.order_json(o) || jsonb_build_object(
        'handledBy',o.handled_by,
        'handledByName',private.staff_display_name(o.handled_by),
        'readyBy',o.ready_by,
        'readyByName',private.staff_display_name(o.ready_by),
        'completedBy',o.completed_by,
        'completedByName',private.staff_display_name(o.completed_by)
      ) order by o.created_at desc
    ) from workspace_orders o),'[]'::jsonb),
    'batches',coalesce((select jsonb_agg(to_jsonb(b)) from public.ingredient_batches b where company_id=cid and quantity>0),'[]'::jsonb),
    'employees',case when private.is_owner() then coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,'name',p.full_name,'email',u.email,'role',m.role,'active',m.active)) from public.company_memberships m join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id where m.company_id=cid),'[]'::jsonb) else '[]'::jsonb end
  ) into result;
  if to_regclass('public.preparation_split_presets') is not null then
    execute $sql$
      select coalesce(
        jsonb_agg(jsonb_build_object('sourceIngredientId',p.source_ingredient_id,'parts',p.parts)),
        '[]'::jsonb
      )
      from public.preparation_split_presets p
      where p.company_id = $1
    $sql$ into split_presets using cid;
  end if;
  result := result || jsonb_build_object(
    'preparationRecipes',coalesce((select jsonb_agg(jsonb_build_object('componentId',r.component_id,'ingredientId',r.ingredient_id,'quantity',r.quantity)) from public.preparation_recipes r where company_id=cid),'[]'::jsonb),
    'preparations',coalesce((select jsonb_agg(to_jsonb(x)-'payload') from (select p.*,pr.full_name as staff_name from public.preparation_runs p left join public.profiles pr on pr.id=p.created_by where p.company_id=cid and not (p.payload ? 'splitRunId') order by p.created_at desc limit 100) x),'[]'::jsonb),
    'preparedBatches',coalesce((select jsonb_agg(to_jsonb(b) order by b.use_by,b.id) from public.ingredient_batches b join public.ingredients i on i.id=b.ingredient_id where b.company_id=cid and i.kind='prepared'),'[]'::jsonb),
    'preparationMovements',coalesce((select jsonb_agg(to_jsonb(x)) from (select s.*,p.full_name as staff_name from public.stock_movements s join public.ingredients i on i.id=s.ingredient_id left join public.profiles p on p.id=s.created_by where s.company_id=cid and ((s.preparation_id is not null and not exists (select 1 from public.preparation_runs p where p.id=s.preparation_id and p.payload ? 'splitRunId')) or (i.kind='prepared' and s.reason in ('waste','correction'))) order by s.created_at desc,s.id desc limit 300) x),'[]'::jsonb),
    'splitPresets',coalesce(split_presets,'[]'::jsonb));
  return result;
end $$;

notify pgrst, 'reload schema';
commit;
