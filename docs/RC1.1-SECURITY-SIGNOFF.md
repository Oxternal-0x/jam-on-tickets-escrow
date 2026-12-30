# RC1.1 — Security & Authorization Baseline (SIGNED OFF)

This document records the completed RC1.1 security baseline for
Jam-on-Tickets. It captures the audit remediation batches, the final
validation run, and the invariants future changes must preserve.

---

## Final Results

| Check                 | Result                                   |
| --------------------- | ---------------------------------------- |
| End-to-end test suite | **126 passed / 0 failed**                |
| TypeScript typecheck  | **Passed** (`tsgo --noEmit`)             |
| Production build      | **Passed** (`vite build` + Nitro output) |
| Realtime isolation    | **Passed**                               |
| Fixture cleanup       | `removedUsers: 4`, `residue: {}`         |
| **RC1.1 status**      | **SIGNED OFF**                           |

### Realtime isolation — observed behavior

- Buyer and seller of a transaction received the messages, notifications,
  and transaction updates they were authorized to see.
- An unrelated authenticated user received **no** events for that
  transaction.
- An anonymous (signed-out) client received **no** events for that
  transaction.
- After explicit channel teardown followed by `auth.signOut()`, **no**
  further realtime events were delivered to any participant client.

---

## Audit Scope

The RC1.1 remediation covered five audit dimensions:

1. Row-Level Security policy correctness.
2. Negative authorization cases (unrelated users, anonymous callers).
3. `SECURITY DEFINER` function safety, including `search_path` pinning
   and default privileges.
4. Storage bucket authorization and path scoping.
5. Transaction data confidentiality (no cross-participant leakage).

Remediation was delivered in three sequential batches — A, B, C — followed
by a final validation pass.

---

## Batch A — Critical & High Fixes

- **Listing moderation bypass.** Removed the ability for sellers to
  insert a listing with `status = 'active'`. Enforced by a strict INSERT
  policy plus a `BEFORE INSERT` trigger that pins the starting status to
  the allowed draft/pending values. New listings can only transition to
  `active` through the `moderate_listing` RPC executed by staff.
- **Dispute evidence authorization.** Reworked storage layout for the
  `dispute-evidence` bucket to require UUID-scoped paths and verify that
  the uploader is a participant in the referenced dispute. Read access is
  restricted to dispute participants and staff.
- **Message immutability.** Dropped the `UPDATE` policy on
  `public.messages`. Replaced it with a
  `messages_prevent_tampering` trigger so message bodies cannot be
  rewritten after send; edits and deletions are structurally impossible
  for participants.
- **Role enumeration.** Hardened `is_staff` and `has_role` by revoking
  `EXECUTE` from `anon` and `PUBLIC`, preventing anonymous role probing
  while keeping the helpers available to RLS policies for authenticated
  callers.

---

## Batch B — RPC & Function Privilege Hardening

- **RPC permission surface.** Revoked `EXECUTE` from `anon` and `PUBLIC`
  on 20+ state-changing and internal RPCs, including reservation,
  delivery, dispute, review, and moderation entry points.
- **Internal payment helpers.** Locked down the simulated payment
  primitives (`simulate_payment_authorization`, `simulate_seller_transfer`,
  `simulate_refund`, and the testing-only helper
  `mark_transaction_protected_for_testing`) so they cannot be invoked by
  anonymous callers and enforce staff or participant checks internally.
- **`search_path` hardening.** Pinned `SET search_path` to
  `'public', 'pg_temp'` on every `public` function to eliminate schema
  hijack risk under `SECURITY DEFINER`.
- **Default function privileges.** Altered default privileges in the
  `public` schema so newly created functions do not automatically grant
  `EXECUTE` to `PUBLIC`. New RPCs must opt in explicitly.

---

## Batch C — Application-Surface Hardening

