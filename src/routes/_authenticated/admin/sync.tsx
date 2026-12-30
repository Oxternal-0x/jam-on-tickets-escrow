import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { runTicketmasterSync, getTicketmasterStatus } from "@/lib/sync.functions";
import { AdminNav } from "@/components/admin/AdminNav";
import { ProviderStatusPanel, SeatGeekSyncPanel } from "@/components/admin/ProviderPanels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStaffRole } from "@/hooks/useStaffRole";

type SyncRun = {
  id: string;
  source: string;
  status: string;
  events_upserted: number;
  venues_upserted: number;
  pages_fetched: number;
  params: Record<string, unknown>;
  error: string | null;
  started_at: string;
  finished_at: string | null;
};

export const Route = createFileRoute("/_authenticated/admin/sync")({
  head: () => ({
    meta: [{ title: "Live event sync — Admin" }],
  }),
  component: AdminSyncPage,
  errorComponent: ({ error }) => (
    <div className="container-page py-16">
      <h1 className="font-display text-3xl">Couldn't load sync console</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {error instanceof Error ? error.message : "Something went wrong."}
      </p>
    </div>
  ),
  notFoundComponent: () => (
    <div className="container-page py-16">
      <h1 className="font-display text-3xl">Not found</h1>
    </div>
  ),
});

