
-- === Batch B: revoke broad EXECUTE and re-grant precisely ===

-- Internal helpers: revoke from every app role. Only postgres/service_role may call.
REVOKE EXECUTE ON FUNCTION public._process_payment_event(text, public.payment_intents) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.simulate_seller_transfer(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ensure_demo_payment_account(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.auto_complete_transactions(integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_reserved_transactions(integer) FROM PUBLIC, anon, authenticated;

-- Trigger / generated-column functions: no direct execution needed.
REVOKE EXECUTE ON FUNCTION public.events_search_vector(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.listings_guard_seller_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.listings_guard_seller_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.messages_prevent_tampering() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- RLS helper: no anonymous role probing.
REVOKE EXECUTE ON FUNCTION public.is_tx_participant(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_tx_participant(uuid, uuid) TO authenticated, service_role;

-- Authenticated-user RPCs: revoke anon, grant authenticated + service_role.
DO $$
DECLARE fn text;
BEGIN
  FOR fn IN
    SELECT unnest(ARRAY[
      'public.accept_ticket_delivery(uuid)',
      'public.cancel_listing(uuid)',
      'public.cancel_reserved_transaction(uuid)',
      'public.create_payment_intent(uuid, text)',
      'public.delete_draft_listing(uuid)',
      'public.ensure_transaction_conversation(uuid)',
      'public.finalize_ticket_delivery(uuid, text, text, text, bigint, text)',
      'public.mark_conversation_read(uuid)',
      'public.open_dispute(uuid, text, text, text, text, numeric, jsonb)',
      'public.record_delivery_access(uuid)',
      'public.record_external_transfer_delivery(uuid, text, text)',
      'public.reply_to_review(uuid, text)',
      'public.reserve_listing(uuid, integer, text)',
      'public.send_transaction_message(uuid, text, text, text, text, bigint, text)',
      'public.simulate_payment_authorization(uuid, text, text)',
      'public.start_ticket_delivery(uuid)',
      'public.submit_listing(uuid)',
      'public.submit_review(uuid, integer, text)',
      -- staff-only (guarded by is_staff inside function body)
      'public.mark_transaction_protected_for_testing(uuid)',
      'public.moderate_event_request(uuid, text, text, text, uuid, jsonb)',
      'public.moderate_listing(uuid, text, text, text)',
      'public.resolve_dispute(uuid, text, text, numeric)',
      'public.set_evidence_review(uuid, public.evidence_review_status, text)',
      'public.simulate_refund(uuid, text)'
    ])
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', fn);
  END LOOP;
END $$;

-- Public-safe utilities: reads platform_settings, no PII, no mutation. Keep anon.
GRANT EXECUTE ON FUNCTION public.calc_transaction_amounts(numeric, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reservation_duration_seconds() TO anon, authenticated, service_role;

-- === Pin safer search_path on every application function ===
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid, n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proowner = (SELECT oid FROM pg_roles WHERE rolname = 'postgres')
  LOOP
    EXECUTE format('ALTER FUNCTION %I.%I(%s) SET search_path = public, pg_temp',
      r.nspname, r.proname, r.args);
  END LOOP;
END $$;

-- === Default privileges: do NOT auto-grant EXECUTE on future public functions to anon/authenticated ===
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM authenticated;
