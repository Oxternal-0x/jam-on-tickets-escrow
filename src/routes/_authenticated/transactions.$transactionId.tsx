import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useSuspenseQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, CalendarDays, MapPin, ShieldCheck, Timer } from "lucide-react";
import { transactionDetailQuery } from "@/lib/transaction-queries";
import { cancelReservedTransaction, expireReservedTransactions } from "@/lib/transaction-mutations";
import { conversationForTxQuery } from "@/lib/messaging";
import { deliveryForTxQuery } from "@/lib/delivery";
import { paymentForTxQuery } from "@/lib/payments";
import { formatCurrency, formatEventDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/TransactionCard";
import { MessagePanel } from "@/components/MessagePanel";
import { DeliveryPanel } from "@/components/DeliveryPanel";
import { CheckoutPanel } from "@/components/CheckoutPanel";
import { DisputePanel } from "@/components/DisputePanel";
import { ReviewPanel } from "@/components/ReviewPanel";
import { Countdown } from "@/components/Countdown";
import { supabase } from "@/integrations/supabase/client";
import { disputesForTxQuery } from "@/lib/disputes";
import { reviewsForTxQuery, autoCompleteTransactions } from "@/lib/reviews";
import { useStaffRole } from "@/hooks/useStaffRole";

type Tab = "overview" | "messages" | "delivery" | "disputes" | "reviews" | "timeline";

export const Route = createFileRoute("/_authenticated/transactions/$transactionId")({
  head: () => ({ meta: [{ title: "Transaction — Jam-on-Tickets" }] }),
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(
      transactionDetailQuery(params.transactionId),
    );
    if (!data.tx) throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(conversationForTxQuery(params.transactionId)),
      context.queryClient.ensureQueryData(deliveryForTxQuery(params.transactionId)),
      context.queryClient.ensureQueryData(paymentForTxQuery(params.transactionId)),
      context.queryClient.ensureQueryData(disputesForTxQuery(params.transactionId)),
      context.queryClient.ensureQueryData(reviewsForTxQuery(params.transactionId)),
    ]);
  },

  notFoundComponent: () => (
    <div className="container-page py-24 text-center">
      <h1 className="font-display text-4xl">Transaction not found</h1>
      <Button asChild className="mt-6">
        <Link to="/my-purchases">Back to purchases</Link>
      </Button>
    </div>
  ),
  errorComponent: () => (
    <div className="container-page py-24 text-center">
      <h1 className="font-display text-4xl">Couldn't load this transaction</h1>
      <Button asChild className="mt-6">
        <Link to="/my-purchases">Back to purchases</Link>
      </Button>
    </div>
  ),
  component: TxDetail,
});

