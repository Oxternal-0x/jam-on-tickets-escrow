
-- ============================================================================
-- RC1.1 BATCH C — POLICY TIGHTENING, CONFIG PRIVACY, STORAGE, RATE LIMITING
-- ============================================================================

-- ---------------------------------------------------------------------------
-- H-5: platform_settings — staff-only reads
-- ---------------------------------------------------------------------------
-- All current settings are operational (fees, reservation windows, delivery
-- deadlines, demo controls, feature flags). Public fee display goes through
-- SECURITY DEFINER helpers (calc_transaction_amounts, reservation_duration_seconds)
-- that read the table with owner privileges, so restricting client reads to
-- staff does not break the public UI. No frontend code queries this table
-- directly.
DROP POLICY IF EXISTS settings_public_read ON public.platform_settings;
DROP POLICY IF EXISTS settings_admin_write ON public.platform_settings;

CREATE POLICY settings_staff_read
  ON public.platform_settings FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY settings_admin_write
  ON public.platform_settings FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- Revoke anon SELECT at the table level too (defense in depth).
REVOKE SELECT ON public.platform_settings FROM anon;

-- ---------------------------------------------------------------------------
-- H-6: notifications — remove broad UPDATE, add scoped RPCs
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS notif_own_update ON public.notifications;

-- Recipients can only flip their own read_at through these RPCs.
CREATE OR REPLACE FUNCTION public.mark_notification_read(_id uuid)
RETURNS public.notifications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  n public.notifications;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  UPDATE public.notifications
     SET read_at = COALESCE(read_at, now())
   WHERE id = _id AND user_id = uid
  RETURNING * INTO n;
  IF NOT FOUND THEN RAISE EXCEPTION 'Notification not found' USING ERRCODE = '42501'; END IF;
  RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  n int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  WITH upd AS (
    UPDATE public.notifications
       SET read_at = now()
     WHERE user_id = uid AND read_at IS NULL
    RETURNING 1
  )
  SELECT count(*) INTO n FROM upd;
  RETURN n;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mark_notification_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- L-1: event_requests — trigger blocks requester writes to staff fields
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.event_requests_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.is_staff(auth.uid()) THEN
    RETURN NEW;
  END IF;

  -- Ownership + immutable fields
  IF NEW.requester_id IS DISTINCT FROM OLD.requester_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.status     IS DISTINCT FROM OLD.status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.moderation_reason IS DISTINCT FROM OLD.moderation_reason
     OR NEW.staff_notes IS DISTINCT FROM OLD.staff_notes
     OR NEW.duplicate_of_event_id IS DISTINCT FROM OLD.duplicate_of_event_id
     OR NEW.created_event_id IS DISTINCT FROM OLD.created_event_id THEN
    RAISE EXCEPTION 'Not allowed to modify moderation fields on event_requests'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'Event request cannot be edited in status %', OLD.status
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS event_requests_guard_update ON public.event_requests;
CREATE TRIGGER event_requests_guard_update
BEFORE UPDATE ON public.event_requests
FOR EACH ROW EXECUTE FUNCTION public.event_requests_guard_update();

