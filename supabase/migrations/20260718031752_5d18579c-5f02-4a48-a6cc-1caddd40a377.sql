
-- ============================================================
-- Batch 6: Messaging + Secure Ticket Delivery
-- ============================================================

-- 1) Platform settings for demo mode + delivery deadlines
INSERT INTO public.platform_settings (key, value) VALUES
  ('demo_mode', jsonb_build_object('enabled', true))
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.platform_settings (key, value) VALUES
  ('delivery', jsonb_build_object('seller_deadline_hours', 2, 'buyer_review_hours', 24, 'message_max_length', 2000, 'message_rate_per_min', 20))
ON CONFLICT (key) DO NOTHING;

-- 2) Enrich messages table
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS client_id text,
  ADD COLUMN IF NOT EXISTS attachment_mime text,
  ADD COLUMN IF NOT EXISTS attachment_size bigint,
  ADD COLUMN IF NOT EXISTS attachment_original_name text,
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_type_check;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_type_check CHECK (message_type IN ('user','system','delivery_update','support'));

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_body_or_attachment;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_body_or_attachment CHECK (
    (body IS NOT NULL AND btrim(body) <> '') OR attachment_path IS NOT NULL
  );

ALTER TABLE public.messages
  DROP CONSTRAINT IF EXISTS messages_body_length;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_body_length CHECK (body IS NULL OR length(body) <= 4000);

CREATE UNIQUE INDEX IF NOT EXISTS ux_messages_sender_client_id
  ON public.messages (sender_id, client_id) WHERE client_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON public.messages (conversation_id, created_at);

CREATE INDEX IF NOT EXISTS idx_messages_conv_unread
  ON public.messages (conversation_id, sender_id, read_at) WHERE read_at IS NULL;

-- 3) Enrich ticket_deliveries
ALTER TABLE public.ticket_deliveries
  ADD COLUMN IF NOT EXISTS original_filename text,
  ADD COLUMN IF NOT EXISTS mime_type text,
  ADD COLUMN IF NOT EXISTS size_bytes bigint,
  ADD COLUMN IF NOT EXISTS seller_note text,
  ADD COLUMN IF NOT EXISTS first_accessed_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.ticket_deliveries
  DROP CONSTRAINT IF EXISTS ticket_deliveries_status_check;
ALTER TABLE public.ticket_deliveries
  ADD CONSTRAINT ticket_deliveries_status_check CHECK (
    status IN ('pending','uploaded','delivered','viewed','accepted','replaced','cancelled')
  );

ALTER TABLE public.ticket_deliveries
  DROP CONSTRAINT IF EXISTS ticket_deliveries_size_nonneg;
ALTER TABLE public.ticket_deliveries
  ADD CONSTRAINT ticket_deliveries_size_nonneg CHECK (size_bytes IS NULL OR size_bytes >= 0);

-- Drop unique(transaction_id); replace with partial unique on active statuses
ALTER TABLE public.ticket_deliveries
  DROP CONSTRAINT IF EXISTS ticket_deliveries_transaction_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS ux_ticket_delivery_active_per_tx
  ON public.ticket_deliveries (transaction_id)
  WHERE status IN ('pending','uploaded','delivered','viewed','accepted');

CREATE INDEX IF NOT EXISTS idx_ticket_deliveries_status ON public.ticket_deliveries (status);
CREATE INDEX IF NOT EXISTS idx_ticket_deliveries_tx ON public.ticket_deliveries (transaction_id);

-- transactions deadline indexes
CREATE INDEX IF NOT EXISTS idx_tx_delivery_deadline ON public.transactions (seller_delivery_deadline)
  WHERE status = 'awaiting_delivery';
CREATE INDEX IF NOT EXISTS idx_tx_review_deadline ON public.transactions (buyer_review_deadline)
  WHERE status IN ('delivered','buyer_review_period');

-- updated_at trigger on ticket_deliveries
DROP TRIGGER IF EXISTS trg_ticket_deliveries_updated_at ON public.ticket_deliveries;
CREATE TRIGGER trg_ticket_deliveries_updated_at
  BEFORE UPDATE ON public.ticket_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 4) Conversation read cursor (participant-scoped)
