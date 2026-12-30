// Provider-neutral automatic ticket fulfillment types. No provider is wired
// up yet; adapters implement TransferAdapter once real partner access exists.

export const FULFILLMENT_STATES = [
  "queued",
  "transferring",
  "awaiting_acceptance",
  "delivered",
  "failed",
  "cancelled",
] as const;
export type FulfillmentState = (typeof FULFILLMENT_STATES)[number];

export type FulfillmentMode = "live" | "simulation";
export type DeliveryProvenance = "provider_webhook" | "provider_status_poll" | "simulation";

/** Buyer's account identity at the ticket provider; immutable once bound. */
export type RecipientBinding = { type: "provider_account_email"; value: string };

export type FulfillmentJob = {
  id: string;
  transaction_id: string;
  listing_id: string;
  buyer_id: string;
  seller_id: string;
  provider: string;
  mode: FulfillmentMode;
  state: FulfillmentState;
  idempotency_key: string;
  deposit_tx_hash: string;
  recipient_binding: RecipientBinding | null;
  recipient_bound_at: string | null;
  inventory_evidence: Record<string, unknown> | null;
  inventory_verified_at: string | null;
  provider_transfer_id: string | null;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: string;
  lease_until: string | null;
  needs_reconciliation: boolean;
  last_error: string | null;
  delivered_at: string | null;
  delivery_provenance: DeliveryProvenance | null;
  delivery_evidence: Record<string, unknown> | null;
};

export type InventoryCheck =
  { ok: true; evidence: Record<string, unknown> } | { ok: false; reason: string };

/** Outcome of asking the provider to transfer. */
export type SendResult =
  | {
      kind: "accepted";
      providerTransferId: string;
      status: "pending" | "awaiting_acceptance" | "completed";
    }
  | { kind: "rejected"; retryable: boolean; reason: string }
  // Timeout / network loss / 5xx after the request may have reached the provider.
  | { kind: "ambiguous"; reason: string };

/** Provider's authoritative view of a transfer, looked up by idempotency key. */
export type TransferStatus =
  | { kind: "not_found" }
  | { kind: "pending"; providerTransferId: string }
  | { kind: "awaiting_acceptance"; providerTransferId: string }
  | { kind: "completed"; providerTransferId: string; evidence: Record<string, unknown> }
  | { kind: "failed"; providerTransferId: string | null; reason: string }
  | { kind: "unknown"; reason: string };

export type ParsedWebhook = {
  eventId: string;
  idempotencyKey: string | null;
  providerTransferId: string | null;
};

export interface TransferAdapter {
  readonly provider: string;
  readonly mode: FulfillmentMode;
  /** Name of the backend secret holding the webhook signing secret. */
  readonly webhookSecretEnv: string;
  verifyInventory(input: {
    listingId: string;
    sellerId: string;
    inventory: Record<string, unknown> | null;
  }): Promise<InventoryCheck>;
  sendTransfer(input: {
    idempotencyKey: string;
    inventoryEvidence: Record<string, unknown>;
    recipient: RecipientBinding;
  }): Promise<SendResult>;
  getTransferStatus(input: {
    idempotencyKey: string;
    providerTransferId: string | null;
  }): Promise<TransferStatus>;
  verifyWebhook(input: {
    headers: Headers;
    rawBody: string;
    secret: string;
    nowMs: number;
  }): boolean;
  parseWebhook(rawBody: string): ParsedWebhook;
}