-- ---------------------------------------------------------------------------
-- L-4: disputes — enforce open_dispute-only creation semantics
-- ---------------------------------------------------------------------------
-- Keep the participant INSERT policy for defense in depth (RPC is SECURITY
-- DEFINER and bypasses RLS anyway), but add a trigger requiring that
-- resolution/staff fields are NULL and status is 'open' on any client-side
-- insert.
CREATE OR REPLACE FUNCTION public.disputes_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.is_staff(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM 'open'
     OR NEW.resolution IS NOT NULL
     OR NEW.resolution_type IS NOT NULL
     OR NEW.refund_amount IS NOT NULL
     OR NEW.resolved_by IS NOT NULL
     OR NEW.resolved_at IS NOT NULL
     OR NEW.assigned_to IS NOT NULL THEN
    RAISE EXCEPTION 'Not allowed to initialize resolution/staff fields on disputes'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS disputes_guard_insert ON public.disputes;
CREATE TRIGGER disputes_guard_insert
BEFORE INSERT ON public.disputes
FOR EACH ROW EXECUTE FUNCTION public.disputes_guard_insert();

-- Prevent non-staff from rewriting resolution fields via UPDATE too.
CREATE OR REPLACE FUNCTION public.disputes_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.is_staff(auth.uid()) THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.resolution IS DISTINCT FROM OLD.resolution
     OR NEW.resolution_type IS DISTINCT FROM OLD.resolution_type
     OR NEW.refund_amount IS DISTINCT FROM OLD.refund_amount
     OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by
     OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
     OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
     OR NEW.opened_by IS DISTINCT FROM OLD.opened_by
     OR NEW.transaction_id IS DISTINCT FROM OLD.transaction_id THEN
    RAISE EXCEPTION 'Not allowed to modify resolution/staff fields on disputes'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS disputes_guard_update ON public.disputes;
CREATE TRIGGER disputes_guard_update
BEFORE UPDATE ON public.disputes
FOR EACH ROW EXECUTE FUNCTION public.disputes_guard_update();

-- ---------------------------------------------------------------------------
-- M-2: explicitly scope private storage policies to authenticated
-- ---------------------------------------------------------------------------
-- Postgres doesn't allow ALTER POLICY to change roles; recreate policies with
-- TO authenticated. Semantics preserved verbatim.

-- delivered-tickets
DROP POLICY IF EXISTS delivery_participants_read ON storage.objects;
DROP POLICY IF EXISTS delivery_seller_insert     ON storage.objects;

CREATE POLICY delivery_participants_read
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'delivered-tickets'
    AND (
      public.is_staff(auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.ticket_deliveries d
        JOIN public.transactions t ON t.id = d.transaction_id
        WHERE d.storage_path = storage.objects.name
          AND (
            t.seller_id = auth.uid()
            OR (t.buyer_id = auth.uid()
                AND d.status IN ('delivered','viewed','accepted'))
          )
      )
    )
  );

CREATE POLICY delivery_seller_insert
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'delivered-tickets'
    AND auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id::text = (storage.foldername(storage.objects.name))[1]
        AND t.seller_id = auth.uid()
        AND t.status = 'awaiting_delivery'::transaction_status
    )
  );

-- message-attachments
DROP POLICY IF EXISTS msg_attach_read   ON storage.objects;
DROP POLICY IF EXISTS msg_attach_insert ON storage.objects;
DROP POLICY IF EXISTS msg_attach_delete ON storage.objects;

CREATE POLICY msg_attach_read
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'message-attachments'
    AND auth.uid() IS NOT NULL
    AND (
      public.is_staff(auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.transactions t
        WHERE t.id::text = (storage.foldername(storage.objects.name))[1]
          AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())
      )
    )
  );

CREATE POLICY msg_attach_insert
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'message-attachments'
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(storage.objects.name))[2] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id::text = (storage.foldername(storage.objects.name))[1]
        AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())
        AND t.status IN (
          'funds_protected'::transaction_status,
          'awaiting_delivery'::transaction_status,
          'delivered'::transaction_status,
          'buyer_review_period'::transaction_status,
          'completed'::transaction_status
        )
    )
  );

