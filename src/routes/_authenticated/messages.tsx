import { createFileRoute } from "@tanstack/react-router";
import { MessageCircle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/messages")({
  head: () => ({ meta: [{ title: "Messages — Jam-on-Tickets" }] }),
  component: () => (
    <div className="container-page py-10">
      <h1 className="font-display text-5xl">Messages</h1>
      <p className="mt-2 text-muted-foreground">
        Every conversation is scoped to a transaction. No random DMs.
      </p>
      <div className="mt-8 grid place-items-center rounded-2xl border border-dashed border-border p-16 text-center text-muted-foreground">
        <MessageCircle className="mb-3 h-10 w-10" />
        You have no conversations yet.
      </div>
    </div>
  ),
});
