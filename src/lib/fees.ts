// Shared fee-calculation module. All math uses integer cents to avoid
// floating-point money errors. Do not duplicate this logic in components.

export type FeeSettings = {
  buyerPct: number; // e.g. 0.05 = 5%
  sellerPct: number; // e.g. 0.05
  minFee: number; // in currency major units (e.g. dollars)
};

// Platform fees. Must match platform_settings.fees used by calc_transaction_amounts.
export const PLATFORM_FEE_SETTINGS: FeeSettings = {
  buyerPct: 0.03,
  sellerPct: 0.03,
  minFee: 1,
};

export type FeeQuoteInput = {
  pricePerTicket: number; // major units
  quantity: number;
  currency?: string;
  networkFee?: number; // optional major units (e.g. gas estimate)
  settings?: FeeSettings;
};

export type FeeQuote = {
  currency: string;
  quantity: number;
  pricePerTicket: number;
  subtotal: number;
  buyerFee: number;
  buyerTotal: number;
  sellerFee: number;
  sellerProceeds: number;
  networkFee: number;
  settings: FeeSettings;
};

function toCents(n: number): number {
  if (!Number.isFinite(n)) throw new Error("fees: value must be finite");
  // Round to nearest cent to avoid 0.1+0.2 style drift.
  return Math.round(n * 100);
}
function fromCents(c: number): number {
  return Math.round(c) / 100;
}

export function calculateFees(input: FeeQuoteInput): FeeQuote {
  const {
    pricePerTicket,
    quantity,
    currency = "USD",
    networkFee = 0,
    settings = PLATFORM_FEE_SETTINGS,
  } = input;

  if (pricePerTicket < 0) throw new Error("fees: pricePerTicket must be >= 0");
  if (networkFee < 0) throw new Error("fees: networkFee must be >= 0");
  if (!Number.isInteger(quantity) || quantity <= 0)
    throw new Error("fees: quantity must be a positive integer");
  if (settings.buyerPct < 0 || settings.sellerPct < 0 || settings.minFee < 0)
    throw new Error("fees: settings must be non-negative");

  const priceC = toCents(pricePerTicket);
  const subtotalC = priceC * quantity;
  const minC = toCents(settings.minFee);
  const netC = toCents(networkFee);

  // Fees only apply when there's a positive subtotal (free tickets skip fees).
  const buyerFeeC = subtotalC > 0 ? Math.max(Math.round(subtotalC * settings.buyerPct), minC) : 0;
  const sellerFeeC = subtotalC > 0 ? Math.max(Math.round(subtotalC * settings.sellerPct), minC) : 0;

  const buyerTotalC = subtotalC + buyerFeeC + netC;
  const sellerProceedsC = subtotalC - sellerFeeC;

  return {
    currency,
    quantity,
    pricePerTicket: fromCents(priceC),
    subtotal: fromCents(subtotalC),
    buyerFee: fromCents(buyerFeeC),
    buyerTotal: fromCents(buyerTotalC),
    sellerFee: fromCents(sellerFeeC),
    sellerProceeds: fromCents(sellerProceedsC),
    networkFee: fromCents(netC),
    settings,
  };
}

/** Convenience: buyer total only (per-listing card usage). */
export function estimateBuyerTotal(
  pricePerTicket: number,
  quantity: number,
  settings: FeeSettings = PLATFORM_FEE_SETTINGS,
): number {
  return calculateFees({ pricePerTicket, quantity, settings }).buyerTotal;
}
