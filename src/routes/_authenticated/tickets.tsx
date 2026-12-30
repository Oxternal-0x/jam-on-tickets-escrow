import { createFileRoute } from "@tanstack/react-router";
import { Ticket } from "lucide-react";

export const Route = createFileRoute("/_authenticated/tickets")({
  head: () => ({ meta: [{ title: "My Tickets — Jam-on-Tickets" }] }),
  component: () => (
    <div className="container-page py-10">
      <h1 className="font-display text-5xl">My Tickets</h1>
      <p className="mt-2 text-muted-foreground">
        Buying, selling, active, completed, cancelled, disputed.
      </p>
      <div className="mt-8 grid place-items-center rounded-2xl border border-dashed border-border p-16 text-center text-muted-foreground">
        <Ticket className="mb-3 h-10 w-10" />
        No tickets yet — this dashboard fills in once you buy or list a ticket.
      </div>
    </div>
  ),
});
