import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Edit3, PlusSquare, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCurrency, formatEventDate } from "@/lib/format";
import { sellerListingsQuery, type SellerListing } from "@/lib/sell-queries";
import { cancelListing, deleteDraftListing } from "@/lib/sell-mutations";

export const Route = createFileRoute("/_authenticated/my-listings")({
  head: () => ({ meta: [{ title: "My Listings — Jam-on-Tickets" }] }),
  component: MyListingsPage,
});

const GROUPS = [
  {
    key: "needs_info",
    label: "Action needed",
    match: (l: SellerListing) => l.status === "needs_info" || l.status === "rejected",
  },
  { key: "draft", label: "Drafts", match: (l: SellerListing) => l.status === "draft" },
  {
    key: "pending_review",
    label: "Pending review",
    match: (l: SellerListing) => l.status === "pending_review",
  },
  { key: "active", label: "Active", match: (l: SellerListing) => l.status === "active" },
  { key: "sold", label: "Sold / Completed", match: (l: SellerListing) => l.status === "sold" },
  {
    key: "cancelled",
    label: "Cancelled / Expired / Suspended",
    match: (l: SellerListing) => ["cancelled", "expired", "suspended"].includes(l.status),
  },
] as const;

function MyListingsPage() {
  const { data, isLoading } = useQuery(sellerListingsQuery());
  const items = data ?? [];

  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-5xl">My Listings</h1>
            <p className="mt-1 text-muted-foreground">Everything you've listed, in one place.</p>
          </div>
          <Button asChild>
            <Link to="/sell">
              <PlusSquare className="mr-2 h-4 w-4" /> New listing
            </Link>
          </Button>
        </div>

        {isLoading && <div className="mt-10 text-muted-foreground">Loading…</div>}

        {!isLoading && items.length === 0 && (
          <div className="mt-10 grid place-items-center rounded-2xl border border-dashed border-border p-16 text-center text-muted-foreground">
            You haven't listed anything yet.
            <Button asChild className="mt-4">
              <Link to="/sell">Create your first listing</Link>
            </Button>
          </div>
        )}

        {!isLoading && items.length > 0 && (
          <div className="mt-8 space-y-8">
            {GROUPS.map((g) => {
              const rows = items.filter(g.match);
              if (rows.length === 0) return null;
              return (
                <section key={g.key}>
                  <h2 className="mb-3 text-sm font-semibold uppercase tracking-widest text-muted-foreground">
                    {g.label}
                  </h2>
                  <ul className="space-y-3">
                    {rows.map((l) => (
                      <ListingRow key={l.id} listing={l} />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ListingRow({ listing }: { listing: SellerListing }) {
  const qc = useQueryClient();
  const navigate = useNavigate();

  async function doCancel() {
    if (!confirm("Cancel this listing?")) return;
    try {
      await cancelListing(listing.id);
      qc.invalidateQueries({ queryKey: ["seller"] });
      toast.success("Listing cancelled");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Cancel failed");
    }
  }
  async function doDelete() {
    if (!confirm("Delete this draft permanently?")) return;
    try {
      await deleteDraftListing(listing.id);
      qc.invalidateQueries({ queryKey: ["seller"] });
      toast.success("Deleted");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  const isEditable =
    listing.status === "draft" || listing.status === "rejected" || listing.status === "needs_info";
  const canCancel = ["draft", "pending_review", "active", "needs_info"].includes(listing.status);
  const canDelete = ["draft", "rejected", "cancelled", "expired"].includes(listing.status);

  return (
    <li className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold truncate">{listing.event?.title ?? "Untitled"}</span>
          <StatusBadge status={listing.status} verification={listing.verification_status} />
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {listing.event && formatEventDate(listing.event.starts_at, listing.event.venue?.timezone)}
          {" · "}
          {listing.quantity_total} ×{" "}
          {formatCurrency(Number(listing.price_per_ticket), listing.currency)}
        </div>
        {listing.status === "rejected" && listing.moderation_reason && (
          <div className="mt-1 text-xs text-destructive">Rejected: {listing.moderation_reason}</div>
        )}
        {listing.status === "needs_info" && listing.moderation_reason && (
          <div className="mt-1 text-xs text-warning">
            More info needed: {listing.moderation_reason}
          </div>
        )}
        {listing.status === "suspended" && listing.moderation_reason && (
          <div className="mt-1 text-xs text-destructive">
            Suspended: {listing.moderation_reason}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        {isEditable && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ to: "/sell", search: { draft: listing.id, step: 2 } })}
          >
            <Edit3 className="mr-2 h-3.5 w-3.5" /> Edit
          </Button>
        )}
        {!isEditable && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate({ to: "/sell", search: { draft: listing.id, step: 6 } })}
          >
            View
          </Button>
        )}
        {canCancel && (
          <Button size="sm" variant="ghost" className="text-destructive" onClick={doCancel}>
            <X className="mr-2 h-3.5 w-3.5" /> Cancel
          </Button>
        )}
        {canDelete && !canCancel && (
          <Button size="sm" variant="ghost" className="text-destructive" onClick={doDelete}>
            <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
          </Button>
        )}
      </div>
    </li>
  );
}

function StatusBadge({ status, verification }: { status: string; verification: string }) {
  const map: Record<string, string> = {
    draft: "bg-muted text-muted-foreground",
    pending_review: "bg-warning/20 text-warning",
    active: "bg-primary/20 text-primary",
    sold: "bg-primary/10 text-primary",
    rejected: "bg-destructive/20 text-destructive",
    cancelled: "bg-muted text-muted-foreground",
    expired: "bg-muted text-muted-foreground",
    suspended: "bg-destructive/20 text-destructive",
  };
  const label =
    status === "active" && verification === "approved" ? "Live" : status.replace("_", " ");
  return (
    <span
      className={`rounded-sm px-1.5 py-0.5 text-[10px] uppercase tracking-widest ${map[status] ?? "bg-muted"}`}
    >
      {label}
    </span>
  );
}
