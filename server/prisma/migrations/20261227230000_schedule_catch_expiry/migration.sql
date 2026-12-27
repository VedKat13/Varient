CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

SELECT cron.schedule(
  'varient-catch-expiry',
  '* * * * *',
  'DELETE FROM public.catch_items WHERE expires_at <= now()'
);
