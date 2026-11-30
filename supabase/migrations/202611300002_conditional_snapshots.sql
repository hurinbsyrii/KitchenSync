begin;

create function public.ks_read_snapshot(p_kind text, p_revision text) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  payload jsonb;
  revision text;
begin
  case p_kind
    when 'catalog' then payload := public.ks_catalog();
    when 'workspace' then payload := public.ks_workspace();
    when 'trace-orders' then
      payload := jsonb_build_object(
        'traced', public.ks_trace_orders(),
        'orders', public.ks_workspace()->'orders'
      );
    else raise exception 'Unknown snapshot';
  end case;

  revision := encode(sha256(convert_to(payload::text, 'UTF8')), 'hex');
  if revision = p_revision then
    return jsonb_build_object('revision', revision);
  end if;
  return jsonb_build_object('revision', revision, 'data', payload);
end $$;

revoke all on function public.ks_read_snapshot(text,text) from public,anon,authenticated;
grant execute on function public.ks_read_snapshot(text,text) to anon,authenticated;

notify pgrst, 'reload schema';
commit;
