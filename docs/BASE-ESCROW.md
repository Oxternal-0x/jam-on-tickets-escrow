# Base escrow payments

Contract: `contracts/JamEscrow.sol` (USDC on Base, OpenZeppelin 5.4.0: SafeERC20,
ReentrancyGuard, Pausable, EIP-712). Payments are disabled in the app until
`VITE_ESCROW_CONTRACT_ADDRESS` is set. **DEPLOYED on Base Sepolia at 0x09e525148d4785775c542866d88f216d31672a05. Checkout integration in progress.**

## Tooling

- Hardhat 2.26.3 (pinned), config: `hardhat.config.cjs`, Solidity 0.8.24, cancun.
- Compile: `bunx hardhat compile` — artifacts in `artifacts/`, cache in `cache-hardhat/`.
- Tests: `bunx hardhat test` (or `bun run test:contract`) — 29 tests in
  `test/contract/JamEscrow.test.cjs` covering exact balance conservation, release,
  full/partial refund, double-settlement, bad/tampered/expired signatures,
  unauthorized buyer, orderId squatting, cross-chain/cross-contract replay,
  pause with withdrawals still available, recovery boundary, reverting ERC20,
  ownership rotation. Test mocks: `contracts/test/MockUSDC.sol`,
  `contracts/test/RevertingERC20.sol`.

## How deposits are authorized

The platform server signs an EIP-712 `DepositAuth` (domain `JamEscrow` v1,
chainId + verifying contract) binding: orderId, buyer (= msg.sender), seller,
amount, sellerPayout, deadline, and a per-order `recoveryTimestamp`. The buyer
submits auth + signature to `deposit()`. This prevents orderId squatting,
term tampering, replay, and cross-chain/cross-contract replay. The recovery
timestamp is platform-signed and cannot be adjusted by the buyer.

## Trust model (read before funding)

The **arbiter** is a single centralized platform key. It can release or refund
any funded order at any split between buyer, seller and fee recipient. Users
trust the platform operator while funds are escrowed. The **owner** can rotate
arbiter and authorization signer and pause new deposits (withdrawals,
settlements and recovery are never paused). If the arbiter is unavailable, the
buyer can self-recover the full deposit after the signed `recoveryTimestamp`.

**Open business decision (must be agreed before production funding):** the
recovery policy — how long after an order the buyer recovery timestamp is set
(e.g. N days after the event date). No concrete policy is implemented yet; the
server will set it per order when signing. Prefer separate operational wallets
for owner, arbiter, and signer.

## Base Sepolia role addresses (final, user-supplied)

All verified as valid EIP-55 checksummed addresses with ethers (no case changes needed).

| Role                 | Address                                      |
| -------------------- | -------------------------------------------- |
| Owner (deployer)     | `0x3c882561e2EB798A18642958B673717666e1c895` |
| Fee recipient        | `0x3c882561e2EB798A18642958B673717666e1c895` |
| Arbiter              | `0x3c882561e2EB798A18642958B673717666e1c895` |
| Authorization signer | `0x104A64CE84EdBC8941b26239266f70Cb3b42ca75` |

Owner, fee recipient and arbiter deliberately share **one wallet**; the
authorization signer is a **separate** wallet. Consequence: whoever controls
`0x3c88…c895` can settle any order, receives all fees, and can rotate arbiter
and signer. Acceptable for testnet; revisit (separate wallets / multisig) before mainnet.

Machine-readable copy: `deploy/base-sepolia/constructor-args.json`.

## Deploy to Base Sepolia (Remix + MetaMask, ~15 min)

Constructor order (from `contracts/JamEscrow.sol`):
`constructor(address _usdc, address _feeRecipient, address _arbiter, address _authorizationSigner)`.
`owner = msg.sender` — the deploying account becomes owner. `feeRecipient` and
`usdc` are immutable after deploy.

1. Open or copy `deploy/base-sepolia/JamEscrow.flat.sol` (single file, OZ 5.4.0 inlined,
   one SPDX MIT line and one `pragma solidity ^0.8.24`). It was generated with
   `bunx hardhat flatten contracts/JamEscrow.sol` and verified to compile with
   the same settings and produce an ABI identical to the tested contract.
   Regenerate it the same way if the contract ever changes.
2. https://remix.ethereum.org → new file `JamEscrow.flat.sol` → paste.
3. Solidity compiler tab: version **0.8.24**, Advanced: EVM **cancun**,
   **Optimization on, runs 200**. Compile; select contract `JamEscrow`.
4. MetaMask: select account `0x3c882561e2EB798A18642958B673717666e1c895`,
   network **Base Sepolia** (chain id 84532), with a little test ETH from a faucet.
5. Deploy tab: Environment "Injected Provider - MetaMask". Constructor args:
   - `_usdc`: `0x036CbD53842c5426634e7929541eC2318f3dCF7e`
   - `_feeRecipient`: `0x3c882561e2EB798A18642958B673717666e1c895`
   - `_arbiter`: `0x3c882561e2EB798A18642958B673717666e1c895`
   - `_authorizationSigner`: `0x104A64CE84EdBC8941b26239266f70Cb3b42ca75`

   Single-line form:
   `0x036CbD53842c5426634e7929541eC2318f3dCF7e,0x3c882561e2EB798A18642958B673717666e1c895,0x3c882561e2EB798A18642958B673717666e1c895,0x104A64CE84EdBC8941b26239266f70Cb3b42ca75`

