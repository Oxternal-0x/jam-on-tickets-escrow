import { useRef, useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, ExternalLink, FileCheck2, Loader2, ShieldCheck, Upload } from "lucide-react";
import {
  deliveryForTxQuery,
  startDelivery,
  uploadTicketFile,
  finalizeDelivery,
  recordExternalTransfer,
  markProviderTransferSent,
  accessDelivery,
  acceptDelivery,
  TICKET_ALLOWED_MIME,
  TICKET_MAX_BYTES,
} from "@/lib/delivery";
import type { TransactionRow } from "@/lib/transaction-queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Countdown } from "@/components/Countdown";

type Props = {
  tx: TransactionRow;
  perspective: "buyer" | "seller" | "other";
};

const FILE_METHODS = new Set(["pdf_release"]);
const EXTERNAL_METHODS = new Set(["mobile_transfer", "digital_transfer"]);

export function DeliveryPanel({ tx, perspective }: Props) {
  const qc = useQueryClient();
  const { data: delivery } = useSuspenseQuery(deliveryForTxQuery(tx.id));
  const method = tx.listing?.delivery_method ?? "pdf_release";
  const isFileMethod = FILE_METHODS.has(method);
  const isExternal = EXTERNAL_METHODS.has(method);

  const isAwaitingDelivery = tx.status === "awaiting_delivery";
  const isReviewPeriod = tx.status === "buyer_review_period" || tx.status === "delivered";
  const isCompleted = tx.status === "completed";

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["transactions"] });
    qc.invalidateQueries({ queryKey: ["delivery", tx.id] });
    qc.invalidateQueries({ queryKey: ["conversation", tx.id] });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Delivery</h2>
            <p className="text-xs text-muted-foreground">
              Method: <span className="font-medium capitalize">{method.replace(/_/g, " ")}</span>
            </p>
          </div>
          {delivery?.status && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest">
              {delivery.status}
            </span>
          )}
        </div>

        {isAwaitingDelivery && tx.seller_delivery_deadline && (
          <div className="mt-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
            <div className="font-semibold text-warning">Seller delivery deadline</div>
            <div className="mt-1">
              {new Date(tx.seller_delivery_deadline).toLocaleString()}
              {" · "}
              <Countdown iso={tx.seller_delivery_deadline} />
            </div>
          </div>
        )}

        {isReviewPeriod && tx.buyer_review_deadline && (
          <div className="mt-3 rounded-lg border border-primary/40 bg-primary/10 p-3 text-xs">
            <div className="font-semibold text-primary">Buyer review deadline</div>
            <div className="mt-1">
              {new Date(tx.buyer_review_deadline).toLocaleString()}
              {" · "}
              <Countdown iso={tx.buyer_review_deadline} />
            </div>
          </div>
        )}
      </div>

      {perspective === "seller" && isAwaitingDelivery && !delivery && isFileMethod && (
        <SellerFileUpload txId={tx.id} sellerId={tx.seller_id} onDone={invalidate} />
      )}
      {perspective === "seller" &&
        isAwaitingDelivery &&
        delivery?.status === "pending" &&
        isFileMethod && (
          <SellerFileUpload
            txId={tx.id}
            sellerId={tx.seller_id}
            deliveryId={delivery.id}
            onDone={invalidate}
          />
        )}
      {perspective === "seller" &&
        isAwaitingDelivery &&
        isExternal &&
        (tx.listing?.event?.provider === "ticketmaster" ? (
          <SellerProviderTransfer txId={tx.id} onDone={invalidate} />
        ) : (
          <SellerExternalTransfer txId={tx.id} onDone={invalidate} />
        ))}

      {(perspective === "buyer" || perspective === "seller") &&
        (isReviewPeriod || isCompleted) &&
        delivery && (
          <BuyerAcceptance
            tx={tx}
            delivery={delivery}
            perspective={perspective}
            isFile={isFileMethod}
            onDone={invalidate}
          />
        )}
    </div>
  );
}

function SellerFileUpload({
  txId,
  sellerId,
  deliveryId,
  onDone,
}: {
  txId: string;
  sellerId: string;
  deliveryId?: string;
  onDone: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      toast.error("Choose a file");
      return;
    }
    if (!TICKET_ALLOWED_MIME.has(file.type)) {
      toast.error("Unsupported file type");
      return;
    }
    if (file.size > TICKET_MAX_BYTES) {
      toast.error("File exceeds 15 MB");
      return;
    }
    setBusy(true);
    try {
      const d = deliveryId ? { id: deliveryId } : await startDelivery(txId);
      const uploaded = await uploadTicketFile({ txId, sellerId, deliveryId: d.id, file });
      await finalizeDelivery({
        deliveryId: d.id,
        storagePath: uploaded.path,
        originalFilename: uploaded.originalName,
        mimeType: uploaded.mime,
        sizeBytes: uploaded.size,
        sellerNote: note.trim() || null,
      });
      toast.success("Ticket delivered");
      onDone();
    } catch (err) {
      toast.error((err as Error).message || "Upload failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Upload className="h-4 w-4" /> Upload ticket
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        PDF / PNG / JPG / WebP · max 15 MB · stored privately.
      </p>
      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
        className="mt-3 block w-full text-xs"
        aria-label="Ticket file"
      />
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Optional note for the buyer"
        className="mt-3"
        maxLength={500}
      />
      <div className="mt-3 flex items-center gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}
          <span className="ml-1">Deliver ticket</span>
        </Button>
      </div>
    </form>
  );
}

function SellerExternalTransfer({ txId, onDone }: { txId: string; onDone: () => void }) {
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ref.trim().length < 3) {
      toast.error("Transfer reference required");
      return;
    }
    setBusy(true);
    try {
      await recordExternalTransfer({
        txId,
        reference: ref.trim(),
        sellerNote: note.trim() || null,
      });
      toast.success("Transfer recorded");
      onDone();
    } catch (err) {
      toast.error((err as Error).message || "Failed to record transfer");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5">
      <div className="text-sm font-semibold">Record external transfer</div>
      <p className="mt-1 text-xs text-muted-foreground">
        Record the transfer reference from your provider. Do not paste passwords or wallet seeds.
      </p>
      <Input
        value={ref}
        onChange={(e) => setRef(e.target.value)}
        placeholder="Transfer reference / order ID"
        className="mt-3"
        maxLength={200}
      />
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Optional note (e.g. account email masked)"
        className="mt-3"
        maxLength={500}
      />
      <Button type="submit" className="mt-3" disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
        <span className="ml-1">Mark as transferred</span>
      </Button>
    </form>
  );
}

