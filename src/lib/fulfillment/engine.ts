// Fulfillment engine: pure decision logic plus a store-driven runner. The
// store abstraction lets the same code run against the database (server) and
// an in-memory store (tests).
import type {
  DeliveryProvenance,
  FulfillmentJob,
  FulfillmentState,
  SendResult,
  TransferAdapter,
  TransferStatus,
} from "./types";

export type JobPatch = Partial<
  Pick<
    FulfillmentJob,
    | "state"
    | "provider_transfer_id"
    | "attempt_count"
    | "next_attempt_at"
    | "lease_until"
    | "needs_reconciliation"
    | "last_error"
    | "delivered_at"
    | "delivery_provenance"
    | "delivery_evidence"
    | "inventory_evidence"
    | "inventory_verified_at"
  >
>;

const ALLOWED: Record<FulfillmentState, readonly FulfillmentState[]> = {
  queued: ["transferring", "failed", "cancelled"],
  transferring: ["queued", "awaiting_acceptance", "delivered", "failed"],
  awaiting_acceptance: ["delivered", "failed"],
  delivered: [],
  failed: ["queued", "cancelled"],
  cancelled: [],
};

/** Mirrors the database trigger so bugs fail fast in tests too. */
export function assertTransition(job: FulfillmentJob, patch: JobPatch): void {
  const to = patch.state;
  if (to && to !== job.state) {
    if (!ALLOWED[job.state].includes(to)) {
      throw new Error(`invalid fulfillment transition ${job.state} -> ${to}`);
    }
    if (job.state === "transferring" && to === "queued") {
      const needs = patch.needs_reconciliation ?? job.needs_reconciliation;
      const transferId = patch.provider_transfer_id ?? job.provider_transfer_id;
      if (needs || transferId)
        throw new Error("ambiguous transfer must be reconciled before retry");
    }
  }
  if (
    job.provider_transfer_id &&
    patch.provider_transfer_id &&
    patch.provider_transfer_id !== job.provider_transfer_id
  ) {
    throw new Error("provider transfer id is immutable once set");
  }
  if (patch.delivery_provenance) {
    const ok =
      job.mode === "simulation"
        ? patch.delivery_provenance === "simulation"
        : patch.delivery_provenance !== "simulation";
    if (!ok) throw new Error("delivery provenance does not match job mode");
  }
}

const BASE_BACKOFF_MS = 60_000;
const MAX_BACKOFF_MS = 60 * 60_000;
export function backoffMs(attempt: number): number {
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.max(0, attempt - 1));
}
const at = (nowMs: number, plus = 0) => new Date(nowMs + plus).toISOString();

function deliveredPatch(
  job: FulfillmentJob,
  source: DeliveryProvenance,
  evidence: Record<string, unknown>,
  nowMs: number,
): JobPatch {
  return {
    state: "delivered",
    delivered_at: at(nowMs),
    delivery_provenance: job.mode === "simulation" ? "simulation" : source,
    delivery_evidence: evidence,
    needs_reconciliation: false,
    last_error: null,
    lease_until: null,
  };
}

/** Patch to apply after a send attempt (attempt already counted write-ahead). */
export function applySendResult(job: FulfillmentJob, r: SendResult, nowMs: number): JobPatch {
  if (r.kind === "accepted") {
    const base: JobPatch = {
      provider_transfer_id: r.providerTransferId,
      needs_reconciliation: false,
      last_error: null,
      lease_until: null,
    };
    // A send response is provider acceptance, not proof of delivery: even a
    // "completed" reply must be confirmed by a later status lookup or webhook.
    if (r.status === "awaiting_acceptance") return { ...base, state: "awaiting_acceptance" };
    return { ...base, state: "transferring", next_attempt_at: at(nowMs, backoffMs(1)) };
  }
  if (r.kind === "rejected") {
    if (!r.retryable || job.attempt_count >= job.max_attempts) {
      return {
        state: "failed",
        needs_reconciliation: false,
        last_error: r.reason,
        lease_until: null,
      };
    }
    return {
      state: "queued",
      needs_reconciliation: false,
      last_error: r.reason,
      next_attempt_at: at(nowMs, backoffMs(job.attempt_count)),
      lease_until: null,
    };
  }
  // Ambiguous: never resend; reconcile by idempotency key on the next run.
  return {
    state: "transferring",
    needs_reconciliation: true,
    last_error: r.reason,
    next_attempt_at: at(nowMs, backoffMs(job.attempt_count)),
    lease_until: null,
  };
}

