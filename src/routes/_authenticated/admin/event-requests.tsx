import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
  Check,
  X,
  HelpCircle,
  Copy,
  PlusSquare,
  ExternalLink,
  RefreshCcw,
  AlertTriangle,
} from "lucide-react";
import {
  modEventRequestsQuery,
  findDuplicateEvents,
  type ModEventRequest,
} from "@/lib/admin-queries";
import { moderateEventRequest, type EventRequestAction } from "@/lib/admin-mutations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/admin/event-requests")({
  component: EventRequestsPage,
});

const STATUSES = ["pending", "needs_info", "approved", "rejected", "duplicate", "all"];

function EventRequestsPage() {
  const [status, setStatus] = useState("pending");
  const { data, isLoading, isError, refetch, isFetching } = useQuery(modEventRequestsQuery(status));
  const [active, setActive] = useState<{ req: ModEventRequest; action: EventRequestAction } | null>(
    null,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {STATUSES.map((s) => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            className={`rounded-full border px-3 py-1.5 text-xs uppercase tracking-widest transition ${
              status === s
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {s.replace("_", " ")}
          </button>
        ))}
        <Button size="sm" variant="ghost" className="ml-auto" onClick={() => refetch()}>
          <RefreshCcw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
        </Button>
      </div>

      {isLoading && (
        <div className="rounded-xl border border-border bg-card p-10 text-center text-muted-foreground">
          Loading requests…
        </div>
      )}
      {isError && (
        <div className="rounded-xl border border-destructive/50 bg-destructive/10 p-6 text-destructive">
          Failed to load event requests.
        </div>
      )}
      {!isLoading && data && data.length === 0 && (
        <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center text-muted-foreground">
          No requests in this queue.
        </div>
      )}
      {data && data.length > 0 && (
        <ul className="space-y-2">
          {data.map((r) => (
            <RequestRow key={r.id} r={r} onAction={(a) => setActive({ req: r, action: a })} />
          ))}
        </ul>
      )}

      {active && (
        <RequestActionDialog
          req={active.req}
          action={active.action}
          onClose={() => setActive(null)}
          onDone={() => {
            setActive(null);
            refetch();
          }}
        />
      )}
    </div>
  );
}

function RequestRow({
  r,
  onAction,
}: {
  r: ModEventRequest;
  onAction: (a: EventRequestAction) => void;
}) {
  const isPending = r.status === "pending" || r.status === "needs_info";
  return (
    <li className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold">{r.title}</span>
            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-widest">
              {r.status}
            </span>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {r.performer && <>{r.performer} · </>}
            {r.venue_name}
            {r.city ? `, ${r.city}` : ""}
            {r.state ? `, ${r.state}` : ""}
            {r.starts_at && <> · {new Date(r.starts_at).toLocaleString()}</>}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Requested by {r.requester?.display_name ?? "—"} ·{" "}
            {new Date(r.created_at).toLocaleString()}
          </div>
          {r.external_url && (
            <a
              href={r.external_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-xs text-primary"
            >
              <ExternalLink className="h-3 w-3" /> External reference
            </a>
          )}
          {r.notes && <p className="mt-2 text-sm">{r.notes}</p>}
          {r.moderation_reason && r.status !== "pending" && (
            <p className="mt-1 text-xs text-muted-foreground">
              Reviewer note: {r.moderation_reason}
            </p>
          )}
        </div>
        {isPending && (
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={() => onAction("approve_new")}>
              <PlusSquare className="mr-1 h-3.5 w-3.5" />
              Approve
            </Button>
            <Button size="sm" variant="outline" onClick={() => onAction("duplicate")}>
              <Copy className="mr-1 h-3.5 w-3.5" />
              Duplicate
            </Button>
            <Button size="sm" variant="outline" onClick={() => onAction("request_info")}>
              <HelpCircle className="mr-1 h-3.5 w-3.5" />
              Info
            </Button>
            <Button size="sm" variant="outline" onClick={() => onAction("reject")}>
              <X className="mr-1 h-3.5 w-3.5" />
              Reject
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

function RequestActionDialog({
  req,
  action,
  onClose,
  onDone,
}: {
  req: ModEventRequest;
  action: EventRequestAction;
  onClose: () => void;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState("concert");
  const [timezone, setTimezone] = useState("");
  const [linkEventId, setLinkEventId] = useState<string | null>(null);
  const isApprove = action === "approve_new";
  const isDup = action === "duplicate";
  const reasonRequired = action !== "approve_new";

  const dupQuery = useQuery({
    queryKey: ["admin", "req-duplicates", req.id],
    queryFn: () => findDuplicateEvents(req),
    enabled: isApprove || isDup,
  });

  async function submit() {
    if (reasonRequired && reason.trim().length === 0) {
      toast.error("A message is required");
      return;
    }
    if (isDup && !linkEventId) {
      toast.error("Pick the existing event this duplicates");
      return;
    }
    setBusy(true);
    try {
      await moderateEventRequest({
        requestId: req.id,
        action,
        reason: reason || null,
        staffNotes: notes || null,
        linkEventId: isDup ? linkEventId : null,
        newEvent: isApprove
          ? {
              title: req.title,
              performer: req.performer ?? undefined,
              category,
              venue_name: req.venue_name ?? undefined,
              venue_city: req.city ?? undefined,
              venue_state: req.state ?? undefined,
              venue_timezone: timezone || undefined,
              starts_at: req.starts_at ?? undefined,
            }
          : undefined,
      });
      toast.success("Request updated");
      qc.invalidateQueries({ queryKey: ["admin"] });
      qc.invalidateQueries({ queryKey: ["discover"] });
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isApprove
              ? "Approve & create event"
              : isDup
                ? "Mark as duplicate"
                : action === "reject"
                  ? "Reject request"
                  : "Request more info"}
          </DialogTitle>
          <DialogDescription>{req.title}</DialogDescription>
        </DialogHeader>

        {(isApprove || isDup) && (
          <div className="rounded-md border border-border bg-background p-3 text-sm">
            <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5 text-warning" /> Likely matches
            </div>
            {dupQuery.isLoading && <p className="text-xs text-muted-foreground">Searching…</p>}
            {dupQuery.data && dupQuery.data.length === 0 && (
              <p className="text-xs text-muted-foreground">No obvious duplicates.</p>
            )}
            <ul className="space-y-1">
              {(dupQuery.data ?? []).map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between rounded border border-border px-2 py-1 text-xs"
                >
                  <span className="truncate">
                    {m.title} · {m.performer ?? "—"} · {new Date(m.starts_at).toLocaleDateString()}
                    {m.venue && (
                      <>
                        {" "}
                        · {m.venue.name}, {m.venue.city}
                      </>
                    )}
                  </span>
                  {isDup && (
                    <Button
                      size="sm"
                      variant={linkEventId === m.id ? "default" : "ghost"}
                      onClick={() => setLinkEventId(m.id)}
                    >
                      {linkEventId === m.id ? "Selected" : "Select"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {isApprove && (
          <div className="space-y-2">
            <div>
              <label className="text-xs uppercase tracking-widest text-muted-foreground">
                Category
              </label>
              <Input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="concert, sports, theater, other"
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-widest text-muted-foreground">
                Venue timezone (IANA)
              </label>
              <Input
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="America/Los_Angeles"
              />
            </div>
          </div>
        )}

        {reasonRequired && (
          <div>
            <label className="text-xs uppercase tracking-widest text-muted-foreground">
              Message to requester <span className="text-destructive">*</span>
            </label>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        <div>
          <label className="text-xs uppercase tracking-widest text-muted-foreground">
            Private staff note
          </label>
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy}
            variant={action === "reject" ? "destructive" : "default"}
            onClick={submit}
          >
            <Check className="mr-1 h-4 w-4" /> Confirm
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
