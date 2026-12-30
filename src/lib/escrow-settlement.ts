import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEventLogs,
  type Hash,
  type TransactionReceipt,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  JAM_ESCROW_ABI,
  ORDER_STATE,
  orderIdForTransaction,
  usdToUsdcUnits,
} from "@/lib/escrow-abi";

const ESCROW_ADDRESS = "0x09e525148d4785775c542866d88f216d31672a05" as const;
// Dedicated settlement wallet. Settlement stays disabled until the contract's
// live arbiter() equals this address AND the configured key derives to it.
const INTENDED_ARBITER = "0x0d006b39286a4D9eDa126b0a294EB511d402CF24" as const;
const MIN_CONFIRMATIONS = 2n;

// Orders that hold funds in escrow and may be settled.
const FUNDED_STATUSES = [
  "awaiting_delivery",
  "delivered",
  "buyer_review_period",
  "disputed",
] as const;
type FundedStatus = (typeof FUNDED_STATUSES)[number];
const isFunded = (s: string): s is FundedStatus =>
  (FUNDED_STATUSES as readonly string[]).includes(s);

const publicClient = () => createPublicClient({ chain: baseSepolia, transport: http() });
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// Never include the key, or errors derived from it, in messages or logs.
function loadArbiter() {
  const key = process.env["ESCROW_ARBITER_PRIVATE_KEY"];
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error("Settlement wallet is not configured");
  }
  let account;
  try {
    account = privateKeyToAccount(key as `0x${string}`);
  } catch {
    throw new Error("Settlement wallet is not configured");
  }
  if (!eq(account.address, INTENDED_ARBITER)) {
    throw new Error("Settlement key does not match the dedicated settlement wallet");
  }
  return account;
}

async function assertArbiterRotated(client: ReturnType<typeof publicClient>) {
  const onchain = await client.readContract({
    address: ESCROW_ADDRESS,
    abi: JAM_ESCROW_ABI,
    functionName: "arbiter",
  });
  if (!eq(onchain, INTENDED_ARBITER)) {
    throw new Error(
      "Settlement is disabled: the contract's arbiter has not been changed to the settlement wallet yet",
    );
  }
}

async function readOrder(client: ReturnType<typeof publicClient>, orderId: `0x${string}`) {
  const [buyer, seller, amount, sellerPayout, recoveryTimestamp, state] = await client.readContract(
    {
      address: ESCROW_ADDRESS,
      abi: JAM_ESCROW_ABI,
      functionName: "orders",
      args: [orderId],
    },
  );
  return { buyer, seller, amount, sellerPayout, recoveryTimestamp, state };
}

async function confirmedReceipt(client: ReturnType<typeof publicClient>, hash: Hash) {
  const receipt = await client.getTransactionReceipt({ hash }).catch(() => null);
  if (!receipt) throw new Error("Transaction not found or not yet confirmed");
  if (receipt.status !== "success") throw new Error("Transaction failed on-chain");
  if (!receipt.to || !eq(receipt.to, ESCROW_ADDRESS)) {
    throw new Error("Transaction was not sent to the escrow contract");
  }
  const head = await client.getBlockNumber();
  if (head - receipt.blockNumber + 1n < MIN_CONFIRMATIONS) {
    throw new Error("Transaction is not confirmed yet — try again in a few seconds");
  }
  return receipt;
}

function escrowEvent<N extends "Released" | "Refunded" | "Recovered">(
  receipt: TransactionReceipt,
  eventName: N,
  orderId: `0x${string}`,
) {
  const logs = parseEventLogs({
    abi: JAM_ESCROW_ABI,
    logs: receipt.logs.filter((l) => eq(l.address, ESCROW_ADDRESS)),
    eventName,
  });
  return logs.find((l) => eq(l.args.orderId, orderId)) ?? null;
}

async function assertStaff(
  supabase: {
    rpc: (fn: "is_staff", args: { _user_id: string }) => PromiseLike<{ data: boolean | null }>;
  },
  userId: string,
) {
  const { data } = await supabase.rpc("is_staff", { _user_id: userId });
  if (!data) throw new Error("Only platform staff can settle orders");
}

type Outcome = "released" | "refunded" | "recovered";

/** Writes the settled state once; safe to call repeatedly (status-guarded). */
async function recordOutcome(
  transactionId: string,
  outcome: Outcome,
  txHash: string | null,
  payload: Record<string, string>,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const now = new Date().toISOString();
  const { data: updated, error } = await supabaseAdmin
    .from("transactions")
    .update({
      status: outcome === "released" ? "completed" : "refunded",
      completed_at: now,
      updated_at: now,
    })
    .eq("id", transactionId)
    .in("status", [...FUNDED_STATUSES])
    .select("id");
  if (error) throw new Error("Could not record the settlement");
  if (updated && updated.length > 0) {
    await supabaseAdmin.from("payment_events").insert({
      transaction_id: transactionId,
      event_type: `escrow_${outcome}`,
      provider: "base_escrow",
      provider_event_id: txHash ?? `reconciled:${transactionId}:${outcome}`,
      payload,
    });
  }
  return { alreadyRecorded: !updated || updated.length === 0 };
}

const stateToOutcome = (state: number): Outcome | null =>
  state === ORDER_STATE.Released
    ? "released"
    : state === ORDER_STATE.Refunded
      ? "refunded"
      : state === ORDER_STATE.Recovered
        ? "recovered"
        : null;

/**
 * Staff-only release or refund. Idempotent: on-chain state is the source of
 * truth — an order already settled on-chain is reconciled without sending a
 * new transaction, and the contract itself rejects double settlement.
 */
