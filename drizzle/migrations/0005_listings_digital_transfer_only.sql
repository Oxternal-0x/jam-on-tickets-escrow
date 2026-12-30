-- Only digital ticket transfer is permitted. Existing rows are left untouched;
-- the rule applies when a listing is created or its delivery method changes,
-- and no listing on an unsupported method can be submitted for review.
CREATE OR REPLACE FUNCTION public.listings_enforce_delivery_policy()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' OR NEW.delivery_method IS DISTINCT FROM OLD.delivery_method
      OR (NEW.status = 'pending_review' AND OLD.status IS DISTINCT FROM 'pending_review'))
     AND NEW.delivery_method <> 'mobile_transfer'::delivery_method THEN
    RAISE EXCEPTION 'Only digital ticket transfer is supported for delivery' USING ERRCODE = '22023';
  END IF;
  IF NEW.instant_delivery AND (TG_OP = 'INSERT' OR OLD.instant_delivery IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'Instant delivery cannot be claimed until automatic transfer is available' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER listings_enforce_delivery_policy
BEFORE INSERT OR UPDATE ON public.listings
FOR EACH ROW EXECUTE FUNCTION public.listings_enforce_delivery_policy();