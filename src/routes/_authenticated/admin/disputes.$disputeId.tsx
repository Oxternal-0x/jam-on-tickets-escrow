import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ExternalLink, Paperclip } from "lucide-react";
import {
  DESIRED_OUTCOMES,
  DISPUTE_CATEGORIES,
  adminDisputeDetailQuery,
  resolveDispute,
  signDisputeEvidence,
  type ResolutionType,
} from "@/lib/disputes";
import { transactionDetailQuery } from "@/lib/transaction-queries";
import { conversationForTxQuery } from "@/lib/messaging";
import { MessagePanel } from "@/components/MessagePanel";
import { formatCurrency } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useEffect } from "react";

export const Route = createFileRoute("/_authenticated/admin/disputes/$disputeId")({
  head: () => ({
    meta: [{ title: "Dispute detail — Staff" }, { name: "robots", content: "noindex" }],
  }),
  loader: async ({ context, params }) => {
    const d = await context.queryClient.ensureQueryData(adminDisputeDetailQuery(params.disputeId));
    if (!d) throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(transactionDetailQuery(d.transaction_id)),
      context.queryClient.ensureQueryData(conversationForTxQuery(d.transaction_id)),
    ]);
  },
  notFoundComponent: () => (
    <div className="container-page py-16 text-center">
      <h1 className="font-display text-3xl">Dispute not found</h1>
      <Button asChild className="mt-4">
        <Link to="/admin/disputes">Back to queue</Link>
      </Button>
    </div>
  ),
  errorComponent: () => (
    <div className="container-page py-16 text-center">
      <h1 className="font-display text-3xl">Failed to load dispute</h1>
      <Button asChild className="mt-4">
        <Link to="/admin/disputes">Back to queue</Link>
      </Button>
    </div>
  ),
  component: DisputeDetail,
});

function DisputeDetail() {
  const { disputeId } = Route.useParams();
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: dispute } = useSuspenseQuery(adminDisputeDetailQuery(disputeId));
  const { data: txWrap } = useSuspenseQuery(transactionDetailQuery(dispute?.transaction_id ?? ""));
  const [uid, setUid] = useState<string | null>(null);
  const [resolution, setResolution] = useState<ResolutionType>("release_seller");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState<string>("");
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUid(data.user?.id ?? null));
  }, []);

  const resolve = useMutation({
    mutationFn: () =>
      resolveDispute({
        disputeId: dispute?.id ?? "",
        resolutionType: resolution,
        note,
        refundAmount: resolution === "partial_refund" && amount ? Number(amount) : undefined,
      }),
    onSuccess: async () => {
      toast.success("Dispute resolved");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin", "disputes"] }),
        qc.invalidateQueries({ queryKey: ["disputes", "tx", dispute?.transaction_id] }),
        qc.invalidateQueries({ queryKey: ["transactions"] }),
      ]);
      nav({ to: "/admin/disputes" });
    },
    onError: (e: Error) => toast.error(e.message || "Failed to resolve"),
  });

  if (!dispute) return null;
  const tx = txWrap.tx!;

  const isResolved =
    dispute.status === "resolved_buyer" ||
    dispute.status === "resolved_seller" ||
    dispute.status === "cancelled";

  return (
    <div className="space-y-4">
      <Link
        to="/admin/disputes"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to queue
      </Link>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <section className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold">Dispute</h2>
            <div className="mt-2 text-lg font-semibold">{dispute.reason}</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {DISPUTE_CATEGORIES.find((c) => c.id === dispute.category)?.label ?? dispute.category}{" "}
              · Opened {new Date(dispute.opened_at).toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              Desired:{" "}
              {DESIRED_OUTCOMES.find((o) => o.id === dispute.desired_outcome)?.label ??
                dispute.desired_outcome}
              {dispute.requested_amount != null &&
                ` · ${formatCurrency(Number(dispute.requested_amount), tx.currency)}`}
            </div>
            {dispute.description && (
              <p className="mt-3 whitespace-pre-wrap text-sm">{dispute.description}</p>
            )}
            {dispute.evidence?.length > 0 && (
              <ul className="mt-3 grid gap-1 text-sm">
                {dispute.evidence.map((f) => (
                  <li key={f.path}>
                    <button
                      onClick={async () => {
                        try {
                          window.open(
                            await signDisputeEvidence(f.path),
                            "_blank",
                            "noopener,noreferrer",
                          );
                        } catch (e) {
                          toast.error((e as Error).message);
                        }
                      }}
                      className="inline-flex items-center gap-2 text-primary underline"
                    >
                      <Paperclip className="h-3.5 w-3.5" /> {f.name}{" "}
                      <span className="text-xs text-muted-foreground">
                        ({Math.round(f.size / 1024)} KB)
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {dispute.resolution && (
              <div className="mt-4 rounded-lg border border-dashed border-border p-3 text-sm">
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  Resolution
                </div>
                <div>{dispute.resolution_type?.replace(/_/g, " ")}</div>
                <p className="mt-1 whitespace-pre-wrap">{dispute.resolution}</p>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Participant messages</h2>
              <Link
                to="/transactions/$transactionId"
                params={{ transactionId: tx.id }}
                className="inline-flex items-center gap-1 text-xs text-primary underline"
              >
                Full transaction <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
            <div className="mt-3">
              <MessagePanel
                txId={tx.id}
                currentUserId={uid}
                canMessage={false}
                disabledReason="Staff view is read-only."
              />
            </div>
          </div>
        </section>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold">Transaction</h2>
            <div className="mt-2 text-sm">{tx.listing?.event?.title ?? "—"}</div>
            <div className="mt-2 grid gap-1 text-xs text-muted-foreground">
              <div>Buyer: {tx.buyer?.display_name ?? tx.buyer_id.slice(0, 8)}</div>
              <div>Seller: {tx.seller?.display_name ?? tx.seller_id.slice(0, 8)}</div>
              <div>Status: {tx.status}</div>
              <div>Total: {formatCurrency(Number(tx.total), tx.currency)}</div>
            </div>
          </div>

          {!isResolved && (
            <form
              className="space-y-3 rounded-2xl border border-border bg-card p-5"
              onSubmit={(e) => {
                e.preventDefault();
                resolve.mutate();
              }}
            >
              <h2 className="text-sm font-semibold">Resolve</h2>
              <label className="block text-sm">
                <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Decision
                </span>
                <select
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value as ResolutionType)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                >
                  <option value="release_seller">Release funds to seller</option>
                  <option value="refund_buyer">Full refund to buyer</option>
                  <option value="partial_refund">Partial refund to buyer</option>
                  <option value="cancel_dispute">Dismiss dispute (no action)</option>
                </select>
              </label>
              {resolution === "partial_refund" && (
                <label className="block text-sm">
                  <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    Refund amount ({tx.currency})
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max={String(tx.total)}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                  />
                </label>
              )}
              <label className="block text-sm">
                <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Public reasoning
                </span>
                <textarea
                  rows={4}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={2000}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
              <Button
                type="submit"
                className="w-full"
                disabled={resolve.isPending || note.trim().length < 5}
              >
                {resolve.isPending ? "Resolving…" : "Confirm resolution"}
              </Button>
              <p className="text-[11px] text-muted-foreground">
                Both parties are notified and the timeline is updated. The escrow contract then
                refunds the buyer or pays the seller.
              </p>
            </form>
          )}
        </aside>
      </div>
    </div>
  );
}