function TxDetail() {
  const { transactionId } = Route.useParams();
  const qc = useQueryClient();
  const { data } = useSuspenseQuery(transactionDetailQuery(transactionId));
  const tx = data.tx!;
  const events = data.events;
  const [uid, setUid] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const { isStaff } = useStaffRole();

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUid(data.user?.id ?? null));
  }, []);

  const perspective: "buyer" | "seller" | "other" =
    uid === tx.buyer_id ? "buyer" : uid === tx.seller_id ? "seller" : "other";

  const cancel = useMutation({
    mutationFn: () => cancelReservedTransaction(tx.id),
    onSuccess: async () => {
      toast.success("Reservation cancelled");
      await qc.invalidateQueries({ queryKey: ["transactions"] });
      await qc.invalidateQueries({ queryKey: ["listings"] });
    },
    onError: (e: Error) => toast.error(e.message || "Cancellation failed"),
  });

  // auto-expire
  useEffect(() => {
    if (tx.status !== "reserved" || !tx.reservation_expires_at) return;
    if (new Date(tx.reservation_expires_at).getTime() > Date.now()) return;
    (async () => {
      try {
        await expireReservedTransactions(50);
      } catch {
        /* ignore */
      }
      qc.invalidateQueries({ queryKey: ["transactions"] });
    })();
  }, [tx.status, tx.reservation_expires_at, qc]);

  // auto-complete once buyer review deadline passes
  useEffect(() => {
    if (!["delivered", "buyer_review_period"].includes(tx.status)) return;
    if (!tx.buyer_review_deadline) return;
    if (new Date(tx.buyer_review_deadline).getTime() > Date.now()) return;
    (async () => {
      try {
        await autoCompleteTransactions(20);
      } catch {
        /* ignore */
      }
      qc.invalidateQueries({ queryKey: ["transactions"] });
    })();
  }, [tx.status, tx.buyer_review_deadline, qc]);

  const event = tx.listing?.event;
  const canMessage = [
    "funds_protected",
    "awaiting_delivery",
    "delivered",
    "buyer_review_period",
    "completed",
  ].includes(tx.status);
  const messagingReason =
    tx.status === "reserved"
      ? "Messaging opens once the transaction is protected."
      : "Messaging is closed for cancelled or expired transactions.";
  const counterpartyName =
    perspective === "buyer" ? tx.seller?.display_name : tx.buyer?.display_name;

  return (
    <div className="container-page py-8">
      <Link
        to={perspective === "seller" ? "/sales" : "/my-purchases"}
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back
      </Link>

      <div className="mt-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={tx.status} />
          {tx.status === "reserved" && tx.reservation_expires_at && (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-warning">
              <Timer className="h-3 w-3" /> <Countdown iso={tx.reservation_expires_at} />
            </span>
          )}
        </div>
        <h1 className="mt-3 font-display text-4xl">{event?.title ?? "Transaction"}</h1>
        {event?.performer && <p className="text-muted-foreground">{event.performer}</p>}
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {event && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="h-4 w-4" />
              {formatEventDate(event.starts_at)}
            </span>
          )}
          {event?.venue && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-4 w-4" />
              {event.venue.name} · {event.venue.city}
            </span>
          )}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-1 border-b border-border">
        {(["overview", "messages", "delivery", "disputes", "reviews", "timeline"] as Tab[]).map(
          (t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm capitalize ${tab === t ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {t}
            </button>
          ),
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <section>
          {tab === "overview" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border bg-card p-5">
                <h2 className="text-sm font-semibold">Ticket details</h2>
                <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Quantity</dt>
                    <dd>{tx.quantity}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Seat</dt>
                    <dd>
                      {tx.listing?.general_admission
                        ? "General admission"
                        : [
                            tx.listing?.section && `Sec ${tx.listing.section}`,
                            tx.listing?.row && `Row ${tx.listing.row}`,
                            tx.listing?.seat_start && `Seat ${tx.listing.seat_start}`,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Delivery method</dt>
                    <dd>{tx.listing?.delivery_method?.replace(/_/g, " ") ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">
                      {perspective === "seller" ? "Buyer" : "Seller"}
                    </dt>
                    <dd>
                      {perspective === "seller" ? tx.buyer?.display_name : tx.seller?.display_name}
                    </dd>
                  </div>
                </dl>
              </div>
              {(tx.status === "reserved" ||
                tx.status === "payment_authorizing" ||
                tx.status === "cancelled" ||
                tx.status === "refunded" ||
                tx.status === "awaiting_delivery" ||
                tx.status === "delivered" ||
                tx.status === "buyer_review_period" ||
                tx.status === "completed" ||
                tx.status === "payment_failed" ||
                tx.status === "reservation_expired") && (
                <CheckoutPanel tx={tx} perspective={perspective} isStaff={isStaff} />
              )}
            </div>
          )}
          {tab === "messages" && (
            <MessagePanel
              txId={tx.id}
              currentUserId={uid}
              canMessage={canMessage}
              disabledReason={messagingReason}
              counterpartyName={counterpartyName}
            />
          )}
          {tab === "delivery" && <DeliveryPanel tx={tx} perspective={perspective} />}
          {tab === "disputes" && <DisputePanel tx={tx} perspective={perspective} />}
          {tab === "reviews" && <ReviewPanel tx={tx} currentUserId={uid} />}
          {tab === "timeline" && (
            <div className="rounded-2xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold">Timeline</h2>
              <ol className="mt-3 space-y-3">
                {events.map((e) => (
                  <li key={e.id} className="flex gap-3">
                    <span className="mt-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
                    <div className="text-sm">
                      <div className="font-medium capitalize">
                        {e.event_type.replace(/_/g, " ")}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(e.created_at).toLocaleString()}
                        {e.previous_status && ` · ${e.previous_status} → ${e.new_status}`}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold">Price breakdown</h2>
            <dl className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd>{formatCurrency(Number(tx.subtotal), tx.currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Buyer fee</dt>
                <dd>{formatCurrency(Number(tx.buyer_fee), tx.currency)}</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-1 font-semibold">
                <dt>Buyer total</dt>
                <dd>{formatCurrency(Number(tx.total), tx.currency)}</dd>
              </div>
              <div className="flex justify-between pt-2">
                <dt className="text-muted-foreground">Seller fee</dt>
                <dd>{formatCurrency(Number(tx.seller_fee), tx.currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Network transfer fee</dt>
                <dd>{formatCurrency(Number(tx.network_fee), tx.currency)}</dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt>Seller proceeds</dt>
                <dd>{formatCurrency(Number(tx.seller_proceeds), tx.currency)}</dd>
              </div>
            </dl>
          </div>

          {perspective === "buyer" && tx.status === "reserved" && (
            <div className="rounded-2xl border border-border bg-card p-5">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => cancel.mutate()}
                disabled={cancel.isPending}
              >
                {cancel.isPending ? "Cancelling…" : "Cancel reservation"}
              </Button>
            </div>
          )}

          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-primary">
              <ShieldCheck className="h-4 w-4" /> Protected workspace
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              All status changes are recorded in the timeline. Never share ticket files, barcodes,
              passwords, or wallet seeds in messages.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
