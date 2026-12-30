/**
 * Ticketmaster sync endpoint.
 *
 * Public route prefix (/api/public/*) enforces its own constant-time bearer
 * check before touching any secrets.
 *
 * Auth: `Authorization: Bearer <SYNC_ADMIN_TOKEN>`.
 * Body (JSON, all optional): { city, countryCode, classificationName, keyword, size, maxPages }
 * Response: { runId, eventsUpserted, venuesUpserted, pages }.
 *
 * The handler never returns raw Ticketmaster payloads to the client.
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/sync-ticketmaster-events")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const adminToken = process.env.SYNC_ADMIN_TOKEN;
        const tmKey = process.env.TICKETMASTER_API_KEY;
        if (!adminToken) return json({ error: "sync_disabled" }, 503);

        const auth = request.headers.get("authorization") ?? "";
        const presented = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        // constant-time-ish compare
        if (presented.length !== adminToken.length || !safeEqual(presented, adminToken)) {
          return json({ error: "unauthorized" }, 401);
        }
        if (!tmKey) return json({ error: "ticketmaster_key_missing" }, 503);

        let body: Record<string, unknown> = {};
        try {
          const raw = await request.text();
          body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        } catch {
          return json({ error: "invalid_json" }, 400);
        }

        const city = typeof body.city === "string" ? body.city.slice(0, 80) : undefined;
        const countryCode =
          typeof body.countryCode === "string" ? body.countryCode.slice(0, 2) : "US";
        const classificationName =
          typeof body.classificationName === "string"
            ? body.classificationName.slice(0, 60)
            : undefined;
        const keyword = typeof body.keyword === "string" ? body.keyword.slice(0, 120) : undefined;
        const ALLOWED = ["ticketmaster", "universe", "frontgate", "tmr"];
        const source =
          typeof body.source === "string"
            ? body.source
                .split(",")
                .map((x) => x.trim().toLowerCase())
                .filter((x) => ALLOWED.includes(x))
                .join(",") || undefined
            : undefined;
        const size = clamp(toInt(body.size, 50), 1, 100);
        const maxPages = clamp(toInt(body.maxPages, 3), 1, 5);

        const { fetchTicketmasterPage, normalizeTicketmasterEvent } =
          await import("@/lib/ticketmaster.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        const runInsert = await supabaseAdmin
          .from("event_sync_runs")
          .insert({
            source: "ticketmaster",
            params: { city, countryCode, classificationName, keyword, source, size, maxPages },
          })
          .select("id")
          .single();
        if (runInsert.error) {
          return json({ error: "run_insert_failed" }, 500);
        }
        const runId = runInsert.data.id as string;

        let eventsUpserted = 0;
        let venuesUpserted = 0;
        let pagesFetched = 0;
        let errorMsg: string | null = null;

        try {
          for (let page = 0; page < maxPages; page++) {
            const data = await fetchTicketmasterPage(tmKey, {
              city,
              countryCode,
              classificationName,
              keyword,
              source,
              size,
              page,
            });
            pagesFetched += 1;
            const items = data._embedded?.events ?? [];
            for (const item of items) {
              const norm = normalizeTicketmasterEvent(item);
              if (!norm) continue;
              const { data: res, error } = await supabaseAdmin.rpc("upsert_ticketmaster_event", {
                _payload: norm as never,
              });
              if (error) {
                // Skip a single bad event; count and continue.
                console.error("[tm sync] upsert failed", error.message);
                continue;
              }
              const row = (res ?? {}) as {
                inserted?: boolean;
                venue_inserted?: boolean;
              };
              if (row.inserted) eventsUpserted += 1;
              if (row.venue_inserted) venuesUpserted += 1;
            }
            const totalPages = data.page?.totalPages ?? 1;
            if (page + 1 >= totalPages) break;
          }
        } catch (err) {
          errorMsg = (err as Error).message ?? "sync_failed";
        }

        await supabaseAdmin
          .from("event_sync_runs")
          .update({
            status: errorMsg ? "error" : "success",
            events_upserted: eventsUpserted,
            venues_upserted: venuesUpserted,
            pages_fetched: pagesFetched,
            error: errorMsg,
            finished_at: new Date().toISOString(),
          })
          .eq("id", runId);

        return json(
          {
            runId,
            eventsUpserted,
            venuesUpserted,
            pages: pagesFetched,
            error: errorMsg,
          },
          errorMsg ? 500 : 200,
        );
      },
    },
  },
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function toInt(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(Math.max(n, lo), hi);
}

function safeEqual(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
