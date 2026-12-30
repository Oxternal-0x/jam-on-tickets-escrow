import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Wallet } from "lucide-react";
import { createWalletClient, createPublicClient, custom, http } from "viem";
import { baseSepolia } from "viem/chains";
import { Button } from "@/components/ui/button";
import { recordDeposit, signDepositAuth } from "@/lib/escrow-functions";
import { ERC20_ABI, JAM_ESCROW_ABI, type DepositAuth } from "@/lib/escrow-abi";

type Props = {
  transactionId: string;
  totalUsd: number;
};

type Step = "idle" | "connecting" | "signing" | "approving" | "depositing" | "confirming";

const STEP_LABEL: Record<Exclude<Step, "idle">, string> = {
  connecting: "Connect MetaMask…",
  signing: "Getting order approval…",
  approving: "Approve USDC in MetaMask…",
  depositing: "Confirm deposit in MetaMask…",
  confirming: "Confirming on-chain…",
};

export function EscrowCheckout({ transactionId, totalUsd }: Props) {
  const [step, setStep] = useState<Step>("idle");
  const queryClient = useQueryClient();

  async function pay() {
    const ethereum = (window as unknown as { ethereum?: unknown }).ethereum;
    if (!ethereum) {
      toast.error("MetaMask not found", {
        description: "Install MetaMask, then reload this page.",
      });
      return;
    }

    try {
      setStep("connecting");
      const wallet = createWalletClient({
        chain: baseSepolia,
        transport: custom(ethereum as never),
      });
      const [account] = await wallet.requestAddresses();
      if (!account) throw new Error("No MetaMask account selected");
      await wallet.switchChain({ id: baseSepolia.id }).catch(async () => {
        await wallet.addChain({ chain: baseSepolia });
      });
      if ((await wallet.getChainId()) !== baseSepolia.id) {
        throw new Error("Switch MetaMask to Base Sepolia to continue");
      }

      setStep("signing");
      const { auth, signature, escrowAddress, usdcAddress } = await signDepositAuth({
        data: { transactionId, buyerWallet: account },
      });
      const depositAuth: DepositAuth = {
        ...auth,
        amount: BigInt(auth.amount),
        sellerPayout: BigInt(auth.sellerPayout),
        deadline: BigInt(auth.deadline),
        recoveryTimestamp: BigInt(auth.recoveryTimestamp),
      };

      const publicClient = createPublicClient({ chain: baseSepolia, transport: http() });

      setStep("approving");
      const allowance = await publicClient.readContract({
        address: usdcAddress as `0x${string}`,
        abi: ERC20_ABI,
        functionName: "allowance",
        args: [account, escrowAddress as `0x${string}`],
      });
      if (allowance < depositAuth.amount) {
        const approveHash = await wallet.writeContract({
          account,
          chain: baseSepolia,
          address: usdcAddress as `0x${string}`,
          abi: ERC20_ABI,
          functionName: "approve",
          args: [escrowAddress as `0x${string}`, depositAuth.amount],
        });
        await publicClient.waitForTransactionReceipt({ hash: approveHash });
      }

      setStep("depositing");
      const depositHash = await wallet.writeContract({
        account,
        chain: baseSepolia,
        address: escrowAddress as `0x${string}`,
        abi: JAM_ESCROW_ABI,
        functionName: "deposit",
        args: [depositAuth, signature as `0x${string}`],
      });

      setStep("confirming");
      const receipt = await publicClient.waitForTransactionReceipt({ hash: depositHash });
      if (receipt.status !== "success") throw new Error("Deposit failed on-chain");

      await recordDeposit({ data: { transactionId, txHash: depositHash } });
      await queryClient.invalidateQueries();

      toast.success("Payment confirmed", {
        description: "Your USDC is held in escrow until the tickets are delivered.",
      });
      setStep("idle");
    } catch (err) {
      setStep("idle");
      const message = err instanceof Error ? err.message : "Payment failed";
      toast.error("Payment not completed", {
        description: message.includes("User rejected") ? "You cancelled in MetaMask." : message,
      });
    }
  }

  const busy = step !== "idle";

  return (
    <div className="space-y-2">
      <Button className="w-full" onClick={pay} disabled={busy}>
        {busy ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Wallet className="mr-2 h-4 w-4" />
        )}
        {busy ? STEP_LABEL[step] : `Pay ${totalUsd.toFixed(2)} USDC with MetaMask`}
      </Button>
      <p className="text-[11px] text-muted-foreground">
        Test network (Base Sepolia). You will approve USDC, then confirm the deposit. Funds stay in
        escrow until delivery is confirmed.
      </p>
    </div>
  );
}
