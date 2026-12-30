import { createFileRoute } from "@tanstack/react-router";
import { getTransferAdapter } from "@/lib/fulfillment/adapters";
import { handleWebhookSignal } from "@/lib/fulfillment/engine";
import type { FulfillmentJob } from "@/lib/fulfillment/types";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// Ticket-provider transfer status callbacks. Unknown providers 404; requests
// are signature-verified before any parsing or database access.
export const Route = createFileRoute("/api/public/fulfillment-webhook/$provider")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const adapter = getTransferAdapter(params.provider);
        if (!adapter) return json({ error: "unknown provider" }, 404);
        const secret = process.env[adapter.webhookSecretEnv];
        if (!secret) return json({ error: "webhook not configured" }, 503);
        const rawBody = await request.text();
        if (rawBody.length > 64_000) return json({ error: "payload too large" }, 413);
        if (
          !adapter.verifyWebhook({ headers: request.headers, rawBody, secret, nowMs: Date.now() })
        ) {
          return json({ error: "invalid signature" }, 401);
        }
        let parsed;
        try {
          parsed = adapter.parseWebhook(rawBody);
        } catch {
          return json({ error: "invalid payload" }, 400);
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { dbFulfillmentStore } = await import("@/lib/fulfillment.server");

        let q = supabaseAdmin.from("fulfillment_jobs").select("*").eq("provider", adapter.provider);
        q = parsed.idempotencyKey
          ? q.eq("idempotency_key", parsed.idempotencyKey)
          : q.eq("provider_transfer_id", parsed.providerTransferId ?? "");
        const { data: job } = await q.maybeSingle();

        const { error: dupErr } = await supabaseAdmin.from("fulfillment_webhook_events").insert({
          provider: adapter.provider,
          provider_event_id: parsed.eventId,
          job_id: job?.id ?? null,
          payload: JSON.parse(rawBody),
        });
        if (dupErr?.code === "23505") return json({ ok: true, duplicate: true });
        if (dupErr) return json({ error: "could not record event" }, 500);
        if (!job) return json({ ok: true, matched: false });

        try {
          const updated = await handleWebhookSignal(
            dbFulfillmentStore,
            job as unknown as FulfillmentJob,
            adapter,
            Date.now(),
          );
          await supabaseAdmin
            .from("fulfillment_webhook_events")
            .update({ processed_at: new Date().toISOString() })
            .eq("provider", adapter.provider)
            .eq("provider_event_id", parsed.eventId);
          return json({ ok: true, state: updated.state });
        } catch (e) {
          const msg = e instanceof Error ? e.message : "processing failed";
          await supabaseAdmin
            .from("fulfillment_webhook_events")
            .update({ processing_error: msg })
            .eq("provider", adapter.provider)
            .eq("provider_event_id", parsed.eventId);
          return json({ error: "processing failed" }, 500);
        }
      },
    },
  },
});