function AdminSyncPage() {
  const { isStaff, loading } = useStaffRole();
  const qc = useQueryClient();
  const runSync = useServerFn(runTicketmasterSync);
  const fetchStatus = useServerFn(getTicketmasterStatus);
  const statusQuery = useQuery({
    queryKey: ["admin", "tm-status"],
    queryFn: () => fetchStatus(),
    enabled: true,
    staleTime: 30_000,
  });
  const apiKeyConfigured = statusQuery.data?.apiKeyConfigured ?? false;

  const runsQuery = useQuery({
    queryKey: ["admin", "sync-runs"],
    queryFn: async (): Promise<SyncRun[]> => {
      const { data, error } = await supabase
        .from("event_sync_runs")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(25);
      if (error) throw error;
      return (data ?? []) as unknown as SyncRun[];
    },
    staleTime: 15_000,
  });

  const [city, setCity] = useState("");
  const [countryCode, setCountryCode] = useState("US");
  const [classification, setClassification] = useState("");
  const [keyword, setKeyword] = useState("");
  const [maxPages, setMaxPages] = useState(3);
  const [tmSource, setTmSource] = useState("ticketmaster,universe,frontgate");

  const startSync = useMutation({
    mutationFn: async () =>
      runSync({
        data: {
          city: city.trim() || undefined,
          countryCode: countryCode.trim() || undefined,
          classificationName: classification.trim() || undefined,
          keyword: keyword.trim() || undefined,
          source: tmSource,
          maxPages,
        },
      }),
    onSuccess: (res) => {
      toast.success(
        `Synced ${res.eventsUpserted} events / ${res.venuesUpserted} venues across ${res.pages} pages.`,
      );
      qc.invalidateQueries({ queryKey: ["admin", "sync-runs"] });
      qc.invalidateQueries({ queryKey: ["discover"] });
    },
    onError: (err: Error) => toast.error(err.message || "Sync failed"),
  });

  if (loading) {
    return (
      <div className="container-page py-16">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }
  if (!isStaff) {
    return (
      <div className="container-page py-16">
        <h1 className="font-display text-3xl">Staff only</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You need a staff role to run event sync.
        </p>
      </div>
    );
  }

  return (
    <div className="container-page space-y-6 py-8">
      <AdminNav />

      <header>
        <h1 className="font-display text-3xl">Live event sync</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Pull upcoming events from Ticketmaster Discovery and SeatGeek. Primary-sale inventory
          stays with those sellers — Jam On Tickets only lists community resale.
        </p>
      </header>

      <ProviderStatusPanel />

      {!statusQuery.isLoading && !apiKeyConfigured && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
          <div className="font-semibold">Ticketmaster API key not configured</div>
          <p className="mt-1 text-amber-100/80">
            Sync is safely disabled. No network calls will be made until{" "}
            <code className="rounded bg-black/30 px-1">TICKETMASTER_API_KEY</code> is added in
            Project Settings → Secrets. Everything else on this page works and past runs remain
            visible.
          </p>
        </div>
      )}

      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="font-display text-xl">Run a sync</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Free-tier Discovery API is capped at ~5 requests/second. Keep max pages low to stay within
          limits.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Field label="City" htmlFor="s-city">
            <Input
              id="s-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Los Angeles"
              maxLength={80}
            />
          </Field>
          <Field label="Country code" htmlFor="s-cc">
            <Input
              id="s-cc"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
              maxLength={2}
              placeholder="US"
            />
          </Field>
          <Field label="Classification" htmlFor="s-class">
            <Input
              id="s-class"
              value={classification}
              onChange={(e) => setClassification(e.target.value)}
              placeholder="Music, Sports, Arts & Theatre…"
              maxLength={60}
            />
          </Field>
          <Field label="Keyword" htmlFor="s-kw">
            <Input
              id="s-kw"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              maxLength={120}
              placeholder="Optional performer or event name"
            />
          </Field>
          <Field label="Sources" htmlFor="s-src">
            <select
              id="s-src"
              value={tmSource}
              onChange={(e) => setTmSource(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="ticketmaster,universe,frontgate">
                Ticketmaster + Universe + FrontGate
              </option>
              <option value="ticketmaster">Ticketmaster only</option>
              <option value="universe">Universe only</option>
              <option value="frontgate">FrontGate only</option>
            </select>
          </Field>
          <Field label="Max pages (1–5)" htmlFor="s-pages">
            <Input
              id="s-pages"
              type="number"
              min={1}
              max={5}
              value={maxPages}
              onChange={(e) => setMaxPages(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
            />
          </Field>
        </div>
        <Button
          className="mt-4"
          onClick={() => startSync.mutate()}
          disabled={startSync.isPending || !apiKeyConfigured}
          title={!apiKeyConfigured ? "Add TICKETMASTER_API_KEY to enable" : undefined}
        >
          {startSync.isPending ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-1 h-4 w-4" />
          )}
          Run sync now
        </Button>
      </section>

      <SeatGeekSyncPanel />

      <section>
        <h2 className="font-display text-xl">Recent runs</h2>
        {runsQuery.isLoading ? (
          <div className="mt-4 rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            Loading…
          </div>
        ) : runsQuery.data && runsQuery.data.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {runsQuery.data.map((r) => (
              <li key={r.id} className="rounded-xl border border-border bg-card p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold capitalize">
                      {r.source} · {r.status}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(r.started_at).toLocaleString()}
                      {r.finished_at ? ` → ${new Date(r.finished_at).toLocaleTimeString()}` : ""}
                    </div>
                  </div>
                  <div className="text-xs">
                    <span className="mr-3">Events: {r.events_upserted}</span>
                    <span className="mr-3">Venues: {r.venues_upserted}</span>
                    <span>Pages: {r.pages_fetched}</span>
                  </div>
                </div>
                {r.error && (
                  <p className="mt-2 rounded-lg bg-destructive/10 p-2 text-xs text-destructive">
                    {r.error}
                  </p>
                )}
                <details className="mt-2 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">Parameters</summary>
                  <pre className="mt-1 overflow-x-auto rounded bg-muted p-2">
                    {JSON.stringify(r.params, null, 2)}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            No runs yet.{" "}
            <Link to="/admin/sync" className="underline">
              Start one above
            </Link>
            .
          </div>
        )}
      </section>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label
        htmlFor={htmlFor}
        className="text-xs font-semibold uppercase tracking-widest text-muted-foreground"
      >
        {label}
      </Label>
      {children}
    </div>
  );
}