6. After confirming, read `owner`, `arbiter`, `authorizationSigner`,
   `feeRecipient`, `usdc` in Remix to check they match the table above.
7. Send back the deployed contract address (public). It goes into
   `VITE_ESCROW_CONTRACT_ADDRESS` with `VITE_BASE_CHAIN=base-sepolia`.

Status: **DEPLOYED on Base Sepolia (0x09e525148d4785775c542866d88f216d31672a05).** Private keys for arbiter/signer are only ever added
later through the secure secrets form, never chat or code.

## Mainnet later (Base, chain id 8453)

Same steps with `_usdc`: `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.
Recommend a professional audit and a multisig owner before real volume.

## Flow (once integrated)

server signs DepositAuth -> buyer deposits (MetaMask: USDC approve, then
deposit) -> server verifies `Deposited` event on-chain -> funds_protected ->
delivery -> `release` (arbiter) on accept/auto-complete, or `refund` (arbiter)
on dispute -> buyer `recover` only if arbiter never settles by the signed
recovery time. orderId = keccak256(utf8(transaction uuid)); amounts in USDC
6-decimal units.

## Deployment record (canonical)

- JamEscrow: `0x09e525148d4785775c542866d88f216d31672a05` (Base Sepolia, chain 84532)
- Deployment tx: `0x144d762021a4b0c169dbc350f8a3cf7d60d02f312b4855cdaed160e22522cce8`
- Duplicate `0x54d7389660bf73e0aad2286a765ae6ea0937eb40` is ignored.
- USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e`; owner/feeRecipient/arbiter `0x3c882561e2EB798A18642958B673717666e1c895`; authorizationSigner `0x104A64CE84EdBC8941b26239266f70Cb3b42ca75`.

## Checkout flow (implemented, behind VITE_ESCROW_CHECKOUT_ENABLED)

1. Buyer connects MetaMask; app requires chain 84532.
2. Server (`signDepositAuth`) loads the order, checks buyer + reserved + unexpired, computes amounts from the database, and signs EIP-712 DepositAuth with `ESCROW_SIGNER_PRIVATE_KEY` (refuses if the key's address is not the on-chain signer).
3. Client checks USDC allowance, approves if short, calls `deposit`.
4. Server (`recordDeposit`) re-fetches the receipt itself: success, sent to the escrow, ≥2 confirmations, `Deposited` log from the escrow matching orderId/amount/payout/seller, and live `orders(orderId)` state = Funded. Only then is the order marked funded.

## Settlement wallet (arbiter rotation)

- Dedicated settlement wallet: `0x0d006b39286a4D9eDa126b0a294EB511d402CF24` (EIP-55 valid).
- Rotation tx: `0xc19d83bf874239d6202add35d1ca2a6151355a98cde5ddb993fa8a7d0952d725`
  (receipt status `0x1`; sent via a wallet batch, so the outer `to` is not the
  escrow — the verification is the escrow-emitted `ArbiterChanged` event, topic
  `0xed09dd09a633c9b0b1e25be13667a88772e82a16f68172a8f7ba0f22b303fef8`, with
  new arbiter `0x0d00…CF24` in the log data). Rotation **verified**.
- Live `arbiter()` on `0x09e5…2a05` read 2026-10-01 22:39 UTC: `0x0d006b39286a4D9eDa126b0a294EB511d402CF24` — rotation confirmed on-chain.
- Server key secret: `ESCROW_ARBITER_PRIVATE_KEY` (Project Settings → Secrets only; never the owner key). Settlement refuses unless the key derives to the settlement wallet AND live `arbiter()` equals it.

## Release / refund / recovery (implemented, src/lib/escrow-settlement.ts)

- `settleEscrowOrder` — staff only (`is_staff`). Reads on-chain `orders(orderId)`; if already Released/Refunded/Recovered it reconciles the database without sending (idempotent). Otherwise simulates, sends `release` or `refund(orderId, buyerRefund)` (full or partial), waits 2 confirmations, verifies the escrow-emitted event and new on-chain state, then marks the order completed/refunded once (status-guarded update + payment_events row).
- `recordRecovery` — buyer sends `recover()` from MetaMask (same wallet that paid, after the signed recovery time); server verifies the confirmed receipt, `Recovered` event and on-chain state before marking refunded.
- `getEscrowStatus` — participants see on-chain state; staff see settlement controls (disabled until rotation is confirmed).

## Manual test cycle (Base Sepolia only)

- Checkout is enabled on Base Sepolia only (`PAYMENTS_ENABLED` in `src/lib/escrow-config.ts` is hard-false when `VITE_BASE_CHAIN=base`). Set `VITE_ESCROW_CHECKOUT_ENABLED=false` to switch testnet checkout off.
- **Temporary 10-minute recovery window** for new test orders: `RECOVERY_WINDOW_SECONDS = 10 * 60` in `src/lib/escrow-functions.ts`. Orders funded earlier keep the recovery time they were signed with.
- **Restore the 14-day default** after the cycle: set `RECOVERY_WINDOW_SECONDS = 14 * 24 * 60 * 60`. Only new orders are affected.
- Run four separate orders: deposit → release; deposit → full refund; deposit → partial refund; deposit → wait 10 min → buyer recovery.
- Seller share still goes to the platform wallet `0x3c882561e2EB798A18642958B673717666e1c895`; seller-wallet registration is untested and not built.
