begin;

create table private.expiry_preferences (
  company_id uuid primary key references public.companies(id) on delete cascade,
  daily boolean not null default true,
  prepared boolean not null default false,
  employees boolean not null default false
);

create function public.ks_expiry_preferences() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid := private.require_company(true);
begin
  return (select jsonb_build_object('daily',coalesce(p.daily,true),
    'prepared',coalesce(p.prepared,false),'employees',coalesce(p.employees,false))
    from public.companies c left join private.expiry_preferences p on p.company_id=c.id
    where c.id=cid);
end $$;

create function public.ks_set_expiry_preferences(p_daily boolean,p_prepared boolean,p_employees boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into private.expiry_preferences(company_id,daily,prepared,employees)
    values(private.require_company(true),p_daily,p_prepared,p_employees)
  on conflict(company_id) do update set daily=excluded.daily,
    prepared=excluded.prepared,employees=excluded.employees;
end $$;
revoke all on function public.ks_expiry_preferences(),public.ks_set_expiry_preferences(boolean,boolean,boolean) from public,anon;
grant execute on function public.ks_expiry_preferences(),public.ks_set_expiry_preferences(boolean,boolean,boolean) to authenticated;

create table private.expiry_deliveries (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder text not null,
  provider_id text not null,
  sent_at timestamptz not null default now(),
  primary key(company_id,user_id,reminder)
);

-- Only the background worker may resolve recipients or record delivery.
create function public.ks_expiry_companies(p_daily boolean) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select c.id from public.companies c
  left join private.expiry_preferences p on p.company_id=c.id
  where (case when p_daily then coalesce(p.daily,true) else coalesce(p.prepared,false) end)
    and exists(select 1 from public.ingredient_batches b where b.company_id=c.id
      and b.quantity > 0 and (b.expiry_date is not null or b.use_by is not null))
  order by c.id
$$;

create function public.ks_expiry_snapshot(p_company uuid, p_daily boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', c.name, 'batches', (
    select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'ingredient_id',i.id,
      'name',i.name,'unit',i.unit,'quantity',b.quantity,'received_date',b.received_date,
      'expiry_date',b.expiry_date,'use_by',b.use_by) order by b.id),'[]')
    from public.ingredient_batches b join public.ingredients i
      on i.company_id=b.company_id and i.id=b.ingredient_id
    where b.company_id=c.id and b.quantity>0
      and (b.expiry_date is not null or b.use_by is not null)
  ), 'recipients', (
    select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,
      'sent',array(select d.reminder from private.expiry_deliveries d
        where d.company_id=c.id and d.user_id=m.user_id and d.sent_at > now()-interval '10 days')
    ) order by m.user_id),'[]')
    from public.company_memberships m join auth.users u on u.id=m.user_id
    where m.company_id=c.id and m.active and (m.role='owner' or p.employees)
      and u.email_confirmed_at is not null and nullif(u.email,'') is not null
  ))
  from public.companies c left join private.expiry_preferences p on p.company_id=c.id
  where c.id=p_company and (case when p_daily then coalesce(p.daily,true) else coalesce(p.prepared,false) end)
$$;

create function public.ks_record_expiry_delivery(p_company uuid,p_user uuid,p_keys text[],p_provider text)
returns void language sql security definer set search_path = '' as $$
  insert into private.expiry_deliveries(company_id,user_id,reminder,provider_id)
  select p_company,p_user,k,p_provider from unnest(p_keys) k
  on conflict do nothing
$$;
revoke all on function public.ks_expiry_companies(boolean),public.ks_expiry_snapshot(uuid,boolean),
  public.ks_record_expiry_delivery(uuid,uuid,text[],text) from public,anon,authenticated;
do $$
begin
  if exists(select 1 from pg_roles where rolname='service_role') then
    grant execute on function public.ks_expiry_companies(boolean),public.ks_expiry_snapshot(uuid,boolean),
      public.ks_record_expiry_delivery(uuid,uuid,text[],text) to service_role;
  end if;
end $$;
commit;
