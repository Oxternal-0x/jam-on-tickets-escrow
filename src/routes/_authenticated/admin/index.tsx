import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Clock,
  ShieldCheck,
  ShieldX,
  RefreshCcw,
  CalendarPlus,
  Activity,
} from "lucide-react";
import { useStaffRole } from "@/hooks/useStaffRole";
import { overviewQuery } from "@/lib/admin-queries";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: AdminOverview,
});

function AdminOverview() {
  const { userId } = useStaffRole();
  const { data, isLoading, isError, refetch } = useQuery(overviewQuery(userId));

  if (isLoading) return <SkeletonGrid />;
  if (isError || !data)
    return (
      <div className="rounded-xl border border-destructive/50 bg-destructive/10 p-6">
        <p className="text-destructive">Failed to load overview.</p>
        <Button variant="outline" className="mt-3" onClick={() => refetch()}>
          <RefreshCcw className="mr-2 h-4 w-4" /> Retry
        </Button>
      </div>
    );

  const cards = [
    {
      label: "Pending listings",
      value: data.pending,
      icon: Clock,
      to: "/admin/listings",
      search: { status: "pending_review" },
      tone: "warning" as const,
    },
    {
      label: "Awaiting seller info",
      value: data.needs_info,
      icon: AlertTriangle,
      to: "/admin/listings",
      search: { status: "needs_info" },
      tone: "warning" as const,
    },
    {
      label: "Approved (7d)",
      value: data.approved_recent,
      icon: ShieldCheck,
      to: "/admin/listings",
      search: { status: "active" },
      tone: "success" as const,
    },
    {
      label: "Rejected (7d)",
      value: data.rejected_recent,
      icon: ShieldX,
      to: "/admin/listings",
      search: { status: "rejected" },
      tone: "danger" as const,
    },
    {
      label: "Suspended",
      value: data.suspended,
      icon: ShieldX,
      to: "/admin/listings",
      search: { status: "suspended" },
      tone: "danger" as const,
    },
    {
      label: "Event requests pending",
      value: data.event_requests_pending,
      icon: CalendarPlus,
      to: "/admin/event-requests",
      search: {},
      tone: "warning" as const,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Link
            key={c.label}
            to={c.to}
            search={c.search as never}
            className="group rounded-2xl border border-border bg-card p-5 transition hover:border-primary/50 hover:bg-card/70"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                {c.label}
              </span>
              <c.icon className={`h-4 w-4 ${toneClass(c.tone)}`} aria-hidden="true" />
            </div>
            <div className="mt-3 font-display text-4xl">{c.value}</div>
          </Link>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-muted-foreground">
            <Clock className="h-4 w-4" aria-hidden="true" /> Oldest pending
          </div>
          <div className="mt-3 font-display text-3xl">
            {data.oldest_pending_age_hours === null ? "—" : `${data.oldest_pending_age_hours}h`}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Time the oldest queued listing has waited for review.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-muted-foreground">
            <Activity className="h-4 w-4" aria-hidden="true" /> Your actions (24h)
          </div>
          <div className="mt-3 font-display text-3xl">{data.my_actions_24h}</div>
          <p className="mt-1 text-sm text-muted-foreground">
            Moderation actions you performed in the last 24 hours.
          </p>
        </div>
      </div>
    </div>
  );
}

function toneClass(t: "warning" | "danger" | "success") {
  if (t === "warning") return "text-warning";
  if (t === "danger") return "text-destructive";
  return "text-primary";
}

function SkeletonGrid() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="h-32 animate-pulse rounded-2xl border border-border bg-card/50" />
      ))}
    </div>
  );
}