CREATE TABLE IF NOT EXISTS public.conversation_reads (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
GRANT SELECT, INSERT, UPDATE ON public.conversation_reads TO authenticated;
GRANT ALL ON public.conversation_reads TO service_role;
ALTER TABLE public.conversation_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cr_own_read ON public.conversation_reads;
CREATE POLICY cr_own_read ON public.conversation_reads FOR SELECT
  USING (auth.uid() = user_id);

-- No direct insert/update policy - handled via RPC.

-- 5) Helper: is participant
CREATE OR REPLACE FUNCTION public.is_tx_participant(_tx uuid, _uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS(SELECT 1 FROM public.transactions WHERE id = _tx AND (buyer_id = _uid OR seller_id = _uid));
$$;

-- 6) ensure_transaction_conversation
CREATE OR REPLACE FUNCTION public.ensure_transaction_conversation(_tx_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  cid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO t FROM public.transactions WHERE id = _tx_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.buyer_id <> uid AND t.seller_id <> uid AND NOT public.is_staff(uid) THEN
    RAISE EXCEPTION 'Not a participant';
  END IF;
  IF t.status IN ('draft','reserved','cancelled','reservation_expired') THEN
    RAISE EXCEPTION 'Messaging is not available in status %', t.status;
  END IF;
  SELECT id INTO cid FROM public.conversations WHERE transaction_id = _tx_id;
  IF cid IS NULL THEN
    INSERT INTO public.conversations (transaction_id) VALUES (_tx_id) RETURNING id INTO cid;
  END IF;
  RETURN cid;
END;
$$;

-- 7) send_transaction_message
CREATE OR REPLACE FUNCTION public.send_transaction_message(
  _tx_id uuid,
  _body text,
  _client_id text DEFAULT NULL,
  _attachment_path text DEFAULT NULL,
  _attachment_mime text DEFAULT NULL,
  _attachment_size bigint DEFAULT NULL,
  _attachment_name text DEFAULT NULL
) RETURNS public.messages LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  cid uuid;
  m public.messages;
  clean text;
  recent_count int;
  max_len int;
  rate_max int;
  other_uid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO t FROM public.transactions WHERE id = _tx_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.buyer_id <> uid AND t.seller_id <> uid THEN
    RAISE EXCEPTION 'Only participants may send messages';
  END IF;
  IF t.status NOT IN ('funds_protected','awaiting_delivery','delivered','buyer_review_period','completed') THEN
    RAISE EXCEPTION 'Messaging is not available in status %', t.status;
  END IF;

  clean := btrim(coalesce(_body, ''));
  SELECT COALESCE((value->>'message_max_length')::int, 2000),
         COALESCE((value->>'message_rate_per_min')::int, 20)
  INTO max_len, rate_max
  FROM public.platform_settings WHERE key = 'delivery';

  IF length(clean) = 0 AND _attachment_path IS NULL THEN
    RAISE EXCEPTION 'Message body or attachment required';
  END IF;
  IF length(clean) > max_len THEN
    RAISE EXCEPTION 'Message exceeds % characters', max_len;
  END IF;

  -- Rate limit
  SELECT count(*) INTO recent_count FROM public.messages
    WHERE sender_id = uid AND created_at > now() - interval '1 minute';
  IF recent_count >= rate_max THEN
    RAISE EXCEPTION 'You are sending messages too quickly. Please wait a moment.';
  END IF;

  -- Idempotency by client_id
  IF _client_id IS NOT NULL THEN
    SELECT * INTO m FROM public.messages
     WHERE sender_id = uid AND client_id = _client_id LIMIT 1;
    IF FOUND THEN RETURN m; END IF;
  END IF;

  cid := public.ensure_transaction_conversation(_tx_id);

  IF _attachment_path IS NOT NULL AND _attachment_path NOT LIKE (_tx_id::text || '/%') THEN
    RAISE EXCEPTION 'Attachment does not belong to this transaction';
  END IF;

  INSERT INTO public.messages (conversation_id, sender_id, body, message_type, client_id,
    attachment_path, attachment_mime, attachment_size, attachment_original_name)
  VALUES (cid, uid, NULLIF(clean,''), 'user', _client_id,
    _attachment_path, _attachment_mime, _attachment_size, _attachment_name)
  RETURNING * INTO m;

  other_uid := CASE WHEN uid = t.buyer_id THEN t.seller_id ELSE t.buyer_id END;
  INSERT INTO public.notifications (user_id, type, title, body, action_url)
  VALUES (other_uid, 'new_message', 'New message',
    substring(coalesce(clean,'Sent an attachment') from 1 for 120),
    '/transactions/' || _tx_id::text);

  RETURN m;
