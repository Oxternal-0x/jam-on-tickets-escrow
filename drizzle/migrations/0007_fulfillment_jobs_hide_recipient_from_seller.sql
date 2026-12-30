-- Recipient account details are buyer/staff only; sellers see status via server projection.
DROP POLICY "Participants and staff read fulfillment jobs" ON public.fulfillment_jobs;
CREATE POLICY "Buyer and staff read fulfillment jobs" ON public.fulfillment_jobs
  FOR SELECT TO authenticated
  USING (buyer_id = auth.uid() OR public.is_staff(auth.uid()));
DROP POLICY "Participants and staff read fulfillment events" ON public.fulfillment_job_events;
CREATE POLICY "Buyer and staff read fulfillment events" ON public.fulfillment_job_events
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.fulfillment_jobs j WHERE j.id = job_id
    AND (j.buyer_id = auth.uid() OR public.is_staff(auth.uid()))));
-- Align trigger with engine: requeue from transferring only when the provider
-- definitively has no transfer (no transfer id, reconciliation cleared).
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
  IF OLD.state = 'transferring' AND NEW.state = 'queued'
     AND (NEW.needs_reconciliation OR NEW.provider_transfer_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ambiguous transfer must be reconciled before retry';
  END IF;
  IF OLD.state = 'failed' AND NEW.state = 'queued'
     AND (OLD.needs_reconciliation OR OLD.provider_transfer_id IS NOT NULL) THEN
    RAISE EXCEPTION 'a transfer that reached the provider cannot be resent';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;