import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  X,
  HelpCircle,
  ShieldOff,
  FileText,
  Download,
  ShieldCheck,
} from "lucide-react";
import { modListingDetailQuery, getEvidenceSignedUrl, type EvidenceRow } from "@/lib/admin-queries";
import {
  moderateListing,
  setEvidenceReview,
  type ListingAction,
  type EvidenceReview,
} from "@/lib/admin-mutations";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency, formatEventDate } from "@/lib/format";
import { calculateFees } from "@/lib/fees";
import { useStaffRole } from "@/hooks/useStaffRole";

export const Route = createFileRoute("/_authenticated/admin/listings/$listingId")({
  component: ListingDetail,
});

function ListingDetail() {
  const { listingId } = Route.useParams();
  const { data: l, isLoading, isError, refetch } = useQuery(modListingDetailQuery(listingId));
  const [action, setAction] = useState<ListingAction | null>(null);
  const qc = useQueryClient();
  const navigate = useNavigate();

  if (isLoading)
    return (
      <div className="rounded-xl border border-border bg-card p-10 text-muted-foreground">
        Loading listing…
      </div>
    );
  if (isError || !l)
    return (
      <div className="rounded-xl border border-destructive/50 bg-destructive/10 p-6">
        <p className="text-destructive">Failed to load listing.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    );

  const fees = calculateFees({
    pricePerTicket: Number(l.price_per_ticket),
    quantity: l.quantity_total,
    currency: l.currency,
  });
  const isTerminal = ["cancelled", "expired", "sold"].includes(l.status);

  async function runAction(a: ListingAction, reason: string, staffNotes: string) {
    try {
      await moderateListing({
        listingId,
        action: a,
        reason: reason || null,
        staffNotes: staffNotes || null,
      });
      toast.success(`Listing ${a.replace("_", " ")}d`);
      setAction(null);
      qc.invalidateQueries({ queryKey: ["admin"] });
      qc.invalidateQueries({ queryKey: ["seller"] });
      qc.invalidateQueries({ queryKey: ["discover"] });
      refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Action failed");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/admin/listings">
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to queue
          </Link>
        </Button>
      </div>

      <div className="rounded-2xl border border-border bg-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-widest text-muted-foreground">
              Listing {l.id.slice(0, 8)}
            </div>
            <h2 className="mt-1 font-display text-3xl">{l.event?.title ?? "Untitled event"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {l.event ? formatEventDate(l.event.starts_at, l.event.venue?.timezone) : "—"}
              {l.event?.venue && (
                <>
                  {" "}
                  · {l.event.venue.name}, {l.event.venue.city}
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusPill status={l.status} verification={l.verification_status} />
          </div>
        </div>

        {!isTerminal && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => setAction("approve")}
              disabled={l.status !== "pending_review"}
            >
              <Check className="mr-1.5 h-4 w-4" /> Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAction("request_info")}
              disabled={!["pending_review", "active"].includes(l.status)}
            >
              <HelpCircle className="mr-1.5 h-4 w-4" /> Request info
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAction("reject")}
              disabled={!["pending_review", "needs_info"].includes(l.status)}
            >
              <X className="mr-1.5 h-4 w-4" /> Reject
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setAction("suspend")}
              disabled={!["active", "pending_review", "needs_info"].includes(l.status)}
            >
              <ShieldOff className="mr-1.5 h-4 w-4" /> Suspend
            </Button>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section title="Ticket details">
            <Grid>
              <Field label="Format">{l.ticket_type ?? "—"}</Field>
              <Field label="Delivery">
                {l.delivery_method}
                {l.instant_delivery ? " · instant" : ""}
              </Field>
              <Field label="Quantity">
                {l.quantity_total} (avail {l.quantity_available})
              </Field>
              <Field label="Section">{l.section ?? "—"}</Field>
              <Field label="Row">{l.row ?? "—"}</Field>
              <Field label="Seats">
                {l.seat_start ?? "—"}
                {l.seat_end ? ` – ${l.seat_end}` : ""}
              </Field>
              <Field label="GA">{l.general_admission ? "Yes" : "No"}</Field>
              <Field label="Accessibility">{l.accessibility_seating ? "Yes" : "No"}</Field>
              <Field label="Original provider">{l.original_provider ?? "—"}</Field>
              <Field label="Restrictions" full>
                {l.restrictions ?? "—"}
              </Field>
              <Field label="Seller notes" full>
                {l.seller_notes ?? "—"}
              </Field>
            </Grid>
          </Section>

          <Section title="Price breakdown">
            <Grid>
              <Field label="Price per ticket">
                {formatCurrency(fees.pricePerTicket, l.currency)}
              </Field>
              <Field label="Subtotal">{formatCurrency(fees.subtotal, l.currency)}</Field>
              <Field label="Buyer fee">{formatCurrency(fees.buyerFee, l.currency)}</Field>
              <Field label="Buyer total">{formatCurrency(fees.buyerTotal, l.currency)}</Field>
              <Field label="Seller fee">{formatCurrency(fees.sellerFee, l.currency)}</Field>
              <Field label="Seller proceeds">
                {formatCurrency(fees.sellerProceeds, l.currency)}
              </Field>
            </Grid>
          </Section>

          <Section title={`Evidence (${l.evidence.length})`}>
            {l.evidence.length === 0 && (
              <p className="text-sm text-muted-foreground">No files uploaded.</p>
            )}
            <ul className="space-y-2">
              {l.evidence.map((ev) => (
                <EvidenceItem key={ev.id} ev={ev} onChanged={refetch} />
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted-foreground">
              Signed URLs expire in ~5 minutes. Do not share links off-platform.
            </p>
          </Section>

          <Section title="Audit history">
            {l.audit.length === 0 && (
              <p className="text-sm text-muted-foreground">No moderation activity yet.</p>
            )}
            <ul className="space-y-2">
              {l.audit.map((a) => (
                <li
                  key={a.id}
                  className="rounded-md border border-border bg-background p-3 text-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{a.action}</span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(a.created_at).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {a.actor?.display_name ?? "System"}
                    {typeof a.metadata?.reason === "string" && a.metadata.reason && (
                      <> · Reason: {a.metadata.reason as string}</>
                    )}
                    {typeof a.metadata?.previous_status === "string" && (
                      <>
                        {" "}
                        · {a.metadata.previous_status as string} → {a.metadata.new_status as string}
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Seller">
            <Grid>
              <Field label="Display name">{l.seller?.display_name ?? "—"}</Field>
              <Field label="Account age">
                {l.seller?.created_at
                  ? Math.floor(
                      (Date.now() - new Date(l.seller.created_at).getTime()) / 86_400_000,
                    ) + "d"
                  : "—"}
              </Field>
              <Field label="Prior rejected">{l.seller_stats.prior_rejected}</Field>
              <Field label="Prior suspended">{l.seller_stats.prior_suspended}</Field>
            </Grid>
          </Section>
          <Section title="Moderation state">
            <Grid>
              <Field label="Status">{l.status}</Field>
              <Field label="Verification">{l.verification_status}</Field>
              <Field label="Submitted">
                {l.submitted_at ? new Date(l.submitted_at).toLocaleString() : "—"}
              </Field>
              <Field label="Reviewed">
                {l.reviewed_at ? new Date(l.reviewed_at).toLocaleString() : "—"}
              </Field>
              <Field label="Public reason" full>
                {l.moderation_reason ?? "—"}
              </Field>
              <Field label="Staff note (private)" full>
                {l.staff_notes ?? "—"}
              </Field>
            </Grid>
          </Section>
        </div>
      </div>

      {action && (
        <ActionDialog
          action={action}
          onClose={() => setAction(null)}
          onSubmit={(reason, notes) => runAction(action, reason, notes)}
        />
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-widest text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}
function Grid({ children }: { children: React.ReactNode }) {
  return <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">{children}</dl>;
}
function Field({
  label,
  children,
  full,
}: {
  label: string;
  children: React.ReactNode;
  full?: boolean;
}) {
  return (
    <div className={full ? "sm:col-span-2" : ""}>
      <dt className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function StatusPill({ status, verification }: { status: string; verification: string }) {
  const label =
    status === "active" && verification === "approved" ? "Live" : status.replace("_", " ");
  return (
    <span className="rounded-sm bg-muted px-2 py-0.5 text-xs uppercase tracking-widest text-muted-foreground">
      {label}
    </span>
  );
}

function EvidenceItem({ ev, onChanged }: { ev: EvidenceRow; onChanged: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { isModerator } = useStaffRole();

  async function preview() {
    setBusy(true);
    try {
      const u = await getEvidenceSignedUrl(ev.storage_path);
      setUrl(u);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to preview");
    } finally {
      setBusy(false);
    }
  }

  async function mark(status: EvidenceReview) {
    if (!isModerator) return;
    try {
      await setEvidenceReview({ evidenceId: ev.id, status });
      toast.success("Evidence status updated");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
  }

  const isImage = (ev.file_type ?? "").startsWith("image/");
  const isPdf = ev.file_type === "application/pdf";
  return (
    <li className="rounded-md border border-border bg-background p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 text-sm">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span className="truncate">{ev.file_type ?? "Unknown"}</span>
            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-widest">
              {ev.review_status}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">
            Uploaded {new Date(ev.created_at).toLocaleString()}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={preview} disabled={busy}>
            Preview
          </Button>
          {url && (
            <a
              href={url}
              download
              className="inline-flex h-8 items-center rounded-md border border-border px-2 text-xs"
            >
              <Download className="mr-1 h-3 w-3" /> Download
            </a>
          )}
        </div>
      </div>
      {url && (
        <div className="mt-3 overflow-hidden rounded-md border border-border">
          {isImage && (
            <img
              src={url}
              alt="Evidence preview"
              className="max-h-96 w-full object-contain bg-black/40"
            />
          )}
          {isPdf && (
            <object
              data={url}
              type="application/pdf"
              className="h-96 w-full"
              aria-label="PDF preview"
            />
          )}
          {!isImage && !isPdf && (
            <div className="p-4 text-sm text-muted-foreground">
              Preview not available for this file type. Use the download link.
            </div>
          )}
        </div>
      )}
      {isModerator && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(["approved", "insufficient", "suspicious", "rejected"] as EvidenceReview[]).map((s) => (
            <Button
              key={s}
              size="sm"
              variant={ev.review_status === s ? "secondary" : "ghost"}
              onClick={() => mark(s)}
            >
              <ShieldCheck className="mr-1 h-3 w-3" /> {s}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

function ActionDialog({
  action,
  onClose,
  onSubmit,
}: {
  action: ListingAction;
  onClose: () => void;
  onSubmit: (reason: string, staffNotes: string) => void | Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const reasonRequired = action !== "approve";
  const titleMap: Record<ListingAction, string> = {
    approve: "Approve listing",
    reject: "Reject listing",
    request_info: "Request more information",
    suspend: "Suspend listing",
  };
  const bodyMap: Record<ListingAction, string> = {
    approve: "This will publish the listing to the marketplace.",
    reject: "The seller will see the rejection reason in their listings page.",
    request_info: "The seller will be notified and can edit + resubmit.",
    suspend: "The listing is immediately removed from public visibility.",
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{titleMap[action]}</DialogTitle>
          <DialogDescription>{bodyMap[action]}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {reasonRequired && (
            <div>
              <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                Message to seller <span className="text-destructive">*</span>
              </label>
              <Textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="What does the seller need to know?"
              />
            </div>
          )}
          <div>
            <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Private staff note
            </label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Not shown to the seller."
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || (reasonRequired && reason.trim().length === 0)}
            variant={
              action === "approve" ? "default" : action === "suspend" ? "destructive" : "default"
            }
            onClick={async () => {
              setBusy(true);
              try {
                await onSubmit(reason.trim(), notes.trim());
              } finally {
                setBusy(false);
              }
            }}
          >
            Confirm
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
