
-- Columns
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS reservation_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS ux_tx_buyer_idem
  ON public.transactions(buyer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tx_status_expires
  ON public.transactions(status, reservation_expires_at)
  WHERE status = 'reserved';

-- Reservation duration setting (idempotent)
INSERT INTO public.platform_settings (key, value)
VALUES ('reservation', '{"duration_seconds": 900}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Tighten RLS on transactions: revoke direct client insert/update
DROP POLICY IF EXISTS "tx_buyer_insert" ON public.transactions;
DROP POLICY IF EXISTS "tx_staff_update" ON public.transactions;
-- Keep tx_participants_read

-- Ensure no INSERT/UPDATE/DELETE policies exist for regular users on transaction_events beyond staff insert (already fine)

-- Reservation duration helper
CREATE OR REPLACE FUNCTION public.reservation_duration_seconds()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(((value->>'duration_seconds')::int), 900)
  FROM public.platform_settings WHERE key = 'reservation'
$$;
REVOKE ALL ON FUNCTION public.reservation_duration_seconds() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reservation_duration_seconds() TO authenticated, service_role;

-- Canonical server-side fee calc
CREATE OR REPLACE FUNCTION public.calc_transaction_amounts(_price numeric, _quantity int)
RETURNS TABLE(subtotal numeric, buyer_fee numeric, seller_fee numeric, total numeric, seller_proceeds numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s jsonb;
  buyer_pct numeric;
  seller_pct numeric;
  min_fee numeric;
  sub numeric;
  bf numeric;
  sf numeric;
BEGIN
  SELECT value INTO s FROM public.platform_settings WHERE key = 'fees';
  buyer_pct := COALESCE((s->>'buyer_pct')::numeric, 0.05);
  seller_pct := COALESCE((s->>'seller_pct')::numeric, 0.05);
  min_fee := COALESCE((s->>'min_fee')::numeric, 1);
  sub := round(_price * _quantity, 2);
  IF sub > 0 THEN
    bf := greatest(round(sub * buyer_pct, 2), min_fee);
    sf := greatest(round(sub * seller_pct, 2), min_fee);
  ELSE
    bf := 0; sf := 0;
  END IF;
  subtotal := sub;
  buyer_fee := bf;
  seller_fee := sf;
  total := sub + bf;
  seller_proceeds := sub - sf;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.calc_transaction_amounts(numeric, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calc_transaction_amounts(numeric, int) TO authenticated, service_role;

-- reserve_listing RPC
CREATE OR REPLACE FUNCTION public.reserve_listing(
  _listing_id uuid,
  _quantity int,
  _idempotency_key text
)
RETURNS TABLE(transaction_id uuid, reservation_expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  -- Idempotency
  SELECT * INTO existing FROM public.transactions
    WHERE buyer_id = uid AND idempotency_key = _idempotency_key
    LIMIT 1;
  IF FOUND THEN
    transaction_id := existing.id;
    reservation_expires_at := existing.reservation_expires_at;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Lock listing
  SELECT * INTO l FROM public.listings WHERE id = _listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;
  IF l.status <> 'active' THEN RAISE EXCEPTION 'Listing is not available'; END IF;
  IF l.verification_status <> 'approved' THEN RAISE EXCEPTION 'Listing is not approved'; END IF;
  IF l.expires_at IS NOT NULL AND l.expires_at <= now() THEN RAISE EXCEPTION 'Listing has expired'; END IF;
  IF l.seller_id = uid THEN RAISE EXCEPTION 'You cannot reserve your own listing'; END IF;
  IF _quantity > l.quantity_available THEN
    RAISE EXCEPTION 'Only % ticket(s) still available', l.quantity_available;
  END IF;

  -- Event validation
  SELECT * INTO ev FROM public.events WHERE id = l.event_id;
  IF NOT FOUND OR ev.status <> 'scheduled' OR ev.starts_at <= now() THEN
    RAISE EXCEPTION 'Event is no longer eligible';
  END IF;

  -- Server-computed amounts (ignore any client input)
  SELECT * INTO amounts FROM public.calc_transaction_amounts(l.price_per_ticket, _quantity);

  duration_s := public.reservation_duration_seconds();
  deadline := now() + make_interval(secs => duration_s);
  prev_avail := l.quantity_available;

  -- Create transaction
  INSERT INTO public.transactions (
    listing_id, buyer_id, seller_id, quantity,
    subtotal, buyer_fee, seller_fee, network_fee, total, seller_proceeds,
    currency, status, reservation_expires_at, idempotency_key, escrow_provider
  ) VALUES (
    l.id, uid, l.seller_id, _quantity,
    amounts.subtotal, amounts.buyer_fee, amounts.seller_fee, 0, amounts.total, amounts.seller_proceeds,
    l.currency, 'reserved', deadline, _idempotency_key, 'demo'
  ) RETURNING * INTO new_tx;

  -- Reduce inventory atomically
  UPDATE public.listings SET
    quantity_available = quantity_available - _quantity,
    status = CASE WHEN quantity_available - _quantity = 0 THEN 'reserved'::listing_status ELSE status END,
    updated_at = now()
  WHERE id = l.id;

  SELECT status INTO new_status_listing FROM public.listings WHERE id = l.id;

  -- Timeline event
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

  -- Notifications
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
$$;
REVOKE ALL ON FUNCTION public.reserve_listing(uuid, int, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_listing(uuid, int, text) TO authenticated;

-- cancel_reserved_transaction
CREATE OR REPLACE FUNCTION public.cancel_reserved_transaction(_transaction_id uuid)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  t public.transactions;
  l public.listings;
  prev_avail int;
  new_status_listing public.listing_status;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  SELECT * INTO t FROM public.transactions WHERE id = _transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF t.buyer_id <> uid THEN RAISE EXCEPTION 'Only the buyer can cancel this reservation'; END IF;
  IF t.status <> 'reserved' THEN
    -- idempotent: return current state without changes
    RETURN t;
  END IF;

  SELECT * INTO l FROM public.listings WHERE id = t.listing_id FOR UPDATE;
  prev_avail := COALESCE(l.quantity_available, 0);

  UPDATE public.listings SET
    quantity_available = quantity_available + t.quantity,
    status = CASE WHEN status = 'reserved'::listing_status AND (quantity_available + t.quantity) > 0
                  THEN 'active'::listing_status ELSE status END,
    updated_at = now()
  WHERE id = t.listing_id;

  SELECT status INTO new_status_listing FROM public.listings WHERE id = t.listing_id;

  UPDATE public.transactions SET
    status = 'cancelled',
    cancelled_at = now(),
    updated_at = now()
  WHERE id = t.id
  RETURNING * INTO t;

  INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
  VALUES (t.id, uid, 'reservation_cancelled', 'reserved', 'cancelled',
    jsonb_build_object('listing_id', t.listing_id, 'quantity', t.quantity,
      'previous_available', prev_avail, 'new_available', prev_avail + t.quantity,
      'listing_new_status', new_status_listing, 'source', 'cancel_reserved_transaction'));

  INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
    (t.buyer_id, 'reservation_cancelled', 'Reservation cancelled',
      'Your reservation was cancelled and the tickets were released.',
      '/transactions/' || t.id::text),
    (t.seller_id, 'reservation_cancelled_seller', 'A reservation was cancelled',
      t.quantity || ' ticket(s) returned to your inventory.',
      '/transactions/' || t.id::text);

  RETURN t;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_reserved_transaction(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_reserved_transaction(uuid) TO authenticated;

-- expire_reserved_transactions
CREATE OR REPLACE FUNCTION public.expire_reserved_transactions(_limit int DEFAULT 200)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  processed int := 0;
  prev_avail int;
  new_status_listing public.listing_status;
BEGIN
  FOR r IN
    SELECT id FROM public.transactions
    WHERE status = 'reserved' AND reservation_expires_at IS NOT NULL AND reservation_expires_at <= now()
    ORDER BY reservation_expires_at ASC
    LIMIT _limit
    FOR UPDATE SKIP LOCKED
  LOOP
    DECLARE t public.transactions; BEGIN
      SELECT * INTO t FROM public.transactions WHERE id = r.id;
      IF t.status <> 'reserved' THEN CONTINUE; END IF;

      SELECT quantity_available INTO prev_avail FROM public.listings WHERE id = t.listing_id FOR UPDATE;

      UPDATE public.listings SET
        quantity_available = quantity_available + t.quantity,
        status = CASE WHEN status = 'reserved'::listing_status AND (quantity_available + t.quantity) > 0
                      THEN 'active'::listing_status ELSE status END,
        updated_at = now()
      WHERE id = t.listing_id;

      SELECT status INTO new_status_listing FROM public.listings WHERE id = t.listing_id;

      UPDATE public.transactions SET
        status = 'reservation_expired', cancelled_at = now(), updated_at = now()
      WHERE id = t.id;

      INSERT INTO public.transaction_events (transaction_id, actor_id, event_type, previous_status, new_status, metadata)
      VALUES (t.id, NULL, 'reservation_expired', 'reserved', 'reservation_expired',
        jsonb_build_object('listing_id', t.listing_id, 'quantity', t.quantity,
          'previous_available', prev_avail, 'new_available', prev_avail + t.quantity,
          'listing_new_status', new_status_listing, 'source', 'expire_reserved_transactions'));

      INSERT INTO public.notifications (user_id, type, title, body, action_url) VALUES
        (t.buyer_id, 'reservation_expired', 'Reservation expired',
          'Your ticket hold expired. You can start a new reservation any time.',
          '/transactions/' || t.id::text),
        (t.seller_id, 'reservation_expired_seller', 'A hold expired',
          t.quantity || ' ticket(s) returned to your inventory.',
          '/transactions/' || t.id::text);

      processed := processed + 1;
    END;
  END LOOP;
  RETURN processed;
END;
$$;
REVOKE ALL ON FUNCTION public.expire_reserved_transactions(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_reserved_transactions(int) TO authenticated, service_role;
