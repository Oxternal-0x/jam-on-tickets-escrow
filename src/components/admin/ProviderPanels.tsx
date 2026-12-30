import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, RefreshCw } from "lucide-react";
import { getProviderStatus, runSeatGeekSync } from "@/lib/sync.functions";
import { GATED_PROVIDERS } from "@/lib/providers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function StatusPill({ ok, okText, offText }: { ok: boolean; okText: string; offText: string }) {
  return (
    <span
      className={
        ok
          ? "rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-primary"
          : "rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground"
      }
    >
      {ok ? okText : offText}
    </span>
  );
}

export function ProviderStatusPanel() {
  const fetchStatus = useServerFn(getProviderStatus);
  const q = useQuery({ queryKey: ["admin", "provider-status"], queryFn: () => fetchStatus() });
  const s = q.data;
  const rows: { name: string; ok: boolean; note: string }[] = [
    {
      name: "Ticketmaster Discovery (incl. Universe, FrontGate, TM Resale)",
      ok: Boolean(s?.ticketmaster),
      note: "Needs TICKETMASTER_API_KEY (free at developer.ticketmaster.com).",
    },
    {
      name: "SeatGeek Platform",
      ok: Boolean(s?.seatgeek),
      note: "Needs SEATGEEK_CLIENT_ID (free at seatgeek.com/account/develop).",
    },
  ];
  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="font-display text-xl">Provider connections</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        "Key configured" means a credential is saved; it becomes verified once a sync succeeds.
      </p>
      <ul className="mt-4 space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.name} className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium">{r.name}</div>
              {!r.ok && <div className="text-xs text-muted-foreground">{r.note}</div>}
            </div>
            {q.isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <StatusPill ok={r.ok} okText="Key configured" offText="Not configured" />
            )}
          </li>
        ))}
        {GATED_PROVIDERS.map((g) => (
          <li key={g.name} className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium">{g.name}</div>
              <div className="text-xs text-muted-foreground">{g.requirement}</div>
            </div>
            <StatusPill ok={false} okText="" offText="Needs approval" />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SeatGeekSyncPanel() {
  const qc = useQueryClient();
  const fetchStatus = useServerFn(getProviderStatus);
  const status = useQuery({ queryKey: ["admin", "provider-status"], queryFn: () => fetchStatus() });
  const configured = Boolean(status.data?.seatgeek);
  const runSync = useServerFn(runSeatGeekSync);
  const [q, setQ] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [taxonomy, setTaxonomy] = useState("");
  const [maxPages, setMaxPages] = useState(1);

  const m = useMutation({
    mutationFn: () => runSync({ data: { q, city, state, taxonomy, maxPages } }),
    onSuccess: (r) => {
      toast.success(`SeatGeek: ${r.eventsUpserted} new events, ${r.venuesUpserted} new venues.`);
      qc.invalidateQueries({ queryKey: ["admin", "sync-runs"] });
      qc.invalidateQueries({ queryKey: ["discover"] });
    },
    onError: (e: Error) => toast.error(e.message || "SeatGeek sync failed"),
  });

  const fields = [
    { id: "sg-q", label: "Keyword", v: q, set: setQ, ph: "Performer or event" },
    { id: "sg-city", label: "City", v: city, set: setCity, ph: "e.g. Chicago" },
    { id: "sg-state", label: "State", v: state, set: setState, ph: "IL" },
    { id: "sg-tax", label: "Taxonomy", v: taxonomy, set: setTaxonomy, ph: "concert, sports…" },
  ];

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="font-display text-xl">SeatGeek sync</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Imports upcoming events with a link to the official SeatGeek event page. SeatGeek prices are
        not imported. Jam On Tickets is not affiliated with SeatGeek.
      </p>
      {!status.isLoading && !configured && (
        <p className="mt-3 rounded-lg bg-muted p-3 text-xs text-muted-foreground">
          SeatGeek client ID not configured — sync is disabled and no network calls are made.
        </p>
      )}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {fields.map((f) => (
          <div key={f.id} className="space-y-1.5">
            <Label
              htmlFor={f.id}
              className="text-xs font-semibold uppercase tracking-widest text-muted-foreground"
            >
              {f.label}
            </Label>
            <Input
              id={f.id}
              value={f.v}
              onChange={(e) => f.set(e.target.value)}
              placeholder={f.ph}
              maxLength={120}
            />
          </div>
        ))}
        <div className="space-y-1.5">
          <Label
            htmlFor="sg-pages"
            className="text-xs font-semibold uppercase tracking-widest text-muted-foreground"
          >
            Max pages (1–5)
          </Label>
          <Input
            id="sg-pages"
            type="number"
            min={1}
            max={5}
            value={maxPages}
            onChange={(e) => setMaxPages(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
          />
        </div>
      </div>
      <Button className="mt-4" onClick={() => m.mutate()} disabled={m.isPending || !configured}>
        {m.isPending ? (
          <Loader2 className="mr-1 h-4 w-4 animate-spin" />
        ) : (
          <RefreshCw className="mr-1 h-4 w-4" />
        )}
        Run SeatGeek sync
      </Button>
    </section>
  );
}
