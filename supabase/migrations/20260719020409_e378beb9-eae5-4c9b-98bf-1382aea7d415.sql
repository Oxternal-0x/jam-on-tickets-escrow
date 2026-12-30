
-- 1. Enum values
ALTER TYPE public.transaction_status ADD VALUE IF NOT EXISTS 'payment_authorizing';
ALTER TYPE public.transaction_status ADD VALUE IF NOT EXISTS 'payment_failed';

-- 2. Platform settings for demo payments
INSERT INTO public.platform_settings (key, value)
VALUES ('demo_payments', jsonb_build_object(
  'authorization_window_seconds', 900,
  'auto_capture', true,
  'default_scenario', 'authorize_success'
))
ON CONFLICT (key) DO NOTHING;

-- 3. Provider-neutral tables ---------------------------------------------------

CREATE TABLE IF NOT EXISTS public.payment_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'demo',
  provider_reference text,
  account_type text NOT NULL DEFAULT 'buyer_and_seller',
  status text NOT NULL DEFAULT 'demo_ready',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);
GRANT SELECT ON public.payment_accounts TO authenticated;
GRANT ALL ON public.payment_accounts TO service_role;
ALTER TABLE public.payment_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payment_accounts_owner_read" ON public.payment_accounts
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_staff(auth.uid()));
CREATE TRIGGER trg_payment_accounts_updated BEFORE UPDATE ON public.payment_accounts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.payment_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  buyer_id uuid NOT NULL REFERENCES auth.users(id),
  provider text NOT NULL DEFAULT 'demo',
  provider_reference text,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'requires_action'
    CHECK (status IN ('requires_action','authorizing','authorized','captured','failed','cancelled','expired','refunded')),
  failure_code text,
  failure_reason text,
  idempotency_key text NOT NULL,
  expires_at timestamptz,
  authorized_at timestamptz,
  captured_at timestamptz,
  failed_at timestamptz,
  cancelled_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pi_active_per_tx
  ON public.payment_intents (transaction_id)
  WHERE status IN ('requires_action','authorizing','authorized','captured');
CREATE UNIQUE INDEX IF NOT EXISTS ux_pi_idem
  ON public.payment_intents (buyer_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_pi_tx ON public.payment_intents (transaction_id);
GRANT SELECT ON public.payment_intents TO authenticated;
GRANT ALL ON public.payment_intents TO service_role;
ALTER TABLE public.payment_intents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pi_participants_read" ON public.payment_intents
  FOR SELECT TO authenticated
  USING (
    public.is_staff(auth.uid())
    OR EXISTS (SELECT 1 FROM public.transactions t
               WHERE t.id = payment_intents.transaction_id
               AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid()))
  );
CREATE TRIGGER trg_pi_updated BEFORE UPDATE ON public.payment_intents
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_id uuid REFERENCES public.payment_intents(id) ON DELETE CASCADE,
  transaction_id uuid REFERENCES public.transactions(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'demo',
  provider_event_id text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  signature text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_error text,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX IF NOT EXISTS idx_pe_intent ON public.payment_events (intent_id);
GRANT SELECT ON public.payment_events TO authenticated;
GRANT ALL ON public.payment_events TO service_role;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pe_staff_read" ON public.payment_events
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  intent_id uuid REFERENCES public.payment_intents(id) ON DELETE SET NULL,
  provider text NOT NULL DEFAULT 'demo',
  provider_reference text,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  reason text,
  status text NOT NULL DEFAULT 'succeeded'
    CHECK (status IN ('pending','succeeded','failed')),
  failure_reason text,
  reconciliation_status text NOT NULL DEFAULT 'reconciled',
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_refunds_tx ON public.refunds (transaction_id);
GRANT SELECT ON public.refunds TO authenticated;
GRANT ALL ON public.refunds TO service_role;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "refunds_participants_read" ON public.refunds
  FOR SELECT TO authenticated
  USING (
    public.is_staff(auth.uid())
    OR EXISTS (SELECT 1 FROM public.transactions t
               WHERE t.id = refunds.transaction_id
               AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid()))
  );

CREATE TABLE IF NOT EXISTS public.seller_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  seller_id uuid NOT NULL REFERENCES auth.users(id),
  provider text NOT NULL DEFAULT 'demo',
  provider_reference text,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','succeeded','failed','reversed')),
  failure_reason text,
  reconciliation_status text NOT NULL DEFAULT 'pending',
  payout_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_st_seller ON public.seller_transfers (seller_id);
