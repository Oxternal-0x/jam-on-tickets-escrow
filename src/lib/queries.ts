import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type VenueRef = {
  name: string;
  city: string;
  state: string | null;
  address?: string | null;
  timezone?: string | null;
};

export type EventRow = {
  id: string;
  title: string;
  performer: string | null;
  category: string;
  starts_at: string;
  image_url: string | null;
  description: string | null;
  provider: string;
  event_url: string | null;
  min_price_official: number | null;
  max_price_official: number | null;
  official_currency: string | null;
  sales_start_at: string | null;
  sales_end_at: string | null;
  venue: VenueRef | null;
};

export type PublicListing = {
  id: string;
  event_id: string;
  quantity_available: number;
  section: string | null;
  row: string | null;
  seat_start: string | null;
  seat_end: string | null;
  general_admission: boolean;
  accessibility_seating: boolean;
  instant_delivery: boolean;
  price_per_ticket: number;
  currency: string;
  delivery_method: string;
  created_at: string;
  seller_id: string;
};

export type EventWithStats = EventRow & {
  listing_count: number;
  min_price: number | null;
  currency: string | null;
};

const EVENT_SELECT =
  "id,title,performer,category,starts_at,image_url,description,provider,event_url,min_price_official,max_price_official,official_currency,sales_start_at,sales_end_at,venue:venues(name,city,state,address,timezone)";

const LISTING_SELECT =
  "id,event_id,quantity_available,section,row,seat_start,seat_end,general_admission,accessibility_seating,instant_delivery,price_per_ticket,currency,delivery_method,created_at,seller_id";

// ----- Discover / Search -----

export type DiscoverFilters = {
  q?: string;
  category?: string;
  city?: string;
  date_from?: string;
  date_to?: string;
  price_min?: number;
  price_max?: number;
  quantity?: number;
  delivery_method?: string;
  verified_only?: boolean;
  instant_delivery?: boolean;
  accessibility?: boolean;
  general_admission?: boolean;
  sort?: string;
};

function hasListingFilter(f: DiscoverFilters): boolean {
  return Boolean(
    f.price_min !== undefined ||
    f.price_max !== undefined ||
    (f.quantity !== undefined && f.quantity > 1) ||
    f.delivery_method ||
    f.instant_delivery ||
    f.accessibility ||
    f.general_admission,
  );
}

export const discoverQuery = (filters: DiscoverFilters) =>
  queryOptions({
    queryKey: ["discover", filters],
    queryFn: async (): Promise<EventWithStats[]> => {
      const listingFilter = hasListingFilter(filters);
      const embed = listingFilter
        ? `listings!inner(price_per_ticket,quantity_available,delivery_method,general_admission,accessibility_seating,instant_delivery,currency,status,verification_status,expires_at)`
        : `listings(price_per_ticket,quantity_available,currency,status,verification_status,expires_at)`;

      let q = supabase.from("events").select(`${EVENT_SELECT},${embed}`).eq("status", "scheduled");

      if (filters.q && filters.q.trim()) {
        // Full-text search over the generated tsv column. Fall back to
        // ilike on title if the query looks like a very short prefix.
        q = q.textSearch("search_tsv", filters.q.trim(), {
          type: "websearch",
          config: "simple",
        });
      }
      if (filters.category) q = q.eq("category", filters.category);
      if (filters.date_from) q = q.gte("starts_at", filters.date_from);
      if (filters.date_to) q = q.lte("starts_at", filters.date_to);
      if (filters.city) q = q.ilike("venue.city", filters.city);

      if (listingFilter) {
        if (filters.price_min !== undefined)
          q = q.gte("listings.price_per_ticket", filters.price_min);
        if (filters.price_max !== undefined)
          q = q.lte("listings.price_per_ticket", filters.price_max);
        if (filters.quantity && filters.quantity > 1)
          q = q.gte("listings.quantity_available", filters.quantity);
        if (filters.delivery_method)
          q = q.eq("listings.delivery_method", filters.delivery_method as never);
        if (filters.instant_delivery) q = q.eq("listings.instant_delivery", true);
        if (filters.accessibility) q = q.eq("listings.accessibility_seating", true);
        if (filters.general_admission) q = q.eq("listings.general_admission", true);
      }

      // Base ordering; final sort applied client-side for price-based sorts.
      q = q.order("starts_at", { ascending: true }).limit(60);

      const { data, error } = await q;
      if (error) throw error;

      const rows = (data ?? []) as unknown as Array<
        EventRow & {
          listings: Array<{
            price_per_ticket: number;
            quantity_available: number;
            currency: string;
          }>;
        }
      >;

      const enriched: EventWithStats[] = rows.map((r) => {
        const eligible = (r.listings || []).filter((l) => l.quantity_available > 0);
        const min = eligible.length
          ? Math.min(...eligible.map((l) => Number(l.price_per_ticket)))
          : null;
        return {
          id: r.id,
          title: r.title,
          performer: r.performer,
          category: r.category,
          starts_at: r.starts_at,
          image_url: r.image_url,
          description: r.description,
          provider: r.provider,
          event_url: r.event_url,
          min_price_official: r.min_price_official,
          max_price_official: r.max_price_official,
          official_currency: r.official_currency,
          sales_start_at: r.sales_start_at,
          sales_end_at: r.sales_end_at,
          venue: r.venue,
          listing_count: eligible.length,
          min_price: min,
          currency: eligible[0]?.currency ?? null,
        };
      });

      // Sort
      const sort = filters.sort ?? "recommended";
      const cmpDate = (a: EventWithStats, b: EventWithStats) =>
        new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime();
      switch (sort) {
        case "price_low":
          enriched.sort((a, b) => (a.min_price ?? Infinity) - (b.min_price ?? Infinity));
          break;
        case "price_high":
          enriched.sort((a, b) => (b.min_price ?? -Infinity) - (a.min_price ?? -Infinity));
          break;
        case "newest":
          enriched.sort(
            (a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime(),
          );
          break;
        case "date":
        default:
          enriched.sort(cmpDate);
      }

      return enriched;
    },
    staleTime: 30_000,
  });

export const featuredEventsQuery = discoverQuery({ sort: "date" });

// ----- Event detail -----

export const eventDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ["events", id],
    queryFn: async (): Promise<EventRow | null> => {
      const { data, error } = await supabase
        .from("events")
        .select(EVENT_SELECT)
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as EventRow | null;
    },
  });

