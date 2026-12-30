CREATE OR REPLACE FUNCTION public.resolve_dispute(_dispute_id uuid, _resolution_type text, _resolution_note text, _refund_amount numeric DEFAULT NULL::numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    WHERE transaction_id = v_d.transaction_id AND status IN ('captured','succeeded','authorized')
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
         completed_at = CASE WHEN v_new_status = 'completed'::public.transaction_status THEN now() ELSE completed_at END
   WHERE id = v_tx.id;

  IF v_final_refund > 0 AND v_intent.id IS NOT NULL THEN
    INSERT INTO public.refunds (transaction_id, intent_id, provider, provider_reference, amount, currency, reason, status, processed_at)
    VALUES (v_tx.id, v_intent.id, v_intent.provider, 'demo_refund_' || _dispute_id::text, v_final_refund, v_tx.currency, 'dispute_resolution', 'succeeded', now());
  END IF;

  IF v_new_status = 'completed'::public.transaction_status AND v_intent.id IS NOT NULL THEN
    BEGIN
      PERFORM set_config('app.trusted_moderation', '1', true);
      PERFORM public.simulate_seller_transfer(v_tx.id);
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (v_tx.id, v_uid, 'dispute_resolved', 'disputed'::public.transaction_status, v_new_status,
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
END $function$;