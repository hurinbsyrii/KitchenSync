begin;

-- Supabase stores Telegram's allowlisted phone claims under custom_claims. Its
-- top-level phone_verified is always false for custom providers.

-- Retire the previous capability for invoices, reviews and history at the
-- same instant as assigning ownership. Preserve the non-null order source.
create or replace function public.ks_claim_customer_orders(p_guest_key text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  customer uuid := auth.uid();
  claimed integer;
begin
  if customer is null or not exists (
    select 1 from auth.identities i
    where i.user_id = customer and i.provider='custom:telegram'
      and i.identity_data->'custom_claims'->>'phone_number'
        ~ '^[+]?60(11[0-9]{8}|1[02346789][0-9]{7})$'
      and coalesce(i.identity_data->'custom_claims'->>'phone_number_verified','true')='true'
  ) then raise exception 'Verify your mobile number with Telegram first' using errcode = '42501'; end if;
  if p_guest_key is null or p_guest_key !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid customer visit';
  end if;
  update public.orders
  set customer_id = customer,
      guest_key = encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex')
  where customer_id is null and guest_key = p_guest_key;
  get diagnostics claimed = row_count;
  return claimed;
end $$;

revoke all on function public.ks_claim_customer_orders(text) from public, anon;
grant execute on function public.ks_claim_customer_orders(text) to authenticated;
commit;
