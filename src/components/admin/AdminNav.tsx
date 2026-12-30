import { Link } from "@tanstack/react-router";
import {
  LayoutDashboard,
  ShieldCheck,
  CalendarPlus,
  Flag,
  Gavel,
  ScrollText,
  RefreshCw,
} from "lucide-react";

const items = [
  { to: "/admin", label: "Overview", icon: LayoutDashboard, exact: true, enabled: true },
  {
    to: "/admin/listings",
    label: "Listing moderation",
    icon: ShieldCheck,
    exact: false,
    enabled: true,
  },
  {
    to: "/admin/event-requests",
    label: "Event requests",
    icon: CalendarPlus,
    exact: false,
    enabled: true,
  },
  { to: "/admin/disputes", label: "Disputes", icon: Gavel, exact: false, enabled: true },
  { to: "/admin/sync", label: "Live event sync", icon: RefreshCw, exact: false, enabled: true },
  { to: "/admin", label: "Reports", icon: Flag, exact: false, enabled: false },
  { to: "/admin", label: "Audit log", icon: ScrollText, exact: false, enabled: false },
] as const;

export function AdminNav() {
  return (
    <nav
      aria-label="Staff console"
      className="flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1 text-sm"
    >
      {items.map((i) => {
        const Icon = i.icon;
        if (!i.enabled) {
          return (
            <span
              key={i.label}
              aria-disabled="true"
              className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg px-3 py-2 text-muted-foreground/60"
              title="Coming in a later batch"
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {i.label}
              <span className="rounded bg-muted px-1 text-[10px] uppercase tracking-widest text-muted-foreground">
                soon
              </span>
            </span>
          );
        }
        return (
          <Link
            key={i.label}
            to={i.to}
            activeOptions={{ exact: i.exact }}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            activeProps={{ className: "!bg-primary !text-primary-foreground" }}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
