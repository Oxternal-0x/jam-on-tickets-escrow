
-- 1. Trigger: restrict seller-side updates to safe columns and allowed transitions
CREATE OR REPLACE FUNCTION public.listings_guard_seller_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_priv boolean := public.is_staff(auth.uid());
BEGIN
  IF is_priv THEN
    RETURN NEW;
  END IF;

  -- Sellers must not modify moderator-only fields
  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.moderation_reason IS DISTINCT FROM OLD.moderation_reason
     OR NEW.published_at IS DISTINCT FROM OLD.published_at
     OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
    RAISE EXCEPTION 'Not allowed to modify moderation fields';
  END IF;

  -- Sellers may only transition status via approved server functions.
  -- Direct UPDATEs must keep status the same.
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Status must be changed via submit_listing or cancel_listing';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_listings_guard_seller ON public.listings;
CREATE TRIGGER trg_listings_guard_seller
BEFORE UPDATE ON public.listings
FOR EACH ROW EXECUTE FUNCTION public.listings_guard_seller_update();

-- 2. submit_listing: draft -> pending_review
CREATE OR REPLACE FUNCTION public.submit_listing(_listing_id uuid)
RETURNS public.listings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  l public.listings;
  ev_count int;
BEGIN
  SELECT * INTO l FROM public.listings WHERE id = _listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;
  IF l.seller_id <> auth.uid() THEN RAISE EXCEPTION 'Not the listing owner'; END IF;
  IF l.status NOT IN ('draft','rejected') THEN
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
$$;

REVOKE ALL ON FUNCTION public.submit_listing(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_listing(uuid) TO authenticated;

-- 3. cancel_listing: seller cancels draft/pending/active
CREATE OR REPLACE FUNCTION public.cancel_listing(_listing_id uuid)
RETURNS public.listings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  l public.listings;
BEGIN
  SELECT * INTO l FROM public.listings WHERE id = _listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;
  IF l.seller_id <> auth.uid() AND NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF l.status NOT IN ('draft','pending_review','active') THEN
    RAISE EXCEPTION 'Listing cannot be cancelled in status %', l.status;
  END IF;
  UPDATE public.listings SET
    status = 'cancelled',
    cancelled_at = now(),
    updated_at = now()
  WHERE id = _listing_id
  RETURNING * INTO l;
  RETURN l;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_listing(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_listing(uuid) TO authenticated;

-- 4. delete_draft_listing: only drafts, cascades evidence via FK
CREATE OR REPLACE FUNCTION public.delete_draft_listing(_listing_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  l public.listings;
BEGIN
  SELECT * INTO l FROM public.listings WHERE id = _listing_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF l.seller_id <> auth.uid() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF l.status NOT IN ('draft','rejected','cancelled','expired') THEN
    RAISE EXCEPTION 'Listing cannot be deleted in status %', l.status;
  END IF;
  DELETE FROM public.listings WHERE id = _listing_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_draft_listing(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_draft_listing(uuid) TO authenticated;
