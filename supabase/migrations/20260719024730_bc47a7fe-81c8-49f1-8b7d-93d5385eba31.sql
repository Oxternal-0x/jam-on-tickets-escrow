
-- =========================================================================
-- C-1: secure listing creation
-- =========================================================================

DROP POLICY IF EXISTS listings_owner_insert ON public.listings;

CREATE POLICY listings_owner_insert ON public.listings
FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = seller_id
  AND status = 'draft'::listing_status
  AND verification_status = 'pending'
  AND reviewed_by IS NULL
  AND reviewed_at IS NULL
  AND published_at IS NULL
  AND moderation_reason IS NULL
  AND staff_notes IS NULL
  AND submitted_at IS NULL
  AND info_requested_at IS NULL
  AND cancelled_at IS NULL
);

CREATE OR REPLACE FUNCTION public.listings_guard_seller_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Enforce safe initial state for ALL inserts (defense in depth).
  -- Every listing must be born as a draft awaiting moderation. Privileged
  -- promotions happen through submit_listing / moderate_listing RPCs, which
  -- run as SECURITY DEFINER and issue UPDATEs (guarded separately).
  IF NEW.status IS DISTINCT FROM 'draft'::listing_status THEN
    RAISE EXCEPTION 'Listings must be created with status = draft (got %)', NEW.status
      USING ERRCODE = '42501';
  END IF;
  IF NEW.verification_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Listings must be created with verification_status = pending (got %)', NEW.verification_status
      USING ERRCODE = '42501';
  END IF;
  IF NEW.reviewed_by IS NOT NULL
     OR NEW.reviewed_at IS NOT NULL
     OR NEW.published_at IS NOT NULL
     OR NEW.moderation_reason IS NOT NULL
     OR NEW.staff_notes IS NOT NULL
     OR NEW.submitted_at IS NOT NULL
     OR NEW.info_requested_at IS NOT NULL
     OR NEW.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Staff-controlled listing fields cannot be set at insert time'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS listings_guard_seller_insert ON public.listings;
CREATE TRIGGER listings_guard_seller_insert
BEFORE INSERT ON public.listings
FOR EACH ROW EXECUTE FUNCTION public.listings_guard_seller_insert();

-- =========================================================================
-- H-1: scope dispute-evidence uploads to the caller's dispute
-- =========================================================================

DROP POLICY IF EXISTS dispute_evidence_owner_insert ON storage.objects;

CREATE POLICY dispute_evidence_owner_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'dispute-evidence'
  AND auth.uid() IS NOT NULL
  AND owner = auth.uid()
  -- Reject root-level uploads (must live under <dispute_id>/…).
  AND position('/' in name) > 0
  -- Safe UUID validation before casting.
  AND split_part(name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  -- Dispute must exist and the caller must be a participant of its transaction.
  AND EXISTS (
    SELECT 1
    FROM public.disputes d
    JOIN public.transactions t ON t.id = d.transaction_id
    WHERE d.id::text = split_part(name, '/', 1)
      AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())
  )
);

-- =========================================================================
-- M-4: make transaction messages immutable
-- =========================================================================

-- Remove the direct participant UPDATE surface entirely. read_at flows only
-- through public.mark_conversation_read (SECURITY DEFINER, which bypasses RLS
-- but is subject to the trigger below).
DROP POLICY IF EXISTS messages_update_read ON public.messages;

CREATE OR REPLACE FUNCTION public.messages_prevent_tampering()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Evidentiary fields are immutable. Only read_at and delivered_at may change
  -- (both are recipient-side tracking timestamps written by mark_conversation_read
  -- and future delivery hooks). Any other diff is rejected regardless of caller.
  IF NEW.id            IS DISTINCT FROM OLD.id
     OR NEW.conversation_id         IS DISTINCT FROM OLD.conversation_id
     OR NEW.sender_id               IS DISTINCT FROM OLD.sender_id
     OR NEW.body                    IS DISTINCT FROM OLD.body
     OR NEW.message_type            IS DISTINCT FROM OLD.message_type
     OR NEW.attachment_path         IS DISTINCT FROM OLD.attachment_path
     OR NEW.attachment_mime         IS DISTINCT FROM OLD.attachment_mime
     OR NEW.attachment_size         IS DISTINCT FROM OLD.attachment_size
     OR NEW.attachment_original_name IS DISTINCT FROM OLD.attachment_original_name
     OR NEW.client_id               IS DISTINCT FROM OLD.client_id
     OR NEW.created_at              IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Message evidentiary fields are immutable'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_prevent_tampering ON public.messages;
CREATE TRIGGER messages_prevent_tampering
BEFORE UPDATE ON public.messages
FOR EACH ROW EXECUTE FUNCTION public.messages_prevent_tampering();