/** Patch to apply from the provider's authoritative status. */
export function applyStatus(
  job: FulfillmentJob,
  s: TransferStatus,
  source: DeliveryProvenance,
  nowMs: number,
): JobPatch {
  switch (s.kind) {
    case "completed":
      return {
        provider_transfer_id: s.providerTransferId,
        ...deliveredPatch(
          job,
          source,
          { ...s.evidence, providerTransferId: s.providerTransferId },
          nowMs,
        ),
      };
    case "awaiting_acceptance":
      return {
        state: "awaiting_acceptance",
        provider_transfer_id: s.providerTransferId,
        needs_reconciliation: false,
        lease_until: null,
      };
    case "pending":
      return job.state === "awaiting_acceptance"
        ? { lease_until: null, next_attempt_at: at(nowMs, backoffMs(1)) }
        : {
            state: "transferring",
            provider_transfer_id: s.providerTransferId,
            needs_reconciliation: false,
            next_attempt_at: at(nowMs, backoffMs(1)),
            lease_until: null,
          };
    case "failed":
      return {
        state: "failed",
        provider_transfer_id: s.providerTransferId ?? undefined,
        needs_reconciliation: false,
        last_error: s.reason,
        lease_until: null,
      };
    case "not_found":
      // Provider confirms no transfer exists for our key: safe to send again.
      if (job.state === "transferring" && !job.provider_transfer_id) {
        if (job.attempt_count >= job.max_attempts) {
          return {
            state: "failed",
            needs_reconciliation: false,
            last_error: "Transfer not found at provider after final attempt",
            lease_until: null,
          };
        }
        return {
          state: "queued",
          needs_reconciliation: false,
          next_attempt_at: at(nowMs),
          lease_until: null,
        };
      }
      return {
        last_error: "Provider has no record of an accepted transfer",
        needs_reconciliation: true,
        lease_until: null,
        next_attempt_at: at(nowMs, backoffMs(job.attempt_count)),
      };
    case "unknown":
      return {
        last_error: s.reason,
        lease_until: null,
        next_attempt_at: at(nowMs, backoffMs(job.attempt_count)),
      };
  }
}

/** Seller payout may be released only on trusted, non-simulated delivery. */
export function releaseBlockReason(
  job: Pick<FulfillmentJob, "mode" | "state" | "delivery_provenance"> | null,
): string | null {
  if (!job)
    return "No automatic ticket transfer exists for this order, so funds cannot be released to the seller.";
  if (job.mode !== "live")
    return "This order's delivery was a simulation; funds cannot be released.";
  if (job.state !== "delivered")
    return `Ticket transfer is "${job.state}"; funds are released only after the provider confirms delivery.`;
  if (
    job.delivery_provenance !== "provider_webhook" &&
    job.delivery_provenance !== "provider_status_poll"
  ) {
    return "Delivery was not confirmed by the ticket provider.";
  }
  return null;
}

export interface FulfillmentStore {
  /** Atomically lease a due job; returns null if busy, final, or not due. */
  claim(jobId: string, nowMs: number, leaseMs: number): Promise<FulfillmentJob | null>;
  /** Apply a patch; must enforce assertTransition and return the new row. */
  update(
    job: FulfillmentJob,
    patch: JobPatch,
    source: string,
    detail?: Record<string, unknown>,
  ): Promise<FulfillmentJob>;
  /** Called when a live job reaches trusted delivery. */
  onDelivered(job: FulfillmentJob): Promise<void>;
}

export type RunOutcome =
  | { result: "busy" }
  | { result: "no_adapter"; job: FulfillmentJob }
  | { result: "awaiting_recipient"; job: FulfillmentJob }
  | { result: "progressed"; job: FulfillmentJob };

const LEASE_MS = 2 * 60_000;

/**
 * Re-checked immediately before every dispatch. Transfer is irreversible and
 * off-chain while buyer recovery is on-chain, so nothing here is atomic with
 * the escrow: this only narrows the race window. `final` = never dispatch.
 */
export type DispatchCheck = (
  job: FulfillmentJob,
  nowMs: number,
) => Promise<{ ok: true } | { ok: false; final: boolean; reason: string }>;

