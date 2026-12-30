-- Revert to GUC-based trust signal set by trusted RPCs.
CREATE OR REPLACE FUNCTION public.listings_guard_seller_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
BEGIN
  IF current_setting('app.trusted_moderation', true) = '1' THEN RETURN NEW; END IF;
  IF public.is_staff(auth.uid()) THEN RETURN NEW; END IF;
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
END; $$;

CREATE OR REPLACE FUNCTION public.disputes_guard_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
BEGIN
  IF current_setting('app.trusted_moderation', true) = '1' THEN RETURN NEW; END IF;
  IF public.is_staff(auth.uid()) THEN RETURN NEW; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.resolution IS DISTINCT FROM OLD.resolution
     OR NEW.resolution_type IS DISTINCT FROM OLD.resolution_type
     OR NEW.refund_amount IS DISTINCT FROM OLD.refund_amount
     OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by
     OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at
     OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
     OR NEW.opened_by IS DISTINCT FROM OLD.opened_by
     OR NEW.transaction_id IS DISTINCT FROM OLD.transaction_id THEN
    RAISE EXCEPTION 'Not allowed to modify resolution/staff fields on disputes' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.event_requests_guard_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $$
BEGIN
  IF current_setting('app.trusted_moderation', true) = '1' THEN RETURN NEW; END IF;
  IF public.is_staff(auth.uid()) THEN RETURN NEW; END IF;
  IF NEW.requester_id IS DISTINCT FROM OLD.requester_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.moderation_reason IS DISTINCT FROM OLD.moderation_reason
     OR NEW.staff_notes IS DISTINCT FROM OLD.staff_notes
     OR NEW.duplicate_of_event_id IS DISTINCT FROM OLD.duplicate_of_event_id
     OR NEW.created_event_id IS DISTINCT FROM OLD.created_event_id THEN
    RAISE EXCEPTION 'Not allowed to modify moderation fields on event_requests' USING ERRCODE='42501';
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'Event request cannot be edited in status %', OLD.status USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END; $$;

-- Wrap submit_listing, cancel_listing, moderate_listing, moderate_event_request, resolve_dispute
-- to set the trusted flag before their internal UPDATEs. We patch the bodies to prepend SET LOCAL.
DO $do$
DECLARE
  fn text;
  defn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['submit_listing','cancel_listing','moderate_listing','moderate_event_request','resolve_dispute'] LOOP
    SELECT pg_get_functiondef(oid) INTO defn FROM pg_proc
     WHERE proname = fn AND pronamespace = 'public'::regnamespace;
    IF defn IS NULL THEN CONTINUE; END IF;
    -- Insert SET LOCAL right after the first BEGIN of the function body if not already present.
    IF defn ~ 'set_config\(''app.trusted_moderation'', ''1'', true\)' THEN CONTINUE; END IF;
    defn := regexp_replace(defn,
      'AS \$function\$\s*(DECLARE\s+.*?\s+BEGIN|BEGIN)',
      'AS $function$' || E'\n' ||
      '\1' || E'\n' ||
      '  PERFORM set_config(''app.trusted_moderation'', ''1'', true);',
      'ns');
    EXECUTE defn;
  END LOOP;
END $do$;