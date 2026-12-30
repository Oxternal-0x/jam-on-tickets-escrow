import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Gavel, Paperclip, ShieldCheck, X } from "lucide-react";
import {
  DESIRED_OUTCOMES,
  DISPUTE_CATEGORIES,
  DISPUTE_EVIDENCE_ALLOWED,
  DISPUTE_EVIDENCE_MAX,
  disputesForTxQuery,
  openDispute,
  signDisputeEvidence,
  uploadDisputeEvidence,
  type DisputeEvidence,
  type DisputeRow,
} from "@/lib/disputes";
import type { TransactionRow } from "@/lib/transaction-queries";
import { formatCurrency } from "@/lib/format";
import { Button } from "@/components/ui/button";

const STATUS_LABEL: Record<DisputeRow["status"], string> = {
  open: "Open",
  under_review: "Under review",
  resolved_buyer: "Resolved — buyer favored",
  resolved_seller: "Resolved — seller favored",
  cancelled: "Cancelled",
};

const STATUS_TONE: Record<DisputeRow["status"], string> = {
  open: "bg-destructive/15 text-destructive",
  under_review: "bg-warning/15 text-warning",
  resolved_buyer: "bg-success/15 text-success",
  resolved_seller: "bg-primary/15 text-primary",
  cancelled: "bg-muted text-muted-foreground",
};

type Props = { tx: TransactionRow; perspective: "buyer" | "seller" | "other" };

export function DisputePanel({ tx, perspective }: Props) {
  const { data: disputes } = useSuspenseQuery(disputesForTxQuery(tx.id));
  const active = disputes.find((d) => d.status === "open" || d.status === "under_review");
  const canOpen =
    (perspective === "buyer" || perspective === "seller") &&
    !active &&
    [
      "funds_protected",
      "awaiting_delivery",
      "delivered",
      "buyer_review_period",
      "completed",
    ].includes(tx.status);

  return (
    <div className="space-y-4">
      {disputes.length === 0 && !canOpen && perspective !== "other" && (
        <div className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          Disputes can be opened once funds are protected.
        </div>
      )}
      {disputes.map((d) => (
        <DisputeCard key={d.id} dispute={d} tx={tx} />
      ))}
      {canOpen && <OpenDisputeForm tx={tx} />}
    </div>
  );
}

