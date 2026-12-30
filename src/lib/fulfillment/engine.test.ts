import { describe, expect, it } from "vitest";
import {
  applySendResult,
  assertTransition,
  handleWebhookSignal,
  releaseBlockReason,
  runJob,
  type FulfillmentStore,
  type JobPatch,
} from "./engine";
import { createSimulationAdapter } from "./adapters";
import { signWebhook, verifyHmacWebhook } from "./webhook-signature";
import type { FulfillmentJob, TransferAdapter } from "./types";

const T0 = Date.parse("2026-10-01T00:00:00Z");
const okGate = async () => ({ ok: true as const });

function makeJob(over: Partial<FulfillmentJob> = {}): FulfillmentJob {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    transaction_id: "tx-1",
    listing_id: "l-1",
    buyer_id: "b",
    seller_id: "s",
    provider: "simulation",
    mode: "simulation",
    state: "queued",
    idempotency_key: "jam-ff-tx-1",
    deposit_tx_hash: "0xabc",
    recipient_binding: { type: "provider_account_email", value: "buyer@example.com" },
    recipient_bound_at: "x",
    inventory_evidence: null,
    inventory_verified_at: null,
    provider_transfer_id: null,
    attempt_count: 0,
    max_attempts: 3,
    next_attempt_at: new Date(T0).toISOString(),
    lease_until: null,
    needs_reconciliation: false,
    last_error: null,
    delivered_at: null,
    delivery_provenance: null,
    delivery_evidence: null,
    ...over,
  };
}

function memStore(job: FulfillmentJob) {
  const s = { job, delivered: 0, events: [] as string[] };
  const store: FulfillmentStore = {
    async claim(_id, nowMs, leaseMs) {
      const j = s.job;
      if (!["queued", "transferring", "awaiting_acceptance"].includes(j.state)) return null;
      if (Date.parse(j.next_attempt_at) > nowMs) return null;
      if (j.lease_until && Date.parse(j.lease_until) > nowMs) return null;
      s.job = { ...j, lease_until: new Date(nowMs + leaseMs).toISOString() };
      return s.job;
    },
    async update(j, patch: JobPatch, source) {
      assertTransition(j, patch);
      if (s.job.state !== j.state) throw new Error("concurrent");
      s.job = {
        ...s.job,
        ...(Object.fromEntries(
          Object.entries(patch).filter(([, v]) => v !== undefined),
        ) as JobPatch),
      };
      s.events.push(source);
      return s.job;
    },
    async onDelivered() {
      s.delivered += 1;
    },
  };
  return { s, store };
}

