begin;

create table public.receipt_ingredient_aliases (
  company_id uuid not null,
  supplier_id uuid not null,
  receipt_item_name text not null check (length(receipt_item_name) between 1 and 300),
  ingredient_id uuid not null,
  primary key(company_id,supplier_id,receipt_item_name),
  foreign key(company_id,supplier_id) references public.suppliers(company_id,id) on delete cascade,
  foreign key(company_id,ingredient_id) references public.ingredients(company_id,id) on delete cascade
);
create index receipt_ingredient_aliases_ingredient
  on public.receipt_ingredient_aliases(company_id,ingredient_id);
alter table public.receipt_ingredient_aliases enable row level security;
revoke all on public.receipt_ingredient_aliases from public, anon, authenticated;

create function public.ks_receipt_aliases() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('supplierId',a.supplier_id,'receiptItemName',a.receipt_item_name,'ingredientId',a.ingredient_id))
    from public.receipt_ingredient_aliases a where a.company_id=cid
  ),'[]'::jsonb);
end $$;
revoke all on function public.ks_receipt_aliases() from public, anon;
grant execute on function public.ks_receipt_aliases() to authenticated;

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
      where i.company_id=cid and i.id=iid and i.name=item->>'ingredient_name' and i.unit=unit_name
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
  end loop;
  return p_id;
end $$;

commit;
