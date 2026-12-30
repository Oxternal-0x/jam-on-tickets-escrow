
-- 1. Enum extensions
ALTER TYPE public.listing_status ADD VALUE IF NOT EXISTS 'needs_info';
ALTER TYPE public.evidence_review_status ADD VALUE IF NOT EXISTS 'insufficient';
ALTER TYPE public.evidence_review_status ADD VALUE IF NOT EXISTS 'suspicious';

-- 2. Private staff notes + info-requested tracking
ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS staff_notes text;
ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS info_requested_at timestamptz;
ALTER TABLE public.event_requests ADD COLUMN IF NOT EXISTS staff_notes text;
ALTER TABLE public.event_requests ADD COLUMN IF NOT EXISTS duplicate_of_event_id uuid REFERENCES public.events(id) ON DELETE SET NULL;
ALTER TABLE public.event_requests ADD COLUMN IF NOT EXISTS created_event_id uuid REFERENCES public.events(id) ON DELETE SET NULL;

-- 3. Rebuild guard trigger to also block staff_notes / info_requested_at by sellers
CREATE OR REPLACE FUNCTION public.listings_guard_seller_update()
RETURNS trigger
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

  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.moderation_reason IS DISTINCT FROM OLD.moderation_reason
     OR NEW.staff_notes IS DISTINCT FROM OLD.staff_notes
     OR NEW.info_requested_at IS DISTINCT FROM OLD.info_requested_at
     OR NEW.published_at IS DISTINCT FROM OLD.published_at
     OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at THEN
    RAISE EXCEPTION 'Not allowed to modify moderation fields';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Status must be changed via submit_listing or cancel_listing';
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Allow seller to resubmit from needs_info state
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
$$;

-- 5. moderate_listing: approve / reject / request_info / suspend
CREATE OR REPLACE FUNCTION public.moderate_listing(
  _listing_id uuid,
  _action text,
  _reason text DEFAULT NULL,
  _staff_notes text DEFAULT NULL
)
RETURNS public.listings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  l public.listings;
  prev_status public.listing_status;
  prev_verif text;
  new_status public.listing_status;
  new_verif text;
  notif_title text;
  notif_body text;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO l FROM public.listings WHERE id = _listing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found'; END IF;

  prev_status := l.status;
  prev_verif := l.verification_status;

  IF _action = 'approve' THEN
    IF l.status <> 'pending_review' THEN
      RAISE EXCEPTION 'Only pending_review listings can be approved (current: %)', l.status;
    END IF;
    IF (SELECT count(*) FROM public.listing_evidence WHERE listing_id = _listing_id) < 1 THEN
      RAISE EXCEPTION 'Cannot approve listing without evidence';
    END IF;
    new_status := 'active';
    new_verif := 'approved';
    UPDATE public.listings SET
      status = new_status,
      verification_status = new_verif,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      published_at = COALESCE(published_at, now()),
      staff_notes = COALESCE(_staff_notes, staff_notes),
      moderation_reason = NULL,
      updated_at = now()
    WHERE id = _listing_id RETURNING * INTO l;
    notif_title := 'Your listing was approved';
    notif_body := 'It is now live on the marketplace.';

  ELSIF _action = 'reject' THEN
    IF _reason IS NULL OR length(btrim(_reason)) = 0 THEN
      RAISE EXCEPTION 'A rejection reason is required';
    END IF;
    IF l.status NOT IN ('pending_review','needs_info') THEN
      RAISE EXCEPTION 'Cannot reject in status %', l.status;
    END IF;
    new_status := 'rejected';
    new_verif := 'rejected';
    UPDATE public.listings SET
      status = new_status,
      verification_status = new_verif,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      moderation_reason = _reason,
      staff_notes = COALESCE(_staff_notes, staff_notes),
      updated_at = now()
    WHERE id = _listing_id RETURNING * INTO l;
    notif_title := 'Your listing was rejected';
    notif_body := _reason;

  ELSIF _action = 'request_info' THEN
    IF _reason IS NULL OR length(btrim(_reason)) = 0 THEN
      RAISE EXCEPTION 'A message to the seller is required';
    END IF;
    IF l.status NOT IN ('pending_review','active') THEN
      RAISE EXCEPTION 'Cannot request info in status %', l.status;
    END IF;
    new_status := 'needs_info';
    new_verif := 'needs_info';
    UPDATE public.listings SET
      status = new_status,
      verification_status = new_verif,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      moderation_reason = _reason,
      staff_notes = COALESCE(_staff_notes, staff_notes),
      info_requested_at = now(),
      updated_at = now()
    WHERE id = _listing_id RETURNING * INTO l;
    notif_title := 'More information needed on your listing';
    notif_body := _reason;

  ELSIF _action = 'suspend' THEN
    IF _reason IS NULL OR length(btrim(_reason)) = 0 THEN
      RAISE EXCEPTION 'A suspension reason is required';
    END IF;
    IF l.status NOT IN ('active','pending_review','needs_info') THEN
      RAISE EXCEPTION 'Cannot suspend in status %', l.status;
    END IF;
    new_status := 'suspended';
    new_verif := 'rejected';
    UPDATE public.listings SET
      status = new_status,
      verification_status = new_verif,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      moderation_reason = _reason,
      staff_notes = COALESCE(_staff_notes, staff_notes),
      updated_at = now()
    WHERE id = _listing_id RETURNING * INTO l;
    notif_title := 'Your listing was suspended';
    notif_body := _reason;

  ELSE
    RAISE EXCEPTION 'Unknown moderation action: %', _action;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    auth.uid(),
    'listing.' || _action,
    'listing',
    _listing_id,
    jsonb_build_object(
      'previous_status', prev_status,
      'previous_verification', prev_verif,
      'new_status', new_status,
      'new_verification', new_verif,
      'reason', _reason,
      'has_private_notes', (_staff_notes IS NOT NULL AND length(btrim(_staff_notes)) > 0)
    )
  );

  INSERT INTO public.notifications (user_id, type, title, body, action_url)
  VALUES (
    l.seller_id,
    'listing_' || _action,
    notif_title,
    notif_body,
    '/my-listings'
  );

  RETURN l;