END;
$$;

-- 8) mark_conversation_read
CREATE OR REPLACE FUNCTION public.mark_conversation_read(_conversation_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT tx.* INTO t FROM public.conversations c
    JOIN public.transactions tx ON tx.id = c.transaction_id
    WHERE c.id = _conversation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation not found'; END IF;
  IF t.buyer_id <> uid AND t.seller_id <> uid THEN
    RAISE EXCEPTION 'Not a participant';
  END IF;
  UPDATE public.messages SET read_at = now()
    WHERE conversation_id = _conversation_id
      AND sender_id <> uid AND read_at IS NULL;
  INSERT INTO public.conversation_reads (conversation_id, user_id, last_read_at)
    VALUES (_conversation_id, uid, now())
    ON CONFLICT (conversation_id, user_id) DO UPDATE SET last_read_at = EXCLUDED.last_read_at;
END;
$$;

-- 9) mark_transaction_protected_for_testing (staff-only, demo-only)
CREATE OR REPLACE FUNCTION public.mark_transaction_protected_for_testing(_tx_id uuid)
RETURNS public.transactions LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  demo boolean;
  hours int;
  t public.transactions;
  cid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT public.is_staff(uid) THEN RAISE EXCEPTION 'Staff only'; END IF;

  SELECT COALESCE((value->>'enabled')::boolean, false) INTO demo
    FROM public.platform_settings WHERE key = 'demo_mode';
  IF NOT demo THEN RAISE EXCEPTION 'Demo mode is disabled'; END IF;

  SELECT COALESCE((value->>'seller_deadline_hours')::int, 2) INTO hours
    FROM public.platform_settings WHERE key = 'delivery';

  SELECT * INTO t FROM public.transactions WHERE id = _tx_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.status <> 'reserved' THEN
    RAISE EXCEPTION 'Only reserved transactions can be advanced (current: %)', t.status;
  END IF;
  IF t.reservation_expires_at IS NOT NULL AND t.reservation_expires_at <= now() THEN
    RAISE EXCEPTION 'Reservation has expired';
  END IF;

  UPDATE public.transactions SET
    status = 'awaiting_delivery',
    seller_delivery_deadline = now() + make_interval(hours => hours),
    reservation_expires_at = NULL,
    payment_method = 'demo_testing',
    escrow_provider = 'demo',
    escrow_reference = 'demo_' || t.id::text,
    updated_at = now()
  WHERE id = _tx_id RETURNING * INTO t;

  cid := public.ensure_transaction_conversation(_tx_id);

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES
    (_tx_id, uid, 'protected_demo', 'reserved', 'awaiting_delivery',
      jsonb_build_object('demo', true, 'source', 'mark_transaction_protected_for_testing'));

  INSERT INTO public.messages (conversation_id, sender_id, body, message_type)
  VALUES (cid, NULL, 'Demo protected state activated. No real payment has occurred. The seller must deliver the ticket before the deadline.', 'system');

  INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
    (t.seller_id, 'awaiting_delivery', 'Delivery required (demo)',
      'A test transaction is now awaiting delivery. Please upload or record delivery before the deadline.',
      '/transactions/' || t.id::text),
    (t.buyer_id, 'awaiting_delivery_buyer', 'Your order is being prepared (demo)',
      'This is a demo transaction — no real payment was collected. The seller has been asked to deliver your ticket.',
      '/transactions/' || t.id::text);

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (uid, 'transaction.protected_demo', 'transaction', _tx_id,
    jsonb_build_object('previous_status', 'reserved', 'new_status', 'awaiting_delivery'));

  RETURN t;