CREATE POLICY msg_attach_delete
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'message-attachments'
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(storage.objects.name))[2] = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- Rate limiting infrastructure
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_limit_events (
  id BIGSERIAL PRIMARY KEY,
  action TEXT NOT NULL,
  subject UUID NOT NULL,
  resource UUID,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rate_limit_lookup_idx
  ON public.rate_limit_events (action, subject, resource, occurred_at DESC);

ALTER TABLE public.rate_limit_events ENABLE ROW LEVEL SECURITY;
-- No client policies. Only SECURITY DEFINER helpers and service_role touch it.
REVOKE ALL ON public.rate_limit_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rate_limit_events TO service_role;
REVOKE ALL ON SEQUENCE public.rate_limit_events_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.rate_limit_events_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  _action text, _subject uuid, _resource uuid, _limit integer, _window interval
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cnt int;
BEGIN
  IF _subject IS NULL OR _limit IS NULL OR _limit <= 0 THEN RETURN; END IF;
  SELECT count(*) INTO cnt
    FROM public.rate_limit_events
   WHERE action = _action
     AND subject = _subject
     AND (_resource IS NULL OR resource = _resource)
     AND occurred_at > now() - _window;
  IF cnt >= _limit THEN
    RAISE EXCEPTION 'Rate limit exceeded for % (%/% per %)', _action, cnt, _limit, _window
      USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.rate_limit_events (action, subject, resource)
  VALUES (_action, _subject, _resource);

  -- Opportunistic GC: 1% chance, keep last 30 days.
  IF random() < 0.01 THEN
    DELETE FROM public.rate_limit_events
     WHERE occurred_at < now() - interval '30 days';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, uuid, uuid, integer, interval)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, uuid, uuid, integer, interval)
  TO service_role;

-- ---------------------------------------------------------------------------
-- Wire rate limits into the highest-risk RPCs.
-- Limits are conservative and per-user:
--   reserve_listing:      10 attempts / 10 min per listing (bot-block, allows retries)
--   open_dispute:          3 disputes / 24 h per transaction (essentially per-tx unique)
--   submit_review:         5 reviews / 24 h global (per user)
--   reply_to_review:       5 replies / hour global
--   create_event_request: 20 requests / 24 h global
--   submit_listing:       30 submissions / hour global
--   create_payment_intent: 5 intents / 10 min per transaction
--   simulate_payment_authorization: 10 / 10 min per intent
--   send_transaction_message: 30 / min per conversation (also enforced by delivery.message_rate_per_min)
-- ---------------------------------------------------------------------------

