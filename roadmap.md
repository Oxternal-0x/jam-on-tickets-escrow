# Roadmap — leave demo mode

- [x] Fees 3% / 3% / $1 (app + database)
- [x] Remove demo labels and simulated payment controls; lock old simulate functions
- [x] Escrow contract + deploy guide (contracts/JamEscrow.sol, docs/BASE-ESCROW.md)
- [x] Hardened escrow (EIP-712 signed deposits, recovery, pause, 2-step owner) + Hardhat tooling + 29 contract tests
- [x] JamEscrow deployed to Base Sepolia at 0x09e525148d4785775c542866d88f216d31672a05 (verified)
- [~] Wallet checkout built (MetaMask + USDC approve/deposit + on-chain verify) — needs end-to-end test; seller payout wallet still pending (testnet uses platform wallet fallback)
- [x] Server sign + deposit verify built (ESCROW_SIGNER_PRIVATE_KEY saved)
- [ ] Decide buyer recovery-time business policy before production funding
- [ ] Transactional emails — blocked: email domain setup on jamontickets.xyz (user approval)
- [ ] Daily Ticketmaster sync — blocked: city list from user
- [ ] Update RC1 harness steps that used simulated payments

- [x] Settlement wallet 0x0d00…CF24 set as arbiter on-chain
- [x] Release / refund / buyer recovery built
- [x] ESCROW_ARBITER_PRIVATE_KEY secret saved; settlement wallet funded with test ETH (0.001)
- [ ] Manual Base Sepolia test: deposit → release, deposit → refund (full + partial), deposit → recovery
- [x] Checkout enabled on Base Sepolia for manual testing (10-min recovery window; restore 14 days after)

## Delivery

- [x] Digital ticket transfer only (UI + database rule); in-person/PDF removed; no "instant" claims
- [x] Checkout refuses to authorize deposits until automatic transfer exists (server-side)
- [x] Provider-neutral transfer queue (jobs, retries, webhooks, release guard) — docs/TICKET-TRANSFER-PARTNERS.md
- [ ] Automatic ticket transfer integration — BLOCKED: needs a ticket provider partner/transfer API (Ticketmaster Discovery data cannot transfer tickets)
- [x] 1Ticket API access request drafted (docs/TICKET-TRANSFER-PARTNERS.md) — user sends it
- [ ] Settlement design for recovery-after-delivery risk — BLOCKED: business decision before real funds (cannot be made atomic)
- [ ] End-to-end transfer test — BLOCKED: 10-min test recovery < 6-hour dispatch guard; needs longer window + provider sandbox
