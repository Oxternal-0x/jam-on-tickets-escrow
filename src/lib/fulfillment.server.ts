// Database-backed fulfillment store. Server-only: uses the service-role client.
import { assertTransition, type FulfillmentStore, type JobPatch } from "@/lib/fulfillment/engine";
import { LIVE_TRANSFER_PROVIDER } from "@/lib/fulfillment/adapters";
import type { DispatchCheck } from "@/lib/fulfillment/engine";
import type { FulfillmentJob } from "@/lib/fulfillment/types";
import { createPublicClient, http } from "viem";
import { baseSepolia } from "viem/chains";
import { JAM_ESCROW_ABI, ORDER_STATE, orderIdForTransaction } from "@/lib/escrow-abi";

const ESCROW_ADDRESS = "0x09e525148d4785775c542866d88f216d31672a05" as const;
/**
 * Minimum time left before the buyer can self-recover on-chain. A transfer is
 * irreversible; if the buyer recovers funds after it lands, the seller loses
 * the ticket and the payout. This margin narrows that race — it cannot close
 * it, because the database cannot lock the escrow contract.
 */
export const DISPATCH_RECOVERY_MARGIN_SECONDS = 6 * 60 * 60;

/** Live, fail-closed escrow check run right before every dispatch. */
export const escrowDispatchCheck: DispatchCheck = async (job, nowMs) => {
  const client = createPublicClient({ chain: baseSepolia, transport: http() });
  const [, , , , recoveryTimestamp, state] = await client.readContract({
    address: ESCROW_ADDRESS,
    abi: JAM_ESCROW_ABI,
    functionName: "orders",
    args: [orderIdForTransaction(job.transaction_id)],
  });
  if (state !== ORDER_STATE.Funded) {
    return {
      ok: false,
      final: true,
      reason: "Escrow no longer holds this deposit (refunded, recovered or released)",
    };
  }
  const secondsLeft = Number(recoveryTimestamp) - Math.floor(nowMs / 1000);
  if (secondsLeft < DISPATCH_RECOVERY_MARGIN_SECONDS) {
    return {
      ok: false,
      final: true,
      reason:
        "Buyer recovery opens too soon to safely send an irreversible transfer; refund instead",
    };
  }
  return { ok: true };
};

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

const asJob = (row: unknown) => row as FulfillmentJob;

export const dbFulfillmentStore: FulfillmentStore = {
  async claim(jobId, nowMs, leaseMs) {
    const db = await admin();
    const now = new Date(nowMs).toISOString();
    const { data } = await db
      .from("fulfillment_jobs")
      .update({ lease_until: new Date(nowMs + leaseMs).toISOString() })
      .eq("id", jobId)
      .in("state", ["queued", "transferring", "awaiting_acceptance"])
      .lte("next_attempt_at", now)
      .or(`lease_until.is.null,lease_until.lt.${now}`)
      .select("*")
      .maybeSingle();
    return data ? asJob(data) : null;
  },
  async update(job, patch: JobPatch, source, detail) {
    assertTransition(job, patch);
    const db = await admin();
    // Optimistic guard: only apply if nobody changed the state underneath us.
    const { data, error } = await db
      .from("fulfillment_jobs")
      .update(patch as never)
      .eq("id", job.id)
      .eq("state", job.state)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(`Could not update fulfillment job: ${error.message}`);
    if (!data) throw new Error("Fulfillment job changed concurrently; try again");
    const next = asJob(data);
    if (next.state !== job.state || source !== "runner") {
      await db.from("fulfillment_job_events").insert({
        job_id: job.id,
        from_state: job.state,
        to_state: next.state,
        source,
        detail: (detail ?? {}) as never,
      });
    }
    return next;
  },
  async onDelivered(job) {
    const db = await admin();
    const { data } = await db
      .from("transactions")
      .update({ status: "delivered", updated_at: new Date().toISOString() })
      .eq("id", job.transaction_id)
      .eq("status", "awaiting_delivery")
      .select("id");
    if (data && data.length > 0) {
      await db.from("transaction_events").insert({
        transaction_id: job.transaction_id,
        event_type: "ticket_transfer_confirmed",
        previous_status: "awaiting_delivery",
        new_status: "delivered",
        metadata: {
          provider: job.provider,
          provenance: job.delivery_provenance,
          providerTransferId: job.provider_transfer_id,
        },
      });
    }
  },
};

/** Idempotently create the fulfillment job for a verified escrow deposit. */
export async function enqueueFulfillment(input: {
  transactionId: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  depositTxHash: string;
}) {
  const db = await admin();
  const { error } = await db.from("fulfillment_jobs").upsert(
    {
      transaction_id: input.transactionId,
      listing_id: input.listingId,
      buyer_id: input.buyerId,
      seller_id: input.sellerId,
      provider: LIVE_TRANSFER_PROVIDER ?? "unconfigured",
      mode: "live",
      idempotency_key: `jam-ff-${input.transactionId}`,
      deposit_tx_hash: input.depositTxHash,
      last_error: LIVE_TRANSFER_PROVIDER ? null : "No transfer provider is connected",
    },
    { onConflict: "transaction_id", ignoreDuplicates: true },
  );
  if (error) throw new Error(`Could not queue ticket transfer: ${error.message}`);
}

export async function loadJobForTransaction(transactionId: string): Promise<FulfillmentJob | null> {
  const db = await admin();
  const { data } = await db
    .from("fulfillment_jobs")
    .select("*")
    .eq("transaction_id", transactionId)
    .maybeSingle();
  return data ? asJob(data) : null;
}
