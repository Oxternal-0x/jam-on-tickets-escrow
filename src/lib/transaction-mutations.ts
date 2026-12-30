import { supabase } from "@/integrations/supabase/client";

export function newIdempotencyKey(): string {
  // 32-char random hex; unique per action attempt
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function reserveListing(input: {
  listingId: string;
  quantity: number;
  idempotencyKey: string;
}): Promise<{ transactionId: string; reservationExpiresAt: string }> {
  const { data, error } = await supabase.rpc("reserve_listing", {
    _listing_id: input.listingId,
    _quantity: input.quantity,
    _idempotency_key: input.idempotencyKey,
  });
  if (error) throw error;
  const row = Array.isArray(data)
    ? data[0]
    : (data as unknown as { transaction_id: string; reservation_expires_at: string });
  if (!row) throw new Error("Reservation failed");
  return {
    transactionId: row.transaction_id,
    reservationExpiresAt: row.reservation_expires_at,
  };
}

export async function cancelReservedTransaction(transactionId: string) {
  const { data, error } = await supabase.rpc("cancel_reserved_transaction", {
    _transaction_id: transactionId,
  });
  if (error) throw error;
  return data;
}

export async function expireReservedTransactions(limit = 200) {
  const { data, error } = await supabase.rpc("expire_reserved_transactions", { _limit: limit });
  if (error) throw error;
  return data as number;
}
