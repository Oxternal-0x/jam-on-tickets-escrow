// RC1 test cleanup — removes every fixture created for a run tag.
// Safe to call multiple times, and safe if a previous run crashed.
import { admin, RUN_ID } from "./lib.mjs";

export async function cleanupRun(runId = RUN_ID) {
  const notes = [];
  // Find all users tagged for this run
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 200 });
  const target = (users?.users || []).filter(
    (u) => u.user_metadata?.rc1_run === runId || (u.email && u.email.startsWith(`${runId}-`)),
  );
  const uids = target.map((u) => u.id);
  if (uids.length === 0) {
    notes.push("no users tagged for run");
  }

  // Purge dependent rows first (in dependency-safe order)
  const del = async (table, col, vals) => {
    if (!vals?.length) return;
    const { error } = await admin.from(table).delete().in(col, vals);
    if (error) notes.push(`delete ${table}.${col}: ${error.message}`);
  };

  // Discover fixture ids owned by these users
  const [
    { data: listings },
    { data: txs },
    { data: convs },
    { data: disputes },
    { data: reviews },
  ] = await Promise.all([
    admin
      .from("listings")
      .select("id")
      .in("seller_id", uids.length ? uids : ["00000000-0000-0000-0000-000000000000"]),
    admin
      .from("transactions")
      .select("id")
      .or(
        uids.length
          ? `buyer_id.in.(${uids.join(",")}),seller_id.in.(${uids.join(",")})`
          : "buyer_id.eq.00000000-0000-0000-0000-000000000000",
      ),
    admin.from("conversations").select("id"),
    admin.from("disputes").select("id"),
    admin.from("reviews").select("id"),
  ]);
  const listingIds = (listings || []).map((r) => r.id);
  const txIds = (txs || []).map((r) => r.id);

  // Delete storage objects tagged with run id (best-effort)
  for (const bucket of [
    "listing-evidence",
    "message-attachments",
    "delivered-tickets",
    "dispute-evidence",
    "event-images",
    "public-avatars",
  ]) {
    try {
      const { data: objs } = await admin.storage.from(bucket).list("", { limit: 1000 });
      const toDel = [];
      const walk = async (prefix) => {
        const { data: entries } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
        for (const e of entries || []) {
          const p = prefix ? `${prefix}/${e.name}` : e.name;
          if (e.id === null) await walk(p);
          else if (p.includes(runId)) toDel.push(p);
        }
      };
      await walk("");
      if (toDel.length) await admin.storage.from(bucket).remove(toDel);
      // also try tx-scoped paths
      if (txIds.length) {
        for (const tx of txIds) {
          const { data: entries } = await admin.storage.from(bucket).list(tx, { limit: 1000 });
          const paths = (entries || []).map((e) => `${tx}/${e.name}`);
          if (paths.length) await admin.storage.from(bucket).remove(paths);
        }
      }
    } catch (e) {
      notes.push(`storage ${bucket}: ${e.message}`);
    }
  }

  // Delete rows in dependency-safe order
  await del("reviews", "transaction_id", txIds);
  await del("disputes", "transaction_id", txIds);
  await del("ticket_deliveries", "transaction_id", txIds);
  await del("payment_events", "transaction_id", txIds);
  await del("payment_intents", "transaction_id", txIds);
  await del("refunds", "transaction_id", txIds);
  await del("seller_transfers", "transaction_id", txIds);
  await del("payouts", "seller_id", uids);
  await del("transaction_events", "transaction_id", txIds);
  await del(
    "messages",
    "conversation_id",
    (
      await admin
        .from("conversations")
        .select("id")
        .in("transaction_id", txIds.length ? txIds : ["00000000-0000-0000-0000-000000000000"])
    ).data?.map((r) => r.id) || [],
  );
  await del("conversation_reads", "user_id", uids);
  await del("conversations", "transaction_id", txIds);
  await del("transactions", "id", txIds);
  await del("listing_evidence", "listing_id", listingIds);
  await del("listings", "id", listingIds);
  await del("event_requests", "requested_by", uids);
  // Events/venues created for this run: match by title tag
  const { data: evs } = await admin
    .from("events")
    .select("id, venue_id")
    .ilike("title", `%${runId}%`);
  const evIds = (evs || []).map((r) => r.id);
  const venueIds = [...new Set((evs || []).map((r) => r.venue_id).filter(Boolean))];
  await del("events", "id", evIds);
  await del("venues", "id", venueIds);
  await del("notifications", "user_id", uids);
  await del("audit_logs", "actor_id", uids);
  await del("payment_accounts", "user_id", uids);
  await del("saved_searches", "user_id", uids);
  await del("wallet_connections", "user_id", uids);
  await del("reports", "reporter_id", uids);
  await del("user_roles", "user_id", uids);
  await del("rate_limit_events", "subject", uids);
  await del("profiles", "id", uids);

  // Finally delete auth users
  for (const u of target) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) notes.push(`deleteUser(${u.id}): ${error.message}`);
  }

  // Residue check
  const residue = {};
  const checks = [
    ["profiles", "id", uids],
    ["listings", "seller_id", uids],
    ["transactions", "buyer_id", uids],
    ["user_roles", "user_id", uids],
  ];
  for (const [t, c, v] of checks) {
    if (!v.length) continue;
    const { count } = await admin.from(t).select("*", { count: "exact", head: true }).in(c, v);
    if (count) residue[t] = count;
  }
  return { removedUsers: uids.length, notes, residue };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const runId = process.argv[2] || RUN_ID;
  cleanupRun(runId).then((r) => {
    console.log("cleanup:", JSON.stringify(r, null, 2));
    process.exit(Object.keys(r.residue).length ? 1 : 0);
  });
}
