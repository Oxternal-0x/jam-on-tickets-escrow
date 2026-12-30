-- Harden SECURITY DEFINER trigger functions: they don't need EXECUTE grants
-- because triggers fire in the row event context regardless of caller EXECUTE
-- privilege. Removing EXECUTE eliminates the ability for anon/authenticated
-- roles to invoke these internal helpers directly via RPC.

REVOKE EXECUTE ON FUNCTION public.disputes_guard_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.disputes_guard_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.event_requests_guard_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.event_requests_guard_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.listings_guard_seller_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.listings_guard_seller_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- calc_transaction_amounts and reservation_duration_seconds are pure
-- fee/timing helpers exposed for anonymous price previews. They only read
-- non-sensitive rows from platform_settings via SECURITY DEFINER. Restrict
-- to authenticated to remove anonymous exposure.
REVOKE EXECUTE ON FUNCTION public.calc_transaction_amounts(numeric, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.reservation_duration_seconds() FROM PUBLIC, anon;