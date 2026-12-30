/**
 * Ticketmaster Discovery API integration — server-only helpers.
 *
 * Only imported from server routes / server functions. The extension
 * `.server.ts` makes the bundler refuse client-side imports.
 */

const DISCOVERY_BASE = "https://app.ticketmaster.com/discovery/v2/events.json";

export type TmEventPayload = {
  provider_event_id: string;
  title: string;
  performer?: string | null;
  category: string;
  classification?: string | null;
  subgenre?: string | null;
  promoter?: string | null;
  starts_at: string;
  sales_start_at?: string | null;
  sales_end_at?: string | null;
  image_url?: string | null;
  description?: string | null;
  event_url?: string | null;
  official_currency?: string | null;
  min_price_official?: number | null;
  max_price_official?: number | null;
  status?: "scheduled" | "postponed" | "cancelled" | "completed";
  venue: {
    name: string;
    city: string;
    state?: string | null;
    country?: string | null;
    address?: string | null;
    postal_code?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    timezone?: string | null;
  };
  raw: unknown;
};

// TM Discovery event → our normalized payload. Keep field access defensive:
// the Discovery API returns loose shapes and free-tier docs are the source
// of truth (developer.ticketmaster.com/products-and-docs/apis/discovery-api).
export function normalizeTicketmasterEvent(tm: unknown): TmEventPayload | null {
  if (!tm || typeof tm !== "object") return null;
  const e = tm as Record<string, unknown>;
  const id = typeof e.id === "string" ? e.id : null;
  const name = typeof e.name === "string" ? e.name : null;
  if (!id || !name) return null;

  const embedded = (e._embedded ?? {}) as Record<string, unknown>;
  const venues = Array.isArray(embedded.venues)
    ? (embedded.venues as Record<string, unknown>[])
    : [];
  const attractions = Array.isArray(embedded.attractions)
    ? (embedded.attractions as Record<string, unknown>[])
    : [];
  const v = venues[0] ?? {};
  const city = (v.city as Record<string, unknown> | undefined)?.name;
  const state = (v.state as Record<string, unknown> | undefined)?.stateCode;
  const country = (v.country as Record<string, unknown> | undefined)?.countryCode;
  const address = (v.address as Record<string, unknown> | undefined)?.line1;
  const loc = (v.location as Record<string, unknown> | undefined) ?? {};

  const dates = (e.dates as Record<string, unknown> | undefined) ?? {};
  const start = ((dates.start as Record<string, unknown> | undefined) ?? {}) as Record<
    string,
    unknown
  >;
  const startsAtRaw =
    (start.dateTime as string | undefined) || (start.localDate as string | undefined) || null;
  const sales = ((e.sales as Record<string, unknown> | undefined)?.public ?? {}) as Record<
    string,
    unknown
  >;
  const status = ((dates.status as Record<string, unknown> | undefined)?.code as string) ?? "";
  const mappedStatus: TmEventPayload["status"] =
    status === "cancelled" ? "cancelled" : status === "postponed" ? "postponed" : "scheduled";

  const classifications = Array.isArray(e.classifications)
    ? (e.classifications as Record<string, unknown>[])
    : [];
  const c0 = classifications[0] ?? {};
  const segment = ((c0.segment as Record<string, unknown> | undefined)?.name as string) ?? null;
  const genre = ((c0.genre as Record<string, unknown> | undefined)?.name as string) ?? null;
  const subgenre = ((c0.subGenre as Record<string, unknown> | undefined)?.name as string) ?? null;

  const priceRanges = Array.isArray(e.priceRanges)
    ? (e.priceRanges as Record<string, unknown>[])
    : [];
  const pr = priceRanges[0];
  const minPrice = typeof pr?.min === "number" ? (pr.min as number) : null;
  const maxPrice = typeof pr?.max === "number" ? (pr.max as number) : null;
  const currency = typeof pr?.currency === "string" ? (pr.currency as string) : null;

  const images = Array.isArray(e.images) ? (e.images as Record<string, unknown>[]) : [];
  const image =
    images.find((i) => (i.ratio as string) === "16_9" && (i.width as number) >= 1024) ?? images[0];

  const promoter = ((e.promoter as Record<string, unknown> | undefined)?.name as string) ?? null;

  return {
    provider_event_id: id,
    title: name,
    performer: (attractions[0]?.name as string) ?? null,
    category: mapCategory(segment ?? genre ?? "other"),
    classification: segment,
    subgenre: subgenre,
    promoter,
    starts_at: startsAtRaw ?? new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
    sales_start_at: (sales.startDateTime as string) ?? null,
    sales_end_at: (sales.endDateTime as string) ?? null,
    image_url: (image?.url as string) ?? null,
    description: (e.info as string) ?? (e.pleaseNote as string) ?? null,
    event_url: (e.url as string) ?? null,
    official_currency: currency,
    min_price_official: minPrice,
    max_price_official: maxPrice,
    status: mappedStatus,
    venue: {
      name: (v.name as string) ?? "Unknown venue",
      city: (city as string) ?? "Unknown",
      state: (state as string) ?? null,
      country: (country as string) ?? "US",
      address: (address as string) ?? null,
      postal_code: (v.postalCode as string) ?? null,
      latitude: loc.latitude ? Number(loc.latitude) : null,
      longitude: loc.longitude ? Number(loc.longitude) : null,
      timezone: (v.timezone as string) ?? null,
    },
    // Cache a compact copy for future re-normalization. Full TM payload
    // is stable enough to serialize; strip _embedded to keep it small.
    raw: { id, name, type: e.type, url: e.url, dates, priceRanges, classifications },
  };
}

function mapCategory(raw: string): string {
  const s = raw.toLowerCase();
  if (s.includes("music") || s.includes("concert")) return "concert";
  if (s.includes("sport")) return "sports";
  if (s.includes("theatre") || s.includes("theater") || s.includes("arts")) return "theater";
  if (s.includes("comedy")) return "comedy";
  if (s.includes("family")) return "family";
  return "other";
}

export type FetchParams = {
  city?: string;
  countryCode?: string;
  classificationName?: string;
  keyword?: string;
  /** Discovery `source` filter: ticketmaster, universe, frontgate, tmr (comma-separated). */
  source?: string;
  size?: number;
  page?: number;
};

export async function fetchTicketmasterPage(apiKey: string, params: FetchParams) {
  const search = new URLSearchParams({
    apikey: apiKey,
    size: String(Math.min(Math.max(params.size ?? 50, 1), 100)),
    page: String(Math.max(params.page ?? 0, 0)),
  });
  if (params.city) search.set("city", params.city);
  if (params.countryCode) search.set("countryCode", params.countryCode);
  if (params.classificationName) search.set("classificationName", params.classificationName);
  if (params.keyword) search.set("keyword", params.keyword);
  if (params.source) search.set("source", params.source);
  const res = await fetch(`${DISCOVERY_BASE}?${search.toString()}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Ticketmaster ${res.status}: ${body.slice(0, 300)}`);
  }
  return (await res.json()) as {
    _embedded?: { events?: unknown[] };
    page?: { totalPages?: number; number?: number };
  };
}
