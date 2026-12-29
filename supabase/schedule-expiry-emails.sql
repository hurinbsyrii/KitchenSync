-- Schedule expiry emails with Supabase Cron. Run in the SQL Editor after
-- deploying. Not a migration: replace both values below for your project.
-- Safe to run again, for example after changing the secret.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
declare
  app_url text := 'https://YOUR-HOST';
  cron_secret text := 'YOUR-CRON-SECRET';
  existing uuid;
begin
  if app_url like '%YOUR-HOST%' or cron_secret = 'YOUR-CRON-SECRET' then
    raise exception 'Replace the app URL and cron secret first';
  end if;
  select id into existing from vault.secrets where name = 'ks_cron_secret';
  if existing is null then
    perform vault.create_secret(cron_secret, 'ks_cron_secret');
  else
    perform vault.update_secret(existing, cron_secret);
  end if;

  -- 08:00 in Malaysia is 00:00 UTC. The later runs only retry failures,
  -- because reminders that were already sent are skipped.
  perform cron.schedule('ks-expiry-daily', '0,20,40 0 * * *', format(
    $job$select net.http_post(
      url := %L,
      headers := jsonb_build_object('Authorization', 'Bearer ' ||
        (select decrypted_secret from vault.decrypted_secrets where name = 'ks_cron_secret')),
      timeout_milliseconds := 60000)$job$,
    app_url || '/api/cron/expiry?kind=daily'));
  perform cron.schedule('ks-expiry-prepared', '*/15 * * * *', format(
    $job$select net.http_post(
      url := %L,
      headers := jsonb_build_object('Authorization', 'Bearer ' ||
        (select decrypted_secret from vault.decrypted_secrets where name = 'ks_cron_secret')),
      timeout_milliseconds := 60000)$job$,
    app_url || '/api/cron/expiry?kind=prepared'));
end $$;

select jobname, schedule, active from cron.job where jobname like 'ks-expiry-%';