END;
$$;

-- 10) start_ticket_delivery — creates pending delivery so seller can upload
CREATE OR REPLACE FUNCTION public.start_ticket_delivery(_tx_id uuid)
RETURNS public.ticket_deliveries LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  d public.ticket_deliveries;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO t FROM public.transactions WHERE id = _tx_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.seller_id <> uid THEN RAISE EXCEPTION 'Only the seller may deliver'; END IF;
  IF t.status <> 'awaiting_delivery' THEN RAISE EXCEPTION 'Delivery is not open in status %', t.status; END IF;

  -- Reuse existing pending row if present
  SELECT * INTO d FROM public.ticket_deliveries
    WHERE transaction_id = _tx_id AND status IN ('pending','uploaded')
    ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN RETURN d; END IF;

  INSERT INTO public.ticket_deliveries (transaction_id, seller_id, delivery_method, status)
  VALUES (_tx_id, t.seller_id,
    (SELECT delivery_method FROM public.listings WHERE id = t.listing_id),
    'pending')
  RETURNING * INTO d;
  RETURN d;
END;
$$;

-- 11) finalize_ticket_delivery — after upload
CREATE OR REPLACE FUNCTION public.finalize_ticket_delivery(
  _delivery_id uuid,
  _storage_path text,
  _original_filename text,
  _mime_type text,
  _size_bytes bigint,
  _seller_note text DEFAULT NULL
) RETURNS public.ticket_deliveries LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  d public.ticket_deliveries;
  t public.transactions;
  cid uuid;
  hours int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO d FROM public.ticket_deliveries WHERE id = _delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Delivery not found'; END IF;
  IF d.seller_id <> uid THEN RAISE EXCEPTION 'Not the seller'; END IF;
  IF d.status = 'delivered' AND d.storage_path = _storage_path THEN RETURN d; END IF; -- idempotent
  IF d.status NOT IN ('pending','uploaded') THEN
    RAISE EXCEPTION 'Delivery cannot be finalized in status %', d.status;
  END IF;

  SELECT * INTO t FROM public.transactions WHERE id = d.transaction_id FOR UPDATE;
  IF t.status <> 'awaiting_delivery' THEN RAISE EXCEPTION 'Transaction not awaiting delivery'; END IF;

  IF _storage_path IS NULL OR _storage_path NOT LIKE (t.id::text || '/%') THEN
    RAISE EXCEPTION 'Invalid storage path';
  END IF;
  IF _mime_type NOT IN ('application/pdf','image/jpeg','image/png','image/webp') THEN
    RAISE EXCEPTION 'Unsupported file type: %', _mime_type;
  END IF;
  IF _size_bytes IS NULL OR _size_bytes <= 0 OR _size_bytes > 15 * 1024 * 1024 THEN
    RAISE EXCEPTION 'File size out of range';
  END IF;

  SELECT COALESCE((value->>'buyer_review_hours')::int, 24) INTO hours
    FROM public.platform_settings WHERE key = 'delivery';

  UPDATE public.ticket_deliveries SET
    storage_path = _storage_path,
    original_filename = _original_filename,
    mime_type = _mime_type,
    size_bytes = _size_bytes,
    seller_note = _seller_note,
    status = 'delivered',
    delivered_at = now(),
    updated_at = now()
  WHERE id = _delivery_id RETURNING * INTO d;

  UPDATE public.transactions SET
    status = 'buyer_review_period',
    buyer_review_deadline = now() + make_interval(hours => hours),
    updated_at = now()
  WHERE id = t.id RETURNING * INTO t;

  cid := public.ensure_transaction_conversation(t.id);

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (t.id, uid, 'ticket_delivered', 'awaiting_delivery', 'buyer_review_period',
    jsonb_build_object('delivery_id', d.id, 'mime_type', _mime_type, 'size_bytes', _size_bytes));

  INSERT INTO public.messages (conversation_id, sender_id, body, message_type)
  VALUES (cid, NULL, 'The seller delivered the ticket. Buyer has ' || hours || ' hours to accept.', 'delivery_update');

  INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
    (t.buyer_id, 'ticket_delivered', 'Your ticket was delivered',
      'Open your transaction to access the ticket securely.',
      '/transactions/' || t.id::text),
    (t.seller_id, 'ticket_delivered_seller', 'Delivery submitted',
      'The buyer has been notified and now has a review period.',
      '/transactions/' || t.id::text);

  RETURN d;