export type EventListingsFilters = {
  quantity?: number;
  price_min?: number;
  price_max?: number;
  delivery_method?: string;
  general_admission?: boolean;
  accessibility?: boolean;
  instant_delivery?: boolean;
  sort?: string;
};

export type ListingWithSeller = PublicListing & {
  seller: {
    display_name: string;
    seller_rating: number | null;
    completed_sales_count: number | null;
    verification_level?: string | null;
  } | null;
};

export const listingsForEventQuery = (eventId: string, filters: EventListingsFilters = {}) =>
  queryOptions({
    queryKey: ["listings", "event", eventId, filters],
    queryFn: async (): Promise<ListingWithSeller[]> => {
      let q = supabase
        .from("listings")
        .select(
          `${LISTING_SELECT},seller:profiles!listings_seller_id_fkey(display_name,seller_rating,completed_sales_count,verification_level)`,
        )
        .eq("event_id", eventId);

      if (filters.quantity && filters.quantity > 1)
        q = q.gte("quantity_available", filters.quantity);
      if (filters.price_min !== undefined) q = q.gte("price_per_ticket", filters.price_min);
      if (filters.price_max !== undefined) q = q.lte("price_per_ticket", filters.price_max);
      if (filters.delivery_method) q = q.eq("delivery_method", filters.delivery_method as never);
      if (filters.general_admission) q = q.eq("general_admission", true);
      if (filters.accessibility) q = q.eq("accessibility_seating", true);
      if (filters.instant_delivery) q = q.eq("instant_delivery", true);

      const sort = filters.sort ?? "price_low";
      switch (sort) {
        case "newest":
          q = q.order("created_at", { ascending: false });
          break;
        case "price_low":
        case "total_low":
          q = q.order("price_per_ticket", { ascending: true });
          break;
        default:
          q = q.order("price_per_ticket", { ascending: true });
      }

      const { data, error } = await q.limit(100);
      if (error) throw error;
      return (data ?? []) as unknown as ListingWithSeller[];
    },
    staleTime: 15_000,
  });

// ----- Filter option queries -----

export const categoriesQuery = queryOptions({
  queryKey: ["categories"],
  queryFn: async (): Promise<string[]> => {
    const { data, error } = await supabase
      .from("events")
      .select("category")
      .eq("status", "scheduled");
    if (error) throw error;
    return Array.from(new Set((data ?? []).map((r) => r.category))).sort();
  },
  staleTime: 5 * 60_000,
});

export const citiesQuery = queryOptions({
  queryKey: ["cities"],
  queryFn: async (): Promise<string[]> => {
    const { data, error } = await supabase.from("venues").select("city");
    if (error) throw error;
    return Array.from(new Set((data ?? []).map((r) => r.city))).sort();
  },
  staleTime: 5 * 60_000,
});
