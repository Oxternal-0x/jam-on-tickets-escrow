import { describe, it, expect } from "vitest";
import { calculateFees, PLATFORM_FEE_SETTINGS, estimateBuyerTotal } from "./fees";

describe("calculateFees", () => {
  it("computes 3% buyer + seller fees", () => {
    const q = calculateFees({ pricePerTicket: 100, quantity: 2 });
    expect(q.subtotal).toBe(200);
    expect(q.buyerFee).toBe(6);
    expect(q.sellerFee).toBe(6);
    expect(q.buyerTotal).toBe(206);
    expect(q.sellerProceeds).toBe(194);
  });

  it("enforces the minimum fee on tiny orders", () => {
    const q = calculateFees({ pricePerTicket: 5, quantity: 1 });
    // 3% of $5 = $0.25, min fee is $1
    expect(q.buyerFee).toBe(1);
    expect(q.sellerFee).toBe(1);
    expect(q.buyerTotal).toBe(6);
    expect(q.sellerProceeds).toBe(4);
  });

  it("charges no fee on free tickets", () => {
    const q = calculateFees({ pricePerTicket: 0, quantity: 3 });
    expect(q.subtotal).toBe(0);
    expect(q.buyerFee).toBe(0);
    expect(q.sellerFee).toBe(0);
  });

  it("adds the optional network fee to the buyer total only", () => {
    const q = calculateFees({ pricePerTicket: 50, quantity: 1, networkFee: 2 });
    expect(q.buyerFee).toBe(1.5);
    expect(q.buyerTotal).toBe(53.5);
    expect(q.sellerProceeds).toBe(48.5);
    expect(q.networkFee).toBe(2);
  });

  it("avoids floating-point drift on tricky decimals", () => {
    // 0.1 + 0.2 in float = 0.30000000000000004
    const q = calculateFees({ pricePerTicket: 0.1, quantity: 3 });
    expect(q.subtotal).toBe(0.3);
  });

  it("rejects negative price", () => {
    expect(() => calculateFees({ pricePerTicket: -1, quantity: 1 })).toThrow();
  });

  it("rejects negative network fee", () => {
    expect(() => calculateFees({ pricePerTicket: 10, quantity: 1, networkFee: -1 })).toThrow();
  });

  it("rejects zero and non-integer quantity", () => {
    expect(() => calculateFees({ pricePerTicket: 10, quantity: 0 })).toThrow();
    expect(() => calculateFees({ pricePerTicket: 10, quantity: 1.5 })).toThrow();
  });

  it("uses custom settings when provided", () => {
    const q = calculateFees({
      pricePerTicket: 100,
      quantity: 1,
      settings: { buyerPct: 0.1, sellerPct: 0.08, minFee: 0.5 },
    });
    expect(q.buyerFee).toBe(10);
    expect(q.sellerFee).toBe(8);
    expect(q.buyerTotal).toBe(110);
    expect(q.sellerProceeds).toBe(92);
  });

  it("uses 3% / 3% / $1 platform fees", () => {
    expect(PLATFORM_FEE_SETTINGS).toEqual({ buyerPct: 0.03, sellerPct: 0.03, minFee: 1 });
  });

  it("estimateBuyerTotal matches full calculation", () => {
    expect(estimateBuyerTotal(75, 2)).toBe(
      calculateFees({ pricePerTicket: 75, quantity: 2 }).buyerTotal,
    );
  });
});
