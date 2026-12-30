import { describe, expect, it } from "vitest";
import { normalizeTicketmasterEvent } from "./ticketmaster.server";

const SAMPLE = {
  id: "vvG1IZ9Gk7fXyz",
  name: "Test Band Live",
  type: "event",
  url: "https://www.ticketmaster.com/event/vvG1IZ9Gk7fXyz",
  images: [{ ratio: "16_9", url: "https://img.tm/hero.jpg", width: 2048, height: 1152 }],
  dates: {
    start: { localDate: "2026-10-05", dateTime: "2026-10-05T02:00:00Z", localTime: "19:00:00" },
    status: { code: "onsale" },
  },
  sales: { public: { startDateTime: "2026-05-01T15:00:00Z", endDateTime: "2026-10-05T02:00:00Z" } },
  classifications: [
    {
      segment: { name: "Music" },
      genre: { name: "Rock" },
      subGenre: { name: "Indie Rock" },
    },
  ],
  priceRanges: [{ type: "standard", currency: "USD", min: 45, max: 220 }],
  promoter: { name: "Live Nation" },
  info: "All ages",
  _embedded: {
    attractions: [{ name: "Test Band" }],
    venues: [
      {
        name: "The Test Arena",
        city: { name: "Los Angeles" },
        state: { stateCode: "CA" },
        country: { countryCode: "US" },
        address: { line1: "1111 S Figueroa St" },
        postalCode: "90015",
        location: { latitude: "34.043", longitude: "-118.267" },
        timezone: "America/Los_Angeles",
      },
    ],
  },
};

describe("normalizeTicketmasterEvent", () => {
  it("returns null on invalid input", () => {
    expect(normalizeTicketmasterEvent(null)).toBeNull();
    expect(normalizeTicketmasterEvent({})).toBeNull();
    expect(normalizeTicketmasterEvent({ id: "x" })).toBeNull();
  });

  it("maps the key fields from a Discovery event", () => {
    const n = normalizeTicketmasterEvent(SAMPLE)!;
    expect(n).not.toBeNull();
    expect(n.provider_event_id).toBe("vvG1IZ9Gk7fXyz");
    expect(n.title).toBe("Test Band Live");
    expect(n.performer).toBe("Test Band");
    expect(n.category).toBe("concert");
    expect(n.classification).toBe("Music");
    expect(n.subgenre).toBe("Indie Rock");
    expect(n.starts_at).toBe("2026-10-05T02:00:00Z");
    expect(n.event_url).toContain("ticketmaster.com");
    expect(n.min_price_official).toBe(45);
    expect(n.max_price_official).toBe(220);
    expect(n.official_currency).toBe("USD");
    expect(n.venue.name).toBe("The Test Arena");
    expect(n.venue.city).toBe("Los Angeles");
    expect(n.venue.state).toBe("CA");
    expect(n.venue.latitude).toBe(34.043);
    expect(n.status).toBe("scheduled");
  });

  it("falls back to localDate when dateTime is missing", () => {
    const alt = { ...SAMPLE, dates: { start: { localDate: "2026-11-11" } } };
    const n = normalizeTicketmasterEvent(alt)!;
    expect(n.starts_at).toBe("2026-11-11");
  });
});