END;
$$;

-- 12) record_external_transfer_delivery
CREATE OR REPLACE FUNCTION public.record_external_transfer_delivery(
  _tx_id uuid,
  _transfer_reference text,
  _seller_note text DEFAULT NULL
) RETURNS public.ticket_deliveries LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  d public.ticket_deliveries;
  cid uuid;
  hours int;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _transfer_reference IS NULL OR length(btrim(_transfer_reference)) < 3 THEN
    RAISE EXCEPTION 'Transfer reference required';
  END IF;
  SELECT * INTO t FROM public.transactions WHERE id = _tx_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.seller_id <> uid THEN RAISE EXCEPTION 'Not the seller'; END IF;
  IF t.status <> 'awaiting_delivery' THEN RAISE EXCEPTION 'Not awaiting delivery'; END IF;

  -- mark any existing pending as cancelled
  UPDATE public.ticket_deliveries SET status = 'cancelled', updated_at = now()
    WHERE transaction_id = _tx_id AND status IN ('pending','uploaded');

  INSERT INTO public.ticket_deliveries (
    transaction_id, seller_id, delivery_method, status,
    transfer_reference, seller_note, delivered_at
  ) VALUES (
    _tx_id, uid,
    (SELECT delivery_method FROM public.listings WHERE id = t.listing_id),
    'delivered', btrim(_transfer_reference), _seller_note, now()
  ) RETURNING * INTO d;

  SELECT COALESCE((value->>'buyer_review_hours')::int, 24) INTO hours
    FROM public.platform_settings WHERE key = 'delivery';

  UPDATE public.transactions SET
    status = 'buyer_review_period',
    buyer_review_deadline = now() + make_interval(hours => hours),
    updated_at = now()
  WHERE id = t.id;

  cid := public.ensure_transaction_conversation(t.id);
  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (_tx_id, uid, 'external_transfer_recorded', 'awaiting_delivery', 'buyer_review_period',
    jsonb_build_object('delivery_id', d.id, 'reference', _transfer_reference));

  INSERT INTO public.messages (conversation_id, sender_id, body, message_type)
  VALUES (cid, NULL,
    'Seller recorded an external transfer. Reference: ' || _transfer_reference || '. Buyer must confirm receipt in the original provider before accepting.',
    'delivery_update');

  INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
    (t.buyer_id, 'transfer_recorded', 'Seller marked ticket as transferred',
      'Verify the transfer in your provider, then accept when confirmed.',
      '/transactions/' || t.id::text);

  RETURN d;
END;
$$;

-- 13) record_delivery_access — logs first buyer access
CREATE OR REPLACE FUNCTION public.record_delivery_access(_delivery_id uuid)
RETURNS public.ticket_deliveries LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  d public.ticket_deliveries;
  t public.transactions;
  cid uuid;
  was_first boolean := false;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO d FROM public.ticket_deliveries WHERE id = _delivery_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Delivery not found'; END IF;
  SELECT * INTO t FROM public.transactions WHERE id = d.transaction_id;
  IF t.buyer_id <> uid AND t.seller_id <> uid AND NOT public.is_staff(uid) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF d.status NOT IN ('delivered','viewed','accepted') THEN
    RAISE EXCEPTION 'Delivery not available';
  END IF;

  IF uid = t.buyer_id THEN
    IF d.first_accessed_at IS NULL THEN
      was_first := true;
      UPDATE public.ticket_deliveries SET first_accessed_at = now(),
        viewed_at = now(),
        status = CASE WHEN status = 'delivered' THEN 'viewed' ELSE status END,
        updated_at = now()
      WHERE id = _delivery_id RETURNING * INTO d;
    ELSE
      UPDATE public.ticket_deliveries SET viewed_at = now(), updated_at = now()
        WHERE id = _delivery_id RETURNING * INTO d;
    END IF;
    IF was_first THEN
      cid := public.ensure_transaction_conversation(t.id);
      INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, metadata)
      VALUES (t.id, uid, 'ticket_first_accessed', jsonb_build_object('delivery_id', d.id));
      INSERT INTO public.messages (conversation_id, sender_id, body, message_type)
        VALUES (cid, NULL, 'Buyer opened the ticket for the first time.', 'delivery_update');
      INSERT INTO public.notifications (user_id, type, title, body, action_url)
        VALUES (t.seller_id, 'ticket_accessed', 'Buyer opened the ticket',
          'The buyer accessed your delivered file.',
          '/transactions/' || t.id::text);
    END IF;
  END IF;

  RETURN d;