function DisputeCard({ dispute, tx }: { dispute: DisputeRow; tx: TransactionRow }) {
  return (
    <article className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest ${STATUS_TONE[dispute.status]}`}
        >
          <Gavel className="mr-1 inline h-3 w-3" />
          {STATUS_LABEL[dispute.status]}
        </span>
        <span className="text-xs text-muted-foreground">
          Opened {new Date(dispute.opened_at).toLocaleString()}
        </span>
      </div>
      <h3 className="mt-2 text-base font-semibold">{dispute.reason}</h3>
      <div className="mt-1 text-xs text-muted-foreground">
        {DISPUTE_CATEGORIES.find((c) => c.id === dispute.category)?.label ?? dispute.category}
        {dispute.desired_outcome &&
          ` · Wants ${DESIRED_OUTCOMES.find((o) => o.id === dispute.desired_outcome)?.label ?? dispute.desired_outcome}`}
        {dispute.requested_amount != null &&
          ` · ${formatCurrency(Number(dispute.requested_amount), tx.currency)}`}
      </div>
      {dispute.description && (
        <p className="mt-3 whitespace-pre-wrap text-sm">{dispute.description}</p>
      )}
      {dispute.evidence?.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Evidence
          </div>
          <ul className="mt-2 grid gap-1 text-sm">
            {dispute.evidence.map((f) => (
              <li key={f.path}>
                <EvidenceLink evidence={f} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {dispute.resolved_at && (
        <div className="mt-4 rounded-lg border border-dashed border-border p-3 text-sm">
          <div className="font-semibold">Resolution</div>
          <div className="text-xs text-muted-foreground">
            {dispute.resolution_type?.replace(/_/g, " ")}
            {dispute.refund_amount != null &&
              Number(dispute.refund_amount) > 0 &&
              ` · Refund ${formatCurrency(Number(dispute.refund_amount), tx.currency)}`}
          </div>
          {dispute.resolution && <p className="mt-2 whitespace-pre-wrap">{dispute.resolution}</p>}
        </div>
      )}
    </article>
  );
}

function EvidenceLink({ evidence }: { evidence: DisputeEvidence }) {
  const open = async () => {
    try {
      window.open(await signDisputeEvidence(evidence.path), "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <button onClick={open} className="inline-flex items-center gap-2 text-primary underline">
      <Paperclip className="h-3.5 w-3.5" /> {evidence.name}
      <span className="text-xs text-muted-foreground">({Math.round(evidence.size / 1024)} KB)</span>
    </button>
  );
}

function OpenDisputeForm({ tx }: { tx: TransactionRow }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<string>(DISPUTE_CATEGORIES[0].id);
  const [reason, setReason] = useState("");
  const [description, setDescription] = useState("");
  const [outcome, setOutcome] = useState<string>(DESIRED_OUTCOMES[0].id);
  const [amount, setAmount] = useState<string>("");
  const [files, setFiles] = useState<DisputeEvidence[]>([]);
  const [uploading, setUploading] = useState(false);

  const submit = useMutation({
    mutationFn: async () => {
      const requestedAmount =
        outcome === "partial_refund" && amount ? Math.max(0, Number(amount)) : undefined;
      return openDispute({
        transactionId: tx.id,
        category,
        reason,
        description,
        desiredOutcome: outcome,
        requestedAmount,
        evidence: files,
      });
    },
    onSuccess: async () => {
      toast.success("Dispute opened — staff will review");
      setOpen(false);
      setReason("");
      setDescription("");
      setFiles([]);
      setAmount("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["disputes", "tx", tx.id] }),
        qc.invalidateQueries({ queryKey: ["transactions"] }),
      ]);
    },
    onError: (e: Error) => toast.error(e.message || "Failed to open dispute"),
  });

  const upload = async (fileList: FileList | null) => {
    if (!fileList) return;
    if (files.length + fileList.length > 6) return toast.error("Maximum 6 files");
    setUploading(true);
    try {
      const uploaded: DisputeEvidence[] = [];
      for (const f of Array.from(fileList)) {
        if (!DISPUTE_EVIDENCE_ALLOWED.has(f.type)) {
          toast.error(`${f.name}: unsupported`);
          continue;
        }
        if (f.size > DISPUTE_EVIDENCE_MAX) {
          toast.error(`${f.name}: exceeds 5 MB`);
          continue;
        }
        uploaded.push(await uploadDisputeEvidence("draft", f));
      }
      setFiles((prev) => [...prev, ...uploaded]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  if (!open) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 text-primary" />
          <div className="flex-1">
            <h3 className="text-sm font-semibold">Something wrong?</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Open a dispute to freeze the transaction and bring staff in. Try messaging first.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            Open dispute
          </Button>
        </div>
      </div>
    );
  }

  const canSubmit =
    !submit.isPending && reason.trim().length >= 3 && description.trim().length >= 20;

  return (
    <form
      className="space-y-4 rounded-2xl border border-border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) submit.mutate();
      }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <AlertTriangle className="h-4 w-4 text-warning" /> Open a dispute
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          Cancel
        </button>
      </div>

      <label className="block text-sm">
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Category
        </span>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
        >
          {DISPUTE_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-sm">
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Short summary
        </span>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={140}
          placeholder="e.g. Barcode does not scan at venue"
          className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
        />
      </label>

      <label className="block text-sm">
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          What happened? (min 20 chars)
        </span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={5}
          maxLength={4000}
          className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
        />
        <span className="mt-1 block text-right text-[11px] text-muted-foreground">
          {description.length}/4000
        </span>
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Desired outcome
          </span>
          <select
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
          >
            {DESIRED_OUTCOMES.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {outcome === "partial_refund" && (
          <label className="block text-sm">
            <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Refund amount ({tx.currency})
            </span>
            <input
              type="number"
              step="0.01"
              min="0"
              max={String(tx.total)}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
        )}
      </div>

      <div>
        <div className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Evidence (optional)
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Screenshots or PDFs up to 5 MB. Never upload sensitive personal data.
        </p>
        <div className="mt-2 flex items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm hover:bg-muted">
            <Paperclip className="h-4 w-4" /> Add files
            <input
              type="file"
              className="hidden"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => {
                void upload(e.target.files);
                e.target.value = "";
              }}
              disabled={uploading}
            />
          </label>
          {uploading && <span className="text-xs text-muted-foreground">Uploading…</span>}
        </div>
        {files.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {files.map((f, i) => (
              <li
                key={f.path}
                className="flex items-center justify-between rounded-lg border border-border px-3 py-1.5"
              >
                <span className="truncate">
                  {f.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    ({Math.round(f.size / 1024)} KB)
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((_, x) => x !== i))}
                  aria-label="Remove"
                >
                  <X className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {submit.isPending ? "Submitting…" : "Submit dispute"}
        </Button>
      </div>
    </form>
  );
}
