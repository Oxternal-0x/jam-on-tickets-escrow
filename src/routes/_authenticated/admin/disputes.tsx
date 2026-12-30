import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Gavel } from "lucide-react";
import { adminDisputesQuery, adminDisputeCountsQuery } from "@/lib/disputes";
import { formatCurrency } from "@/lib/format";

const searchSchema = z.object({ status: z.string().optional() });

const STATUS_TABS = [
  { key: "open", label: "Open" },
  { key: "under_review", label: "Under review" },
  { key: "resolved_buyer", label: "Resolved (buyer)" },
  { key: "resolved_seller", label: "Resolved (seller)" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" },
];

export const Route = createFileRoute("/_authenticated/admin/disputes")({
  head: () => ({
    meta: [{ title: "Dispute queue — Staff" }, { name: "robots", content: "noindex" }],
  }),
  validateSearch: (s) => searchSchema.parse(s),
  loaderDeps: ({ search }) => ({ status: search.status ?? "open" }),
  loader: ({ context, deps }) => {
    context.queryClient.ensureQueryData(adminDisputesQuery(deps.status));
    context.queryClient.ensureQueryData(adminDisputeCountsQuery);
  },
  errorComponent: () => (
    <div className="text-sm text-muted-foreground">Failed to load disputes.</div>
  ),
  notFoundComponent: () => null,
  component: DisputesQueue,
});

function DisputesQueue() {
  const search = Route.useSearch();
  const nav = useNavigate({ from: Route.fullPath });
  const status = search.status ?? "open";
  const { data: disputes } = useSuspenseQuery(adminDisputesQuery(status));
  const { data: counts } = useSuspenseQuery(adminDisputeCountsQuery);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label="Open" value={counts.open} tone="destructive" />
        <StatTile label="Under review" value={counts.under_review} tone="warning" />
        <StatTile label="Resolved (7d)" value={counts.resolved_recent} tone="success" />
      </div>

      <div className="flex flex-wrap gap-1 border-b border-border">
        {STATUS_TABS.map((t) => {
          const active = status === t.key;
          return (
            <button
              key={t.key}
              onClick={() => nav({ search: { status: t.key === "open" ? undefined : t.key } })}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {disputes.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed border-border p-16 text-muted-foreground">
          <Gavel className="mb-2 h-6 w-6" /> Nothing to review.
        </div>
      ) : (
        <ul className="grid gap-2">
          {disputes.map((d) => (
            <li key={d.id}>
              <Link
                to="/admin/disputes/$disputeId"
                params={{ disputeId: d.id }}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 hover:border-primary"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{d.reason}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {d.transaction?.listing?.event?.title ?? "Transaction"} · {d.category} · Opened
                    by {d.opener?.display_name ?? "user"}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    {new Date(d.opened_at).toLocaleString()}
                  </div>
                </div>
                <div className="text-right text-sm">
                  {d.transaction && (
                    <div>{formatCurrency(Number(d.transaction.total), d.transaction.currency)}</div>
                  )}
                  <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
                    {d.status.replace(/_/g, " ")}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "destructive" | "warning" | "success";
}) {
  const toneClass =
    tone === "destructive"
      ? "text-destructive"
      : tone === "warning"
        ? "text-warning"
        : "text-success";
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="text-xs uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className={`mt-1 text-3xl font-semibold ${toneClass}`}>{value}</div>
    </div>
  );
}
