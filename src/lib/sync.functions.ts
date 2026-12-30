/**
 * Staff-facing wrappers around the /api/public/sync-ticketmaster-events
 * route. Server functions here keep the SYNC_ADMIN_TOKEN off the client.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type SyncParams = {
  city?: string;
  countryCode?: string;
  classificationName?: string;
  keyword?: string;
  source?: string;
  size?: number;
  maxPages?: number;
};

async function assertStaff(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  userId: string,
) {
  const { data, error } = await supabase.rpc("is_staff", { _user_id: userId });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Not authorized");
}

export const getTicketmasterStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context.supabase, context.userId);
    return {
      apiKeyConfigured: Boolean(process.env.TICKETMASTER_API_KEY),
      syncTokenConfigured: Boolean(process.env.SYNC_ADMIN_TOKEN),
    };
  });

export const runTicketmasterSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: SyncParams) => {
    const clean: SyncParams = {};
    if (typeof input?.city === "string") clean.city = input.city.slice(0, 80);
    if (typeof input?.countryCode === "string")
      clean.countryCode = input.countryCode.slice(0, 2).toUpperCase();
    if (typeof input?.classificationName === "string")
      clean.classificationName = input.classificationName.slice(0, 60);
    if (typeof input?.keyword === "string") clean.keyword = input.keyword.slice(0, 120);
    if (typeof input?.source === "string") clean.source = input.source.slice(0, 60);
    if (typeof input?.size === "number") clean.size = input.size;
    if (typeof input?.maxPages === "number") clean.maxPages = input.maxPages;
    return clean;
  })
  .handler(async ({ data, context }) => {
    await assertStaff(context.supabase, context.userId);
    const token = process.env.SYNC_ADMIN_TOKEN;
    if (!token) throw new Error("Sync token not configured");

    // Same-origin call to our own server route. We resolve the URL from the
    // incoming request so preview and production both work without config.
    const { getRequestHost } = await import("@tanstack/react-start/server");
    const host = getRequestHost();
    const proto = host.startsWith("localhost") ? "http" : "https";
    const res = await fetch(`${proto}://${host}/api/public/sync-ticketmaster-events`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error((body.error as string) ?? `Sync failed (${res.status})`);
    }
    return body as {
      runId: string;
      eventsUpserted: number;
      venuesUpserted: number;
      pages: number;
      error: string | null;
    };
  });

/** Per-provider connection status. Presence booleans only — never values. */
export const getProviderStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context.supabase, context.userId);
    return {
      ticketmaster: Boolean(process.env.TICKETMASTER_API_KEY),
      seatgeek: Boolean(process.env.SEATGEEK_CLIENT_ID),
    };
  });

type SgSyncParams = {
  q?: string;
  city?: string;
  state?: string;
  taxonomy?: string;
  maxPages?: number;
};

export const runSeatGeekSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: SgSyncParams) => {
    const clean: SgSyncParams = {};
    if (typeof input?.q === "string" && input.q.trim()) clean.q = input.q.trim().slice(0, 120);
    if (typeof input?.city === "string" && input.city.trim())
      clean.city = input.city.trim().slice(0, 80);
    if (typeof input?.state === "string" && input.state.trim())
      clean.state = input.state.trim().slice(0, 2).toUpperCase();
    if (typeof input?.taxonomy === "string" && input.taxonomy.trim())
      clean.taxonomy = input.taxonomy.trim().slice(0, 60);
    clean.maxPages = Math.min(Math.max(Math.trunc(Number(input?.maxPages) || 1), 1), 5);
    return clean;
  })
  .handler(async ({ data, context }) => {
    await assertStaff(context.supabase, context.userId);
    const clientId = process.env.SEATGEEK_CLIENT_ID;
    if (!clientId) throw new Error("SeatGeek client ID not configured");
    const clientSecret = process.env.SEATGEEK_CLIENT_SECRET || undefined;

    const { fetchSeatGeekPage, normalizeSeatGeekEvent } = await import("./seatgeek.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const run = await supabaseAdmin
      .from("event_sync_runs")
      .insert({ source: "seatgeek", params: data })
      .select("id")
      .single();
    if (run.error) throw new Error("Could not record sync run");
    const runId = run.data.id as string;

    let eventsUpserted = 0;
    let venuesUpserted = 0;
    let pages = 0;
    let errorMsg: string | null = null;
    try {
      for (let page = 1; page <= (data.maxPages ?? 1); page++) {
        const res = await fetchSeatGeekPage(
          { clientId, clientSecret },
          { ...data, perPage: 50, page },
        );
        pages += 1;
        const items = res.events ?? [];
        for (const item of items) {
          const norm = normalizeSeatGeekEvent(item);
          if (!norm) continue;
          const { data: out, error } = await supabaseAdmin.rpc("upsert_seatgeek_event", {
            _payload: norm as never,
          });
          if (error) {
            console.error("[sg sync] upsert failed", error.message);
            continue;
          }
          const row = (out ?? {}) as { inserted?: boolean; venue_inserted?: boolean };
          if (row.inserted) eventsUpserted += 1;
          if (row.venue_inserted) venuesUpserted += 1;
        }
        const total = res.meta?.total ?? 0;
        if (items.length === 0 || page * 50 >= total) break;
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : "sync_failed";
    }

    await supabaseAdmin
      .from("event_sync_runs")
      .update({
        status: errorMsg ? "error" : "success",
        events_upserted: eventsUpserted,
        venues_upserted: venuesUpserted,
        pages_fetched: pages,
        error: errorMsg,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId);

    if (errorMsg) throw new Error(errorMsg);
    return { runId, eventsUpserted, venuesUpserted, pages };
  });