describe("fulfillment engine", () => {
  it("delivers via provider acceptance with simulation provenance and never releases funds", async () => {
    const a = createSimulationAdapter({ send: ["accept_awaiting"] });
    const { s, store } = memStore(makeJob());
    await runJob(store, s.job.id, () => a, T0, okGate);
    expect(s.job.state).toBe("awaiting_acceptance");
    a.transfers.set(s.job.idempotency_key, {
      kind: "completed",
      providerTransferId: s.job.provider_transfer_id!,
      evidence: {},
    });
    await runJob(store, s.job.id, () => a, T0 + 10 * 60_000, okGate);
    expect(s.job.state).toBe("delivered");
    expect(s.job.delivery_provenance).toBe("simulation");
    expect(s.delivered).toBe(0); // simulation never touches the order
    expect(releaseBlockReason(s.job)).toMatch(/simulation/);
  });

  it("ambiguous timeout never resends; reconciles by idempotency key", async () => {
    const a = createSimulationAdapter({ send: ["timeout_after_send"] });
    const { s, store } = memStore(makeJob());
    await runJob(store, s.job.id, () => a, T0, okGate);
    expect(s.job).toMatchObject({ state: "transferring", needs_reconciliation: true });
    await runJob(store, s.job.id, () => a, T0 + 60 * 60_000, okGate);
    expect(a.sendCount).toBe(1);
    expect(s.job.state).toBe("awaiting_acceptance");
    expect(s.job.needs_reconciliation).toBe(false);
  });

  it("timeout before the provider saw it: resend only after provider confirms not_found", async () => {
    const a = createSimulationAdapter({ send: ["timeout_before_send", "accept_awaiting"] });
    const { s, store } = memStore(makeJob());
    await runJob(store, s.job.id, () => a, T0, okGate);
    await runJob(store, s.job.id, () => a, T0 + 60 * 60_000, okGate); // status: not_found → queued
    expect(s.job.state).toBe("queued");
    expect(a.sendCount).toBe(1);
    await runJob(store, s.job.id, () => a, T0 + 61 * 60_000, okGate);
    expect(a.sendCount).toBe(2);
    expect(s.job.state).toBe("awaiting_acceptance");
  });

  it("retries are bounded and backed off", async () => {
    const a = createSimulationAdapter({ send: ["reject_retry", "reject_retry", "reject_retry"] });
    const { s, store } = memStore(makeJob());
    let t = T0;
    for (let i = 0; i < 3; i++) {
      await runJob(store, s.job.id, () => a, t, okGate);
      t = Date.parse(s.job.next_attempt_at) + 1;
    }
    expect(s.job.state).toBe("failed");
    expect(a.sendCount).toBe(3);
    expect(await runJob(store, s.job.id, () => a, t + 1e9, okGate)).toEqual({ result: "busy" });
  });

  it("not-yet-due and leased jobs are not run twice", async () => {
    const a = createSimulationAdapter({ send: ["accept_pending"] });
    const { s, store } = memStore(makeJob());
    await runJob(store, s.job.id, () => a, T0, okGate);
    expect((await runJob(store, s.job.id, () => a, T0 + 1, okGate)).result).toBe("busy");
    expect(a.sendCount).toBe(1);
  });

  it("non-retryable rejection and failed ownership check fail the job", async () => {
    const a = createSimulationAdapter({ send: ["reject_final"] });
    const m1 = memStore(makeJob());
    await runJob(m1.store, m1.s.job.id, () => a, T0, okGate);
    expect(m1.s.job.state).toBe("failed");
    const b = createSimulationAdapter({ inventoryOk: false });
    const m2 = memStore(makeJob());
    await runJob(m2.store, m2.s.job.id, () => b, T0, okGate);
    expect(m2.s.job.state).toBe("failed");
    expect(b.sendCount).toBe(0);
  });

  it("waits for the buyer's recipient binding and missing provider without sending", async () => {
    const a = createSimulationAdapter();
    const m = memStore(makeJob({ recipient_binding: null, recipient_bound_at: null }));
    expect((await runJob(m.store, m.s.job.id, () => a, T0, okGate)).result).toBe(
      "awaiting_recipient",
    );
    const m2 = memStore(makeJob());
    expect((await runJob(m2.store, m2.s.job.id, () => null, T0, okGate)).result).toBe("no_adapter");
    expect(a.sendCount).toBe(0);
  });

  it("live delivery confirmed by provider fires onDelivered once and allows release", async () => {
    const sim = createSimulationAdapter({ send: ["accept_awaiting"] });
    const live: TransferAdapter = {
      ...sim,
      mode: "live",
      provider: "acme",
      sendTransfer: sim.sendTransfer,
      getTransferStatus: sim.getTransferStatus,
      verifyInventory: sim.verifyInventory,
    };
    const { s, store } = memStore(makeJob({ mode: "live", provider: "acme" }));
    await runJob(store, s.job.id, () => live, T0, okGate);
    sim.transfers.set(s.job.idempotency_key, {
      kind: "completed",
      providerTransferId: s.job.provider_transfer_id!,
      evidence: { accepted: true },
    });
    await handleWebhookSignal(store, s.job, live, T0 + 1000);
    await handleWebhookSignal(store, s.job, live, T0 + 2000); // duplicate signal
    expect(s.job.delivery_provenance).toBe("provider_webhook");
    expect(s.delivered).toBe(1);
    expect(releaseBlockReason(s.job)).toBeNull();
  });

  it("webhook signal cannot mark delivered unless the provider status says so", async () => {
    const sim = createSimulationAdapter({ send: ["accept_awaiting"] });
    const live: TransferAdapter = {
      ...sim,
      mode: "live",
      provider: "acme",
      sendTransfer: sim.sendTransfer,
      getTransferStatus: sim.getTransferStatus,
      verifyInventory: sim.verifyInventory,
    };
    const { s, store } = memStore(makeJob({ mode: "live", provider: "acme" }));
    await runJob(store, s.job.id, () => live, T0, okGate);
    await handleWebhookSignal(store, s.job, live, T0 + 1000);
    expect(s.job.state).toBe("awaiting_acceptance");
    expect(releaseBlockReason(s.job)).toMatch(/awaiting_acceptance/);
  });

  it("guards forbid illegal transitions and provenance spoofing", () => {
    expect(() => assertTransition(makeJob({ state: "delivered" }), { state: "queued" })).toThrow();
    expect(() =>
      assertTransition(makeJob({ state: "transferring", needs_reconciliation: true }), {
        state: "queued",
      }),
    ).toThrow();
    expect(() =>
      assertTransition(makeJob({ mode: "simulation" }), {
        delivery_provenance: "provider_webhook",
      }),
    ).toThrow();
    expect(() =>
      assertTransition(makeJob({ mode: "live" }), { delivery_provenance: "simulation" }),
    ).toThrow();
    expect(() =>
      assertTransition(makeJob({ provider_transfer_id: "a" }), { provider_transfer_id: "b" }),
    ).toThrow();
    expect(releaseBlockReason(null)).toMatch(/No automatic/);
    expect(
      releaseBlockReason({ mode: "live", state: "delivered", delivery_provenance: null }),
    ).toMatch(/not confirmed/);
  });

  it("escrow gate fails closed: unknown state defers, near-deadline/unfunded fails, never sends", async () => {
    const a = createSimulationAdapter();
    const m = memStore(makeJob());
    await runJob(
      m.store,
      m.s.job.id,
      () => a,
      T0,
      async () => {
        throw new Error("rpc down");
      },
    );
    expect(m.s.job.state).toBe("queued");
    const m2 = memStore(makeJob());
    await runJob(
      m2.store,
      m2.s.job.id,
      () => a,
      T0,
      async () => ({ ok: false, final: true, reason: "Buyer recovery opens too soon" }),
    );
    expect(m2.s.job.state).toBe("failed");
    expect(a.sendCount).toBe(0);
  });

  it("provider 'completed' send response is acceptance only, not delivery", async () => {
    const a = createSimulationAdapter({ send: ["accept_completed"] });
    const { s, store } = memStore(makeJob());
    await runJob(store, s.job.id, () => a, T0, okGate);
    expect(s.job.state).toBe("transferring");
    expect(s.job.delivery_provenance).toBeNull();
  });

  it("final rejection at max attempts fails instead of queueing", () => {
    const p = applySendResult(
      makeJob({ state: "transferring", attempt_count: 3 }),
      { kind: "rejected", retryable: true, reason: "x" },
      T0,
    );
    expect(p.state).toBe("failed");
  });
});

