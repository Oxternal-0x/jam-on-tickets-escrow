import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { runJob } from "@/lib/fulfillment/engine";
import { getTransferAdapter } from "@/lib/fulfillment/adapters";
import type { FulfillmentJob } from "@/lib/fulfillment/types";

type RpcClient = {
  rpc: (fn: "is_staff", args: { _user_id: string }) => PromiseLike<{ data: boolean | null }>;
};
async function isStaff(supabase: RpcClient, userId: string) {
  const { data } = await supabase.rpc("is_staff", { _user_id: userId });
  return !!data;
}

/** Safe projection; recipient details only for the buyer and staff. */
function project(job: FulfillmentJob, showRecipient: boolean) {
  return {
    id: job.id,
    transactionId: job.transaction_id,
    provider: job.provider,
    mode: job.mode,
    state: job.state,
    attemptCount: job.attempt_count,
    maxAttempts: job.max_attempts,
    nextAttemptAt: job.next_attempt_at,
    needsReconciliation: job.needs_reconciliation,
    lastError: job.last_error,
    deliveredAt: job.delivered_at,
    deliveryProvenance: job.delivery_provenance,
    recipientBound: !!job.recipient_bound_at,
    recipient: showRecipient ? (job.recipient_binding?.value ?? null) : null,
    inventoryVerified: !!job.inventory_verified_at,
  };
}

export const getOrderFulfillment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ transactionId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: tx } = await context.supabase
      .from("transactions")
      .select("id, buyer_id, seller_id")
      .eq("id", data.transactionId)
      .maybeSingle();
    if (!tx) throw new Error("Order not found");
    const staff = await isStaff(context.supabase, context.userId);
    if (!staff && tx.buyer_id !== context.userId && tx.seller_id !== context.userId)
      throw new Error("Order not found");
    const { loadJobForTransaction } = await import("@/lib/fulfillment.server");
    const job = await loadJobForTransaction(tx.id);
    return job ? project(job, staff || tx.buyer_id === context.userId) : null;
  });

export const bindFulfillmentRecipient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        transactionId: z.string().uuid(),
        email: z.string().trim().toLowerCase().email().max(254),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: job } = await supabaseAdmin
      .from("fulfillment_jobs")
      .select("id, buyer_id, state, recipient_bound_at")
      .eq("transaction_id", data.transactionId)
      .maybeSingle();
    if (!job || job.buyer_id !== context.userId) throw new Error("Order not found");
    if (job.recipient_bound_at)
      throw new Error("Ticket account details are already set for this order");
    if (job.state !== "queued") throw new Error("This transfer can no longer be changed");
    const { data: updated, error } = await supabaseAdmin
      .from("fulfillment_jobs")
      .update({
        recipient_binding: { type: "provider_account_email", value: data.email },
        recipient_bound_at: new Date().toISOString(),
      })
      .eq("id", job.id)
      .is("recipient_bound_at", null)
      .select("id");
    if (error || !updated?.length) throw new Error("Could not save ticket account details");
    await supabaseAdmin.from("fulfillment_job_events").insert({
      job_id: job.id,
      from_state: job.state,
      to_state: job.state,
      source: "buyer_recipient_bound",
      detail: {},
    });
    return { ok: true };
  });

export const listFulfillmentJobs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isStaff(context.supabase, context.userId)))
      throw new Error("Only platform staff can view transfers");
    const { data } = await context.supabase
      .from("fulfillment_jobs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    return (data ?? []).map((r) => project(r as unknown as FulfillmentJob, true));
  });

export const runFulfillmentJob = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await isStaff(context.supabase, context.userId)))
      throw new Error("Only platform staff can run transfers");
    const { dbFulfillmentStore, escrowDispatchCheck } = await import("@/lib/fulfillment.server");
    const out = await runJob(
      dbFulfillmentStore,
      data.jobId,
      getTransferAdapter,
      Date.now(),
      escrowDispatchCheck,
    );
    return { result: out.result, job: "job" in out ? project(out.job, true) : null };
  });

export const requeueFailedFulfillment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ jobId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await isStaff(context.supabase, context.userId)))
      throw new Error("Only platform staff can retry transfers");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: job } = await supabaseAdmin
      .from("fulfillment_jobs")
      .select("*")
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job) throw new Error("Transfer not found");
    if (job.state !== "failed") throw new Error("Only failed transfers can be retried");
    // A transfer the provider already created must never be sent twice.
    if (job.provider_transfer_id || job.needs_reconciliation)
      throw new Error("This transfer reached the provider; refund the buyer instead of resending");
    const { dbFulfillmentStore } = await import("@/lib/fulfillment.server");
    const updated = await dbFulfillmentStore.update(
      job as unknown as FulfillmentJob,
      {
        state: "queued",
        attempt_count: 0,
        next_attempt_at: new Date().toISOString(),
        last_error: null,
      },
      "staff_requeue",
      { staffId: context.userId },
    );
    return project(updated, true);
  });
