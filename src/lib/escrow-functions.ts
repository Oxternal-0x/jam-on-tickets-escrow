import { createServerFn } from "@tanstack/react-start";
import { checkoutBlockReason } from "./delivery-policy";
import { z } from "zod";
import { createPublicClient, http, parseEventLogs } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  DEPOSIT_AUTH_TYPES,
  JAM_ESCROW_ABI,
  orderIdForTransaction,
  usdToUsdcUnits,
  type DepositAuth,
} from "@/lib/escrow-abi";

const ESCROW_ADDRESS = "0x09e525148d4785775c542866d88f216d31672a05" as const;
const USDC_ADDRESS = "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as const;
const CHAIN_ID = 84532;

// Testnet placeholder: sellers have no registered payout wallets yet, so
// seller payouts route to the platform operations wallet until seller wallet
// registration ships. Must be revisited before mainnet.
const SELLER_PAYOUT_FALLBACK = "0x3c882561e2EB798A18642958B673717666e1c895" as const;

// TEMPORARY manual-test setting: buyer may self-recover 10 minutes after
// signing. Restore the interim default with `14 * 24 * 60 * 60` after the
// test cycle (see docs/BASE-ESCROW.md). Production policy is still open.
const RECOVERY_WINDOW_SECONDS = 10 * 60;
const AUTH_DEADLINE_SECONDS = 30 * 60;
const MIN_CONFIRMATIONS = 2n;
const ORDER_STATE_FUNDED = 1;
// Public address registered on-chain as authorizationSigner.
const EXPECTED_SIGNER = "0x104A64CE84EdBC8941b26239266f70Cb3b42ca75";

// Never include the key (or errors derived from it) in messages or logs.
function loadSigner() {
  const key = process.env["ESCROW_SIGNER_PRIVATE_KEY"];
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error("Escrow signer is not configured");
  }
  let account;
  try {
    account = privateKeyToAccount(key as `0x${string}`);
  } catch {
    throw new Error("Escrow signer is not configured");
  }
  if (account.address.toLowerCase() !== EXPECTED_SIGNER.toLowerCase()) {
    throw new Error("Escrow signer does not match the contract");
  }
  return account;
}

const EIP712_DOMAIN = {
  name: "JamEscrow",
  version: "1",
  chainId: CHAIN_ID,
  verifyingContract: ESCROW_ADDRESS,
} as const;

export const signDepositAuth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        transactionId: z.string().uuid(),
        buyerWallet: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: tx, error } = await supabase
      .from("transactions")
      .select(
        "id, listing_id, buyer_id, seller_id, status, total, seller_proceeds, currency, reservation_expires_at",
      )
      .eq("id", data.transactionId)
      .single();
    if (error || !tx) throw new Error("Transaction not found");
    if (tx.buyer_id !== userId) throw new Error("Only the buyer can pay for this order");
    if (tx.status !== "reserved") throw new Error("This order is not awaiting payment");
    if (!tx.reservation_expires_at || new Date(tx.reservation_expires_at).getTime() <= Date.now()) {
      throw new Error("This reservation has expired");
    }
    if (tx.currency !== "USD") throw new Error("Only USD orders can be paid in USDC");

    // Never authorize a deposit unless the ticket can be delivered by automatic transfer.
    const { data: listing } = await supabase
      .from("listings")
      .select("delivery_method")
      .eq("id", tx.listing_id)
      .maybeSingle();
    const blocked = checkoutBlockReason(listing?.delivery_method ?? null);
    if (blocked) throw new Error(blocked);

    const account = loadSigner();

    const now = Math.floor(Date.now() / 1000);
    const reservationEnd = Math.floor(new Date(tx.reservation_expires_at).getTime() / 1000);

    const auth: DepositAuth = {
      orderId: orderIdForTransaction(tx.id),
      buyer: data.buyerWallet as `0x${string}`,
      seller: SELLER_PAYOUT_FALLBACK,
      amount: usdToUsdcUnits(Number(tx.total)),
      sellerPayout: usdToUsdcUnits(Number(tx.seller_proceeds)),
      deadline: BigInt(Math.min(now + AUTH_DEADLINE_SECONDS, reservationEnd)),
      recoveryTimestamp: BigInt(now + RECOVERY_WINDOW_SECONDS),
    };
    if (auth.amount <= 0n || auth.sellerPayout <= 0n || auth.sellerPayout > auth.amount) {
      throw new Error("Order amounts are not payable");
    }

    const signature = await account.signTypedData({
      domain: EIP712_DOMAIN,
      types: DEPOSIT_AUTH_TYPES,
      primaryType: "DepositAuth",
      message: auth,
    });

    return {
      auth: {
        ...auth,
        amount: auth.amount.toString(),
        sellerPayout: auth.sellerPayout.toString(),
        deadline: auth.deadline.toString(),
        recoveryTimestamp: auth.recoveryTimestamp.toString(),
      },
      signature,
      escrowAddress: ESCROW_ADDRESS,
      usdcAddress: USDC_ADDRESS,
      chainId: CHAIN_ID,
    };
  });