describe("webhook signature", () => {
  const body = JSON.stringify({ event_id: "e1", idempotency_key: "k" });
  const headers = (sig: string, ts: string) =>
    new Headers({ "x-jam-signature": sig, "x-jam-timestamp": ts });
  const ts = String(Math.floor(T0 / 1000));
  it("accepts a valid signature", () => {
    expect(
      verifyHmacWebhook({
        headers: headers(signWebhook("s3cret", ts, body), ts),
        rawBody: body,
        secret: "s3cret",
        nowMs: T0,
      }),
    ).toBe(true);
  });
  it("rejects tampering, wrong secret, stale timestamps and missing headers", () => {
    const sig = signWebhook("s3cret", ts, body);
    expect(
      verifyHmacWebhook({
        headers: headers(sig, ts),
        rawBody: body + " ",
        secret: "s3cret",
        nowMs: T0,
      }),
    ).toBe(false);
    expect(
      verifyHmacWebhook({ headers: headers(sig, ts), rawBody: body, secret: "other", nowMs: T0 }),
    ).toBe(false);
    expect(
      verifyHmacWebhook({
        headers: headers(sig, ts),
        rawBody: body,
        secret: "s3cret",
        nowMs: T0 + 10 * 60_000,
      }),
    ).toBe(false);
    expect(
      verifyHmacWebhook({ headers: new Headers(), rawBody: body, secret: "s3cret", nowMs: T0 }),
    ).toBe(false);
  });
});
