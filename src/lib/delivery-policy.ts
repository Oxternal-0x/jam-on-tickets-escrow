// Delivery policy: tickets may only be delivered by digital transfer after a
// backend-verified escrow deposit. No in-person, PDF or other manual methods.

/** Delivery methods sellers may choose for new or edited listings. */
export const ALLOWED_DELIVERY_METHODS = ["mobile_transfer"] as const;
export type AllowedDeliveryMethod = (typeof ALLOWED_DELIVERY_METHODS)[number];

export function isAllowedDeliveryMethod(m: string | null | undefined): m is AllowedDeliveryMethod {
  return !!m && (ALLOWED_DELIVERY_METHODS as readonly string[]).includes(m);
}

/**
 * True only when a ticket-provider integration can actually push the ticket to
 * the buyer automatically after the deposit is verified. No such integration
 * exists yet (Ticketmaster Discovery data is event info only — it grants no
 * access to transfer tickets), so checkout stays closed rather than taking
 * funds against a promise of instant delivery.
 */
export const AUTOMATIC_TRANSFER_AVAILABLE = false;

/** Reason checkout cannot collect funds for this listing, or null if it can. */
export function checkoutBlockReason(deliveryMethod: string | null | undefined): string | null {
  if (!isAllowedDeliveryMethod(deliveryMethod)) {
    return "This listing uses a delivery method that is no longer supported. Only digital ticket transfer is allowed.";
  }
  if (!AUTOMATIC_TRANSFER_AVAILABLE) {
    return "Checkout is paused: automatic ticket transfer isn't connected yet, so we can't guarantee delivery once you pay. Nothing has been charged.";
  }
  return null;
}
