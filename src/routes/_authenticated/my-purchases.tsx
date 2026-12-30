import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Ticket } from "lucide-react";
import {
  myPurchasesQuery,
  type TransactionRow,
  type TransactionStatus,
} from "@/lib/transaction-queries";
import { TransactionCard } from "@/components/TransactionCard";
import { Button } from "@/components/ui/button";

type TabKey = "reserved" | "active" | "completed" | "cancelled" | "expired" | "disputed";

const TABS: { key: TabKey; label: string; match: (s: TransactionStatus) => boolean }[] = [
  { key: "reserved", label: "Reserved", match: (s) => s === "reserved" },
  {
    key: "active",
    label: "Active",
    match: (s) =>
      [
        "awaiting_payment",
        "payment_processing",
        "funds_protected",
        "awaiting_delivery",
        "delivered",
        "buyer_review_period",
      ].includes(s),
  },
  { key: "completed", label: "Completed", match: (s) => s === "completed" },
  { key: "cancelled", label: "Cancelled", match: (s) => s === "cancelled" || s === "refunded" },
  { key: "expired", label: "Expired", match: (s) => s === "reservation_expired" },
  { key: "disputed", label: "Disputed", match: (s) => s === "disputed" },
];

export const Route = createFileRoute("/_authenticated/my-purchases")({
  head: () => ({ meta: [{ title: "My Purchases — Jam-on-Tickets" }] }),
  loader: ({ context }) => {
    context.queryClient.ensureQueryData(myPurchasesQuery);
  },
  errorComponent: () => (
    <div className="container-page py-16 text-center text-muted-foreground">
      Couldn't load your purchases.{" "}
      <Link to="/discover" className="text-primary underline">
        Back to Discover
      </Link>
    </div>
  ),
  notFoundComponent: () => null,
  component: PurchasesPage,
});

function PurchasesPage() {
  const { data } = useSuspenseQuery(myPurchasesQuery);
  const [tab, setTab] = useState<TabKey>("reserved");

  const grouped = useMemo(() => {
    const map = new Map<TabKey, TransactionRow[]>();
    for (const t of TABS) map.set(t.key, []);
    for (const tx of data) {
      const tab = TABS.find((t) => t.match(tx.status));
      if (tab) map.get(tab.key)!.push(tx);
    }
    return map;
  }, [data]);

  const current = grouped.get(tab) ?? [];

  return (
    <div className="container-page py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-5xl">My purchases</h1>
          <p className="mt-1 text-muted-foreground">
            Reservations, active checkouts, and completed orders.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/discover">Find more tickets</Link>
        </Button>
      </div>

      <div className="mt-6 flex flex-wrap gap-1 border-b border-border">
        {TABS.map((t) => {
          const n = grouped.get(t.key)?.length ?? 0;
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {t.label} <span className="ml-1 text-xs">({n})</span>
            </button>
          );
        })}
      </div>

      {current.length === 0 ? (
        <div className="mt-8 grid place-items-center rounded-2xl border border-dashed border-border p-16 text-center text-muted-foreground">
          <Ticket className="mb-3 h-8 w-8" />
          Nothing here yet.
        </div>
      ) : (
        <div className="mt-6 grid gap-3">
          {current.map((tx) => (
            <TransactionCard key={tx.id} tx={tx} perspective="buyer" />
          ))}
        </div>
      )}
    </div>
  );
}
