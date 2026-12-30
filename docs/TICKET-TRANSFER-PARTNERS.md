# Automatic ticket transfer — partner access

Status: **no transfer provider is connected.** Checkout stays blocked
(`AUTOMATIC_TRANSFER_AVAILABLE = false`) and seller payouts cannot be released
until a provider confirms delivery. Nothing here has been verified with any
provider; the candidates below are leads only.

## What is built (provider-neutral)

- One fulfillment job per order, created only after the escrow deposit is
  verified on-chain (`recordDeposit`), keyed `jam-ff-<transaction id>` and used
  as the provider idempotency key.
- States: `queued → transferring → awaiting_acceptance → delivered`, plus
  `failed` / `cancelled`. Enforced in code and by a database trigger.
- Buyer binds the email of their provider account once; it cannot change.
- Seller ownership must be verified by the provider adapter before any send.
- Write-ahead send: the job is marked in-flight before the provider call. A
  timeout never triggers a resend; the next run asks the provider for the
  transfer by idempotency key and resends only if the provider says none exists.
- Bounded retries (default 5) with exponential backoff; a transfer that reached
  the provider can never be re-sent — staff refund instead.
- Signed status callbacks at `/api/public/fulfillment-webhook/<provider>`,
  de-duplicated by event id. A callback is only a signal — status is re-read
  from the provider before it counts.
- Delivery counts only with provenance `provider_webhook` or
  `provider_status_poll`. Simulated deliveries can never release funds.
- Staff release is refused unless delivery is trusted; refunds, disputes and
  buyer recovery are never blocked.

## Limits: transfer vs. on-chain escrow (not atomic)

- Ticket transfer is an irreversible off-chain action; buyer recovery is an
  on-chain action anyone can't block from the database. No database lock or
  job lease prevents the buyer from calling `recover()` after a transfer is sent.
- Mitigation only: right before each dispatch the server re-reads the escrow
  order live. It sends only if the order is `Funded` and buyer recovery is more
  than 6 hours away (`DISPATCH_RECOVERY_MARGIN_SECONDS`). If the chain can't be
  read, it does not send (retries later). If unfunded or too close, the job
  fails and staff refund.
- A transfer that already reached the provider with an unknown outcome is never
  re-sent; it is reconciled by status lookup, and staff refund if it fails.
- Provider acceptance is not delivery. A send reply — even "completed" — only
  moves the job to transferring/awaiting acceptance; delivery counts only after
  a later provider status lookup or verified webhook re-check. Seller release
  requires that confirmed delivery, never just submission.
- Remaining risk: recovery after a transfer lands. Transfer and payment can
  never be atomic — one is an off-chain ticket action, the other an on-chain
  escrow action. A contract change such as arbiter-extendable recovery once
  delivery starts would only _reduce_ the risk, not remove it. Any such change
  is not authorized; the deployed contract is unchanged.
- **Open decision before real funds:** choose the settlement design (recovery
  window length, whether recovery can be paused/extended after dispatch, and
  who absorbs loss if a buyer recovers after delivery).
- **End-to-end test blocked:** the 10-minute test recovery window is shorter
  than the 6-hour dispatch guard, so every test order fails the guard by design
  and no transfer would be sent. A full test needs a recovery window longer
  than 6 hours (e.g. the 14-day default) plus a connected provider sandbox.

## To connect a provider (engineering)

1. Signed partner agreement + sandbox credentials, stored only as backend secrets.
2. Implement `TransferAdapter` in `src/lib/fulfillment/adapters.ts` from the
   provider's documented API (no invented endpoints, no account passwords, no
   wallet scraping), register it in `LIVE_ADAPTERS`, set `LIVE_TRANSFER_PROVIDER`.
3. Add the webhook signing secret under the adapter's `webhookSecretEnv`.
4. Sandbox test the full cycle, then flip `AUTOMATIC_TRANSFER_AVAILABLE`.

## What we must get from a partner

- Fan-to-fan coverage: transfer tickets held by an individual seller, not only
  primary/newly issued inventory.
- Ownership verification: confirm the seller holds the listed tickets and lock
  them for our order.
- Automatic transfer by API to a buyer identified by account email.
- Recipient acceptance tracking and signed status callbacks (sent, accepted,
  declined, cancelled) plus a status lookup by our idempotency key.
- Idempotent create-transfer so retries cannot double-send.
- Per-event restrictions (non-transferable events, transfer windows, resale caps).
- Whether payment can settle outside their checkout (our USDC escrow on Base).

## Candidates (unverified)

- 1Ticket (1ticket.com/landing) — advertises automatic mobile transfers across
  Ticketmaster, TM Seasons, Tickets.com, MLB, Flash and SeatGeek, plus APIs.
  Unknown: whether it supports a marketplace acting for individual fans.
- Ticketmaster partner program (developer.ticketmaster.com/partners) — Partner
  API is restricted; Ticketmaster's April 2026 CashorTrade announcement shows
  direct face-value resale integrations exist, but approval is case by case.

## Inquiry draft (not sent)

> Subject: Partnership inquiry — automatic ticket transfer for JamOnTickets
>
> Hello,
>
> JamOnTickets (jamontickets.xyz) is a fan-to-fan ticket marketplace. Buyer
> funds are held in an on-chain escrow (USDC on Base) and are only released to
> the seller once delivery is confirmed.
>
> We'd like to know whether your platform can support:
>
> 1. Verifying that an individual seller holds specific tickets and locking them for an order.
> 2. Automatically transferring those tickets by API to a buyer's account email after we confirm payment.
> 3. Recipient acceptance status, signed status webhooks, and status lookup by our own idempotency key.
> 4. Exposing event-level transfer restrictions before a listing goes live.
> 5. Settlement where payment is collected in our escrow rather than your checkout.
>
> Could you share eligibility requirements, sandbox access, pricing, and the
> supported ticketing systems? Happy to set up a call.
>
> Thanks,
> JamOnTickets team

## 1Ticket API access request (ready to send — not sent)

Send via the contact / API access form at 1ticket.com/landing.

> Subject: API access request — fan-to-fan automatic transfers for JamOnTickets
>
> Hello 1Ticket team,
>
> JamOnTickets (jamontickets.xyz) is a fan-to-fan ticket marketplace. Buyer
> payment is held in an on-chain USDC escrow on Base and released to the seller
> only after delivery is confirmed. We'd like API access and need to confirm four
> things before we integrate:
>
> 1. **Individual sellers:** can individual fans (not only brokers) connect their
>    Ticketmaster / SeatGeek / other accounts through your platform, and can your
>    API verify they hold the specific tickets listed and lock them for an order?
> 2. **Triggered transfers:** can we start a transfer by API, automatically, once
>    our escrow confirms payment — with an idempotency key so retries never
>    double-send?
> 3. **Delivery verification:** do you report recipient acceptance (sent,
>    accepted, declined, cancelled) through signed webhooks and a status lookup
>    by our own reference?
> 4. **Payment flow:** does your agreement permit payment to be collected in our
>    own USDC escrow rather than through your checkout?
>
> Please also share eligibility requirements, sandbox access, API docs, pricing
> and per-event transfer restrictions. Happy to set up a call.
>
> Thanks,
> Brett Hoerr, JamOnTickets