GRANT SELECT ON public.seller_transfers TO authenticated;
GRANT ALL ON public.seller_transfers TO service_role;
ALTER TABLE public.seller_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "st_participants_read" ON public.seller_transfers
  FOR SELECT TO authenticated
  USING (
    public.is_staff(auth.uid())
    OR EXISTS (SELECT 1 FROM public.transactions t
               WHERE t.id = seller_transfers.transaction_id
               AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid()))
  );

CREATE TABLE IF NOT EXISTS public.payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES auth.users(id),
  provider text NOT NULL DEFAULT 'demo',
  provider_reference text,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','failed')),
  reconciliation_status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
GRANT SELECT ON public.payouts TO authenticated;
GRANT ALL ON public.payouts TO service_role;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payouts_owner_read" ON public.payouts
  FOR SELECT TO authenticated
  USING (seller_id = auth.uid() OR public.is_staff(auth.uid()));

-- 4. RPCs ----------------------------------------------------------------------

-- Ensure a demo payment account row exists for a user (idempotent).
CREATE OR REPLACE FUNCTION public.ensure_demo_payment_account(_user_id uuid)
RETURNS public.payment_accounts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.payment_accounts;
BEGIN
  SELECT * INTO a FROM public.payment_accounts WHERE user_id = _user_id AND provider = 'demo';
  IF NOT FOUND THEN
    INSERT INTO public.payment_accounts (user_id, provider, provider_reference, status)
    VALUES (_user_id, 'demo', 'demo_acct_' || replace(_user_id::text,'-',''), 'demo_ready')
    RETURNING * INTO a;
  END IF;
  RETURN a;
END $$;

