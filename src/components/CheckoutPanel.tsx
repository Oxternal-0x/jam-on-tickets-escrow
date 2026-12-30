import { useSuspenseQuery } from "@tanstack/react-query";
import { ShieldCheck, Wallet } from "lucide-react";
import { paymentForTxQuery } from "@/lib/payments";
import { PAYMENTS_ENABLED, BASE_CHAIN } from "@/lib/escrow-config";
import { checkoutBlockReason } from "@/lib/delivery-policy";
import type { TransactionRow } from "@/lib/transaction-queries";
import { formatCurrency } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { EscrowCheckout } from "@/components/EscrowCheckout";
import { EscrowSettlement } from "@/components/EscrowSettlement";
import { FulfillmentStatus } from "@/components/FulfillmentStatus";

type Props = {
  tx: TransactionRow;
  perspective: "buyer" | "seller" | "other";
  isStaff: boolean;
};

export function CheckoutPanel({ tx, perspective, isStaff }: Props) {
  const { data } = useSuspenseQuery(paymentForTxQuery(tx.id));
  const { intent, refunds, transfer } = data;

  const canBuyerPay =
    perspective === "buyer" &&
    tx.status === "reserved" &&
    !!tx.reservation_expires_at &&
    new Date(tx.reservation_expires_at).getTime() > Date.now();
  const deliveryBlock = checkoutBlockReason(tx.listing?.delivery_method ?? null);

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start gap-2">
        <ShieldCheck className="mt-0.5 h-4 w-4 text-primary" />
        <div>
          <h2 className="text-sm font-semibold">Payment</h2>
          <p className="text-xs text-muted-foreground">
            Paid in USDC on Base and held in escrow until delivery is confirmed.
          </p>
        </div>
      </div>

      <dl className="mt-3 grid gap-1 text-xs">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Amount</dt>
          <dd className="font-medium">{formatCurrency(Number(tx.total), tx.currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Network</dt>
          <dd className="font-medium">{BASE_CHAIN === "base" ? "Base" : "Base Sepolia (test)"}</dd>
        </div>
        {intent && (
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Payment status</dt>
            <dd className="font-medium capitalize">{intent.status}</dd>
          </div>
        )}
        {intent?.failure_reason && (
          <div className="mt-1 rounded bg-destructive/10 p-2 text-[11px] text-destructive">
            {intent.failure_reason}
          </div>
        )}
      </dl>

      {canBuyerPay &&
        (PAYMENTS_ENABLED && !deliveryBlock ? (
          <div className="mt-4">
            <EscrowCheckout transactionId={tx.id} totalUsd={Number(tx.total)} />
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            <Button className="w-full" disabled>
              <Wallet className="mr-2 h-4 w-4" />
              Payments not yet available
            </Button>
            <p className="text-[11px] text-muted-foreground">
              {deliveryBlock ??
                "Checkout opens once the escrow contract is live. Your reservation holds the tickets until it expires; nothing is charged."}
            </p>
          </div>
        ))}

      {tx.escrow_provider === "base_escrow" && (
        <FulfillmentStatus transactionId={tx.id} perspective={perspective} isStaff={isStaff} />
      )}

      {tx.escrow_provider === "base_escrow" && (perspective === "buyer" || isStaff) && (
        <EscrowSettlement transactionId={tx.id} perspective={perspective} isStaff={isStaff} />
      )}

      {refunds.length > 0 && (
        <div className="mt-4 border-t border-border pt-3 text-xs">
          <div className="font-semibold">Refunds</div>
          {refunds.map((r) => (
            <div key={r.id} className="mt-1 flex justify-between">
              <span className="text-muted-foreground">
                {new Date(r.created_at).toLocaleDateString()} · {r.status}
              </span>
              <span>{formatCurrency(Number(r.amount), r.currency)}</span>
            </div>
          ))}
        </div>
      )}

      {transfer && (
        <div className="mt-4 border-t border-border pt-3 text-xs">
          <div className="font-semibold">Seller payout</div>
          <div className="mt-1 flex justify-between">
            <span className="text-muted-foreground">
              {transfer.status} · {new Date(transfer.created_at).toLocaleDateString()}
            </span>
            <span>{formatCurrency(Number(transfer.amount), transfer.currency)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
