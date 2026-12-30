import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { fallback, zodValidator } from "@tanstack/zod-adapter";
import { useState } from "react";
import { RefreshCcw, Search, ShieldCheck, Clock, FileText, User } from "lucide-react";
import { modListingsQuery, type ModListing } from "@/lib/admin-queries";
import { formatCurrency, formatEventDate, relativeTime } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { estimateBuyerTotal } from "@/lib/fees";

type SearchState = z.infer<typeof searchSchema>;

const searchSchema = z.object({
  status: fallback(z.string(), "pending_review").default("pending_review"),
  q: fallback(z.string(), "").default(""),
  city: fallback(z.string(), "").default(""),
  delivery: fallback(z.string(), "").default(""),
  format: fallback(z.string(), "").default(""),
  instant: fallback(z.boolean(), false).default(false),
  a11y: fallback(z.boolean(), false).default(false),
  sort: fallback(z.string(), "oldest").default("oldest"),
});

export const Route = createFileRoute("/_authenticated/admin/listings")({
  validateSearch: zodValidator(searchSchema),
  component: ListingsQueue,
});

const STATUSES = [
  { key: "pending_review", label: "Pending" },
  { key: "needs_info", label: "Needs info" },
  { key: "active", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "suspended", label: "Suspended" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" },
];

function ListingsQueue() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [qDraft, setQDraft] = useState(search.q);

  const { data, isLoading, isError, refetch, isFetching } = useQuery(
    modListingsQuery({
      status: search.status,
      q: search.q,
      city: search.city,
      delivery_method: search.delivery || undefined,
      ticket_type: search.format || undefined,
      instant_delivery: search.instant || undefined,
      accessibility: search.a11y || undefined,
      sort: (search.sort as "oldest" | "newest") || "oldest",
    }),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <button
            key={s.key}
            onClick={() => navigate({ search: (p: SearchState) => ({ ...p, status: s.key }) })}
            className={`rounded-full border px-3 py-1.5 text-xs uppercase tracking-widest transition ${
              search.status === s.key
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          navigate({ search: (p: SearchState) => ({ ...p, q: qDraft }) });
        }}
      >
        <div className="relative min-w-[240px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="Search"
            placeholder="Event, performer, venue, seller, or listing ID"
            value={qDraft}
            onChange={(e) => setQDraft(e.target.value)}
            className="pl-9"
          />
        </div>
        <Input
          aria-label="City"
          placeholder="City"
          className="w-32"
          value={search.city}
          onChange={(e) =>
            navigate({ search: (p: SearchState) => ({ ...p, city: e.target.value }) })
          }
        />
        <select
          aria-label="Delivery"
          className="h-10 rounded-md border border-border bg-background px-3 text-sm"
          value={search.delivery}
          onChange={(e) =>
            navigate({ search: (p: SearchState) => ({ ...p, delivery: e.target.value }) })
          }
        >
          <option value="">Any delivery</option>
          <option value="mobile_transfer">Mobile transfer</option>
          <option value="pdf">PDF</option>
          <option value="physical">Physical</option>
          <option value="will_call">Will call</option>
        </select>
        <select
          aria-label="Format"
          className="h-10 rounded-md border border-border bg-background px-3 text-sm"
          value={search.format}
          onChange={(e) =>
            navigate({ search: (p: SearchState) => ({ ...p, format: e.target.value }) })
          }
        >
          <option value="">Any format</option>
          <option value="e_ticket">E-ticket</option>
          <option value="mobile">Mobile</option>
          <option value="paper">Paper</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={search.instant}
            onChange={(e) =>
              navigate({ search: (p: SearchState) => ({ ...p, instant: e.target.checked }) })
            }
          />
          Instant
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={search.a11y}
            onChange={(e) =>
              navigate({ search: (p: SearchState) => ({ ...p, a11y: e.target.checked }) })
            }
          />
          A11y
        </label>
        <select
          aria-label="Sort"
          className="h-10 rounded-md border border-border bg-background px-3 text-sm"
          value={search.sort}
          onChange={(e) =>
            navigate({ search: (p: SearchState) => ({ ...p, sort: e.target.value }) })
          }
        >
          <option value="oldest">Oldest first</option>
          <option value="newest">Newest first</option>
        </select>
        <Button type="submit" variant="secondary" size="sm">
          Apply
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => refetch()}
          aria-label="Refresh"
        >
          <RefreshCcw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
        </Button>
      </form>

      {isLoading && (
        <div className="rounded-xl border border-border bg-card p-10 text-center text-muted-foreground">
          Loading queue…
        </div>
      )}
      {isError && (
        <div className="rounded-xl border border-destructive/50 bg-destructive/10 p-6 text-destructive">
          Failed to load queue.
          <Button variant="outline" size="sm" className="ml-3" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      )}
      {!isLoading && data && data.length === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          No listings match this queue.
        </div>
      )}
      {!isLoading && data && data.length > 0 && (
        <ul className="space-y-2">
          {data.map((l) => (
            <QueueRow key={l.id} l={l} />
          ))}
        </ul>
      )}
    </div>
  );
}

function QueueRow({ l }: { l: ModListing }) {
  const buyerTotal = estimateBuyerTotal(Number(l.price_per_ticket), l.quantity_total);
  const waited = l.submitted_at ? relativeTime(l.submitted_at, Date.now()) : "—";
  const risk: string[] = [];
  if (
    !l.instant_delivery &&
    new Date(l.event?.starts_at ?? Date.now()).getTime() - Date.now() < 72 * 3600_000
  ) {
    risk.push("Event <72h · not instant delivery");
  }
  if (l.evidence_count === 0) risk.push("No evidence");
  if (Number(l.price_per_ticket) > 1000) risk.push("High price");

  return (
    <li>
      <Link
        to="/admin/listings/$listingId"
        params={{ listingId: l.id }}
        className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 transition hover:border-primary/50 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto_auto]"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold">{l.event?.title ?? "Untitled event"}</span>
            <StatusPill status={l.status} verification={l.verification_status} />
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {l.event ? formatEventDate(l.event.starts_at, l.event.venue?.timezone) : "—"}
            {l.event?.venue && (
              <>
                {" "}
                · {l.event.venue.name}, {l.event.venue.city}
                {l.event.venue.state ? `, ${l.event.venue.state}` : ""}
              </>
            )}
          </div>
          {risk.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {risk.map((r) => (
                <span
                  key={r}
                  className="rounded-sm bg-warning/15 px-1.5 py-0.5 text-[10px] uppercase tracking-widest text-warning"
                >
                  {r}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0 text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <User className="h-3 w-3" aria-hidden="true" />
            {l.seller?.display_name ?? "Seller"}
          </div>
          <div>
            {l.quantity_total} × {formatCurrency(Number(l.price_per_ticket), l.currency)} ·{" "}
            {l.ticket_type ?? "—"} · {l.delivery_method}
          </div>
          <div>
            Section {l.section ?? "—"} · Row {l.row ?? "—"}
          </div>
        </div>
        <div className="hidden text-xs text-muted-foreground md:block">
          <div className="flex items-center gap-1">
            <FileText className="h-3 w-3" aria-hidden="true" />
            {l.evidence_count} evidence
          </div>
          <div className="mt-1 flex items-center gap-1">
            <Clock className="h-3 w-3" aria-hidden="true" />
            {waited}
          </div>
          <div>Buyer total ~{formatCurrency(buyerTotal, l.currency)}</div>
        </div>
        <div className="hidden md:flex md:items-center">
          <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
        </div>
      </Link>
    </li>
  );
}

function StatusPill({ status, verification }: { status: string; verification: string }) {
  const label =
    status === "active" && verification === "approved" ? "Live" : status.replace("_", " ");
  const map: Record<string, string> = {
    pending_review: "bg-warning/20 text-warning",
    needs_info: "bg-warning/20 text-warning",
    active: "bg-primary/20 text-primary",
    rejected: "bg-destructive/20 text-destructive",
    suspended: "bg-destructive/20 text-destructive",
    cancelled: "bg-muted text-muted-foreground",
  };
  return (
    <span
      className={`rounded-sm px-1.5 py-0.5 text-[10px] uppercase tracking-widest ${map[status] ?? "bg-muted"}`}
    >
      {label}
    </span>
  );
}