-- Buyer starts a simulated payment authorization for a reserved transaction.
CREATE OR REPLACE FUNCTION public.create_payment_intent(_tx_id uuid, _idempotency_key text)
RETURNS public.payment_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  existing public.payment_intents;
  pi public.payment_intents;
  window_s int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _idempotency_key IS NULL OR length(btrim(_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'Idempotency key required';
  END IF;

  SELECT * INTO existing FROM public.payment_intents
    WHERE buyer_id = uid AND idempotency_key = _idempotency_key LIMIT 1;
  IF FOUND THEN RETURN existing; END IF;

  SELECT * INTO t FROM public.transactions WHERE id = _tx_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.buyer_id <> uid THEN RAISE EXCEPTION 'Only the buyer can pay'; END IF;
  IF t.status <> 'reserved' THEN
    RAISE EXCEPTION 'Payment can only start from reserved (current: %)', t.status;
  END IF;
  IF t.reservation_expires_at IS NOT NULL AND t.reservation_expires_at <= now() THEN
    RAISE EXCEPTION 'Reservation has expired';
  END IF;

  PERFORM public.ensure_demo_payment_account(uid);
  PERFORM public.ensure_demo_payment_account(t.seller_id);

  SELECT COALESCE((value->>'authorization_window_seconds')::int, 900) INTO window_s
    FROM public.platform_settings WHERE key = 'demo_payments';

  INSERT INTO public.payment_intents (
    transaction_id, buyer_id, provider, provider_reference,
    amount, currency, status, idempotency_key, expires_at,
    metadata
  ) VALUES (
    t.id, uid, 'demo', 'demo_pi_' || replace(gen_random_uuid()::text,'-',''),
    t.total, t.currency, 'authorizing', _idempotency_key,
    now() + make_interval(secs => window_s),
    jsonb_build_object('demo', true)
  ) RETURNING * INTO pi;

  UPDATE public.transactions SET
    status = 'payment_authorizing',
    payment_method = 'demo_simulation',
    escrow_provider = 'demo',
    escrow_reference = pi.provider_reference,
    updated_at = now()
  WHERE id = t.id;

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (t.id, uid, 'payment_intent_created', 'reserved', 'payment_authorizing',
    jsonb_build_object('intent_id', pi.id, 'amount', t.total, 'provider', 'demo', 'demo', true));

  RETURN pi;
END $$;

-- Ingest and process an internally-signed demo provider event. Idempotent.
CREATE OR REPLACE FUNCTION public._process_payment_event(_event_type text, _intent public.payment_intents)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t public.transactions;
  d_hours int;
  prev_status public.transaction_status;
  new_status public.transaction_status;
  restored int;
  new_listing_status public.listing_status;
BEGIN
  SELECT * INTO t FROM public.transactions WHERE id = _intent.transaction_id FOR UPDATE;
  prev_status := t.status;

  IF _event_type = 'payment_intent.authorized' THEN
    IF _intent.status NOT IN ('authorizing','requires_action') THEN RETURN; END IF;
    IF t.status <> 'payment_authorizing' THEN RETURN; END IF;

    SELECT COALESCE((value->>'seller_deadline_hours')::int, 2) INTO d_hours
      FROM public.platform_settings WHERE key = 'delivery';

    UPDATE public.payment_intents SET
      status = 'captured',
      authorized_at = now(),
      captured_at = now(),
      updated_at = now()
    WHERE id = _intent.id;

    new_status := 'awaiting_delivery';
    UPDATE public.transactions SET
      status = new_status,
      seller_delivery_deadline = now() + make_interval(hours => d_hours),
      reservation_expires_at = NULL,
      updated_at = now()
    WHERE id = t.id;

    INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
    VALUES (t.id, NULL, 'funds_protected_simulated', prev_status, 'funds_protected',
      jsonb_build_object('intent_id', _intent.id, 'demo', true));
    INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
    VALUES (t.id, NULL, 'awaiting_delivery_entered', 'funds_protected', 'awaiting_delivery',
      jsonb_build_object('intent_id', _intent.id, 'demo', true));

    PERFORM public.ensure_transaction_conversation(t.id);
    INSERT INTO public.messages (conversation_id, sender_id, body, message_type)
    SELECT id, NULL,
      'Simulated payment authorized. Protected funds simulation active — no real payment has occurred. Seller must deliver before the deadline.',
      'system'
    FROM public.conversations WHERE transaction_id = t.id;

    INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
      (t.buyer_id, 'payment_authorized', 'Simulated payment authorized',
        'Protected funds simulation is active. Awaiting seller delivery.',
        '/transactions/' || t.id::text),
      (t.seller_id, 'awaiting_delivery', 'Delivery required (simulated protection)',
        'A simulated protected transaction is awaiting delivery. No real funds have been collected.',
        '/transactions/' || t.id::text);

  ELSIF _event_type IN ('payment_intent.failed','payment_intent.cancelled','payment_intent.expired') THEN
    IF _intent.status IN ('failed','cancelled','expired','refunded') THEN RETURN; END IF;
    IF t.status NOT IN ('payment_authorizing','reserved') THEN RETURN; END IF;

    UPDATE public.payment_intents SET
      status = CASE _event_type
        WHEN 'payment_intent.failed' THEN 'failed'
        WHEN 'payment_intent.cancelled' THEN 'cancelled'
        ELSE 'expired' END,
      failed_at = CASE WHEN _event_type = 'payment_intent.failed' THEN now() ELSE failed_at END,
      cancelled_at = CASE WHEN _event_type <> 'payment_intent.failed' THEN now() ELSE cancelled_at END,
      failure_code = CASE _event_type
        WHEN 'payment_intent.failed' THEN COALESCE(failure_code,'card_declined_simulated')
        WHEN 'payment_intent.cancelled' THEN 'buyer_cancelled_simulated'
        ELSE 'authorization_timeout_simulated' END,
      failure_reason = COALESCE(failure_reason,
        CASE _event_type
          WHEN 'payment_intent.failed' THEN 'Simulated authorization declined'
          WHEN 'payment_intent.cancelled' THEN 'Buyer cancelled simulated payment'
          ELSE 'Simulated authorization window expired' END),
      updated_at = now()
    WHERE id = _intent.id;

    -- Restore inventory
    SELECT quantity_available INTO restored FROM public.listings WHERE id = t.listing_id FOR UPDATE;
    UPDATE public.listings SET
      quantity_available = quantity_available + t.quantity,
      status = CASE WHEN status = 'reserved'::listing_status AND (quantity_available + t.quantity) > 0
                    THEN 'active'::listing_status ELSE status END,
      updated_at = now()
    WHERE id = t.listing_id;
    SELECT status INTO new_listing_status FROM public.listings WHERE id = t.listing_id;

    new_status := CASE WHEN _event_type = 'payment_intent.expired' THEN 'reservation_expired'::transaction_status
                       ELSE 'cancelled'::transaction_status END;
    UPDATE public.transactions SET
      status = new_status,
      cancelled_at = now(),
      updated_at = now()
    WHERE id = t.id;

    INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
    VALUES (t.id, NULL, 'payment_' || split_part(_event_type,'.',2), prev_status, new_status,
      jsonb_build_object('intent_id', _intent.id, 'listing_new_status', new_listing_status,
        'restored_quantity', t.quantity, 'demo', true));

    INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
      (t.buyer_id, 'payment_' || split_part(_event_type,'.',2), 'Simulated payment not completed',
        'The simulated authorization did not succeed. Your reservation has been released.',
        '/transactions/' || t.id::text),
      (t.seller_id, 'payment_' || split_part(_event_type,'.',2) || '_seller', 'A buyer payment did not complete',
        t.quantity || ' ticket(s) returned to inventory.',
        '/transactions/' || t.id::text);

  ELSE
    RAISE EXCEPTION 'Unknown demo event type: %', _event_type;
  END IF;
END $$;

-- Buyer or staff triggers a simulated authorization outcome.
CREATE OR REPLACE FUNCTION public.simulate_payment_authorization(_intent_id uuid, _outcome text, _failure_reason text DEFAULT NULL)
RETURNS public.payment_intents
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  pi public.payment_intents;
  t public.transactions;
  event_type text;
  evt_id text;
  is_priv boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO pi FROM public.payment_intents WHERE id = _intent_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment intent not found'; END IF;
  SELECT * INTO t FROM public.transactions WHERE id = pi.transaction_id;
  is_priv := public.is_staff(uid);
  IF uid <> t.buyer_id AND NOT is_priv THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF pi.provider <> 'demo' THEN RAISE EXCEPTION 'This RPC only handles the demo provider'; END IF;

  -- Only the buyer's own "success" and "cancel" are allowed without staff override.
  IF NOT is_priv AND _outcome NOT IN ('authorize_success','buyer_cancel') THEN
    RAISE EXCEPTION 'Not allowed to trigger this outcome';
  END IF;

  event_type := CASE _outcome
    WHEN 'authorize_success' THEN 'payment_intent.authorized'
    WHEN 'authorize_failure' THEN 'payment_intent.failed'
    WHEN 'buyer_cancel'       THEN 'payment_intent.cancelled'
    WHEN 'authorization_timeout' THEN 'payment_intent.expired'
    ELSE NULL END;
  IF event_type IS NULL THEN RAISE EXCEPTION 'Unknown demo outcome: %', _outcome; END IF;

  IF _failure_reason IS NOT NULL AND _outcome = 'authorize_failure' THEN
    UPDATE public.payment_intents SET failure_reason = _failure_reason WHERE id = pi.id;
    SELECT * INTO pi FROM public.payment_intents WHERE id = pi.id;
  END IF;

  evt_id := 'demo_evt_' || replace(gen_random_uuid()::text,'-','');
  INSERT INTO public.payment_events (intent_id, transaction_id, provider, provider_event_id, event_type, payload, signature)
  VALUES (pi.id, t.id, 'demo', evt_id, event_type,
    jsonb_build_object('outcome', _outcome, 'actor', uid, 'demo', true),
    encode(digest('demo|' || evt_id || '|' || event_type, 'sha256'), 'hex'));

  PERFORM public._process_payment_event(event_type, pi);
  UPDATE public.payment_events SET processed_at = now()
    WHERE provider_event_id = evt_id AND provider = 'demo';

  SELECT * INTO pi FROM public.payment_intents WHERE id = pi.id;
  RETURN pi;
END $$;

-- Record a simulated refund. Used automatically when a funded tx is cancelled.
CREATE OR REPLACE FUNCTION public.simulate_refund(_tx_id uuid, _reason text)
RETURNS public.refunds
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  pi public.payment_intents;
  r public.refunds;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.is_staff(uid) THEN RAISE EXCEPTION 'Staff only'; END IF;
  SELECT * INTO t FROM public.transactions WHERE id = _tx_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  SELECT * INTO pi FROM public.payment_intents WHERE transaction_id = _tx_id
    ORDER BY created_at DESC LIMIT 1;
  IF pi.id IS NULL OR pi.status NOT IN ('captured','authorized') THEN
    RAISE EXCEPTION 'No captured payment intent to refund';
  END IF;

  INSERT INTO public.refunds (transaction_id, intent_id, provider, provider_reference,
    amount, currency, reason, status, processed_at)
  VALUES (t.id, pi.id, 'demo', 'demo_rf_' || replace(gen_random_uuid()::text,'-',''),
    pi.amount, pi.currency, COALESCE(_reason,'staff_refund'), 'succeeded', now())
  RETURNING * INTO r;

  UPDATE public.payment_intents SET status = 'refunded', updated_at = now() WHERE id = pi.id;
  UPDATE public.transactions SET status = 'refunded', updated_at = now() WHERE id = t.id;

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (t.id, uid, 'refund_simulated', t.status, 'refunded',
    jsonb_build_object('refund_id', r.id, 'amount', r.amount, 'demo', true));

  INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
    (t.buyer_id, 'refund_simulated', 'Simulated refund issued',
      'A simulated refund has been recorded for your transaction.',
      '/transactions/' || t.id::text),
    (t.seller_id, 'refund_simulated_seller', 'Transaction refunded',
      'This simulated transaction has been refunded.',
      '/transactions/' || t.id::text);
  RETURN r;
END $$;

-- Create a simulated seller transfer + payout record. Idempotent per tx.
CREATE OR REPLACE FUNCTION public.simulate_seller_transfer(_tx_id uuid)
RETURNS public.seller_transfers
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t public.transactions;
  st public.seller_transfers;
  po public.payouts;
BEGIN
  SELECT * INTO t FROM public.transactions WHERE id = _tx_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;

  SELECT * INTO st FROM public.seller_transfers WHERE transaction_id = _tx_id;
  IF FOUND THEN RETURN st; END IF;

  PERFORM public.ensure_demo_payment_account(t.seller_id);

  INSERT INTO public.payouts (seller_id, provider, provider_reference, amount, currency, status,
    reconciliation_status, processed_at)
  VALUES (t.seller_id, 'demo', 'demo_po_' || replace(gen_random_uuid()::text,'-',''),
    t.seller_proceeds, t.currency, 'paid', 'reconciled', now())
  RETURNING * INTO po;

  INSERT INTO public.seller_transfers (transaction_id, seller_id, provider, provider_reference,
    amount, currency, status, reconciliation_status, payout_id, processed_at)
  VALUES (_tx_id, t.seller_id, 'demo', 'demo_tr_' || replace(gen_random_uuid()::text,'-',''),
    t.seller_proceeds, t.currency, 'succeeded', 'reconciled', po.id, now())
  RETURNING * INTO st;

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, metadata)
  VALUES (_tx_id, NULL, 'seller_transfer_simulated',
    jsonb_build_object('transfer_id', st.id, 'payout_id', po.id,
      'amount', st.amount, 'demo', true));

  INSERT INTO public.notifications (user_id, type, title, body, action_url)
  VALUES (t.seller_id, 'seller_transfer_simulated', 'Simulated seller transfer recorded',
    'A simulated seller payout has been recorded. No real funds have moved.',
    '/transactions/' || _tx_id::text);

  RETURN st;
END $$;

-- 5. Wire acceptance to create the simulated seller transfer. Extend cancel to refund.

CREATE OR REPLACE FUNCTION public.accept_ticket_delivery(_tx_id uuid)
RETURNS public.transactions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  d public.ticket_deliveries;
  cid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO t FROM public.transactions WHERE id = _tx_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.buyer_id <> uid THEN RAISE EXCEPTION 'Only the buyer can accept'; END IF;
  IF t.status = 'completed' THEN RETURN t; END IF;
  IF t.status NOT IN ('delivered','buyer_review_period') THEN
    RAISE EXCEPTION 'Transaction not eligible for acceptance (status %)', t.status;
  END IF;

  SELECT * INTO d FROM public.ticket_deliveries
    WHERE transaction_id = _tx_id AND status IN ('delivered','viewed','accepted')
    ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'No active delivery to accept'; END IF;

  UPDATE public.ticket_deliveries SET status = 'accepted',
    accepted_at = COALESCE(accepted_at, now()), updated_at = now()
  WHERE id = d.id;

  UPDATE public.transactions SET status = 'completed', completed_at = now(), updated_at = now()
    WHERE id = _tx_id RETURNING * INTO t;

  cid := public.ensure_transaction_conversation(_tx_id);
  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (_tx_id, uid, 'delivery_accepted', 'buyer_review_period', 'completed',
    jsonb_build_object('delivery_id', d.id, 'demo', true));

  -- Create simulated seller transfer if a payment intent was captured.
  IF EXISTS (SELECT 1 FROM public.payment_intents WHERE transaction_id = _tx_id AND status IN ('captured','refunded')) THEN
    PERFORM public.simulate_seller_transfer(_tx_id);
  END IF;

  INSERT INTO public.messages (conversation_id, sender_id, body, message_type)
  VALUES (cid, NULL, 'Buyer accepted the delivery. Transaction completed. Simulated seller transfer recorded — no real payment settlement has occurred.', 'system');
  INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
    (t.seller_id, 'delivery_accepted', 'Delivery accepted',
      'The buyer accepted your delivery. A simulated payout has been recorded.',
      '/transactions/' || t.id::text),
    (t.buyer_id, 'transaction_completed', 'Transaction complete', 'Enjoy the event!',
      '/transactions/' || t.id::text);
  RETURN t;
END $$;

-- 6. Grants ---------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.create_payment_intent(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.simulate_payment_authorization(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.simulate_refund(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.simulate_seller_transfer(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ensure_demo_payment_account(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public._process_payment_event(text, public.payment_intents) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_payment_intent(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.simulate_payment_authorization(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.simulate_refund(uuid, text) TO authenticated;