END;
$$;

-- 6. set_evidence_review
CREATE OR REPLACE FUNCTION public.set_evidence_review(
  _evidence_id uuid,
  _status public.evidence_review_status,
  _notes text DEFAULT NULL
)
RETURNS public.listing_evidence
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ev public.listing_evidence;
  prev_status public.evidence_review_status;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT * INTO ev FROM public.listing_evidence WHERE id = _evidence_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence not found'; END IF;
  prev_status := ev.review_status;

  UPDATE public.listing_evidence SET
    review_status = _status,
    reviewer_id = auth.uid(),
    reviewed_at = now(),
    review_notes = _notes
  WHERE id = _evidence_id
  RETURNING * INTO ev;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'evidence.review', 'listing_evidence', _evidence_id,
    jsonb_build_object('previous_status', prev_status, 'new_status', _status, 'listing_id', ev.listing_id));

  RETURN ev;
END;
$$;

-- 7. moderate_event_request
CREATE OR REPLACE FUNCTION public.moderate_event_request(
  _request_id uuid,
  _action text,
  _reason text DEFAULT NULL,
  _staff_notes text DEFAULT NULL,
  _link_event_id uuid DEFAULT NULL,
  _new_event jsonb DEFAULT NULL
)
RETURNS public.event_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.event_requests;
  prev_status text;
  new_status text;
  new_event_id uuid;
  new_venue_id uuid;
  v_name text;
  v_city text;
  v_state text;
  v_tz text;
  notif_title text;
  notif_body text;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT * INTO r FROM public.event_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
  prev_status := r.status;

  IF _action = 'approve_new' THEN
    IF _new_event IS NULL THEN RAISE EXCEPTION 'New event data required'; END IF;
    v_name := COALESCE(_new_event->>'venue_name', r.venue_name);
    v_city := COALESCE(_new_event->>'venue_city', r.city);
    v_state := COALESCE(_new_event->>'venue_state', r.state);
    v_tz := _new_event->>'venue_timezone';
    IF v_name IS NULL OR v_city IS NULL THEN RAISE EXCEPTION 'Venue name and city required'; END IF;

    SELECT id INTO new_venue_id FROM public.venues
      WHERE lower(name) = lower(v_name) AND lower(city) = lower(v_city)
      LIMIT 1;
    IF new_venue_id IS NULL THEN
      INSERT INTO public.venues (name, city, state, timezone)
      VALUES (v_name, v_city, v_state, v_tz)
      RETURNING id INTO new_venue_id;
    END IF;

    INSERT INTO public.events (title, performer, category, venue_id, starts_at, image_url, description, source, external_event_id, status)
    VALUES (
      COALESCE(_new_event->>'title', r.title),
      COALESCE(_new_event->>'performer', r.performer),
      COALESCE(_new_event->>'category', 'other'),
      new_venue_id,
      COALESCE((_new_event->>'starts_at')::timestamptz, r.starts_at),
      _new_event->>'image_url',
      _new_event->>'description',
      'staff_request',
      r.external_url,
      'scheduled'
    ) RETURNING id INTO new_event_id;

    new_status := 'approved';
    UPDATE public.event_requests SET
      status = new_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      created_event_id = new_event_id,
      staff_notes = COALESCE(_staff_notes, staff_notes),
      moderation_reason = _reason,
      updated_at = now()
    WHERE id = _request_id RETURNING * INTO r;
    notif_title := 'Your event request was approved';
    notif_body := 'The event is now available on the marketplace.';

  ELSIF _action = 'approve_link' THEN
    IF _link_event_id IS NULL THEN RAISE EXCEPTION 'Linked event id required'; END IF;
    new_status := 'approved';
    UPDATE public.event_requests SET
      status = new_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      created_event_id = _link_event_id,
      staff_notes = COALESCE(_staff_notes, staff_notes),
      moderation_reason = _reason,
      updated_at = now()
    WHERE id = _request_id RETURNING * INTO r;
    new_event_id := _link_event_id;
    notif_title := 'Your event request was approved';
    notif_body := 'It was linked to an existing event.';

  ELSIF _action = 'reject' THEN
    IF _reason IS NULL OR length(btrim(_reason)) = 0 THEN
      RAISE EXCEPTION 'A rejection reason is required';
    END IF;
    new_status := 'rejected';
    UPDATE public.event_requests SET
      status = new_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      moderation_reason = _reason,
      staff_notes = COALESCE(_staff_notes, staff_notes),
      updated_at = now()
    WHERE id = _request_id RETURNING * INTO r;
    notif_title := 'Your event request was rejected';
    notif_body := _reason;

  ELSIF _action = 'duplicate' THEN
    IF _link_event_id IS NULL THEN RAISE EXCEPTION 'Duplicate-of event id required'; END IF;
    new_status := 'duplicate';
    UPDATE public.event_requests SET
      status = new_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      duplicate_of_event_id = _link_event_id,
      staff_notes = COALESCE(_staff_notes, staff_notes),
      moderation_reason = _reason,
      updated_at = now()
    WHERE id = _request_id RETURNING * INTO r;
    notif_title := 'Your event request is a duplicate';
    notif_body := COALESCE(_reason, 'The event you requested already exists on the marketplace.');

  ELSIF _action = 'request_info' THEN
    IF _reason IS NULL OR length(btrim(_reason)) = 0 THEN
      RAISE EXCEPTION 'A message is required';
    END IF;
    new_status := 'needs_info';
    UPDATE public.event_requests SET
      status = new_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      moderation_reason = _reason,
      staff_notes = COALESCE(_staff_notes, staff_notes),
      updated_at = now()
    WHERE id = _request_id RETURNING * INTO r;
    notif_title := 'More information needed on your event request';
    notif_body := _reason;

  ELSE
    RAISE EXCEPTION 'Unknown action: %', _action;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), 'event_request.' || _action, 'event_request', _request_id,
    jsonb_build_object('previous_status', prev_status, 'new_status', new_status,
      'linked_event_id', COALESCE(new_event_id, _link_event_id), 'reason', _reason,
      'has_private_notes', (_staff_notes IS NOT NULL AND length(btrim(_staff_notes)) > 0)));

  INSERT INTO public.notifications (user_id, type, title, body, action_url)
  VALUES (r.requester_id, 'event_request_' || _action, notif_title, notif_body, '/my-listings');

  RETURN r;
END;
$$;

-- 8. Grants: authenticated only, and revoke public
REVOKE ALL ON FUNCTION public.moderate_listing(uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_evidence_review(uuid, public.evidence_review_status, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.moderate_event_request(uuid, text, text, text, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_listing(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_evidence_review(uuid, public.evidence_review_status, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderate_event_request(uuid, text, text, text, uuid, jsonb) TO authenticated;

-- 9. audit_logs insert policy: allow staff-authored via SECURITY DEFINER only; block direct writes
-- (functions above run as definer/owner, bypassing RLS). Ensure no permissive INSERT for ordinary users.
-- (No explicit INSERT policy exists → inserts by regular roles are denied. OK.)
