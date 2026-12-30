// DEMO FIXTURE — shaped after the documented SeatGeek /2/events response.
// Not real inventory; never inserted into any database.
import { describe, expect, it } from "vitest";
import { normalizeSeatGeekEvent } from "./seatgeek.server";

const SAMPLE = {
  id: 5304509,
  title: "Demo Artist",
  type: "concert",
  datetime_utc: "2026-11-14T03:00:00",
  url: "https://seatgeek.com/demo-artist-tickets/5304509",
  taxonomies: [{ name: "concert" }],
  performers: [
    { name: "Demo Artist", image: "https://seatgeek.com/images/demo.jpg", primary: true },
  ],
  venue: {
    name: "Demo Theatre",
    city: "Atlanta",
    state: "GA",
    country: "US",
    address: "1 Demo Rd",
    postal_code: "30305",
    timezone: "America/New_York",
    location: { lat: 33.84, lon: -84.37 },
  },
  stats: { lowest_price: 42, highest_price: 300 },
};

describe("normalizeSeatGeekEvent", () => {
  it("maps core fields and appends UTC marker", () => {
    const n = normalizeSeatGeekEvent(SAMPLE)!;
    expect(n.provider_event_id).toBe("5304509");
    expect(n.category).toBe("concert");
    expect(n.starts_at).toBe("2026-11-14T03:00:00Z");
    expect(n.event_url).toContain("seatgeek.com");
    expect(n.venue.city).toBe("Atlanta");
    expect(n.venue.latitude).toBe(33.84);
    expect(n.performer).toBe("Demo Artist");
  });
  it("never stores SeatGeek marketplace prices as official face value", () => {
    const n = normalizeSeatGeekEvent(SAMPLE) as Record<string, unknown>;
    expect(n.min_price_official).toBeUndefined();
    expect(n.max_price_official).toBeUndefined();
  });
  it("rejects malformed input", () => {
    expect(normalizeSeatGeekEvent(null)).toBeNull();
    expect(normalizeSeatGeekEvent({ id: 1 })).toBeNull();
  });
});
