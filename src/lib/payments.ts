import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Provider-neutral payment types. Populated by the Base escrow adapter.

export type PaymentIntentStatus =
  | "requires_action"
  | "authorizing"
  | "authorized"
  | "captured"
  | "failed"
  | "cancelled"
  | "expired"
  | "refunded";

export type PaymentIntent = {
  id: string;
  transaction_id: string;
  buyer_id: string;
  provider: string;
  provider_reference: string | null;
  amount: number;
  currency: string;
  status: PaymentIntentStatus;
  failure_code: string | null;
  failure_reason: string | null;
  idempotency_key: string;
  expires_at: string | null;
  authorized_at: string | null;
  captured_at: string | null;
  failed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
};

export type RefundRow = {
  id: string;
  transaction_id: string;
  amount: number;
  currency: string;
  status: string;
  reason: string | null;
  provider: string;
  provider_reference: string | null;
  created_at: string;
  processed_at: string | null;
};

export type SellerTransferRow = {
  id: string;
  transaction_id: string;
  seller_id: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  provider_reference: string | null;
  reconciliation_status: string;
  payout_id: string | null;
  created_at: string;
  processed_at: string | null;
};

export function newIdempotencyKey(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return "idem_" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export const paymentForTxQuery = (txId: string) =>
  queryOptions({
    queryKey: ["payment", txId],
    queryFn: async (): Promise<{
      intent: PaymentIntent | null;
      refunds: RefundRow[];
      transfer: SellerTransferRow | null;
    }> => {
      const [pi, rf, st] = await Promise.all([
        supabase
          .from("payment_intents")
          .select("*")
          .eq("transaction_id", txId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("refunds")
          .select("*")
          .eq("transaction_id", txId)
          .order("created_at", { ascending: false }),
        supabase.from("seller_transfers").select("*").eq("transaction_id", txId).maybeSingle(),
      ]);
      if (pi.error) throw pi.error;
      if (rf.error) throw rf.error;
      if (st.error) throw st.error;
      return {
        intent: (pi.data as unknown as PaymentIntent | null) ?? null,
        refunds: (rf.data ?? []) as unknown as RefundRow[],
        transfer: (st.data as unknown as SellerTransferRow | null) ?? null,
      };
    },
    staleTime: 5_000,
  });

export async function createPaymentIntent(
  txId: string,
  idempotencyKey: string,
): Promise<PaymentIntent> {
  const { data, error } = await supabase.rpc("create_payment_intent", {
    _tx_id: txId,
    _idempotency_key: idempotencyKey,
  });
  if (error) throw error;
  return data as unknown as PaymentIntent;
}
