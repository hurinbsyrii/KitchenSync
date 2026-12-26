begin;

create table if not exists public.support_feedback (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  sender_name text not null default 'User',
  sender_role text not null default 'owner',
  category text not null default 'Support' check (category in ('Support', 'Bug', 'Performance', 'Feature')),
  message text not null check (length(trim(message)) between 1 and 2000),
  status text not null default 'open' check (status in ('open', 'progress', 'resolved')),
  admin_reply text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists support_feedback_status_created
  on public.support_feedback(status, created_at desc);

alter table public.support_feedback enable row level security;

revoke all on public.support_feedback from public, anon, authenticated;
grant select, insert on public.support_feedback to authenticated;

create policy support_feedback_own_read
  on public.support_feedback for select to authenticated
  using (user_id = (select auth.uid()));

create policy support_feedback_own_insert
  on public.support_feedback for insert to authenticated
  with check (user_id = (select auth.uid()));

commit;
