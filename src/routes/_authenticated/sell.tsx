import { isAllowedDeliveryMethod } from "@/lib/delivery-policy";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FileText,
  Loader2,
  PlusSquare,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { calculateFees } from "@/lib/fees";
import { formatCurrency, formatEventDate } from "@/lib/format";
import {
  listingEvidenceQuery,
  sellerListingQuery,
  sellerListingsQuery,
  searchSellEvents,
  type EventSuggestion,
  type SellerListing,
} from "@/lib/sell-queries";
import {
  cancelListing,
  createDraftListing,
  createEventRequest,
  deleteEvidence,
  submitListing,
  updateDraftListing,
  uploadEvidence,
  MAX_EVIDENCE_MB,
} from "@/lib/sell-mutations";

const searchSchema = z.object({
  draft: z.string().optional(),
  step: z.coerce.number().int().min(1).max(6).optional(),
});

export const Route = createFileRoute("/_authenticated/sell")({
  head: () => ({ meta: [{ title: "Sell a Ticket — Jam-on-Tickets" }] }),
  validateSearch: zodValidator(searchSchema),
  component: SellRoute,
});

function SellRoute() {
  const { draft, step } = Route.useSearch();
  if (!draft) return <StartScreen />;
  return <Wizard listingId={draft} step={step ?? 1} />;
}

// ---------------- Start screen ----------------

