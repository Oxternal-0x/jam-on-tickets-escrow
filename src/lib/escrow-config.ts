// Base escrow configuration. Contract and fee-wallet addresses are public values.
export const BASE_CHAIN = (import.meta.env.VITE_BASE_CHAIN ?? "base-sepolia").toString() as
  "base" | "base-sepolia";

// Verified on-chain 2026-10-01: usdc, owner/fee 0x3c88…c895, arbiter 0x0d00…CF24, signer 0x104A…ca75.
export const CANONICAL_BASE_SEPOLIA_ESCROW = "0x09e525148d4785775c542866d88f216d31672a05";
export const BASE_SEPOLIA_CHAIN_ID = 84532;

// An env override is accepted only if it equals the canonical deployment, so a
// stray build variable can never point checkout at a different contract.
const envEscrow = (import.meta.env.VITE_ESCROW_CONTRACT_ADDRESS ?? "").toString().trim();
export const ESCROW_CONTRACT_ADDRESS =
  BASE_CHAIN === "base-sepolia" &&
  (envEscrow === "" || envEscrow.toLowerCase() === CANONICAL_BASE_SEPOLIA_ESCROW)
    ? CANONICAL_BASE_SEPOLIA_ESCROW
    : "";

export const USDC_ADDRESS =
  BASE_CHAIN === "base"
    ? "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
    : "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

export const BASE_CHAIN_ID = BASE_CHAIN === "base" ? 8453 : BASE_SEPOLIA_CHAIN_ID;

// Checkout is enabled on Base Sepolia only, for the manual test cycle.
// Mainnet is hard-disabled here regardless of env until a separate approval.
// The env flag can only switch checkout off ("false"), never onto mainnet.
export const PAYMENTS_ENABLED =
  BASE_CHAIN === "base-sepolia" &&
  BASE_CHAIN_ID === BASE_SEPOLIA_CHAIN_ID &&
  ESCROW_CONTRACT_ADDRESS === CANONICAL_BASE_SEPOLIA_ESCROW &&
  (import.meta.env.VITE_ESCROW_CHECKOUT_ENABLED ?? "true").toString() === "true";
