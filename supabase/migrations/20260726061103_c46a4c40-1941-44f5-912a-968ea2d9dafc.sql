
-- =========================================================================
-- Phase A: Live-event integration schema (Ticketmaster)
-- Additive; preserves RC1.1 baseline behavior.
-- =========================================================================

-- 1) events: provider metadata
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS provider_event_id text,
  ADD COLUMN IF NOT EXISTS event_url text,
  ADD COLUMN IF NOT EXISTS sales_start_at timestamptz,
  ADD COLUMN IF NOT EXISTS sales_end_at timestamptz,
  ADD COLUMN IF NOT EXISTS min_price_official numeric(12,2),
  ADD COLUMN IF NOT EXISTS max_price_official numeric(12,2),
  ADD COLUMN IF NOT EXISTS official_currency text,
  ADD COLUMN IF NOT EXISTS classification text,
  ADD COLUMN IF NOT EXISTS subgenre text,
  ADD COLUMN IF NOT EXISTS promoter text,
  ADD COLUMN IF NOT EXISTS last_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS raw jsonb;

ALTER TABLE public.events
  ADD CONSTRAINT events_provider_check
    CHECK (provider IN ('internal','ticketmaster')) NOT VALID;
ALTER TABLE public.events VALIDATE CONSTRAINT events_provider_check;

CREATE UNIQUE INDEX IF NOT EXISTS ux_events_provider_ext_id
  ON public.events (provider, provider_event_id)
  WHERE provider_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_events_provider
  ON public.events (provider) WHERE provider <> 'internal';

-- 2) transactions: provider transfer fields
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS provider_transfer_reference text,
  ADD COLUMN IF NOT EXISTS provider_transfer_sent_at timestamptz;

-- 3) event_sync_runs: audit table
CREATE TABLE IF NOT EXISTS public.event_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL,
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running','success','partial','error')),
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  events_upserted integer NOT NULL DEFAULT 0,
  venues_upserted integer NOT NULL DEFAULT 0,
  pages_fetched integer NOT NULL DEFAULT 0,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  triggered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

GRANT SELECT ON public.event_sync_runs TO authenticated;
GRANT ALL ON public.event_sync_runs TO service_role;

ALTER TABLE public.event_sync_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "event_sync_runs_staff_read"
  ON public.event_sync_runs FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

-- No INSERT/UPDATE/DELETE policies: writes flow only via service_role.

CREATE INDEX IF NOT EXISTS idx_event_sync_runs_started_at
  ON public.event_sync_runs (started_at DESC);

