CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
ALTER FUNCTION public.simulate_payment_authorization(uuid, text, text) SET search_path TO 'public','extensions','pg_temp';