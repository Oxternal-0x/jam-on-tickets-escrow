## Contracts

- Escrow contract lives in contracts/JamEscrow.sol; build/test with Hardhat (hardhat.config.cjs, bun run test:contract). Foundry crashes in the sandbox — do not reinstall it.
- Deposits require a platform EIP-712 DepositAuth signature; never add unsigned deposit paths. Arbiter is a centralized platform key by design; release/refund stay arbiter-only.
- Wallet/checkout gating lives in src/lib/escrow-config.ts (PAYMENTS_ENABLED) and web3-config.ts derives from it; env flags may only switch features off, never select mainnet or a non-canonical escrow — keeps preview behaviour independent of build-time env.
- Delivery policy lives in src/lib/delivery-policy.ts and the listings_enforce_delivery_policy trigger; signDepositAuth refuses deposits while AUTOMATIC_TRANSFER_AVAILABLE is false — funds are never collected without a working automatic transfer path.
- Ticket fulfillment runs through fulfillment_jobs + src/lib/fulfillment/engine.ts; seller release requires releaseBlockReason(job) === null — payouts move only on provider-confirmed, non-simulated delivery. Live adapters register in src/lib/fulfillment/adapters.ts only from documented partner APIs.
