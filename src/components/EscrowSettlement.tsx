import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { createPublicClient, createWalletClient, custom, http } from "viem";
import { baseSepolia } from "viem/chains";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getEscrowStatus, recordRecovery, settleEscrowOrder } from "@/lib/escrow-settlement";
import { JAM_ESCROW_ABI, ORDER_STATE, orderIdForTransaction } from "@/lib/escrow-abi";
import { ESCROW_CONTRACT_ADDRESS } from "@/lib/escrow-config";

type Props = { transactionId: string; perspective: "buyer" | "seller" | "other"; isStaff: boolean };

const errText = (e: unknown) => {
  const m = e instanceof Error ? e.message : "Something went wrong";
  return m.includes("User rejected") ? "You cancelled in MetaMask." : m;
};

export function EscrowSettlement({ transactionId, perspective, isStaff }: Props) {
  const fetchStatus = useServerFn(getEscrowStatus);
  const settle = useServerFn(settleEscrowOrder);
  const record = useServerFn(recordRecovery);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<null | "release" | "refund" | "recover">(null);
  const [refundUsd, setRefundUsd] = useState("");

  const { data: status } = useQuery({
    queryKey: ["escrow-status", transactionId],
    queryFn: () => fetchStatus({ data: { transactionId } }),
  });
  if (!status || status.state !== ORDER_STATE.Funded) return null;

  const now = Math.floor(Date.now() / 1000);
  const canRecover = perspective === "buyer" && now >= status.recoveryTimestamp;

  async function runSettle(action: "release" | "refund") {
    if (
      !window.confirm(action === "release" ? "Release funds to the seller?" : "Refund the buyer?")
    )
      return;
    setBusy(action);
    try {
      const partial = refundUsd.trim() ? Number(refundUsd) : undefined;
      if (partial !== undefined && !(partial > 0)) throw new Error("Enter a valid refund amount");
      await settle({
        data:
          action === "release"
            ? { transactionId, action }
            : { transactionId, action, refundUsd: partial },
      });
      toast.success(action === "release" ? "Funds released" : "Refund sent");
      await qc.invalidateQueries();
    } catch (e) {
      toast.error("Settlement failed", { description: errText(e) });
    } finally {
      setBusy(null);
    }
  }

  async function runRecover() {
    const ethereum = (window as unknown as { ethereum?: unknown }).ethereum;
    if (!ethereum) return toast.error("MetaMask not found");
    setBusy("recover");
    try {
      const wallet = createWalletClient({
        chain: baseSepolia,
        transport: custom(ethereum as never),
      });
      const [account] = await wallet.requestAddresses();
      if (!account) throw new Error("No MetaMask account selected");
      await wallet.switchChain({ id: baseSepolia.id });
      if ((await wallet.getChainId()) !== baseSepolia.id) throw new Error("Switch to Base Sepolia");
      if (account.toLowerCase() !== status!.buyer.toLowerCase()) {
        throw new Error("Use the same wallet that paid for this order");
      }
      const hash = await wallet.writeContract({
        account,
        chain: baseSepolia,
        address: ESCROW_CONTRACT_ADDRESS as `0x${string}`,
        abi: JAM_ESCROW_ABI,
        functionName: "recover",
        args: [orderIdForTransaction(transactionId)],
      });
      const pc = createPublicClient({ chain: baseSepolia, transport: http() });
      await pc.waitForTransactionReceipt({ hash, confirmations: 2 });
      await record({ data: { transactionId, txHash: hash } });
      toast.success("Funds returned to your wallet");
      await qc.invalidateQueries();
    } catch (e) {
      toast.error("Recovery failed", { description: errText(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-4 space-y-3 border-t border-border pt-3 text-xs">
      {isStaff && (
        <div className="space-y-2">
          <div className="font-semibold">Escrow settlement (staff)</div>
          {!status.settlementReady && (
            <p className="text-muted-foreground">
              Disabled until the contract's arbiter is changed to the settlement wallet.
            </p>
          )}
          <Input
            inputMode="decimal"
            placeholder="Partial refund in USD (blank = full)"
            value={refundUsd}
            onChange={(e) => setRefundUsd(e.target.value)}
            aria-label="Partial refund amount in USD"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={!!busy || !status.settlementReady}
              onClick={() => runSettle("release")}
            >
              {busy === "release" && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}Release to
              seller
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy || !status.settlementReady}
              onClick={() => runSettle("refund")}
            >
              {busy === "refund" && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}Refund buyer
            </Button>
          </div>
        </div>
      )}
      {perspective === "buyer" && (
        <div className="space-y-1">
          <div className="font-semibold">Self-recovery</div>
          <p className="text-muted-foreground">
            {canRecover
              ? "This order was never settled, so you can reclaim your full deposit."
              : `Available from ${new Date(status.recoveryTimestamp * 1000).toLocaleString()} if the order is never settled.`}
          </p>
          {canRecover && (
            <Button size="sm" variant="outline" disabled={!!busy} onClick={runRecover}>
              {busy === "recover" && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}Reclaim
              deposit
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
