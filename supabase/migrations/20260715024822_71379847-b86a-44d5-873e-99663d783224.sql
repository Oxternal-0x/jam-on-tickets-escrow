
-- 1. Listings: new fields
ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS restrictions text,
  ADD COLUMN IF NOT EXISTS seller_notes text,
  ADD COLUMN IF NOT EXISTS instant_delivery boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS moderation_reason text,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS buyer_fee numeric(12,2) NOT NULL DEFAULT 0;

-- Seat range sanity: if both provided, start <= end lexicographically
-- (kept as trigger-free simple check; nullable friendly)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_seat_range_valid') THEN
    ALTER TABLE public.listings
      ADD CONSTRAINT listings_seat_range_valid
      CHECK (seat_start IS NULL OR seat_end IS NULL OR seat_start <= seat_end);
  END IF;
END $$;

-- 2. Public listing visibility: tighten
DROP POLICY IF EXISTS listings_public_active ON public.listings;
CREATE POLICY listings_public_active ON public.listings
  FOR SELECT
  USING (
    status = 'active'::listing_status
    AND verification_status = 'approved'
    AND quantity_available > 0
    AND (expires_at IS NULL OR expires_at > now())
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = listings.event_id
        AND e.status = 'scheduled'::event_status
    )
  );

-- 3. Indexes
CREATE INDEX IF NOT EXISTS idx_listings_price ON public.listings(price_per_ticket);
CREATE INDEX IF NOT EXISTS idx_listings_verification ON public.listings(verification_status);
CREATE INDEX IF NOT EXISTS idx_listings_created ON public.listings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_category ON public.events(category);
CREATE INDEX IF NOT EXISTS idx_venues_city ON public.venues(city);

-- 4. Full text search across event title, performer, venue, city
CREATE OR REPLACE FUNCTION public.events_search_vector(
  _title text, _performer text, _category text, _venue_name text, _city text
) RETURNS tsvector
LANGUAGE sql IMMUTABLE
SET search_path = public
AS $$
  SELECT
    setweight(to_tsvector('simple', coalesce(_title,'')), 'A') ||
    setweight(to_tsvector('simple', coalesce(_performer,'')), 'A') ||
    setweight(to_tsvector('simple', coalesce(_venue_name,'')), 'B') ||
    setweight(to_tsvector('simple', coalesce(_city,'')), 'C') ||
    setweight(to_tsvector('simple', coalesce(_category,'')), 'C')
$$;

-- Materialized helper column on events for title+performer+category
ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(title,'')), 'A') ||
    setweight(to_tsvector('simple', coalesce(performer,'')), 'A') ||
    setweight(to_tsvector('simple', coalesce(category,'')), 'C')
  ) STORED;
CREATE INDEX IF NOT EXISTS idx_events_search_tsv ON public.events USING gin(search_tsv);

-- 5. event_requests table
CREATE TABLE IF NOT EXISTS public.event_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  performer text,
  venue_name text,
  city text,
  state text,
  starts_at timestamptz,
  external_url text,
  notes text,
  status text NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  reviewed_by uuid REFERENCES auth.users(id),
  reviewed_at timestamptz,
  moderation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_requests TO authenticated;
GRANT ALL ON public.event_requests TO service_role;

ALTER TABLE public.event_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY event_requests_owner_read ON public.event_requests
  FOR SELECT TO authenticated
  USING (auth.uid() = requester_id OR is_staff(auth.uid()));

CREATE POLICY event_requests_owner_insert ON public.event_requests
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = requester_id);

CREATE POLICY event_requests_owner_update ON public.event_requests
  FOR UPDATE TO authenticated
  USING (
    (auth.uid() = requester_id AND status = 'pending')
    OR is_staff(auth.uid())
  )
  WITH CHECK (
    (auth.uid() = requester_id AND status = 'pending')
    OR is_staff(auth.uid())
  );

CREATE POLICY event_requests_owner_delete ON public.event_requests
  FOR DELETE TO authenticated
  USING (auth.uid() = requester_id AND status = 'pending');

CREATE TRIGGER trg_event_requests_updated
  BEFORE UPDATE ON public.event_requests
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX IF NOT EXISTS idx_event_requests_requester ON public.event_requests(requester_id);
CREATE INDEX IF NOT EXISTS idx_event_requests_status ON public.event_requests(status);