function SellerProviderTransfer({ txId, onDone }: { txId: string; onDone: () => void }) {
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ref.trim().length < 4) {
      toast.error("Transfer reference must be at least 4 characters");
      return;
    }
    setBusy(true);
    try {
      await markProviderTransferSent({
        txId,
        reference: ref.trim(),
        sellerNote: note.trim() || null,
      });
      toast.success("Transfer marked as sent");
      onDone();
    } catch (err) {
      toast.error((err as Error).message || "Failed to record transfer");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5">
      <div className="text-sm font-semibold">Send via Ticketmaster</div>
      <p className="mt-1 text-xs text-muted-foreground">
        Initiate the transfer from your Ticketmaster account to the buyer's Ticketmaster email, then
        paste the confirmation / order reference below. Jam On Tickets never stores your
        Ticketmaster credentials.
      </p>
      <Input
        value={ref}
        onChange={(e) => setRef(e.target.value)}
        placeholder="Ticketmaster order / transfer reference"
        className="mt-3"
        minLength={4}
        maxLength={200}
      />
      <Textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Optional note for the buyer"
        className="mt-3"
        maxLength={500}
      />
      <Button type="submit" className="mt-3" disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
        <span className="ml-1">Mark transfer sent</span>
      </Button>
    </form>
  );
}

function BuyerAcceptance({
  tx,
  delivery,
  perspective,
  isFile,
  onDone,
}: {
  tx: TransactionRow;
  delivery: import("@/lib/delivery").DeliveryRow;
  perspective: "buyer" | "seller" | "other";
  isFile: boolean;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const isBuyer = perspective === "buyer";

  const openTicket = useMutation({
    mutationFn: async () => accessDelivery(delivery.id),
    onSuccess: ({ signedUrl }) => {
      if (signedUrl) window.open(signedUrl, "_blank", "noopener,noreferrer");
      onDone();
    },
    onError: (e: Error) => toast.error(e.message || "Ticket unavailable"),
  });

  const accept = async () => {
    setBusy(true);
    try {
      await acceptDelivery(tx.id);
      toast.success("Delivery accepted");
      onDone();
    } catch (e) {
      toast.error((e as Error).message || "Acceptance failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="h-4 w-4 text-primary" /> Delivered
        {delivery.delivered_at && (
          <span className="text-xs font-normal text-muted-foreground">
            · {new Date(delivery.delivered_at).toLocaleString()}
          </span>
        )}
      </div>
      {delivery.seller_note && (
        <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
          "{delivery.seller_note}"
        </p>
      )}
      {isFile && delivery.storage_path ? (
        <div className="mt-3 space-y-2">
          {isBuyer && (
            <>
              <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
                Do not share this file or the barcode publicly. Anyone with the image can enter the
                venue.
              </div>
              <Button onClick={() => openTicket.mutate()} disabled={openTicket.isPending}>
                {openTicket.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span className="ml-1">Access ticket securely</span>
              </Button>
              {delivery.first_accessed_at && (
                <p className="text-[11px] text-muted-foreground">
                  First accessed {new Date(delivery.first_accessed_at).toLocaleString()}
                </p>
              )}
            </>
          )}
          {!isBuyer && delivery.first_accessed_at && (
            <p className="text-xs text-muted-foreground">
              Buyer opened the ticket at {new Date(delivery.first_accessed_at).toLocaleString()}.
            </p>
          )}
        </div>
      ) : (
        !isFile &&
        delivery.transfer_reference && (
          <div className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-xs">
            <div className="font-semibold">Transfer reference</div>
            <div className="mt-1 break-all font-mono">{delivery.transfer_reference}</div>
            {isBuyer && (
              <p className="mt-2 text-muted-foreground">
                Confirm receipt in the original provider before accepting.
              </p>
            )}
          </div>
        )
      )}

      {isBuyer && tx.status !== "completed" && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button onClick={accept} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span className={busy ? "ml-1" : ""}>Accept delivery</span>
          </Button>
          <Button variant="outline" disabled title="Disputes ship in Batch 8">
            Report a problem
          </Button>
        </div>
      )}
      {tx.status === "completed" && (
        <p className="mt-4 rounded-lg bg-success/10 p-3 text-sm text-success">
          Delivery accepted. The seller payout is released from escrow.
        </p>
      )}
    </div>
  );
}
