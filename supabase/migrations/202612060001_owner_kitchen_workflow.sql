begin;

-- Let both account roles use the same kitchen tracking workflow.
create or replace function private.require_trace_employee() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare cid uuid;
begin
  select company_id into cid from public.company_memberships
    where user_id = auth.uid() and active and role in ('owner','employee');
  if cid is null then
    raise exception 'Trace Orders is available to workspace members only' using errcode = '42501';
  end if;
  return cid;
end $$;

drop policy if exists trace_actions_employee_read on public.trace_order_actions;
create policy trace_actions_workspace_read on public.trace_order_actions
  for select to authenticated using (
    exists (select 1 from public.company_memberships m
      where m.user_id = (select auth.uid()) and m.active
        and m.role in ('owner','employee')
        and m.company_id = trace_order_actions.company_id)
  );

notify pgrst, 'reload schema';
commit;
