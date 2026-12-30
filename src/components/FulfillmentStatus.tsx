import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  bindFulfillmentRecipient,
  getOrderFulfillment,
  requeueFailedFulfillment,
  runFulfillmentJob,
} from "@/lib/fulfillment.functions";

type Props = { transactionId: string; perspective: "buyer" | "seller" | "other"; isStaff: boolean };

const LABELS: Record<string, string> = {
  queued: "Waiting to transfer",
  transferring: "Transfer in progress",
  awaiting_acceptance: "Sent — waiting for the buyer to accept",
  delivered: "Delivered (confirmed by the ticket provider)",
  failed: "Transfer failed",
  cancelled: "Cancelled",
};

const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export function FulfillmentStatus({ transactionId, perspective, isStaff }: Props) {
  const fetchJob = useServerFn(getOrderFulfillment);
  const bind = useServerFn(bindFulfillmentRecipient);
  const run = useServerFn(runFulfillmentJob);
  const requeue = useServerFn(requeueFailedFulfillment);
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const key = ["fulfillment", transactionId];
  const { data: job, error } = useQuery({
    queryKey: key,
    queryFn: () => fetchJob({ data: { transactionId } }),
  });

  if (error)
    return (
      <p className="mt-4 text-xs text-destructive">
        Couldn't load ticket transfer status: {msg(error)}
      </p>
    );
  if (!job) return null;

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-md border border-border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">Ticket transfer</span>
        <span className="text-xs text-muted-foreground">{LABELS[job.state] ?? job.state}</span>
      </div>
      {job.mode === "simulation" && (
        <p className="mt-1 text-xs font-medium text-destructive">
          Simulation — no real ticket was sent.
        </p>
      )}
      {job.provider === "unconfigured" && (
        <p className="mt-1 text-xs text-muted-foreground">
          No ticket provider is connected yet, so this transfer can't start. Your payment stays
          protected in escrow and can be refunded.
        </p>
      )}
      {job.state === "failed" && (
        <p className="mt-1 text-xs text-muted-foreground">
          The seller won't be paid for a failed transfer. Contact support to get a refund.
        </p>
      )}

      {perspective === "buyer" && !job.recipientBound && job.state === "queued" && (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => bind({ data: { transactionId, email } }), "Ticket account saved");
          }}
        >
          <label className="sr-only" htmlFor={`recipient-${transactionId}`}>
            Email on your ticket account
          </label>
          <Input
            id={`recipient-${transactionId}`}
            type="email"
            required
            placeholder="Email on your ticket account"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" size="sm" disabled={busy}>
            Save
          </Button>
        </form>
      )}
      {job.recipient && (
        <p className="mt-2 text-xs text-muted-foreground">Sending to: {job.recipient}</p>
      )}

      {isStaff && (
        <div className="mt-3 border-t border-border pt-2 text-xs text-muted-foreground">
          <div>
            Provider: {job.provider} · attempts {job.attemptCount}/{job.maxAttempts}
            {job.needsReconciliation && " · checking with provider before any resend"}
          </div>
          {job.lastError && <div>Last issue: {job.lastError}</div>}
          {job.deliveryProvenance && <div>Confirmed via: {job.deliveryProvenance}</div>}
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => act(() => run({ data: { jobId: job.id } }), "Transfer check ran")}
            >
              Run now
            </Button>
            {job.state === "failed" && !job.needsReconciliation && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  act(() => requeue({ data: { jobId: job.id } }), "Transfer re-queued")
                }
              >
                Retry
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
