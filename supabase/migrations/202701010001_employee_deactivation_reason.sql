begin;

alter table public.company_memberships
  add column if not exists deactivation_reason text not null default '',
  add column if not exists deactivated_at timestamptz;

commit;