export const recordDeposit = createServerFn({ method: "POST" })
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
    const { supabase, userId } = context;

    const { data: tx, error } = await supabase
      .from("transactions")
      .select(
        "id, buyer_id, seller_id, listing_id, status, total, seller_proceeds, reservation_expires_at",
      )
      .eq("id", data.transactionId)
      .single();
    if (error || !tx) throw new Error("Transaction not found");
    if (tx.buyer_id !== userId) throw new Error("Only the buyer can confirm this payment");
    if (tx.status !== "reserved") throw new Error("This order is not awaiting payment");

    const client = createPublicClient({ chain: baseSepolia, transport: http() });
    const receipt = await client
      .getTransactionReceipt({ hash: data.txHash as `0x${string}` })
      .catch(() => null);
    if (!receipt) throw new Error("Deposit transaction not found or not yet confirmed");
    if (receipt.status !== "success") throw new Error("Deposit transaction failed on-chain");
    if (receipt.to?.toLowerCase() !== ESCROW_ADDRESS.toLowerCase()) {
      throw new Error("Transaction was not sent to the escrow contract");
    }
    const head = await client.getBlockNumber();
    if (head - receipt.blockNumber + 1n < MIN_CONFIRMATIONS) {
      throw new Error("Deposit is not confirmed yet — try again in a few seconds");
    }

    // Only trust events emitted by the escrow contract itself.
    const escrowLogs = receipt.logs.filter(
      (l) => l.address.toLowerCase() === ESCROW_ADDRESS.toLowerCase(),
    );
    const logs = parseEventLogs({ abi: JAM_ESCROW_ABI, logs: escrowLogs, eventName: "Deposited" });
    const expectedOrderId = orderIdForTransaction(tx.id);
    const deposited = logs.find(
      (l) => l.args.orderId.toLowerCase() === expectedOrderId.toLowerCase(),
    );
    if (!deposited) throw new Error("Deposit does not match this order");
    const expectedAmount = usdToUsdcUnits(Number(tx.total));
    const expectedPayout = usdToUsdcUnits(Number(tx.seller_proceeds));
    if (deposited.args.amount !== expectedAmount) {
      throw new Error("Deposit amount does not match this order");
    }
    if (deposited.args.sellerPayout !== expectedPayout) {
      throw new Error("Deposit payout does not match this order");
    }
    if (deposited.args.seller.toLowerCase() !== SELLER_PAYOUT_FALLBACK.toLowerCase()) {
      throw new Error("Deposit seller does not match this order");
    }

    // Cross-check live contract state: the order must be Funded right now.
    const onchain = await client.readContract({
      address: ESCROW_ADDRESS,
      abi: JAM_ESCROW_ABI,
      functionName: "orders",
      args: [expectedOrderId],
    });
    const [, , onAmount, onPayout, , onState] = onchain;
    if (
      onState !== ORDER_STATE_FUNDED ||
      onAmount !== expectedAmount ||
      onPayout !== expectedPayout
    ) {
      throw new Error("Escrow does not hold a funded deposit for this order");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const deliveryDeadline = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("transactions")
      .update({
        status: "awaiting_delivery",
        escrow_provider: "base_escrow",
        escrow_reference: expectedOrderId,
        blockchain_network: "base-sepolia",
        blockchain_tx_hash: data.txHash,
        smart_contract_address: ESCROW_ADDRESS,
        payment_method: "usdc_metamask",
        seller_delivery_deadline: deliveryDeadline,
        updated_at: now,
      })
      .eq("id", tx.id)
      .eq("status", "reserved")
      .select("id");
    if (updateError) throw new Error("Could not record the payment");
    if (!updated || updated.length === 0) throw new Error("This order was already updated");

    await supabaseAdmin
      .from("payment_intents")
      .update({
        status: "captured",
        provider: "base_escrow",
        provider_reference: data.txHash,
        captured_at: now,
        updated_at: now,
      })
      .eq("transaction_id", tx.id)
      .eq("status", "requires_action");

    await supabaseAdmin.from("payment_events").insert({
      transaction_id: tx.id,
      event_type: "escrow_deposit_confirmed",
      provider: "base_escrow",
      provider_event_id: data.txHash,
      payload: {
        txHash: data.txHash,
        orderId: expectedOrderId,
        buyer: deposited.args.buyer,
        amount: deposited.args.amount.toString(),
      },
    });

    // Queue automatic ticket transfer only after the deposit is verified on-chain.
    const { enqueueFulfillment } = await import("@/lib/fulfillment.server");
    await enqueueFulfillment({
      transactionId: tx.id,
      listingId: tx.listing_id,
      buyerId: tx.buyer_id,
      sellerId: tx.seller_id,
      depositTxHash: data.txHash,
    });

    return { ok: true, orderId: expectedOrderId };
  });
