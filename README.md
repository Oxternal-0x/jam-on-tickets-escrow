# Jam-on-Tickets

Peer-to-peer event ticket resale marketplace backed by **EIP-712 signed USDC escrow on Base** (`contracts/JamEscrow.sol`) and a **provider-verified ticket fulfillment engine** that refuses to collect funds or release seller payouts unless delivery can be verified end-to-end.

Live preview: [jamontickets.xyz](https://jamontickets.xyz)

---

## Core Engineering Guarantees

Secondary ticket exchanges fail in two classic ways: buyers send money for counterfeit or never-transferred tickets, or sellers transfer tickets and suffer fraudulent chargebacks. Jam-on-Tickets enforces four Defense-in-Depth invariants across the smart contract, database triggers, and SSR server functions:

1. **No Unsigned or Tampered Deposits (`EIP-712 DepositAuth`)**
   Every on-chain deposit into `JamEscrow.sol` requires an EIP-712 signature from the platform's dedicated `authorizationSigner` over `(orderId, buyer, seller, amount, sellerPayout, deadline, recoveryTimestamp)` bound to `chainId` and `verifyingContract`. Buyers cannot squat order IDs, alter fee splits, replay authorizations across chains, or shorten the recovery timer.
2. **No Funds Collected Without Automatic Transfer (`delivery-policy.ts`)**
   Both database triggers (`listings_enforce_delivery_policy`) and `signDepositAuth` (`src/lib/escrow-functions.ts`) refuse deposit authorization whenever `AUTOMATIC_TRANSFER_AVAILABLE` is `false`. Buyer funds are never escrowed without an operational provider transfer path.
3. **No Seller Payout on Simulated or Unconfirmed Delivery (`fulfillment/engine.ts`)**
   Ticket transfers execute as stateful `fulfillment_jobs` backed by signed provider webhooks (`webhook-signature.ts`). Arbiter settlement (`src/lib/escrow-settlement.ts`) requires `releaseBlockReason(job) === null`—payouts move **only** on non-simulated, provider-confirmed delivery.
4. **Guaranteed Buyer Escape Hatch (`recover()`)**
   Even if the platform arbiter goes offline, `JamEscrow.sol` never pauses withdrawals or recoveries: once the signed `recoveryTimestamp` elapses on an unsettled order, the original `buyer` can call `recover(orderId)` directly on-chain to reclaim 100% of their USDC deposit.

---

## System Architecture

```mermaid
sequenceDiagram
    autonumber
    actor Buyer
    participant App as TanStack Start SSR
    participant DB as Supabase (Postgres + RLS)
    participant Chain as JamEscrow.sol (Base)
    participant Provider as Ticket Provider Adapter

    Buyer->>App: Reserve listing & request checkout
    App->>DB: Verify listing reserved + AUTOMATIC_TRANSFER_AVAILABLE
    App-->>Buyer: EIP-712 DepositAuth + signature (ESCROW_SIGNER_PRIVATE_KEY)
    Buyer->>Chain: USDC.approve() + JamEscrow.deposit(auth, sig)
    Buyer->>App: Submit deposit txHash
    App->>Chain: Re-fetch receipt (>=2 confirmations, Deposited log, live Funded state)
    App->>DB: Transition order -> funds_protected & enqueue fulfillment_job
    App->>Provider: Initiate ticket transfer
    Provider-->>App: HMAC-signed delivery webhook
    App->>DB: Confirm non-simulated delivery (releaseBlockReason === null)
    App->>Chain: JamEscrow.release(orderId) via ESCROW_ARBITER_PRIVATE_KEY
    Chain-->>DB: Reconcile Released event -> completed
```

---

## Repository Layout

```text
.
├── contracts/
│   ├── JamEscrow.sol                  # USDC escrow (OZ 5.4: EIP712, SafeERC20, ReentrancyGuard, Pausable)
│   └── test/                          # MockUSDC & RevertingERC20 adversarial test contracts
├── test/contract/
│   └── JamEscrow.test.cjs             # 29 Hardhat tests (conservation, replay, squatting, pause, recovery)
├── deploy/base-sepolia/               # Flattened verified source & constructor arguments
├── src/
│   ├── lib/
│   │   ├── escrow-abi.ts              # Typed viem ABI for JamEscrow
│   │   ├── escrow-config.ts           # Canonical chain & checkout feature gating (PAYMENTS_ENABLED)
│   │   ├── escrow-functions.ts        # Server EIP-712 DepositAuth signing & on-chain receipt verification
│   │   ├── escrow-settlement.ts       # Idempotent arbiter release/refund & buyer recovery reconciliation
│   │   ├── delivery-policy.ts         # Transfer-method & deposit collection policy enforcement
│   │   ├── fees.ts                    # Deterministic buyer/seller fee math (USDC 6-decimal safe)
│   │   ├── fulfillment/               # Fulfillment state machine, partner adapters & HMAC webhook verifier
│   │   ├── ticketmaster.server.ts     # Ticketmaster Discovery API event/venue normalizer
│   │   └── seatgeek.server.ts         # SeatGeek event ingestion adapter
│   ├── integrations/supabase/         # Typed browser, service-role SSR, and bearer-JWT middleware clients
│   ├── routes/                        # TanStack Start file-based UI & API routes
│   ├── server.ts                      # Custom SSR entry normalizing swallowed h3 500 responses
│   └── start.ts                       # Request & server-function auth/error middleware
├── supabase/                          # SQL schema migrations & Row-Level Security policies
├── drizzle/                           # Drizzle ORM schema & migration definitions
└── docs/BASE-ESCROW.md                # Canonical Base Sepolia deployment & role-rotation record
```

---

## Tech Stack

| Layer                 | Technology                                                                             |
| --------------------- | -------------------------------------------------------------------------------------- |
| **Smart Contracts**   | Solidity `0.8.24` (Cancun EVM), OpenZeppelin Contracts `5.4`, Hardhat `2.26`           |
| **On-Chain Client**   | `viem` v2, Base Sepolia (`84532`) / Base (`8453`), Circle USDC (6 decimals)            |
| **Full-Stack Web**    | TypeScript `5.8`, React `19`, TanStack Start & Router, Nitro SSR, Vite `8`             |
| **Styling & UI**      | Tailwind CSS v4, Radix UI primitives, Lucide icons, Sonner                             |
| **Data & Auth**       | Supabase (PostgreSQL, Row-Level Security, Email + Google OAuth), Drizzle Kit           |
| **Testing & Quality** | Hardhat Mocha/Chai (29 contract tests), Vitest unit suites, ESLint 9, Prettier, CodeQL |

---

## Getting Started

### Prerequisites

- **Node.js** `>= 22.12`
- **Bun** `>= 1.2` (recommended package manager & script runner)

### 1. Install Dependencies

```bash
bun install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and populate your Supabase project credentials:

```bash
cp .env.example .env
```

> **Note:** On-chain checkout remains safely gated off by default (`VITE_ESCROW_CHECKOUT_ENABLED=false` and `PAYMENTS_ENABLED` checks in `src/lib/escrow-config.ts`) so local UI and event discovery run without wallet keys. See [`docs/BASE-ESCROW.md`](docs/BASE-ESCROW.md) for the canonical Base Sepolia deployment (`0x09e525148d4785775c542866d88f216d31672a05`) and separated signer/arbiter role model.

### 3. Run Development Server

```bash
bun run dev
```

---

## Verification & Testing

Run the smart contract test suite (29 tests covering balance conservation, release, full/partial refunds, signature tampering, cross-chain replay, order-ID squatting, pause behavior, buyer self-recovery boundaries, and reverting ERC-20 tokens):

```bash
bun run test:contract
```

Run the TypeScript unit tests (fees, escrow ABI, delivery policy, fulfillment engine, and event normalizers):

```bash
bun run test
```

Run linting and full client + SSR production build:

```bash
bun run lint
bun run build
```

---

## License

Repository source is licensed under the **Apache License 2.0** (see [`LICENSE`](LICENSE)). Smart contract source in [`contracts/JamEscrow.sol`](contracts/JamEscrow.sol) carries `SPDX-License-Identifier: MIT`.
