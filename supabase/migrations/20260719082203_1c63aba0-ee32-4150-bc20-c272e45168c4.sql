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
  VALUES (_transaction_id, v_uid, 'dispute_opened', v_tx.status, 'disputed'::public.transaction_status, jsonb_build_object('dispute_id', v_dispute_id, 'category', _category));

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