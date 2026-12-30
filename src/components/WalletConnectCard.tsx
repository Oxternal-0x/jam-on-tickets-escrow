import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Wallet } from "lucide-react";
import { createWalletClient, custom } from "viem";
import { baseSepolia } from "viem/chains";
import { Button } from "@/components/ui/button";

// Connects MetaMask and switches it to Base Sepolia. Read-only: never sends a transaction.
export function WalletConnectCard() {
  const [account, setAccount] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function connect() {
    const ethereum = (window as unknown as { ethereum?: unknown }).ethereum;
    if (!ethereum) {
      toast.error("MetaMask not found", {
        description: "Install MetaMask, then reload this page.",
      });
      return;
    }
    setBusy(true);
    try {
      const wallet = createWalletClient({
        chain: baseSepolia,
        transport: custom(ethereum as never),
      });
      const [address] = await wallet.requestAddresses();
      if (!address) throw new Error("No MetaMask account selected");
      await wallet.switchChain({ id: baseSepolia.id }).catch(async () => {
        await wallet.addChain({ chain: baseSepolia });
      });
      if ((await wallet.getChainId()) !== baseSepolia.id) {
        throw new Error("Switch MetaMask to Base Sepolia to continue");
      }
      setAccount(address);
      toast.success("Wallet connected on Base Sepolia");
    } catch (err) {
      toast.error("Couldn't connect wallet", {
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (account) {
    return (
      <div className="mt-3 space-y-1 text-xs">
        <div className="text-muted-foreground">Connected on Base Sepolia (test network)</div>
        <code className="block break-all rounded-md bg-muted/60 px-2 py-1.5 text-[11px]">
          {account}
        </code>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2">
      <Button variant="outline" size="sm" className="w-full" onClick={connect} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}
        Connect wallet
      </Button>
      <p className="text-[11px] text-muted-foreground">Base Sepolia test network only.</p>
    </div>
  );
}