END;
$$;

-- 14) accept_ticket_delivery
CREATE OR REPLACE FUNCTION public.accept_ticket_delivery(_tx_id uuid)
RETURNS public.transactions LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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

  UPDATE public.ticket_deliveries SET status = 'accepted', accepted_at = COALESCE(accepted_at, now()), updated_at = now()
    WHERE id = d.id;

  UPDATE public.transactions SET status = 'completed', completed_at = now(), updated_at = now()
    WHERE id = _tx_id RETURNING * INTO t;

  cid := public.ensure_transaction_conversation(_tx_id);
  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (_tx_id, uid, 'delivery_accepted', 'buyer_review_period', 'completed',
    jsonb_build_object('delivery_id', d.id, 'demo', true));
  INSERT INTO public.messages (conversation_id, sender_id, body, message_type)
  VALUES (cid, NULL, 'Buyer accepted the delivery. Transaction completed. Payment settlement is not implemented in this demo.', 'system');
  INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
    (t.seller_id, 'delivery_accepted', 'Delivery accepted',
      'The buyer accepted your delivery. (Demo — no payment settlement.)',
      '/transactions/' || t.id::text),
    (t.buyer_id, 'transaction_completed', 'Transaction complete',
      'Enjoy the event!',
      '/transactions/' || t.id::text);
  RETURN t;
END;
$$;

-- 15) Message attachments bucket policies (bucket created via tool separately)
-- Storage RLS for delivered-tickets — tighten so buyer can only read after delivery
DROP POLICY IF EXISTS delivery_participants_read ON storage.objects;
CREATE POLICY delivery_participants_read ON storage.objects FOR SELECT USING (
  bucket_id = 'delivered-tickets' AND (
    public.is_staff(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.ticket_deliveries d
      JOIN public.transactions t ON t.id = d.transaction_id
      WHERE d.storage_path = objects.name
        AND (
          t.seller_id = auth.uid()
          OR (t.buyer_id = auth.uid() AND d.status IN ('delivered','viewed','accepted'))
        )
    )
  )
);

DROP POLICY IF EXISTS delivery_seller_insert ON storage.objects;
CREATE POLICY delivery_seller_insert ON storage.objects FOR INSERT WITH CHECK (
  bucket_id = 'delivered-tickets'
  AND auth.uid() IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id::text = (storage.foldername(objects.name))[1]
      AND t.seller_id = auth.uid()
      AND t.status = 'awaiting_delivery'
  )
);

-- Grants for new RPCs
REVOKE EXECUTE ON FUNCTION public.ensure_transaction_conversation(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.send_transaction_message(uuid,text,text,text,text,bigint,text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.mark_conversation_read(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.mark_transaction_protected_for_testing(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.start_ticket_delivery(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.finalize_ticket_delivery(uuid,text,text,text,bigint,text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_external_transfer_delivery(uuid,text,text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_delivery_access(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.accept_ticket_delivery(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.ensure_transaction_conversation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_transaction_message(uuid,text,text,text,text,bigint,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_conversation_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_transaction_protected_for_testing(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_ticket_delivery(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_ticket_delivery(uuid,text,text,text,bigint,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_external_transfer_delivery(uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_delivery_access(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_ticket_delivery(uuid) TO authenticated;

-- Enable realtime on messages
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