- **Platform setting privacy.** Restricted `SELECT` on
  `public.platform_settings` to staff. Fee and reservation-duration
  values needed by the client are surfaced only through narrow
  `SECURITY DEFINER` helpers.
- **Notification immutability.** Removed direct `UPDATE` on
  `public.notifications`. Read-state changes go through
  `mark_notification_read` and `mark_all_notifications_read`, which
  scope updates to `auth.uid()`.
- **Moderation field guards.** Added `BEFORE UPDATE`/`BEFORE INSERT`
  triggers on `event_requests` and `disputes` that block non-staff from
  writing moderation columns (status, reviewer, notes, resolution,
  refund amount, resolved-by/at). Staff bypass is explicit.
- **Dispute resolution protections.** Ensured
  resolution/refund/assigned-to columns can only be set by staff, and
  that opening a dispute transitions the transaction into a frozen
  state that blocks further buyer/seller settlement actions.
- **Storage authorization.** Tightened bucket policies on
  `listing-evidence`, `delivered-tickets`, `dispute-evidence`,
  `message-attachments`, and `public-avatars`. Non-public buckets are
  restricted to `authenticated` and enforce path-segment ownership
  checks (transaction/user UUID validation).
- **Realtime isolation.** Enforced RLS-driven visibility for
  `postgres_changes` on transaction-scoped tables. Added a default-deny
  policy on `realtime.messages` for `authenticated` and `anon` so
  Broadcast and Presence topics cannot be subscribed to or spoofed.
- **Signed URLs.** All private-bucket downloads go through short-lived
  signed URLs generated inside `SECURITY DEFINER` RPCs after
  participant/staff verification.
- **Rate limiting.** Integrated `check_rate_limit` into
  `reserve_listing`, `open_dispute`, `submit_review`, and event-request
  creation to prevent abuse of high-impact write paths.
- **Admin route security.** `/admin/*` routes live under the
  `_authenticated` layout and additionally guard rendering on
  `is_staff`. Non-staff authenticated users are redirected and cannot
  reach staff RPCs (which also re-check server-side).
- **Content-rendering review.** Reviewed user-generated text render
  paths (messages, reviews, dispute descriptions, event/listing copy).
  Rendering goes through React text nodes; no `dangerouslySetInnerHTML`
  on user-supplied content.

---

## Final Validation Fixes

The validation harness (`tests/rc1/harness.mjs`) drove the full
marketplace lifecycle across buyer, seller, unrelated authenticated
user, anonymous, and staff clients. Three fixes were required to reach a
green run:

- **`open_dispute`.** Added an explicit `::public.transaction_status`
  cast when transitioning the parent transaction into the frozen state,
  eliminating an enum-resolution error under the pinned `search_path`.
- **`resolve_dispute`.** Extended the resolution branch to recognize
  `captured` payment intents in the simulated-payments flow, so
  full/partial refunds correctly produce a refund record and settle the
  transaction in demo mode.
- **Realtime logout teardown.** Updated `tests/rc1/lib.mjs` to call
  `client.removeChannel(...)` for every subscribed channel before
  invoking `auth.signOut()`. This produced deterministic teardown and
  confirmed that no events are delivered to a signed-out client.

Fixture cleanup was verified end-to-end: the harness deleted its four
test users and reported no residual rows or storage objects
(`residue: {}`).

---

## Baseline Guarantees

- This document represents the **RC1.1 regression baseline**.
- Future changes MUST preserve the **126 / 0** validation result. Any
  change that causes a regression in `tests/rc1/harness.mjs` must be
  reverted or accompanied by a corresponding, reviewed test update.
- The invariants captured in Batches A–C (moderation gating, message
  immutability, RPC permission surface, `search_path` pinning, storage
  path scoping, realtime default-deny, notification immutability,
  moderation-field guards) are load-bearing and must not be relaxed.
- **RC1.2 had not begun at the time of sign-off.** Subsequent security
  work belongs in a new RC document; this file is immutable except for
  factual corrections about the RC1.1 run itself.
