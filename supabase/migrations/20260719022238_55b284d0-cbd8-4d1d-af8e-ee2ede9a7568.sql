
ALTER TABLE public.disputes
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS desired_outcome TEXT,
  ADD COLUMN IF NOT EXISTS requested_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS resolution_type TEXT,
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES auth.users(id);

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS response TEXT,
  ADD COLUMN IF NOT EXISTS response_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS ux_reviews_tx_role ON public.reviews (transaction_id, reviewer_role);

DROP POLICY IF EXISTS "dispute_evidence_participants_read" ON storage.objects;
CREATE POLICY "dispute_evidence_participants_read" ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'dispute-evidence' AND (
      public.is_staff(auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.disputes d
        JOIN public.transactions t ON t.id = d.transaction_id
        WHERE d.id::text = split_part(name, '/', 1)
          AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "dispute_evidence_owner_insert" ON storage.objects;
CREATE POLICY "dispute_evidence_owner_insert" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'dispute-evidence' AND owner = auth.uid()
  );

CREATE OR REPLACE FUNCTION public.open_dispute(
  _transaction_id UUID,
  _category TEXT,
  _reason TEXT,
  _description TEXT,
  _desired_outcome TEXT,
  _requested_amount NUMERIC DEFAULT NULL,
  _evidence JSONB DEFAULT '[]'::jsonb
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_tx public.transactions%ROWTYPE;
  v_dispute_id UUID;
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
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
END $$;

REVOKE ALL ON FUNCTION public.open_dispute(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.open_dispute(UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_dispute(
  _dispute_id UUID,
  _resolution_type TEXT,
  _resolution_note TEXT,
  _refund_amount NUMERIC DEFAULT NULL
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_d public.disputes%ROWTYPE;
  v_tx public.transactions%ROWTYPE;
  v_intent public.payment_intents%ROWTYPE;
  v_new_status public.transaction_status;
  v_dispute_status public.dispute_status;
  v_final_refund NUMERIC := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_staff(v_uid) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT * INTO v_d FROM public.disputes WHERE id = _dispute_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'dispute_not_found'; END IF;
  IF v_d.status NOT IN ('open','under_review') THEN RAISE EXCEPTION 'dispute_already_resolved'; END IF;

  SELECT * INTO v_tx FROM public.transactions WHERE id = v_d.transaction_id FOR UPDATE;
  SELECT * INTO v_intent FROM public.payment_intents
    WHERE transaction_id = v_d.transaction_id AND status = 'succeeded'
    ORDER BY created_at DESC LIMIT 1;

  IF _resolution_type = 'refund_buyer' THEN
    v_final_refund := COALESCE(v_tx.total, 0);
    v_new_status := 'refunded';
    v_dispute_status := 'resolved_buyer';
  ELSIF _resolution_type = 'partial_refund' THEN
    IF _refund_amount IS NULL OR _refund_amount <= 0 OR _refund_amount >= v_tx.total THEN
      RAISE EXCEPTION 'invalid_partial_amount';
    END IF;
    v_final_refund := _refund_amount;
    v_new_status := 'refunded';
    v_dispute_status := 'resolved_buyer';
  ELSIF _resolution_type = 'release_seller' THEN
    v_final_refund := 0;
    v_new_status := 'completed';
    v_dispute_status := 'resolved_seller';
  ELSIF _resolution_type = 'cancel_dispute' THEN
    v_final_refund := 0;
    v_new_status := 'funds_protected';
    v_dispute_status := 'cancelled';
  ELSE
    RAISE EXCEPTION 'invalid_resolution_type';
  END IF;

  UPDATE public.disputes
     SET status = v_dispute_status,
         resolution = _resolution_note,
         resolution_type = _resolution_type,
         refund_amount = v_final_refund,
         resolved_at = now(),
         resolved_by = v_uid,
         assigned_to = COALESCE(assigned_to, v_uid)
   WHERE id = _dispute_id;

  UPDATE public.transactions
     SET status = v_new_status,
         updated_at = now(),
         completed_at = CASE WHEN v_new_status = 'completed' THEN now() ELSE completed_at END
   WHERE id = v_tx.id;

  IF v_final_refund > 0 AND v_intent.id IS NOT NULL THEN
    INSERT INTO public.refunds (transaction_id, intent_id, provider, provider_reference, amount, currency, reason, status, processed_at)
    VALUES (v_tx.id, v_intent.id, v_intent.provider, 'demo_refund_' || _dispute_id::text, v_final_refund, v_tx.currency, 'dispute_resolution', 'succeeded', now());
  END IF;

  IF v_new_status = 'completed' AND v_intent.id IS NOT NULL THEN
    BEGIN PERFORM public.simulate_seller_transfer(v_tx.id); EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (v_tx.id, v_uid, 'dispute_resolved', 'disputed', v_new_status::text,
          jsonb_build_object('dispute_id', _dispute_id, 'resolution_type', _resolution_type, 'refund_amount', v_final_refund));

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_uid, 'dispute.resolve', 'dispute', _dispute_id,
          jsonb_build_object('resolution_type', _resolution_type, 'refund_amount', v_final_refund, 'transaction_id', v_tx.id));

  INSERT INTO public.notifications (user_id, type, title, body, action_url)
  VALUES
    (v_tx.buyer_id, 'dispute_resolved', 'Dispute resolved',
     'A staff decision was made on your dispute.', '/transactions/' || v_tx.id::text),
    (v_tx.seller_id, 'dispute_resolved', 'Dispute resolved',
     'A staff decision was made on your dispute.', '/transactions/' || v_tx.id::text);
END $$;

REVOKE ALL ON FUNCTION public.resolve_dispute(UUID, TEXT, TEXT, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_dispute(UUID, TEXT, TEXT, NUMERIC) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_review(
  _transaction_id UUID,
  _rating INTEGER,
  _comment TEXT
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_tx public.transactions%ROWTYPE;
  v_role TEXT;
  v_reviewed UUID;
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF _rating IS NULL OR _rating < 1 OR _rating > 5 THEN RAISE EXCEPTION 'invalid_rating'; END IF;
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
END $$;

REVOKE ALL ON FUNCTION public.submit_review(UUID, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_review(UUID, INTEGER, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.reply_to_review(_review_id UUID, _response TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid UUID := auth.uid(); v_r public.reviews%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized'; END IF;
  SELECT * INTO v_r FROM public.reviews WHERE id = _review_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'review_not_found'; END IF;
  IF v_r.reviewed_user_id <> v_uid THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF v_r.response IS NOT NULL THEN RAISE EXCEPTION 'response_already_exists'; END IF;
  IF _response IS NULL OR length(btrim(_response)) < 3 THEN RAISE EXCEPTION 'response_too_short'; END IF;
  UPDATE public.reviews SET response = btrim(_response), response_at = now() WHERE id = _review_id;
END $$;

REVOKE ALL ON FUNCTION public.reply_to_review(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reply_to_review(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_complete_transactions(_limit INTEGER DEFAULT 50)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; n INTEGER := 0;
BEGIN
  FOR r IN
    SELECT id FROM public.transactions
     WHERE status IN ('delivered','buyer_review_period')
       AND buyer_review_deadline IS NOT NULL
       AND buyer_review_deadline <= now()
     ORDER BY buyer_review_deadline ASC
     LIMIT _limit
     FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.transactions SET status = 'completed', completed_at = now(), updated_at = now() WHERE id = r.id;
    INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
    VALUES (r.id, NULL, 'auto_completed', 'buyer_review_period', 'completed', '{}'::jsonb);
    BEGIN PERFORM public.simulate_seller_transfer(r.id); EXCEPTION WHEN OTHERS THEN NULL; END;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.auto_complete_transactions(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auto_complete_transactions(INTEGER) TO authenticated;
