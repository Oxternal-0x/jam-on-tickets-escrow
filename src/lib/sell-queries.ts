import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type SellerListing = {
  id: string;
  event_id: string;
  seller_id: string;
  status: string;
  verification_status: string;
  quantity_total: number;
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
  delivery_method: string | null;
  ticket_type: string | null;
  original_provider: string | null;
  restrictions: string | null;
  seller_notes: string | null;
  moderation_reason: string | null;
  submitted_at: string | null;
  published_at: string | null;
  cancelled_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  event?: {
    id: string;
    title: string;
    performer: string | null;
    starts_at: string;
    image_url: string | null;
    venue: { name: string; city: string; state: string | null; timezone: string | null } | null;
  } | null;
};

export type EvidenceFile = {
  id: string;
  listing_id: string;
  storage_path: string;
  file_type: string | null;
  review_status: string;
  created_at: string;
};

const LISTING_SELECT = `
  id,event_id,seller_id,status,verification_status,quantity_total,quantity_available,
  section,row,seat_start,seat_end,general_admission,accessibility_seating,instant_delivery,
  price_per_ticket,currency,delivery_method,ticket_type,original_provider,restrictions,seller_notes,
  moderation_reason,submitted_at,published_at,cancelled_at,reviewed_at,created_at,updated_at,
  event:events(id,title,performer,starts_at,image_url,venue:venues(name,city,state,timezone))
`;

export const sellerListingsQuery = () =>
  queryOptions({
    queryKey: ["seller", "listings"],
    queryFn: async (): Promise<SellerListing[]> => {
      const { data, error } = await supabase
        .from("listings")
        .select(LISTING_SELECT)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as SellerListing[];
    },
  });

export const sellerListingQuery = (id: string) =>
  queryOptions({
    queryKey: ["seller", "listing", id],
    queryFn: async (): Promise<SellerListing | null> => {
      const { data, error } = await supabase
        .from("listings")
        .select(LISTING_SELECT)
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return (data as unknown as SellerListing) ?? null;
    },
  });

export const listingEvidenceQuery = (listingId: string) =>
  queryOptions({
    queryKey: ["seller", "evidence", listingId],
    queryFn: async (): Promise<EvidenceFile[]> => {
      const { data, error } = await supabase
        .from("listing_evidence")
        .select("id,listing_id,storage_path,file_type,review_status,created_at")
        .eq("listing_id", listingId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as EvidenceFile[];
    },
  });

export type EventSuggestion = {
  id: string;
  title: string;
  performer: string | null;
  starts_at: string;
  venue: { name: string; city: string; state: string | null } | null;
};

export async function searchSellEvents(q: string): Promise<EventSuggestion[]> {
  let query = supabase
    .from("events")
    .select("id,title,performer,starts_at,venue:venues(name,city,state)")
    .eq("status", "scheduled")
    .gte("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(12);
  if (q.trim()) {
    query = query.textSearch("search_tsv", q.trim(), { type: "websearch", config: "simple" });
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as unknown as EventSuggestion[];
}
