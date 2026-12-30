import { AUTOMATIC_TRANSFER_AVAILABLE } from "@/lib/delivery-policy";
import { Accessibility, BadgeCheck, ShieldCheck, Zap } from "lucide-react";
import { formatCurrency, relativeTime } from "@/lib/format";
import { estimateBuyerTotal } from "@/lib/fees";
import { ReserveDialog } from "@/components/ReserveDialog";
import type { ListingWithSeller } from "@/lib/queries";

const DELIVERY_LABEL: Record<string, string> = {
  mobile_transfer: "Digital transfer",
  digital_transfer: "Digital wallet",
  pdf_release: "PDF release",
  physical_exchange: "Local exchange",
};

export function ListingCard({ listing }: { listing: ListingWithSeller }) {
  const price = Number(listing.price_per_ticket);
  const total = estimateBuyerTotal(price, 1);
  const seatLabel = listing.general_admission
    ? "General admission"
    : [
        listing.section ? `Section ${listing.section}` : null,
        listing.row ? `Row ${listing.row}` : null,
        listing.seat_start
          ? `Seat ${listing.seat_start}${listing.seat_end && listing.seat_end !== listing.seat_start ? `–${listing.seat_end}` : ""}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ") || "Seat details on delivery";

  const seller = listing.seller;
  const rating = seller?.seller_rating ? Number(seller.seller_rating).toFixed(1) : null;

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 rounded-xl border border-border bg-card p-4 sm:flex sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{seatLabel}</span>
          {listing.general_admission && (
            <span className="rounded-full bg-secondary/40 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              GA
            </span>
          )}
          {listing.accessibility_seating && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-primary"
              title="Accessibility seating"
            >
              <Accessibility className="h-3 w-3" aria-hidden="true" />
              Accessible
            </span>
          )}
          {AUTOMATIC_TRANSFER_AVAILABLE && listing.instant_delivery && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-success"
              title="Delivered immediately after purchase"
            >
              <Zap className="h-3 w-3" aria-hidden="true" />
              Instant
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>{listing.quantity_available} available</span>
          <span>{DELIVERY_LABEL[listing.delivery_method] ?? listing.delivery_method}</span>
          <span>Listed {relativeTime(listing.created_at)}</span>
          <span className="inline-flex items-center gap-1 text-primary">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Listing reviewed
          </span>
        </div>
        {seller && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="truncate">{seller.display_name}</span>
            {rating && <span aria-label={`Seller rating ${rating}`}>★ {rating}</span>}
            {typeof seller.completed_sales_count === "number" && (
              <span>· {seller.completed_sales_count} sales</span>
            )}
            {seller.verification_level && seller.verification_level !== "unverified" && (
              <span className="inline-flex items-center gap-1 text-primary">
                <BadgeCheck className="h-3 w-3" aria-hidden="true" /> Seller verified
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col items-end gap-2 text-right">
        <div>
          <div className="font-display text-2xl leading-none">
            {formatCurrency(price, listing.currency)}
          </div>
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
            per ticket
          </div>
        </div>
        <div className="text-[11px] text-muted-foreground">
          Est. total {formatCurrency(total, listing.currency)}
        </div>
        <ReserveDialog
          listingId={listing.id}
          pricePerTicket={price}
          currency={listing.currency}
          maxQuantity={listing.quantity_available}
          sellerId={listing.seller_id}
        />
      </div>
    </li>
  );
}
