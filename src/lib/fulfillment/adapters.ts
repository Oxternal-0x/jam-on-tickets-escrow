// Transfer adapter registry. No live provider is connected: JamOnTickets has
// no partner access to any ticket company's transfer system yet. Adding a live
// adapter requires signed partner access and documented endpoints — never
// invent endpoints, collect account passwords or scrape wallets.
import { z } from "zod";
import type { TransferAdapter, TransferStatus } from "./types";
import { verifyHmacWebhook } from "./webhook-signature";

/** Live adapters, keyed by provider. Intentionally empty until partner access exists. */
const LIVE_ADAPTERS: Record<string, TransferAdapter> = {};

/** Provider used for new jobs, or null when automatic transfer is unavailable. */
export const LIVE_TRANSFER_PROVIDER: string | null = null;

const webhookSchema = z.object({
  event_id: z.string().min(1).max(200),
  idempotency_key: z.string().max(200).nullish(),
  transfer_id: z.string().max(200).nullish(),
});

/**
 * SIMULATION ONLY. Delivers nothing; jobs it completes are recorded with
 * provenance "simulation" and can never release seller funds. Used by tests
 * only — never registered for runtime jobs.
 */
export function createSimulationAdapter(
  script: {
    inventoryOk?: boolean;
    send?: Array<
      | "accept_pending"
      | "accept_awaiting"
      | "accept_completed"
      | "reject_retry"
      | "reject_final"
      | "timeout_after_send"
      | "timeout_before_send"
    >;
  } = {},
): TransferAdapter & { sendCount: number; transfers: Map<string, TransferStatus> } {
  const transfers = new Map<string, TransferStatus>();
  const steps = [...(script.send ?? ["accept_awaiting"])];
  const adapter = {
    provider: "simulation",
    mode: "simulation" as const,
    webhookSecretEnv: "FULFILLMENT_SIMULATION_WEBHOOK_SECRET",
    sendCount: 0,
    transfers,
    async verifyInventory() {
      return script.inventoryOk === false
        ? { ok: false as const, reason: "simulated: seller does not hold this ticket" }
        : { ok: true as const, evidence: { simulated: true } };
    },
    async sendTransfer({ idempotencyKey }: { idempotencyKey: string }) {
      adapter.sendCount += 1;
      // Provider-side idempotency: a repeated key returns the existing transfer.
      const existing = transfers.get(idempotencyKey);
      if (
        existing &&
        existing.kind !== "not_found" &&
        existing.kind !== "unknown" &&
        "providerTransferId" in existing &&
        existing.providerTransferId
      ) {
        return {
          kind: "accepted" as const,
          providerTransferId: existing.providerTransferId,
          status: "pending" as const,
        };
      }
      const step = steps.shift() ?? "accept_awaiting";
      const id = `sim_${idempotencyKey.slice(0, 8)}_${adapter.sendCount}`;
      switch (step) {
        case "accept_pending":
          transfers.set(idempotencyKey, { kind: "pending", providerTransferId: id });
          return { kind: "accepted" as const, providerTransferId: id, status: "pending" as const };
        case "accept_awaiting":
          transfers.set(idempotencyKey, { kind: "awaiting_acceptance", providerTransferId: id });
          return {
            kind: "accepted" as const,
            providerTransferId: id,
            status: "awaiting_acceptance" as const,
          };
        case "accept_completed":
          transfers.set(idempotencyKey, {
            kind: "completed",
            providerTransferId: id,
            evidence: { simulated: true },
          });
          return {
            kind: "accepted" as const,
            providerTransferId: id,
            status: "completed" as const,
          };
        case "reject_retry":
          return { kind: "rejected" as const, retryable: true, reason: "simulated: provider busy" };
        case "reject_final":
          return {
            kind: "rejected" as const,
            retryable: false,
            reason: "simulated: event does not allow transfer",
          };
        case "timeout_after_send":
          transfers.set(idempotencyKey, { kind: "awaiting_acceptance", providerTransferId: id });
          throw new Error("simulated: timeout");
        case "timeout_before_send":
          throw new Error("simulated: timeout");
      }
    },
    async getTransferStatus({ idempotencyKey }: { idempotencyKey: string }) {
      return transfers.get(idempotencyKey) ?? { kind: "not_found" as const };
    },
    verifyWebhook: verifyHmacWebhook,
    parseWebhook(rawBody: string) {
      const p = webhookSchema.parse(JSON.parse(rawBody));
      return {
        eventId: p.event_id,
        idempotencyKey: p.idempotency_key ?? null,
        providerTransferId: p.transfer_id ?? null,
      };
    },
  };
  return adapter;
}

export function getTransferAdapter(provider: string): TransferAdapter | null {
  return LIVE_ADAPTERS[provider] ?? null;
}
