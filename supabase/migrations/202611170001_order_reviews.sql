begin;

create table public.order_reviews (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  order_id uuid not null unique,
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (length(trim(comment)) between 1 and 1000),
  created_at timestamptz not null default now(),
  foreign key (company_id, order_id)
    references public.orders(company_id, id) on delete cascade
);

create index order_reviews_company_date
  on public.order_reviews(company_id, created_at desc);

alter table public.order_reviews enable row level security;
revoke all on public.order_reviews from public, anon, authenticated;

-- Customer access will require a separate function that verifies ownership
-- of a completed order before inserting or reading a review.

commit;
