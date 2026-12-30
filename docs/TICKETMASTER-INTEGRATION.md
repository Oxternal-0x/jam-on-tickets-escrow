# Ticketmaster Integration

Additive integration with the Ticketmaster Discovery API. Ships in a
**key-ready, safely disabled** state: the app runs and every non-sync feature
works without `TICKETMASTER_API_KEY`. When the key is added later in Project
Settings → Secrets, live sync activates with no code changes.

Jam On Tickets is **not affiliated with Ticketmaster**. Primary-sale
inventory stays on Ticketmaster; Jam On Tickets only lists community resale
against events discovered via the public Discovery API. Every provider-sourced
surface is labeled "Data via Ticketmaster" with an official event link.

## Secrets

| Name                   | Where                      | Required for         | Notes                                                                              |
| ---------------------- | -------------------------- | -------------------- | ---------------------------------------------------------------------------------- |
| `TICKETMASTER_API_KEY` | Project Settings → Secrets | Live sync only       | Server-only. Never sent to the browser. Absent = sync disabled.                    |
| `SYNC_ADMIN_TOKEN`     | Auto-generated             | Staff-triggered sync | Bearer token protecting the internal `/api/public/sync-ticketmaster-events` route. |

No ChatGPT / connector credential is a valid substitute — Ticketmaster keys are
issued per developer app and are not transferable.

## What works without the key

- Full marketplace (buy, sell, checkout, delivery, disputes, reviews, messaging).
- All schema, RLS, RPCs, storage buckets, realtime, moderation.
- `events` table with `provider = 'internal'` rows.
- Provider-transfer UI code paths (used once a Ticketmaster-sourced event exists).
- Ticketmaster normalization + upsert logic, exercised by unit tests with a
  clearly labeled **demo fixture** (`src/lib/ticketmaster.test.ts`).
- Admin sync console at `/admin/sync`, which detects the missing key and shows
  a clear "Ticketmaster API key not configured" notice. The "Run sync" button
  is disabled; no network calls are attempted.

## What becomes live when the key is added

1. Staff opens `/admin/sync`, enters filters (city, country, classification,
   keyword, max pages) and clicks **Run sync**.
2. Server function `runTicketmasterSync` (staff-gated) calls the same-origin
   `/api/public/sync-ticketmaster-events` route with the `SYNC_ADMIN_TOKEN`.
3. Route reads `TICKETMASTER_API_KEY` server-side, fetches pages, normalizes
   each event, and calls the `upsert_ticketmaster_event` RPC.
4. Events appear on discovery with a "Ticketmaster" provider badge, official
   face-value pricing, and a "Data via Ticketmaster" link on the event page.
5. Sellers can list resale tickets against provider events. Delivery for
   Ticketmaster events uses the mobile-transfer workflow
   (`mark_provider_transfer_sent`) — no ticket credentials are ever stored.
6. Every run is recorded in `event_sync_runs` (status, counts, params, errors).

## Security invariants preserved

- Aligns with `docs/RC1.1-SECURITY-SIGNOFF.md` (126/0 baseline).
- API key is read only inside server route / server function handlers.
- Route requires `Bearer <SYNC_ADMIN_TOKEN>` and returns `503`
  `ticketmaster_key_missing` when the API key is absent.
- `upsert_ticketmaster_event` is SECURITY DEFINER and callable only via
  `supabaseAdmin` from trusted server code.
- `mark_provider_transfer_sent` is scoped to the transaction seller.
- No PII returned from the public sync route; only aggregate counts.

## Additional providers (Sept 2026)

| Provider                              | Status              | Credential                                                 | Notes                                                                                                                                                                                                                          |
| ------------------------------------- | ------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ticketmaster Discovery                | Key-ready, disabled | `TICKETMASTER_API_KEY`                                     | Sync console now passes Discovery `source` (ticketmaster, universe, frontgate, tmr).                                                                                                                                           |
| SeatGeek Platform v2                  | Key-ready, disabled | `SEATGEEK_CLIENT_ID` (+ optional `SEATGEEK_CLIENT_SECRET`) | `GET https://api.seatgeek.com/2/events`. Imports events + official seatgeek.com link. SeatGeek `stats` prices are marketplace prices and are NOT stored as face value. Upserted via service-role-only `upsert_seatgeek_event`. |
| StubHub, AXS, Eventbrite, Vivid Seats | Not connected       | Partner approval / OAuth                                   | Shown as "Needs approval" in `/admin/sync`. No endpoints called.                                                                                                                                                               |

Without keys, unauthenticated probes return SeatGeek 403 "Client is required" and Ticketmaster "Failed to resolve API Key" — both confirm no live connectivity. SeatGeek-sourced events use the standard manual delivery flow; only Ticketmaster events use the mobile-transfer flow.