export const settleEscrowOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .discriminatedUnion("action", [
        z.object({ transactionId: z.string().uuid(), action: z.literal("release") }),
        z.object({
          transactionId: z.string().uuid(),
          action: z.literal("refund"),
          // Buyer refund in USD; omitted = full refund of the escrowed amount.
          refundUsd: z.number().positive().max(1_000_000).optional(),
        }),
      ])
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: tx } = await supabaseAdmin
      .from("transactions")
      .select("id, status, escrow_provider")
      .eq("id", data.transactionId)
      .single();
    if (!tx) throw new Error("Transaction not found");
    if (tx.escrow_provider !== "base_escrow") throw new Error("This order was not paid via escrow");

    const client = publicClient();
    const orderId = orderIdForTransaction(tx.id);
    const order = await readOrder(client, orderId);

    const settled = stateToOutcome(order.state);
    if (settled) {
      const r = await recordOutcome(tx.id, settled, null, { orderId, reconciled: "true" });
      return { outcome: settled, txHash: null, reconciled: true, ...r };
    }
    if (order.state !== ORDER_STATE.Funded)
      throw new Error("Escrow holds no deposit for this order");
    if (!isFunded(tx.status)) throw new Error(`Order status "${tx.status}" cannot be settled`);

    // Seller funds move only after the ticket provider confirms delivery.
    // Refunds (incl. disputes) and buyer recovery are never blocked by this.
    if (data.action === "release") {
      const { loadJobForTransaction } = await import("@/lib/fulfillment.server");
      const { releaseBlockReason } = await import("@/lib/fulfillment/engine");
      const blocked = releaseBlockReason(await loadJobForTransaction(tx.id));
      if (blocked) throw new Error(blocked);
    }

    let buyerRefund = order.amount;
    if (data.action === "refund" && data.refundUsd !== undefined) {
      buyerRefund = usdToUsdcUnits(data.refundUsd);
      if (buyerRefund > order.amount) throw new Error("Refund exceeds the escrowed amount");
    }

    await assertArbiterRotated(client);
    const account = loadArbiter();
    const wallet = createWalletClient({ account, chain: baseSepolia, transport: http() });

    // Simulate first so a concurrent settlement or bad input fails before gas is spent.
    let hash: Hash;
    if (data.action === "release") {
      const { request } = await client.simulateContract({
        account,
        address: ESCROW_ADDRESS,
        abi: JAM_ESCROW_ABI,
        functionName: "release",
        args: [orderId],
      });
      hash = await wallet.writeContract(request);
    } else {
      const { request } = await client.simulateContract({
        account,
        address: ESCROW_ADDRESS,
        abi: JAM_ESCROW_ABI,
        functionName: "refund",
        args: [orderId, buyerRefund],
      });
      hash = await wallet.writeContract(request);
    }
    await client.waitForTransactionReceipt({ hash, confirmations: Number(MIN_CONFIRMATIONS) });
    const receipt = await confirmedReceipt(client, hash);

    const eventName = data.action === "release" ? "Released" : "Refunded";
    const ev = escrowEvent(receipt, eventName, orderId);
    if (!ev) throw new Error("Settlement event not found in the receipt");
    const after = await readOrder(client, orderId);
    const outcome: Outcome = data.action === "release" ? "released" : "refunded";
    if (stateToOutcome(after.state) !== outcome) throw new Error("Escrow state did not update");

    const payload: Record<string, string> = { orderId, txHash: hash };
    for (const [k, v] of Object.entries(ev.args)) payload[k] = String(v);
    const r = await recordOutcome(tx.id, outcome, hash, payload);
    return { outcome, txHash: hash, reconciled: false, ...r };
  });

/** Buyer-sent recover() — verified from the chain, never from client claims. */
export const recordRecovery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        transactionId: z.string().uuid(),
        txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { data: tx } = await context.supabase
      .from("transactions")
      .select("id, buyer_id")
      .eq("id", data.transactionId)
      .single();
    if (!tx) throw new Error("Transaction not found");
    if (tx.buyer_id !== context.userId) throw new Error("Only the buyer can record a recovery");

    const client = publicClient();
    const orderId = orderIdForTransaction(tx.id);
    const receipt = await confirmedReceipt(client, data.txHash as Hash);
    const ev = escrowEvent(receipt, "Recovered", orderId);
    if (!ev) throw new Error("Recovery does not match this order");
    const order = await readOrder(client, orderId);
    if (order.state !== ORDER_STATE.Recovered)
      throw new Error("Escrow does not show this order as recovered");

    const r = await recordOutcome(tx.id, "recovered", data.txHash, {
      orderId,
      txHash: data.txHash,
      amount: ev.args.amount.toString(),
    });
    return { ok: true, ...r };
  });

/** Read-only escrow status for the order page (participants only via RLS). */
export const getEscrowStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ transactionId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { data: tx } = await context.supabase
      .from("transactions")
      .select("id, escrow_provider")
      .eq("id", data.transactionId)
      .maybeSingle();
    if (!tx || tx.escrow_provider !== "base_escrow") return null;
    const client = publicClient();
    const order = await readOrder(client, orderIdForTransaction(tx.id));
    const arbiter = await client.readContract({
      address: ESCROW_ADDRESS,
      abi: JAM_ESCROW_ABI,
      functionName: "arbiter",
    });
    return {
      state: order.state,
      buyer: order.buyer,
      recoveryTimestamp: Number(order.recoveryTimestamp),
      settlementReady: eq(arbiter, INTENDED_ARBITER),
    };
  });