-- =========================================================================
-- 4) upsert_ticketmaster_event RPC — service_role only.
-- Payload shape (all strings unless noted):
-- {
--   provider_event_id, title, performer?, category, classification?,
--   subgenre?, promoter?, starts_at (ISO), sales_start_at?, sales_end_at?,
--   image_url?, description?, event_url?, official_currency?,
--   min_price_official? (number), max_price_official? (number),
--   status? (event_status), raw (jsonb),
--   venue: { name, city, state?, country?, address?, postal_code?,
--           latitude? (number), longitude? (number), timezone? }
-- }
-- Returns: jsonb { event_id, venue_id, inserted (bool), venue_inserted (bool) }
-- =========================================================================
CREATE OR REPLACE FUNCTION public.upsert_ticketmaster_event(_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v public.venues;
  v_name text;
  v_city text;
  v_state text;
  v_country text;
  v_address text;
  v_postal text;
  v_lat numeric;
  v_lng numeric;
  v_tz text;
  v_id uuid;
  venue_inserted boolean := false;
  event_inserted boolean := false;
  ev public.events;
  ext_id text;
  new_status public.event_status;
BEGIN
  IF _payload IS NULL THEN RAISE EXCEPTION 'payload required'; END IF;

  ext_id := _payload->>'provider_event_id';
  IF ext_id IS NULL OR length(btrim(ext_id)) = 0 THEN
    RAISE EXCEPTION 'provider_event_id required';
  END IF;

  -- Venue upsert (match by name + city, case-insensitive)
  v_name := coalesce(_payload->'venue'->>'name', 'Unknown venue');
  v_city := coalesce(_payload->'venue'->>'city', 'Unknown');
  v_state := _payload->'venue'->>'state';
  v_country := coalesce(_payload->'venue'->>'country', 'US');
  v_address := _payload->'venue'->>'address';
  v_postal := _payload->'venue'->>'postal_code';
  v_lat := NULLIF(_payload->'venue'->>'latitude','')::numeric;
  v_lng := NULLIF(_payload->'venue'->>'longitude','')::numeric;
  v_tz := _payload->'venue'->>'timezone';

  SELECT * INTO v FROM public.venues
    WHERE lower(name) = lower(v_name) AND lower(city) = lower(v_city)
    LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.venues (name, city, state, country, address, postal_code, latitude, longitude, timezone)
    VALUES (v_name, v_city, v_state, v_country, v_address, v_postal, v_lat, v_lng, v_tz)
    RETURNING * INTO v;
    venue_inserted := true;
  ELSE
    -- Enrich missing venue fields; never overwrite existing user-provided data.
    UPDATE public.venues SET
      state = COALESCE(state, v_state),
      address = COALESCE(address, v_address),
      postal_code = COALESCE(postal_code, v_postal),
      latitude = COALESCE(latitude, v_lat),
      longitude = COALESCE(longitude, v_lng),
      timezone = COALESCE(timezone, v_tz)
    WHERE id = v.id;
  END IF;
  v_id := v.id;

  new_status := COALESCE(
    NULLIF(_payload->>'status','')::public.event_status,
    'scheduled'::public.event_status
  );

  -- Event upsert by (provider, provider_event_id)
  SELECT * INTO ev FROM public.events
    WHERE provider = 'ticketmaster' AND provider_event_id = ext_id
    LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.events (
      title, performer, category, venue_id, starts_at,
      image_url, description, source, external_event_id, status,
      provider, provider_event_id, event_url,
      sales_start_at, sales_end_at,
      min_price_official, max_price_official, official_currency,
      classification, subgenre, promoter, last_synced_at, raw
    ) VALUES (
      coalesce(_payload->>'title','Untitled'),
      _payload->>'performer',
      coalesce(_payload->>'category','other'),
      v_id,
      coalesce((_payload->>'starts_at')::timestamptz, now() + interval '30 days'),
      _payload->>'image_url',
      _payload->>'description',
      'ticketmaster',
      ext_id,
      new_status,
      'ticketmaster',
      ext_id,
      _payload->>'event_url',
      NULLIF(_payload->>'sales_start_at','')::timestamptz,
      NULLIF(_payload->>'sales_end_at','')::timestamptz,
      NULLIF(_payload->>'min_price_official','')::numeric,
      NULLIF(_payload->>'max_price_official','')::numeric,
      _payload->>'official_currency',
      _payload->>'classification',
      _payload->>'subgenre',
      _payload->>'promoter',
      now(),
      _payload->'raw'
    ) RETURNING * INTO ev;
    event_inserted := true;
  ELSE
    UPDATE public.events SET
      title = coalesce(_payload->>'title', title),
      performer = coalesce(_payload->>'performer', performer),
      category = coalesce(_payload->>'category', category),
      venue_id = v_id,
      starts_at = coalesce((_payload->>'starts_at')::timestamptz, starts_at),
      image_url = coalesce(_payload->>'image_url', image_url),
      description = coalesce(_payload->>'description', description),
      status = new_status,
      event_url = coalesce(_payload->>'event_url', event_url),
      sales_start_at = coalesce(NULLIF(_payload->>'sales_start_at','')::timestamptz, sales_start_at),
      sales_end_at = coalesce(NULLIF(_payload->>'sales_end_at','')::timestamptz, sales_end_at),
      min_price_official = coalesce(NULLIF(_payload->>'min_price_official','')::numeric, min_price_official),
      max_price_official = coalesce(NULLIF(_payload->>'max_price_official','')::numeric, max_price_official),
      official_currency = coalesce(_payload->>'official_currency', official_currency),
      classification = coalesce(_payload->>'classification', classification),
      subgenre = coalesce(_payload->>'subgenre', subgenre),
      promoter = coalesce(_payload->>'promoter', promoter),
      last_synced_at = now(),
      raw = coalesce(_payload->'raw', raw)
    WHERE id = ev.id
    RETURNING * INTO ev;
  END IF;

  RETURN jsonb_build_object(
    'event_id', ev.id,
    'venue_id', v_id,
    'inserted', event_inserted,
    'venue_inserted', venue_inserted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_ticketmaster_event(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_ticketmaster_event(jsonb) TO service_role;

-- =========================================================================
-- 5) mark_provider_transfer_sent RPC — seller-only.
-- Records a provider transfer (Ticketmaster mobile transfer, etc.), moves
-- the transaction into the buyer review period, and notifies the buyer.
-- No ticket file is stored: we only record a reference the seller and
-- buyer both see in the provider (e.g. transfer recipient email masked).
-- =========================================================================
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
  hours int;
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

  -- Retire any pending delivery row (same unique index as file deliveries).
  UPDATE public.ticket_deliveries SET status = 'replaced', updated_at = now()
   WHERE transaction_id = _tx_id AND status IN ('pending','uploaded');

  INSERT INTO public.ticket_deliveries (
    transaction_id, seller_id, delivery_method, status,
    transfer_reference, seller_note, delivered_at
  ) VALUES (
    _tx_id, uid, 'mobile_transfer', 'delivered',
    ref, NULLIF(btrim(coalesce(_seller_note,'')),''), now()
  ) RETURNING * INTO d;

  SELECT COALESCE((value->>'buyer_review_hours')::int, 24) INTO hours
    FROM public.platform_settings WHERE key = 'delivery';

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