export async function runJob(
  store: FulfillmentStore,
  jobId: string,
  getAdapter: (provider: string) => TransferAdapter | null,
  nowMs: number,
  dispatchCheck: DispatchCheck,
): Promise<RunOutcome> {
  let job = await store.claim(jobId, nowMs, LEASE_MS);
  if (!job) return { result: "busy" };
  const adapter = getAdapter(job.provider);
  if (!adapter || adapter.mode !== job.mode) {
    job = await store.update(
      job,
      { lease_until: null, last_error: "No transfer provider is connected for this order" },
      "runner",
    );
    return { result: "no_adapter", job };
  }

  const finish = async (patch: JobPatch, source: string, detail?: Record<string, unknown>) => {
    const before = job!.state;
    job = await store.update(job!, patch, source, detail);
    if (job.state === "delivered" && before !== "delivered" && job.mode === "live")
      await store.onDelivered(job);
    return { result: "progressed" as const, job };
  };

  // Reconcile anything already sent before ever sending again.
  if (job.state === "transferring" || job.state === "awaiting_acceptance") {
    const status = await adapter
      .getTransferStatus({
        idempotencyKey: job.idempotency_key,
        providerTransferId: job.provider_transfer_id,
      })
      .catch((e: unknown): TransferStatus => ({
        kind: "unknown",
        reason: e instanceof Error ? e.message : "status lookup failed",
      }));
    return finish(applyStatus(job, status, "provider_status_poll", nowMs), "provider_status_poll", {
      status: status.kind,
    });
  }
  if (job.state !== "queued") {
    job = await store.update(job, { lease_until: null }, "runner");
    return { result: "progressed", job };
  }
  if (!job.recipient_binding) {
    job = await store.update(
      job,
      { lease_until: null, last_error: "Waiting for the buyer's ticket account details" },
      "runner",
    );
    return { result: "awaiting_recipient", job };
  }
  if (!job.inventory_verified_at || !job.inventory_evidence) {
    const inv = await adapter.verifyInventory({
      listingId: job.listing_id,
      sellerId: job.seller_id,
      inventory: job.inventory_evidence,
    });
    if (!inv.ok)
      return finish(
        {
          state: "failed",
          last_error: `Seller ticket ownership could not be verified: ${inv.reason}`,
          lease_until: null,
        },
        "inventory_check",
      );
    job = await store.update(
      job,
      { inventory_evidence: inv.evidence, inventory_verified_at: at(nowMs) },
      "inventory_check",
    );
  }

  // Fail closed: unknown escrow state or a nearby recovery deadline means no send.
  const gate = await dispatchCheck(job, nowMs).catch(() => ({
    ok: false as const,
    final: false,
    reason: "Escrow state could not be confirmed",
  }));
  if (!gate.ok) {
    return finish(
      gate.final
        ? { state: "failed", last_error: gate.reason, lease_until: null }
        : { last_error: gate.reason, lease_until: null, next_attempt_at: at(nowMs, backoffMs(1)) },
      "dispatch_check",
      { reason: gate.reason },
    );
  }

  // Write-ahead: mark in-flight before calling the provider so a crash or
  // timeout can never lead to a blind second send.
  job = await store.update(
    job,
    { state: "transferring", attempt_count: job.attempt_count + 1, needs_reconciliation: true },
    "send_started",
  );
  const result = await adapter
    .sendTransfer({
      idempotencyKey: job.idempotency_key,
      inventoryEvidence: job.inventory_evidence ?? {},
      recipient: job.recipient_binding!,
    })
    .catch((e: unknown): SendResult => ({
      kind: "ambiguous",
      reason: e instanceof Error ? e.message : "send failed",
    }));
  return finish(applySendResult(job, result, nowMs), "send_result", { result: result.kind });
}

/** Signed webhook handling: the webhook is a signal; status is re-read from the provider. */
export async function handleWebhookSignal(
  store: FulfillmentStore,
  job: FulfillmentJob,
  adapter: TransferAdapter,
  nowMs: number,
): Promise<FulfillmentJob> {
  if (job.state === "delivered" || job.state === "cancelled" || job.state === "queued") return job;
  const status = await adapter.getTransferStatus({
    idempotencyKey: job.idempotency_key,
    providerTransferId: job.provider_transfer_id,
  });
  const patch = applyStatus(job, status, "provider_webhook", nowMs);
  const updated = await store.update(job, patch, "provider_webhook", { status: status.kind });
  if (updated.state === "delivered" && updated.mode === "live") await store.onDelivered(updated);
  return updated;
}
