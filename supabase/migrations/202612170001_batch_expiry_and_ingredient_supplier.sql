begin;

create function private.lock_ingredient_supplier()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.supplier_id is distinct from old.supplier_id then
    raise exception 'The supplier is fixed after the ingredient is created';
  end if;
  return new;
end $$;
revoke all on function private.lock_ingredient_supplier() from public;

create trigger ingredient_supplier_locked
before update of supplier_id on public.ingredients
for each row execute function private.lock_ingredient_supplier();

create function public.ks_record_batch_expiry(p_batch_id uuid, p_expiry_date date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  cid uuid := private.require_company();
  batch public.ingredient_batches;
  family_id uuid;
begin
  perform 1 from public.companies where id = cid for update;
  select b.* into batch from public.ingredient_batches b
    join public.ingredients i on i.company_id = b.company_id and i.id = b.ingredient_id
    where b.id = p_batch_id and b.company_id = cid and i.kind = 'raw';
  if batch.id is null then
    raise exception 'Stock batch not found';
  end if;
  if p_expiry_date is null or not isfinite(p_expiry_date) or p_expiry_date < batch.received_date then
    raise exception 'Use an expiry date on or after receipt';
  end if;
  if batch.expiry_date = p_expiry_date then return; end if;
  if batch.expiry_date is not null or batch.use_by is not null or batch.quantity <= 0 then
    raise exception 'This batch no longer has stock with a missing expiry date';
  end if;

  -- Keep undated pieces with their delivery. A child shown separately from a
  -- dated, in-stock parent gets its own date.
  family_id := batch.id;
  if batch.source_batch_id is not null and exists (
    select 1 from public.ingredient_batches parent
    where parent.id = batch.source_batch_id and parent.company_id = cid
      and (parent.quantity = 0 or (parent.expiry_date is null and parent.use_by is null))
  ) then
    family_id := batch.source_batch_id;
  end if;

  update public.ingredient_batches
    set expiry_date = p_expiry_date
    where company_id = cid and (id = family_id or source_batch_id = family_id)
      and expiry_date is null and use_by is null;
exception when check_violation then
  raise exception 'Use an expiry date on or after receipt';
end $$;
revoke all on function public.ks_record_batch_expiry(uuid,date) from public,anon,authenticated;
grant execute on function public.ks_record_batch_expiry(uuid,date) to authenticated;

commit;
