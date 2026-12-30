CREATE OR REPLACE FUNCTION public.mark_provider_transfer_sent(
  _tx_id uuid,
  _reference text,
  _seller_note text DEFAULT NULL
) RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  d public.ticket_deliveries;
  cid uuid;
  hours int := 24;  -- fallback if platform_settings row/key is missing
  ref text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  ref := btrim(coalesce(_reference,''));
  IF length(ref) < 4 OR length(ref) > 200 THEN
    RAISE EXCEPTION 'Transfer reference must be 4-200 characters';
  END IF;

  SELECT * INTO t FROM public.transactions WHERE id = _tx_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.seller_id <> uid THEN RAISE EXCEPTION 'Only the seller can mark a transfer'; END IF;
  IF t.status <> 'awaiting_delivery' THEN
    RAISE EXCEPTION 'Transaction not awaiting delivery (status %)', t.status;
  END IF;

  UPDATE public.ticket_deliveries SET status = 'replaced', updated_at = now()
   WHERE transaction_id = _tx_id AND status IN ('pending','uploaded');

  INSERT INTO public.ticket_deliveries (
    transaction_id, seller_id, delivery_method, status,
    transfer_reference, seller_note, delivered_at
  ) VALUES (
    _tx_id, uid, 'mobile_transfer', 'delivered',
    ref, NULLIF(btrim(coalesce(_seller_note,'')),''), now()
  ) RETURNING * INTO d;

  -- Robust default: if the row/key is absent, keep the initial value (24).
  SELECT COALESCE((value->>'buyer_review_hours')::int, hours) INTO hours
    FROM public.platform_settings WHERE key = 'delivery';
  IF hours IS NULL OR hours <= 0 THEN hours := 24; END IF;

  UPDATE public.transactions SET
    status = 'buyer_review_period',
    buyer_review_deadline = now() + make_interval(hours => hours),
    provider_transfer_reference = ref,
    provider_transfer_sent_at = now(),
    updated_at = now()
  WHERE id = t.id
  RETURNING * INTO t;

  cid := public.ensure_transaction_conversation(t.id);

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (t.id, uid, 'provider_transfer_sent', 'awaiting_delivery', 'buyer_review_period',
    jsonb_build_object('delivery_id', d.id, 'reference_masked', left(ref,3)||'…'));

  INSERT INTO public.messages (conversation_id, sender_id, body, message_type)
  VALUES (cid, NULL,
    'The seller marked the ticket as transferred through the original provider. ' ||
    'Accept the delivery once you see the ticket in your provider account. ' ||
    'You have ' || hours || ' hours to review.',
    'delivery_update');

  INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
    (t.buyer_id, 'provider_transfer_sent', 'Transfer initiated',
     'The seller marked your ticket as transferred. Check your original provider inbox.',
     '/transactions/' || t.id::text);

  RETURN t;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_provider_transfer_sent(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_provider_transfer_sent(uuid, text, text) TO authenticated;