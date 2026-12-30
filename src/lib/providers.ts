/**
 * Client-safe registry of external event providers. Labels only — no
 * credentials. "gated" providers have no public self-serve discovery API
 * and are shown as needing credentials/partner approval, never as connected.
 */
export type ProviderKey = "ticketmaster" | "seatgeek";

export const PROVIDER_LABEL: Record<string, string> = {
  ticketmaster: "Ticketmaster",
  seatgeek: "SeatGeek",
};

export function isExternalProvider(p: string | null | undefined): p is ProviderKey {
  return p === "ticketmaster" || p === "seatgeek";
}

export type GatedProvider = { name: string; requirement: string };

export const GATED_PROVIDERS: GatedProvider[] = [
  {
    name: "StubHub",
    requirement: "Partner/affiliate API access requires StubHub approval. Not connected.",
  },
  {
    name: "AXS",
    requirement: "No public discovery API; partner agreement required. Not connected.",
  },
  {
    name: "Eventbrite",
    requirement:
      "API needs an OAuth token and only exposes events for organizations you manage (no public search). Not connected.",
  },
  {
    name: "Vivid Seats",
    requirement: "Affiliate/partner program approval required. Not connected.",
  },
];