function StartScreen() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: mine } = useQuery(sellerListingsQuery());
  const drafts = (mine ?? []).filter((l) => l.status === "draft" || l.status === "rejected");

  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-3xl">
        <h1 className="font-display text-5xl">Sell a Ticket</h1>
        <p className="mt-2 text-muted-foreground">
          Pick an event to start a new listing, or resume a draft.
        </p>

        <EventPicker
          onPick={async (ev) => {
            try {
              const created = await createDraftListing(ev.id);
              qc.invalidateQueries({ queryKey: ["seller"] });
              navigate({ to: "/sell", search: { draft: created.id, step: 2 } });
            } catch (e) {
              // Database errors are plain objects (not Error instances) — surface their message.
              const msg =
                e && typeof e === "object" && "message" in e && typeof e.message === "string"
                  ? e.message
                  : "Unknown error";
              toast.error(`Could not create draft: ${msg}`);
            }
          }}
        />

        {drafts.length > 0 && (
          <section className="mt-10">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-widest text-muted-foreground">
              Resume a draft
            </h2>
            <ul className="space-y-2">
              {drafts.map((l) => (
                <li key={l.id}>
                  <Link
                    to="/sell"
                    search={{ draft: l.id, step: 2 }}
                    className="flex items-center justify-between rounded-xl border border-border bg-card p-4 hover:border-primary/50"
                  >
                    <div>
                      <div className="font-semibold">{l.event?.title ?? "Untitled event"}</div>
                      <div className="text-xs text-muted-foreground">
                        {l.event ? formatEventDate(l.event.starts_at, l.event.venue?.timezone) : ""}
                        {l.status === "rejected" && (
                          <span className="ml-2 rounded-sm bg-destructive/20 px-1.5 py-0.5 text-destructive">
                            Rejected — edit &amp; resubmit
                          </span>
                        )}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-10">
          <Link to="/my-listings" className="text-sm text-primary underline">
            View all my listings →
          </Link>
        </div>
      </div>
    </div>
  );
}

function EventPicker({ onPick }: { onPick: (ev: EventSuggestion) => void }) {
  const [q, setQ] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["sell-event-search", q],
    queryFn: () => searchSellEvents(q),
    staleTime: 30_000,
  });

  return (
    <div className="mt-8 rounded-2xl border border-border bg-card p-5">
      <Label htmlFor="ev-search" className="text-sm font-semibold">
        Find your event
      </Label>
      <div className="relative mt-2">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="ev-search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by performer, event, or venue"
          className="pl-9"
        />
      </div>

      <ul className="mt-4 max-h-80 divide-y divide-border overflow-auto">
        {isLoading && <li className="p-3 text-sm text-muted-foreground">Loading…</li>}
        {!isLoading && (data ?? []).length === 0 && (
          <li className="p-3 text-sm text-muted-foreground">
            No events matched. Request one below.
          </li>
        )}
        {(data ?? []).map((ev) => (
          <li key={ev.id}>
            <button
              type="button"
              onClick={() => onPick(ev)}
              className="flex w-full items-center justify-between gap-4 p-3 text-left hover:bg-muted"
            >
              <div>
                <div className="font-medium">{ev.title}</div>
                <div className="text-xs text-muted-foreground">
                  {formatEventDate(ev.starts_at)}
                  {ev.venue ? ` · ${ev.venue.name}, ${ev.venue.city}` : ""}
                </div>
              </div>
              <PlusSquare className="h-4 w-4 text-primary" />
            </button>
          </li>
        ))}
      </ul>

      <RequestEventDialog />
    </div>
  );
}

function RequestEventDialog() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    title: "",
    performer: "",
    venue_name: "",
    city: "",
    starts_at: "",
    external_url: "",
    notes: "",
  });
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!f.title.trim()) return toast.error("Event title is required");
    setBusy(true);
    try {
      await createEventRequest({
        title: f.title,
        performer: f.performer || undefined,
        venue_name: f.venue_name || undefined,
        city: f.city || undefined,
        starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : undefined,
        external_url: f.external_url || undefined,
        notes: f.notes || undefined,
      });
      toast.success("Event request submitted — moderators will review it.");
      setOpen(false);
      setF({
        title: "",
        performer: "",
        venue_name: "",
        city: "",
        starts_at: "",
        external_url: "",
        notes: "",
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not submit request");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className="mt-4 text-sm text-primary underline">
          Can't find your event? Request it →
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request a new event</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Event title *">
            <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          <Field label="Performer / headliner">
            <Input
              value={f.performer}
              onChange={(e) => setF({ ...f, performer: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Venue">
              <Input
                value={f.venue_name}
                onChange={(e) => setF({ ...f, venue_name: e.target.value })}
              />
            </Field>
            <Field label="City">
              <Input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
            </Field>
          </div>
          <Field label="Date &amp; time">
            <Input
              type="datetime-local"
              value={f.starts_at}
              onChange={(e) => setF({ ...f, starts_at: e.target.value })}
            />
          </Field>
          <Field label="Link (official page)">
            <Input
              value={f.external_url}
              onChange={(e) => setF({ ...f, external_url: e.target.value })}
              placeholder="https://…"
            />
          </Field>
          <Field label="Notes">
            <Textarea
              rows={3}
              value={f.notes}
              onChange={(e) => setF({ ...f, notes: e.target.value })}
            />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? "Submitting…" : "Submit request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Wizard ----------------

const STEPS = [
  { n: 1, label: "Event" },
  { n: 2, label: "Ticket details" },
  { n: 3, label: "Delivery" },
  { n: 4, label: "Evidence" },
  { n: 5, label: "Pricing" },
  { n: 6, label: "Review" },
] as const;

function Wizard({ listingId, step }: { listingId: string; step: number }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: listing, isLoading, error } = useQuery(sellerListingQuery(listingId));

  const goStep = (n: number) => navigate({ to: "/sell", search: { draft: listingId, step: n } });

  if (isLoading)
    return <div className="container-page py-16 text-muted-foreground">Loading draft…</div>;
  if (error || !listing) {
    return (
      <div className="container-page py-16">
        <p className="text-muted-foreground">Draft not found or no longer available.</p>
        <Button asChild className="mt-4">
          <Link to="/sell">Start over</Link>
        </Button>
      </div>
    );
  }

  const readOnly = listing.status !== "draft" && listing.status !== "rejected";

  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-3xl">
        <Link
          to="/sell"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>
        <h1 className="mt-2 font-display text-4xl">List a ticket</h1>
        <p className="mt-1 text-sm text-muted-foreground">{listing.event?.title}</p>

        {listing.status === "rejected" && listing.moderation_reason && (
          <div className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
            <div className="font-semibold text-destructive">Listing rejected</div>
            <div className="mt-1 text-destructive/80">{listing.moderation_reason}</div>
          </div>
        )}
        {listing.status === "pending_review" && (
          <div className="mt-4 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
            Awaiting moderator review. You'll be notified once it's approved or rejected.
          </div>
        )}

        <Stepper current={step} onGo={goStep} disabled={readOnly} />

        <div className="mt-6">
          {step === 1 && <Step1Event listing={listing} onNext={() => goStep(2)} />}
          {step === 2 && (
            <Step2Ticket listing={listing} readOnly={readOnly} onNext={() => goStep(3)} qc={qc} />
          )}
          {step === 3 && (
            <Step3Delivery listing={listing} readOnly={readOnly} onNext={() => goStep(4)} qc={qc} />
          )}
          {step === 4 && (
            <Step4Evidence listing={listing} readOnly={readOnly} onNext={() => goStep(5)} />
          )}
          {step === 5 && (
            <Step5Pricing listing={listing} readOnly={readOnly} onNext={() => goStep(6)} qc={qc} />
          )}
          {step === 6 && <Step6Review listing={listing} readOnly={readOnly} />}
        </div>
      </div>
    </div>
  );
}

function Stepper({
  current,
  onGo,
  disabled,
}: {
  current: number;
  onGo: (n: number) => void;
  disabled?: boolean;
}) {
  return (
    <ol className="mt-6 flex flex-wrap gap-2 text-xs">
      {STEPS.map((s) => {
        const active = s.n === current;
        return (
          <li key={s.n}>
            <button
              type="button"
              onClick={() => !disabled && onGo(s.n)}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 ${active ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
            >
              <span
                className={`grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold ${active ? "bg-primary text-primary-foreground" : "bg-muted"}`}
              >
                {s.n}
              </span>
              {s.label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

// ---- Step 1: Event ----
function Step1Event({ listing, onNext }: { listing: SellerListing; onNext: () => void }) {
  return (
    <Card>
      <h2 className="text-lg font-semibold">Event</h2>
      <div className="mt-3 rounded-xl border border-border p-4">
        <div className="font-semibold">{listing.event?.title}</div>
        {listing.event && (
          <div className="mt-1 text-sm text-muted-foreground">
            {formatEventDate(listing.event.starts_at, listing.event.venue?.timezone)}
            {listing.event.venue && ` · ${listing.event.venue.name}, ${listing.event.venue.city}`}
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        To change the event, start a new draft from the Sell home screen.
      </p>
      <div className="mt-6 flex justify-end">
        <Button onClick={onNext}>
          Continue <ArrowRight className="ml-2 h-4 w-4" />
        </Button>
      </div>
    </Card>
  );
}

// ---- Step 2: Ticket details ----
function Step2Ticket({
  listing,
  readOnly,
  onNext,
  qc,
}: {
  listing: SellerListing;
  readOnly: boolean;
  onNext: () => void;
  qc: ReturnType<typeof useQueryClient>;
}) {
  const [f, setF] = useState({
    ticket_type: listing.ticket_type ?? "e-ticket",
    quantity_total: listing.quantity_total ?? 1,
    section: listing.section ?? "",
    row: listing.row ?? "",
    seat_start: listing.seat_start ?? "",
    seat_end: listing.seat_end ?? "",
    general_admission: listing.general_admission,
    accessibility_seating: listing.accessibility_seating,
    original_provider: listing.original_provider ?? "",
    restrictions: listing.restrictions ?? "",
    seller_notes: listing.seller_notes ?? "",
  });
  const [busy, setBusy] = useState(false);

  async function save(next: boolean) {
    if (readOnly) {
      if (next) onNext();
      return;
    }
    if (!f.ticket_type) return toast.error("Pick a ticket format");
    if (!Number.isInteger(f.quantity_total) || f.quantity_total < 1)
      return toast.error("Quantity must be at least 1");
    if (!f.general_admission && f.seat_start && f.seat_end && f.seat_start > f.seat_end)
      return toast.error("Seat start must be ≤ seat end");
    setBusy(true);
    try {
      await updateDraftListing(listing.id, {
        ticket_type: f.ticket_type,
        quantity_total: f.quantity_total,
        section: f.general_admission ? null : f.section || null,
        row: f.general_admission ? null : f.row || null,
        seat_start: f.general_admission ? null : f.seat_start || null,
        seat_end: f.general_admission ? null : f.seat_end || null,
        general_admission: f.general_admission,
        accessibility_seating: f.accessibility_seating,
        original_provider: f.original_provider || null,
        restrictions: f.restrictions || null,
        seller_notes: f.seller_notes || null,
      });
      qc.invalidateQueries({ queryKey: ["seller"] });
      if (next) onNext();
      else toast.success("Saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Ticket details</h2>
      <div className="mt-4 grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ticket format">
            <Select
              value={f.ticket_type}
              onValueChange={(v) => setF({ ...f, ticket_type: v })}
              disabled={readOnly}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="e-ticket">E-Ticket (PDF)</SelectItem>
                <SelectItem value="mobile">Mobile transfer</SelectItem>
                <SelectItem value="hard_ticket">Hard ticket</SelectItem>
                <SelectItem value="will_call">Will Call</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Quantity">
            <Input
              type="number"
              min={1}
              max={20}
              value={f.quantity_total}
              onChange={(e) => setF({ ...f, quantity_total: Number(e.target.value) })}
              disabled={readOnly}
            />
          </Field>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={f.general_admission}
            onCheckedChange={(v) => setF({ ...f, general_admission: !!v })}
            disabled={readOnly}
          />
          General admission (no assigned seats)
        </label>

        {!f.general_admission && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Field label="Section">
              <Input
                value={f.section}
                onChange={(e) => setF({ ...f, section: e.target.value })}
                disabled={readOnly}
              />
            </Field>
            <Field label="Row">
              <Input
                value={f.row}
                onChange={(e) => setF({ ...f, row: e.target.value })}
                disabled={readOnly}
              />
            </Field>
            <Field label="Seat start">
              <Input
                value={f.seat_start}
                onChange={(e) => setF({ ...f, seat_start: e.target.value })}
                disabled={readOnly}
              />
            </Field>
            <Field label="Seat end">
              <Input
                value={f.seat_end}
                onChange={(e) => setF({ ...f, seat_end: e.target.value })}
                disabled={readOnly}
              />
            </Field>
          </div>
        )}

        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={f.accessibility_seating}
            onCheckedChange={(v) => setF({ ...f, accessibility_seating: !!v })}
            disabled={readOnly}
          />
          Accessibility seating
        </label>

        <Field label="Original provider (Ticketmaster, AXS, etc.)">
          <Input
            value={f.original_provider}
            onChange={(e) => setF({ ...f, original_provider: e.target.value })}
            disabled={readOnly}
          />
        </Field>
        <Field label="Restrictions (age limit, ID required, etc.)">
          <Textarea
            rows={2}
            value={f.restrictions}
            onChange={(e) => setF({ ...f, restrictions: e.target.value })}
            disabled={readOnly}
          />
        </Field>
        <Field label="Notes for buyer (optional)">
          <Textarea
            rows={2}
            value={f.seller_notes}
            onChange={(e) => setF({ ...f, seller_notes: e.target.value })}
            disabled={readOnly}
          />
        </Field>
      </div>

      <StepFooter
        busy={busy}
        readOnly={readOnly}
        onSave={() => save(false)}
        onNext={() => save(true)}
      />
    </Card>
  );
}

// ---- Step 3: Delivery ----
function Step3Delivery({
  listing,
  readOnly,
  onNext,
  qc,
}: {
  listing: SellerListing;
  readOnly: boolean;
  onNext: () => void;
  qc: ReturnType<typeof useQueryClient>;
}) {
  const legacyMethod = !isAllowedDeliveryMethod(listing.delivery_method);
  const [busy, setBusy] = useState(false);

  async function save(next: boolean) {
    if (readOnly) {
      if (next) onNext();
      return;
    }
    setBusy(true);
    try {
      await updateDraftListing(listing.id, {
        delivery_method: "mobile_transfer",
        instant_delivery: false,
      });
      qc.invalidateQueries({ queryKey: ["seller"] });
      if (next) onNext();
      else toast.success("Saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Delivery</h2>
      <div className="mt-4 rounded-xl border border-primary bg-primary/5 p-3">
        <div className="font-medium">Digital ticket transfer</div>
        <div className="text-xs text-muted-foreground">
          Tickets are transferred digitally to the buyer only after their payment is confirmed in
          escrow. In-person hand-offs, PDFs and screenshots are not accepted.
        </div>
      </div>
      {legacyMethod && !readOnly && (
        <p className="mt-3 text-xs text-warning">
          This draft used a delivery method we no longer support. Saving switches it to digital
          ticket transfer.
        </p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Buying is paused until automatic ticket transfer is connected, so buyers are never charged
        for tickets we can't deliver.
      </p>
      <StepFooter
        busy={busy}
        readOnly={readOnly}
        onSave={() => save(false)}
        onNext={() => save(true)}
      />
    </Card>
  );
}

// ---- Step 4: Evidence ----
function Step4Evidence({
  listing,
  readOnly,
  onNext,
}: {
  listing: SellerListing;
  readOnly: boolean;
  onNext: () => void;
}) {
  const qc = useQueryClient();
  const { data: files } = useQuery(listingEvidenceQuery(listing.id));
  const [busy, setBusy] = useState(false);

  async function onFiles(list: FileList | null) {
    if (!list || list.length === 0 || readOnly) return;
    setBusy(true);
    try {
      for (const f of Array.from(list)) await uploadEvidence(listing.id, f);
      qc.invalidateQueries({ queryKey: ["seller", "evidence", listing.id] });
      toast.success("Uploaded");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, path: string) {
    try {
      await deleteEvidence(id, path);
      qc.invalidateQueries({ queryKey: ["seller", "evidence", listing.id] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Ownership evidence</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Upload a screenshot or PDF proving you own these tickets (order confirmation, ticket app
        screen, PDF). Files are stored privately and only shared with our review team.
      </p>

      <label
        className={`mt-4 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-8 text-center ${readOnly ? "border-border/50 opacity-60" : "border-border hover:border-primary"} cursor-pointer`}
      >
        <Upload className="h-6 w-6 text-muted-foreground" />
        <div className="text-sm">Click to upload (PNG, JPG, PDF · max {MAX_EVIDENCE_MB}MB)</div>
        <input
          type="file"
          className="hidden"
          multiple
          accept="image/*,application/pdf"
          onChange={(e) => onFiles(e.target.files)}
          disabled={readOnly || busy}
        />
      </label>

      <ul className="mt-4 space-y-2">
        {(files ?? []).map((f) => (
          <li
            key={f.id}
            className="flex items-center justify-between rounded-lg border border-border p-3 text-sm"
          >
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-muted-foreground" />
              <span className="truncate">{f.storage_path.split("/").pop()}</span>
              <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-widest">
                {f.review_status}
              </span>
            </div>
            {!readOnly && (
              <button
                onClick={() => remove(f.id, f.storage_path)}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </li>
        ))}
        {(files ?? []).length === 0 && (
          <li className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
            No files yet.
          </li>
        )}
      </ul>

      <StepFooter
        busy={busy}
        readOnly={readOnly}
        onSave={() => toast.success("Saved")}
        onNext={() => {
          if ((files ?? []).length === 0)
            return toast.error("Upload at least one evidence file before continuing");
          onNext();
        }}
      />
    </Card>
  );
}

// ---- Step 5: Pricing ----
function Step5Pricing({
  listing,
  readOnly,
  onNext,
  qc,
}: {
  listing: SellerListing;
  readOnly: boolean;
  onNext: () => void;
  qc: ReturnType<typeof useQueryClient>;
}) {
  const [price, setPrice] = useState<string>(String(listing.price_per_ticket ?? 0));
  const [currency, setCurrency] = useState<string>(listing.currency ?? "USD");
  const [busy, setBusy] = useState(false);
  const priceNum = Number(price) || 0;
  const quote = useMemo(
    () => calculateFees({ pricePerTicket: priceNum, quantity: listing.quantity_total || 1 }),
    [priceNum, listing.quantity_total],
  );

  async function save(next: boolean) {
    if (readOnly) {
      if (next) onNext();
      return;
    }
    if (priceNum < 0) return toast.error("Price cannot be negative");
    setBusy(true);
    try {
      await updateDraftListing(listing.id, { price_per_ticket: priceNum, currency });
      qc.invalidateQueries({ queryKey: ["seller"] });
      if (next) onNext();
      else toast.success("Saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Pricing</h2>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Field label="Price per ticket">
          <Input
            type="number"
            min={0}
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            disabled={readOnly}
          />
        </Field>
        <Field label="Currency">
          <Select value={currency} onValueChange={setCurrency} disabled={readOnly}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {["USD", "EUR", "GBP", "CAD", "AUD"].map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="mt-6 rounded-xl border border-border bg-muted/40 p-4 text-sm">
        <Row label="Subtotal" value={formatCurrency(quote.subtotal, currency)} />
        <Row
          label={`Seller fee (${(quote.settings.sellerPct * 100).toFixed(0)}%)`}
          value={`− ${formatCurrency(quote.sellerFee, currency)}`}
        />
        <div className="my-2 h-px bg-border" />
        <Row label="You receive" value={formatCurrency(quote.sellerProceeds, currency)} bold />
        <Row label="Buyer pays" value={formatCurrency(quote.buyerTotal, currency)} muted />
        <p className="mt-2 text-[11px] text-muted-foreground">
          Fees are charged only when your tickets sell.
        </p>
      </div>

      <StepFooter
        busy={busy}
        readOnly={readOnly}
        onSave={() => save(false)}
        onNext={() => save(true)}
      />
    </Card>
  );
}

function Row({
  label,
  value,
  bold,
  muted,
}: {
  label: string;
  value: string;
  bold?: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className={`flex justify-between ${bold ? "font-semibold" : ""} ${muted ? "text-muted-foreground" : ""}`}
    >
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

// ---- Step 6: Review ----
function Step6Review({ listing, readOnly }: { listing: SellerListing; readOnly: boolean }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: files } = useQuery(listingEvidenceQuery(listing.id));
  const [cert, setCert] = useState(false);
  const [busy, setBusy] = useState(false);

  const missing: string[] = [];
  if (!listing.ticket_type) missing.push("Ticket format");
  if (!listing.delivery_method) missing.push("Delivery method");
  if ((listing.price_per_ticket ?? 0) < 0) missing.push("Price");
  if (!listing.quantity_total || listing.quantity_total < 1) missing.push("Quantity");
  if ((files ?? []).length === 0) missing.push("Ownership evidence");

  async function submit() {
    if (missing.length) return toast.error(`Missing: ${missing.join(", ")}`);
    if (!cert) return toast.error("Please confirm the certification");
    setBusy(true);
    try {
      await submitListing(listing.id);
      qc.invalidateQueries({ queryKey: ["seller"] });
      toast.success("Submitted for review!");
      navigate({ to: "/my-listings" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setBusy(false);
    }
  }

  const quote = calculateFees({
    pricePerTicket: Number(listing.price_per_ticket) || 0,
    quantity: listing.quantity_total || 1,
  });

  return (
    <Card>
      <h2 className="text-lg font-semibold">Review &amp; submit</h2>

      <dl className="mt-4 grid gap-3 text-sm">
        <Kv k="Event" v={listing.event?.title ?? "—"} />
        <Kv k="Quantity" v={String(listing.quantity_total)} />
        <Kv
          k="Seats"
          v={
            listing.general_admission
              ? "General admission"
              : `${listing.section ?? "—"} · Row ${listing.row ?? "—"} · Seats ${listing.seat_start ?? "—"}–${listing.seat_end ?? "—"}`
          }
        />
        <Kv k="Format" v={listing.ticket_type ?? "—"} />
        <Kv k="Delivery" v={(listing.delivery_method ?? "—").replace("_", " ")} />
        <Kv
          k="Price"
          v={`${formatCurrency(Number(listing.price_per_ticket), listing.currency)} · You receive ${formatCurrency(quote.sellerProceeds, listing.currency)}`}
        />
        <Kv k="Evidence" v={`${(files ?? []).length} file(s)`} />
      </dl>

      {missing.length > 0 && (
        <div className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          Missing: {missing.join(", ")}
        </div>
      )}

      <label className="mt-6 flex items-start gap-2 text-sm">
        <Checkbox checked={cert} onCheckedChange={(v) => setCert(!!v)} disabled={readOnly} />
        <span>
          I certify I legally own these tickets, they have not been listed or sold elsewhere, and I
          will transfer them promptly once payment is escrowed.
        </span>
      </label>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <CancelButton listingId={listing.id} status={listing.status} />
        <Button disabled={busy || readOnly || missing.length > 0} onClick={submit}>
          {busy ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Check className="mr-2 h-4 w-4" />
          )}
          Submit for review
        </Button>
      </div>
    </Card>
  );
}

function CancelButton({ listingId, status }: { listingId: string; status: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  if (!["draft", "pending_review", "active"].includes(status)) return null;
  return (
    <Button
      variant="ghost"
      className="text-destructive"
      onClick={async () => {
        if (!confirm("Cancel this listing?")) return;
        try {
          await cancelListing(listingId);
          qc.invalidateQueries({ queryKey: ["seller"] });
          toast.success("Listing cancelled");
          navigate({ to: "/my-listings" });
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Cancel failed");
        }
      }}
    >
      <X className="mr-2 h-4 w-4" /> Cancel listing
    </Button>
  );
}

// ---------------- shared bits ----------------
function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-border bg-card p-6">{children}</div>;
}
function Field({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <Label className="text-xs uppercase tracking-widest text-muted-foreground">{label}</Label>
      <div className="mt-1">{children}</div>
    </div>
  );
}
function Kv({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between border-b border-border/60 pb-2 last:border-none">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right font-medium">{v}</dd>
    </div>
  );
}
function StepFooter({
  busy,
  readOnly,
  onSave,
  onNext,
}: {
  busy: boolean;
  readOnly: boolean;
  onSave: () => void;
  onNext: () => void;
}) {
  return (
    <div className="mt-6 flex items-center justify-between">
      <Button variant="ghost" onClick={onSave} disabled={busy || readOnly}>
        Save draft
      </Button>
      <Button onClick={onNext} disabled={busy}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Continue <ArrowRight className="ml-2 h-4 w-4" />
      </Button>
    </div>
  );
}
