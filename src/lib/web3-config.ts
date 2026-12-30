import { PAYMENTS_ENABLED } from "@/lib/escrow-config";

// Wallet connect follows the Base Sepolia escrow gate: on whenever test
// checkout is on (mainnet stays hard-disabled there). VITE_WEB3_ENABLED
// defaults to "true" and can only switch wallet connect off.
export const WEB3_ENABLED =
  PAYMENTS_ENABLED && (import.meta.env.VITE_WEB3_ENABLED ?? "true").toString() === "true";

export const SUPPORTED_CHAINS = [{ id: 84532, name: "Base Sepolia", short: "BASE-SEP" }] as const;
