/**
 * SeatGeek Platform API v2 — server-only helpers.
 * Docs: https://seatgeek.github.io/ (endpoint https://api.seatgeek.com/2/events,
 * auth via client_id query parameter, optional client_secret).
 *
 * SeatGeek `stats` prices are SeatGeek marketplace prices, not official face
 * value, so they are deliberately NOT stored as official pricing.
 */

const EVENTS_URL = "https://api.seatgeek.com/2/events";

export type SgEventPayload = {
  provider_event_id: string;
  title: string;
  performer: string | null;
  category: string;
  classification: string | null;
  subgenre: string | null;
  starts_at: string | null;
  image_url: string | null;
  description: string | null;
  event_url: string | null;
  status: "scheduled";
  venue: {
    name: string;
    city: string;
    state: string | null;
    country: string | null;
    address: string | null;
    postal_code: string | null;
    latitude: number | null;
    longitude: number | null;
    timezone: string | null;
  };
  raw: unknown;
};

type Obj = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function normalizeSeatGeekEvent(input: unknown): SgEventPayload | null {
  if (!input || typeof input !== "object") return null;
  const e = input as Obj;
  const id = typeof e.id === "number" || typeof e.id === "string" ? String(e.id) : null;
  const title = str(e.title);
  if (!id || !title) return null;

  const venue = (e.venue ?? {}) as Obj;
  const loc = (venue.location ?? {}) as Obj;
  const performers = Array.isArray(e.performers) ? (e.performers as Obj[]) : [];
  const primary = performers.find((p) => p.primary === true) ?? performers[0];
  const taxonomies = Array.isArray(e.taxonomies) ? (e.taxonomies as Obj[]) : [];
  const tax0 = str(taxonomies[0]?.name);
  const taxLast = str(taxonomies[taxonomies.length - 1]?.name);
  const utc = str(e.datetime_utc);

  return {
    provider_event_id: id,
    title,
    performer: str(primary?.name),
    category: mapCategory(str(e.type) ?? tax0 ?? "other"),
    classification: tax0,
    subgenre: taxLast && taxLast !== tax0 ? taxLast : null,
    // SeatGeek datetime_utc has no zone suffix; it is UTC per the docs.
    starts_at: utc ? (utc.endsWith("Z") ? utc : `${utc}Z`) : null,
    image_url: str(primary?.image),
    description: str(e.description),
    event_url: str(e.url),
    status: "scheduled",
    venue: {
      name: str(venue.name) ?? "Unknown venue",
      city: str(venue.city) ?? "Unknown",
      state: str(venue.state),
      country: str(venue.country) ?? "US",
      address: str(venue.address),
      postal_code: str(venue.postal_code),
      latitude: num(loc.lat),
      longitude: num(loc.lon),
      timezone: str(venue.timezone),
    },
    raw: { id, title, type: e.type, url: e.url, datetime_utc: utc, taxonomies },
  };
}

function mapCategory(raw: string): string {
  const s = raw.toLowerCase();
  if (s.includes("concert") || s.includes("music") || s.includes("festival")) return "concert";
  if (s.includes("sport") || ["nba", "nfl", "mlb", "nhl", "mls", "ncaa"].some((k) => s.includes(k)))
    return "sports";
  if (s.includes("theater") || s.includes("theatre") || s.includes("broadway")) return "theater";
  if (s.includes("comedy")) return "comedy";
  if (s.includes("family")) return "family";
  return "other";
}

export type SgFetchParams = {
  q?: string;
  city?: string;
  state?: string;
  taxonomy?: string;
  perPage?: number;
  page?: number;
};

export async function fetchSeatGeekPage(
  creds: { clientId: string; clientSecret?: string },
  params: SgFetchParams,
) {
  const search = new URLSearchParams({
    client_id: creds.clientId,
    per_page: String(Math.min(Math.max(params.perPage ?? 50, 1), 100)),
    page: String(Math.max(params.page ?? 1, 1)),
    "datetime_utc.gte": new Date().toISOString().slice(0, 19),
  });
  if (creds.clientSecret) search.set("client_secret", creds.clientSecret);
  if (params.q) search.set("q", params.q);
  if (params.city) search.set("venue.city", params.city);
  if (params.state) search.set("venue.state", params.state);
  if (params.taxonomy) search.set("taxonomies.name", params.taxonomy);
  const res = await fetch(`${EVENTS_URL}?${search.toString()}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`SeatGeek ${res.status}: ${body.slice(0, 300)}`);
  }
  return (await res.json()) as {
    events?: unknown[];
    meta?: { total?: number; page?: number; per_page?: number };
  };
}
