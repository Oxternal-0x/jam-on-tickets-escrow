import { describe, expect, it } from "vitest";
import {
  AUTOMATIC_TRANSFER_AVAILABLE,
  checkoutBlockReason,
  isAllowedDeliveryMethod,
} from "./delivery-policy";

describe("delivery policy", () => {
  it("only allows digital transfer", () => {
    expect(isAllowedDeliveryMethod("mobile_transfer")).toBe(true);
    expect(isAllowedDeliveryMethod("physical_exchange")).toBe(false);
    expect(isAllowedDeliveryMethod("pdf_release")).toBe(false);
    expect(isAllowedDeliveryMethod(null)).toBe(false);
  });

  it("blocks checkout for unsupported methods", () => {
    expect(checkoutBlockReason("physical_exchange")).toMatch(/no longer supported/);
  });

  it("blocks checkout while automatic transfer is not connected", () => {
    expect(AUTOMATIC_TRANSFER_AVAILABLE).toBe(false);
    expect(checkoutBlockReason("mobile_transfer")).toMatch(/automatic ticket transfer/);
  });
});
