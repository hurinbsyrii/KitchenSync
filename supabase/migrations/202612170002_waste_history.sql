begin;

create function public.ks_dispose_expired_batch(p_batch_id uuid, p_request_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  cid uuid := private.require_company();
  batch public.ingredient_batches;
  previous public.stock_movements;
begin
  if p_request_id is null then raise exception 'Waste request ID is required'; end if;
  perform 1 from public.companies where id = cid for update;
  select * into previous from public.stock_movements where id = p_request_id;
  if previous.id is not null then
    if previous.company_id <> cid or previous.batch_id is distinct from p_batch_id
      or previous.reason <> 'waste' or previous.note <> 'Expired' then
      raise exception 'Waste request ID already used';
    end if;
    return true;
  end if;
  select * into batch from public.ingredient_batches where id = p_batch_id and company_id = cid for update;
  if batch.id is null or batch.quantity <= 0 or not (
    coalesce(batch.expiry_date < (now() at time zone 'Asia/Kuala_Lumpur')::date, false)
    or coalesce(batch.use_by <= now(), false)
  ) then return false; end if;

  if exists (select 1 from public.ingredients where company_id = cid and id = batch.ingredient_id and kind = 'prepared') then
    perform public.ks_adjust_prepared_batch(p_request_id,
      jsonb_build_object('batchId', batch.id, 'quantity', 0, 'reason', 'waste', 'note', 'Expired'));
  else
    update public.ingredient_batches set quantity = 0 where id = batch.id and company_id = cid;
    insert into public.stock_movements(id, company_id, ingredient_id, batch_id, quantity, reason, note, created_by)
      values(p_request_id, cid, batch.ingredient_id, batch.id, -batch.quantity, 'waste', 'Expired', auth.uid());
  end if;
  return true;
end $$;

create function public.ks_waste_history(p_page integer default 1)
returns table (
  id uuid, ingredient_name text, batch_id uuid, quantity numeric, unit text,
  reason text, recorded_at timestamptz, recorded_by text
)
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid := private.require_company();
begin
  return query
    select m.id, i.name, m.batch_id, -m.quantity, i.unit,
      case when m.note = 'Expired stock' then 'Expired' else nullif(trim(m.note), '') end,
      m.created_at, nullif(trim(p.full_name), '')
    from public.stock_movements m
    join public.ingredients i on i.company_id = m.company_id and i.id = m.ingredient_id
    left join public.profiles p on p.id = m.created_by
    where m.company_id = cid and m.reason = 'waste' and m.quantity < 0
    order by m.created_at desc, m.id desc
    limit 26 offset (greatest(coalesce(p_page, 1), 1)::bigint - 1) * 25;
end $$;

revoke all on function public.ks_dispose_expired_batch(uuid,uuid), public.ks_waste_history(integer) from public,anon,authenticated;
grant execute on function public.ks_dispose_expired_batch(uuid,uuid), public.ks_waste_history(integer) to authenticated;

commit;
