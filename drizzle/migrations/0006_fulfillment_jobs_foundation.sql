-- Provider-neutral automatic ticket fulfillment: one job per escrow-funded order.
CREATE TABLE public.fulfillment_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE RESTRICT,
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL REFERENCES auth.users(id),
  seller_id uuid NOT NULL REFERENCES auth.users(id),
  provider text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('live','simulation')),
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued','transferring','awaiting_acceptance','delivered','failed','cancelled')),
  idempotency_key text NOT NULL UNIQUE,
  deposit_tx_hash text NOT NULL,
  recipient_binding jsonb,
  recipient_bound_at timestamptz,
  inventory_evidence jsonb,
  inventory_verified_at timestamptz,
  provider_transfer_id text,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  needs_reconciliation boolean NOT NULL DEFAULT false,
  last_error text,
  delivered_at timestamptz,
  delivery_provenance text CHECK (delivery_provenance IN ('provider_webhook','provider_status_poll','simulation')),
  delivery_evidence jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fulfillment_delivered_has_provenance CHECK (
    state <> 'delivered' OR (delivered_at IS NOT NULL AND delivery_provenance IS NOT NULL)
  ),
  CONSTRAINT fulfillment_simulation_provenance CHECK (
    delivery_provenance IS NULL
    OR (mode = 'simulation' AND delivery_provenance = 'simulation')
    OR (mode = 'live' AND delivery_provenance <> 'simulation')
  )
);
CREATE INDEX fulfillment_jobs_due_idx ON public.fulfillment_jobs (state, next_attempt_at);
CREATE INDEX fulfillment_jobs_buyer_idx ON public.fulfillment_jobs (buyer_id);
CREATE INDEX fulfillment_jobs_seller_idx ON public.fulfillment_jobs (seller_id);
CREATE INDEX fulfillment_jobs_listing_idx ON public.fulfillment_jobs (listing_id);

CREATE TABLE public.fulfillment_job_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.fulfillment_jobs(id) ON DELETE CASCADE,
  from_state text,
  to_state text NOT NULL,
  source text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fulfillment_job_events_job_idx ON public.fulfillment_job_events (job_id, created_at);

CREATE TABLE public.fulfillment_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  job_id uuid REFERENCES public.fulfillment_jobs(id) ON DELETE SET NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  processing_error text,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX fulfillment_webhook_events_job_idx ON public.fulfillment_webhook_events (job_id);

GRANT SELECT ON public.fulfillment_jobs TO authenticated;
GRANT SELECT ON public.fulfillment_job_events TO authenticated;
GRANT SELECT ON public.fulfillment_webhook_events TO authenticated;
GRANT ALL ON public.fulfillment_jobs TO service_role;
GRANT ALL ON public.fulfillment_job_events TO service_role;
GRANT ALL ON public.fulfillment_webhook_events TO service_role;

ALTER TABLE public.fulfillment_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_job_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_webhook_events ENABLE ROW LEVEL SECURITY;

-- Read-only for participants and staff; all writes go through trusted server code.
CREATE POLICY "Participants and staff read fulfillment jobs" ON public.fulfillment_jobs
  FOR SELECT TO authenticated
  USING (buyer_id = auth.uid() OR seller_id = auth.uid() OR public.is_staff(auth.uid()));
CREATE POLICY "Participants and staff read fulfillment events" ON public.fulfillment_job_events
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.fulfillment_jobs j WHERE j.id = job_id
    AND (j.buyer_id = auth.uid() OR j.seller_id = auth.uid() OR public.is_staff(auth.uid()))));
CREATE POLICY "Staff read fulfillment webhooks" ON public.fulfillment_webhook_events
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Defense in depth: enforce the state machine and immutable bindings in the database.
CREATE OR REPLACE FUNCTION public.fulfillment_jobs_guard_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.transaction_id <> OLD.transaction_id OR NEW.idempotency_key <> OLD.idempotency_key
     OR NEW.mode <> OLD.mode OR NEW.provider <> OLD.provider
     OR NEW.buyer_id <> OLD.buyer_id OR NEW.deposit_tx_hash <> OLD.deposit_tx_hash THEN
    RAISE EXCEPTION 'fulfillment job bindings are immutable';
  END IF;
  IF OLD.recipient_bound_at IS NOT NULL AND NEW.recipient_binding IS DISTINCT FROM OLD.recipient_binding THEN
    RAISE EXCEPTION 'recipient binding is immutable once set';
  END IF;
  IF OLD.provider_transfer_id IS NOT NULL AND NEW.provider_transfer_id IS DISTINCT FROM OLD.provider_transfer_id THEN
    RAISE EXCEPTION 'provider transfer id is immutable once set';
  END IF;
  IF OLD.state IN ('delivered','cancelled') AND NEW.state <> OLD.state THEN
    RAISE EXCEPTION 'fulfillment job is final';
  END IF;
  IF NEW.state <> OLD.state AND NOT (
       (OLD.state = 'queued' AND NEW.state IN ('transferring','failed','cancelled'))
    OR (OLD.state = 'transferring' AND NEW.state IN ('queued','awaiting_acceptance','delivered','failed'))
    OR (OLD.state = 'awaiting_acceptance' AND NEW.state IN ('delivered','failed'))
    OR (OLD.state = 'failed' AND NEW.state IN ('queued','cancelled'))
  ) THEN
    RAISE EXCEPTION 'invalid fulfillment transition % -> %', OLD.state, NEW.state;
  END IF;
  -- Never resend while a previous send's outcome is unknown.
  IF OLD.needs_reconciliation AND OLD.state = 'transferring' AND NEW.state = 'queued' THEN
    RAISE EXCEPTION 'ambiguous transfer must be reconciled before retry';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER fulfillment_jobs_guard_update BEFORE UPDATE ON public.fulfillment_jobs
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_jobs_guard_update();

CREATE OR REPLACE FUNCTION public.fulfillment_job_events_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'fulfillment events are append-only'; END $$;
CREATE TRIGGER fulfillment_job_events_immutable BEFORE UPDATE OR DELETE ON public.fulfillment_job_events
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_job_events_immutable();