-- reserve_listing: prepend a rate-limit check
CREATE OR REPLACE FUNCTION public.reserve_listing(_listing_id uuid, _quantity integer, _idempotency_key text)
 RETURNS TABLE(transaction_id uuid, reservation_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  uid uuid := auth.uid();
  l public.listings;
  ev public.events;
  amounts record;
  existing public.transactions;
  new_tx public.transactions;
  duration_s int;
  deadline timestamptz;
  prev_avail int;
  new_status_listing public.listing_status;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF _quantity IS NULL OR _quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be > 0'; END IF;
  IF _idempotency_key IS NULL OR length(btrim(_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'Idempotency key required';
  END IF;

  -- Idempotency: return existing without rate-limit charge
  SELECT * INTO existing FROM public.transactions
    WHERE buyer_id = uid AND idempotency_key = _idempotency_key
    LIMIT 1;
  IF FOUND THEN
    transaction_id := existing.id;
    reservation_expires_at := existing.reservation_expires_at;
    RETURN NEXT;
    RETURN;
  END IF;

  PERFORM public.check_rate_limit('reserve_listing', uid, _listing_id, 10, interval '10 minutes');

  SELECT * INTO l FROM public.listings WHERE id = _listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;
  IF l.status <> 'active' THEN RAISE EXCEPTION 'Listing is not available'; END IF;
  IF l.verification_status <> 'approved' THEN RAISE EXCEPTION 'Listing is not approved'; END IF;
  IF l.expires_at IS NOT NULL AND l.expires_at <= now() THEN RAISE EXCEPTION 'Listing has expired'; END IF;
  IF l.seller_id = uid THEN RAISE EXCEPTION 'You cannot reserve your own listing'; END IF;
  IF _quantity > l.quantity_available THEN
    RAISE EXCEPTION 'Only % ticket(s) still available', l.quantity_available;
  END IF;

  SELECT * INTO ev FROM public.events WHERE id = l.event_id;
  IF NOT FOUND OR ev.status <> 'scheduled' OR ev.starts_at <= now() THEN
    RAISE EXCEPTION 'Event is no longer eligible';
  END IF;

  SELECT * INTO amounts FROM public.calc_transaction_amounts(l.price_per_ticket, _quantity);

  duration_s := public.reservation_duration_seconds();
  deadline := now() + make_interval(secs => duration_s);
  prev_avail := l.quantity_available;

  INSERT INTO public.transactions (
    listing_id, buyer_id, seller_id, quantity,
    subtotal, buyer_fee, seller_fee, network_fee, total, seller_proceeds,
    currency, status, reservation_expires_at, idempotency_key, escrow_provider
  ) VALUES (
    l.id, uid, l.seller_id, _quantity,
    amounts.subtotal, amounts.buyer_fee, amounts.seller_fee, 0, amounts.total, amounts.seller_proceeds,
    l.currency, 'reserved', deadline, _idempotency_key, 'demo'
  ) RETURNING * INTO new_tx;

  UPDATE public.listings SET
    quantity_available = quantity_available - _quantity,
    status = CASE WHEN quantity_available - _quantity = 0 THEN 'reserved'::listing_status ELSE status END,
    updated_at = now()
  WHERE id = l.id;

  SELECT status INTO new_status_listing FROM public.listings WHERE id = l.id;

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, new_status, metadata)
  VALUES (new_tx.id, uid, 'reservation_created', 'reserved',
    jsonb_build_object(
      'listing_id', l.id, 'quantity', _quantity,
      'reservation_expires_at', deadline,
      'previous_available', prev_avail,
      'new_available', prev_avail - _quantity,
      'listing_new_status', new_status_listing,
      'source', 'reserve_listing'
    ));

  INSERT INTO public.notifications (user_id, type, title, body, action_url)
  VALUES
    (uid, 'reservation_created',
      'Tickets held for you',
      _quantity || ' ticket(s) reserved. Complete checkout before ' || to_char(deadline at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC') || '.',
      '/transactions/' || new_tx.id::text),
    (l.seller_id, 'reservation_created_seller',
      'A buyer reserved your tickets',
      _quantity || ' of your ticket(s) are temporarily held pending checkout.',
      '/transactions/' || new_tx.id::text);

  transaction_id := new_tx.id;
  reservation_expires_at := deadline;
  RETURN NEXT;
END;
$function$;

-- open_dispute: rate-limit per transaction
CREATE OR REPLACE FUNCTION public.open_dispute(_transaction_id uuid, _category text, _reason text, _description text, _desired_outcome text, _requested_amount numeric DEFAULT NULL::numeric, _evidence jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_tx public.transactions%ROWTYPE;
  v_dispute_id UUID;
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
  PERFORM public.check_rate_limit('open_dispute', v_uid, _transaction_id, 3, interval '24 hours');

  SELECT * INTO v_tx FROM public.transactions WHERE id = _transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'transaction_not_found'; END IF;
  IF v_uid = v_tx.buyer_id THEN v_role := 'buyer';
  ELSIF v_uid = v_tx.seller_id THEN v_role := 'seller';
  ELSE RAISE EXCEPTION 'not_a_participant'; END IF;

  IF v_tx.status NOT IN ('funds_protected','awaiting_delivery','delivered','buyer_review_period','completed') THEN
    RAISE EXCEPTION 'dispute_not_allowed_in_status_%', v_tx.status;
  END IF;

  IF EXISTS (SELECT 1 FROM public.disputes WHERE transaction_id = _transaction_id AND status IN ('open','under_review')) THEN
    RAISE EXCEPTION 'dispute_already_open';
  END IF;

  IF _category IS NULL OR btrim(_category) = '' THEN RAISE EXCEPTION 'category_required'; END IF;
  IF _reason IS NULL OR btrim(_reason) = '' THEN RAISE EXCEPTION 'reason_required'; END IF;
  IF _description IS NULL OR length(_description) < 20 THEN RAISE EXCEPTION 'description_too_short'; END IF;

  INSERT INTO public.disputes (
    transaction_id, opened_by, reason, description, status, category,
    desired_outcome, requested_amount, evidence
  ) VALUES (
    _transaction_id, v_uid, _reason, _description, 'open', _category,
    _desired_outcome, _requested_amount, COALESCE(_evidence, '[]'::jsonb)
  ) RETURNING id INTO v_dispute_id;

  UPDATE public.transactions SET status = 'disputed', updated_at = now() WHERE id = _transaction_id;

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (_transaction_id, v_uid, 'dispute_opened', v_tx.status::text, 'disputed', jsonb_build_object('dispute_id', v_dispute_id, 'category', _category));

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_uid, 'dispute.open', 'dispute', v_dispute_id, jsonb_build_object('transaction_id', _transaction_id, 'role', v_role));

  INSERT INTO public.notifications (user_id, type, title, body, action_url)
  VALUES (
    CASE WHEN v_role = 'buyer' THEN v_tx.seller_id ELSE v_tx.buyer_id END,
    'dispute_opened',
    'A dispute was opened',
    'A dispute has been opened on your transaction. Staff will review shortly.',
    '/transactions/' || _transaction_id::text
  );

  RETURN v_dispute_id;
END $function$;

-- submit_review: rate-limit global per-user
CREATE OR REPLACE FUNCTION public.submit_review(_transaction_id uuid, _rating integer, _comment text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_tx public.transactions%ROWTYPE;
  v_role TEXT;
  v_reviewed UUID;
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF _rating IS NULL OR _rating < 1 OR _rating > 5 THEN RAISE EXCEPTION 'invalid_rating'; END IF;
  PERFORM public.check_rate_limit('submit_review', v_uid, NULL, 5, interval '24 hours');

  SELECT * INTO v_tx FROM public.transactions WHERE id = _transaction_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'transaction_not_found'; END IF;
  IF v_tx.status <> 'completed' THEN RAISE EXCEPTION 'transaction_not_completed'; END IF;

  IF v_uid = v_tx.buyer_id THEN v_role := 'buyer'; v_reviewed := v_tx.seller_id;
  ELSIF v_uid = v_tx.seller_id THEN v_role := 'seller'; v_reviewed := v_tx.buyer_id;
  ELSE RAISE EXCEPTION 'not_a_participant'; END IF;

  INSERT INTO public.reviews (transaction_id, reviewer_id, reviewed_user_id, reviewer_role, rating, comment)
  VALUES (_transaction_id, v_uid, v_reviewed, v_role, _rating, NULLIF(btrim(COALESCE(_comment,'')),''))
  RETURNING id INTO v_id;

  IF v_role = 'buyer' THEN
    UPDATE public.profiles p
       SET seller_rating = sub.avg_rating
      FROM (SELECT AVG(rating)::numeric(3,2) AS avg_rating FROM public.reviews WHERE reviewed_user_id = v_reviewed AND reviewer_role = 'buyer') sub
     WHERE p.id = v_reviewed;
  ELSE
    UPDATE public.profiles p
       SET buyer_rating = sub.avg_rating
      FROM (SELECT AVG(rating)::numeric(3,2) AS avg_rating FROM public.reviews WHERE reviewed_user_id = v_reviewed AND reviewer_role = 'seller') sub
     WHERE p.id = v_reviewed;
  END IF;

  INSERT INTO public.notifications (user_id, type, title, body, action_url)
  VALUES (v_reviewed, 'review_received', 'You received a review',
          format('You received a %s-star review.', _rating), '/transactions/' || _transaction_id::text);

  RETURN v_id;
END $function$;

-- reply_to_review: rate-limit per user
CREATE OR REPLACE FUNCTION public.reply_to_review(_review_id uuid, _response text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_uid UUID := auth.uid(); v_r public.reviews%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
  PERFORM public.check_rate_limit('reply_to_review', v_uid, NULL, 5, interval '1 hour');
  SELECT * INTO v_r FROM public.reviews WHERE id = _review_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'review_not_found'; END IF;
  IF v_r.reviewed_user_id <> v_uid THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF v_r.response IS NOT NULL THEN RAISE EXCEPTION 'response_already_exists'; END IF;
  IF _response IS NULL OR length(btrim(_response)) < 3 THEN RAISE EXCEPTION 'response_too_short'; END IF;
  UPDATE public.reviews SET response = btrim(_response), response_at = now() WHERE id = _review_id;
END $function$;

-- submit_listing: rate limit per user
CREATE OR REPLACE FUNCTION public.submit_listing(_listing_id uuid)
 RETURNS listings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  l public.listings;
  ev_count int;
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  PERFORM public.check_rate_limit('submit_listing', uid, NULL, 30, interval '1 hour');
  SELECT * INTO l FROM public.listings WHERE id = _listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;
  IF l.seller_id <> uid THEN RAISE EXCEPTION 'Not the listing owner'; END IF;
  IF l.status NOT IN ('draft','rejected','needs_info') THEN
    RAISE EXCEPTION 'Listing cannot be submitted in status %', l.status;
  END IF;
  IF l.price_per_ticket IS NULL OR l.price_per_ticket < 0 THEN
    RAISE EXCEPTION 'Price is required';
  END IF;
  IF l.quantity_total IS NULL OR l.quantity_total < 1 THEN
    RAISE EXCEPTION 'Quantity is required';
  END IF;
  IF l.ticket_type IS NULL THEN
    RAISE EXCEPTION 'Ticket format is required';
  END IF;
  IF l.delivery_method IS NULL THEN
    RAISE EXCEPTION 'Delivery method is required';
  END IF;

  SELECT count(*) INTO ev_count FROM public.listing_evidence WHERE listing_id = _listing_id;
  IF ev_count < 1 THEN
    RAISE EXCEPTION 'At least one ownership evidence file is required';
  END IF;

  UPDATE public.listings SET
    status = 'pending_review',
    verification_status = 'pending',
    submitted_at = now(),
    quantity_available = quantity_total,
    updated_at = now()
  WHERE id = _listing_id
  RETURNING * INTO l;

  RETURN l;
END;
$function$;

-- Rate-limit event request creation via a trigger, since it's a direct INSERT.
CREATE OR REPLACE FUNCTION public.event_requests_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
  END IF;
  IF NEW.requester_id IS DISTINCT FROM auth.uid() AND NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'requester_id must match caller' USING ERRCODE='42501';
  END IF;
  IF NEW.status IS DISTINCT FROM 'pending'
     OR NEW.reviewed_by IS NOT NULL OR NEW.reviewed_at IS NOT NULL
     OR NEW.moderation_reason IS NOT NULL OR NEW.staff_notes IS NOT NULL
     OR NEW.created_event_id IS NOT NULL OR NEW.duplicate_of_event_id IS NOT NULL THEN
    IF NOT public.is_staff(auth.uid()) THEN
      RAISE EXCEPTION 'Not allowed to initialize moderation fields' USING ERRCODE='42501';
    END IF;
  END IF;
  IF NOT public.is_staff(auth.uid()) THEN
    PERFORM public.check_rate_limit('create_event_request', auth.uid(), NULL, 20, interval '24 hours');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS event_requests_guard_insert ON public.event_requests;
CREATE TRIGGER event_requests_guard_insert
BEFORE INSERT ON public.event_requests
FOR EACH ROW EXECUTE FUNCTION public.event_requests_guard_insert();
