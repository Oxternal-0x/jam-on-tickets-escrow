import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, MapPin, Timer } from "lucide-react";
import type { TransactionRow, TransactionStatus } from "@/lib/transaction-queries";
import { formatCurrency, formatEventDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { cancelReservedTransaction, expireReservedTransactions } from "@/lib/transaction-mutations";

const STATUS_LABEL: Record<TransactionStatus, string> = {
  draft: "Draft",
  reserved: "Reserved",
  awaiting_payment: "Awaiting payment",
  payment_authorizing: "Authorizing payment",
  payment_processing: "Payment processing",
  payment_failed: "Payment failed",

  funds_protected: "Funds protected",
  awaiting_delivery: "Awaiting delivery",
  delivered: "Delivered",
  buyer_review_period: "Review period",
  completed: "Completed",
  cancelled: "Cancelled",
  reservation_expired: "Reservation expired",
  refunded: "Refunded",
  disputed: "Disputed",
};

const STATUS_CLASS: Record<TransactionStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  reserved: "bg-primary/15 text-primary",
  awaiting_payment: "bg-primary/15 text-primary",
  payment_authorizing: "bg-primary/15 text-primary",
  payment_processing: "bg-primary/15 text-primary",
  payment_failed: "bg-destructive/15 text-destructive",

  funds_protected: "bg-success/15 text-success",
  awaiting_delivery: "bg-primary/15 text-primary",
  delivered: "bg-success/15 text-success",
  buyer_review_period: "bg-primary/15 text-primary",
  completed: "bg-success/15 text-success",
  cancelled: "bg-muted text-muted-foreground",
  reservation_expired: "bg-muted text-muted-foreground",
  refunded: "bg-muted text-muted-foreground",
  disputed: "bg-destructive/15 text-destructive",
};

export function StatusBadge({ status }: { status: TransactionStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest ${STATUS_CLASS[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

function useCountdown(iso: string | null): { text: string; expired: boolean } {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [iso]);
  if (!iso) return { text: "", expired: false };
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return { text: "expired", expired: true };
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return { text: `${mins}:${String(secs).padStart(2, "0")}`, expired: false };
}

export function TransactionCard({
  tx,
  perspective,
}: {
  tx: TransactionRow;
  perspective: "buyer" | "seller";
}) {
  const queryClient = useQueryClient();
  const countdown = useCountdown(tx.status === "reserved" ? tx.reservation_expires_at : null);

  // Auto-poll expiration when countdown hits zero
  useEffect(() => {
    if (!countdown.expired || tx.status !== "reserved") return;
    (async () => {
      try {
        await expireReservedTransactions(50);
      } catch {
        // ignore — server may reject; refresh anyway
      }
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    })();
  }, [countdown.expired, tx.status, queryClient]);

  const cancel = useMutation({
    mutationFn: () => cancelReservedTransaction(tx.id),
    onSuccess: async () => {
      toast.success("Reservation cancelled");
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
      await queryClient.invalidateQueries({ queryKey: ["listings"] });
      await queryClient.invalidateQueries({ queryKey: ["discover"] });
    },
    onError: (e: Error) => toast.error(e.message || "Cancellation failed"),
  });

  const event = tx.listing?.event;
  const counterparty = perspective === "buyer" ? tx.seller?.display_name : tx.buyer?.display_name;

  return (
    <article className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={tx.status} />
            {tx.status === "reserved" && (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-warning"
                aria-live="polite"
              >
                <Timer className="h-3 w-3" aria-hidden="true" />
                {countdown.expired ? "Expired" : `Expires in ${countdown.text}`}
              </span>
            )}
          </div>
          <h3 className="mt-2 truncate font-display text-xl">{event?.title ?? "Ticket"}</h3>
          {event?.performer && (
            <p className="truncate text-sm text-muted-foreground">{event.performer}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {event && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="h-3.5 w-3.5" />
                {formatEventDate(event.starts_at)}
              </span>
            )}
            {event?.venue && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {event.venue.name} · {event.venue.city}
              </span>
            )}
            <span>Qty {tx.quantity}</span>
            {counterparty && (
              <span>
                {perspective === "buyer" ? "Seller" : "Buyer"}: {counterparty}
              </span>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="font-display text-2xl leading-none">
            {formatCurrency(
              Number(perspective === "buyer" ? tx.total : tx.seller_proceeds),
              tx.currency,
            )}
          </div>
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
            {perspective === "buyer" ? "Est. total" : "Est. proceeds"}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {perspective === "buyer" && tx.status === "reserved" && !countdown.expired && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => cancel.mutate()}
            disabled={cancel.isPending}
          >
            {cancel.isPending ? "Cancelling…" : "Cancel reservation"}
          </Button>
        )}
        <Button asChild size="sm" variant="secondary">
          <Link to="/transactions/$transactionId" params={{ transactionId: tx.id }}>
            View details
          </Link>
        </Button>
      </div>
    </article>
  );
}
