import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// ---------- Listings queue ----------

export type ModListing = {
  id: string;
  seller_id: string;
  event_id: string;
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
  ticket_type: string | null;
  original_provider: string | null;
  restrictions: string | null;
  seller_notes: string | null;
  delivery_method: string;
  price_per_ticket: number;
  currency: string;
  seller_fee: number;
  moderation_reason: string | null;
  staff_notes: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  published_at: string | null;
  info_requested_at: string | null;
  created_at: string;
  updated_at: string;
  event: {
    id: string;
    title: string;
    performer: string | null;
    starts_at: string;
    image_url: string | null;
    venue: { name: string; city: string; state: string | null; timezone: string | null } | null;
  } | null;
  seller: {
    id: string;
    display_name: string | null;
    avatar_url: string | null;
    created_at: string;
  } | null;
  evidence_count: number;
};

const MOD_LISTING_SELECT = `
  id,seller_id,event_id,status,verification_status,quantity_total,quantity_available,
  section,row,seat_start,seat_end,general_admission,accessibility_seating,instant_delivery,
  ticket_type,original_provider,restrictions,seller_notes,delivery_method,
  price_per_ticket,currency,seller_fee,moderation_reason,staff_notes,
  submitted_at,reviewed_at,reviewed_by,published_at,info_requested_at,created_at,updated_at,
  event:events(id,title,performer,starts_at,image_url,venue:venues(name,city,state,timezone)),
  seller:profiles!listings_seller_id_profiles_fkey(id,display_name,avatar_url,created_at),
  evidence:listing_evidence(count)
`;

export type ModListingFilters = {
  status?: string;
  q?: string;
  city?: string;
  delivery_method?: string;
  ticket_type?: string;
  instant_delivery?: boolean;
  accessibility?: boolean;
  price_min?: number;
  price_max?: number;
  sort?: "oldest" | "newest";
};

export const modListingsQuery = (f: ModListingFilters) =>
  queryOptions({
    queryKey: ["admin", "listings", f],
    queryFn: async (): Promise<ModListing[]> => {
      let q = supabase.from("listings").select(MOD_LISTING_SELECT);
      if (f.status && f.status !== "all") q = q.eq("status", f.status as never);
      else q = q.neq("status", "draft" as never);
      if (f.delivery_method) q = q.eq("delivery_method", f.delivery_method as never);
      if (f.ticket_type) q = q.eq("ticket_type", f.ticket_type);
      if (f.instant_delivery) q = q.eq("instant_delivery", true);
      if (f.accessibility) q = q.eq("accessibility_seating", true);
      if (f.price_min !== undefined) q = q.gte("price_per_ticket", f.price_min);
      if (f.price_max !== undefined) q = q.lte("price_per_ticket", f.price_max);
      const asc = (f.sort ?? "oldest") === "oldest";
      q = q.order("submitted_at", { ascending: asc, nullsFirst: false });
      q = q.limit(200);
      const { data, error } = await q;
      if (error) throw error;
      let rows = (data ?? []) as unknown as (ModListing & { evidence: { count: number }[] })[];
      // Client-side filters that touch joined tables
      const term = f.q?.trim().toLowerCase();
      if (term) {
        rows = rows.filter((r) => {
          const hay = [
            r.event?.title,
            r.event?.performer,
            r.event?.venue?.name,
            r.seller?.display_name,
            r.id,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return hay.includes(term);
        });
      }
      if (f.city) {
        const c = f.city.toLowerCase();
        rows = rows.filter((r) => (r.event?.venue?.city ?? "").toLowerCase().includes(c));
      }
      return rows.map((r) => ({
        ...r,
        evidence_count: r.evidence?.[0]?.count ?? 0,
      }));
    },
  });

// ---------- Listing detail ----------

export type ModListingDetail = ModListing & {
  seller_stats: {
    completed_sales: number;
    cancellation_count: number;
    prior_rejected: number;
    prior_suspended: number;
  };
  evidence: EvidenceRow[];
  audit: AuditRow[];
};

export type EvidenceRow = {
  id: string;
  listing_id: string;
  uploader_id: string;
  storage_path: string;
  file_type: string | null;
  review_status: string;
  review_notes: string | null;
  reviewer_id: string | null;
  reviewed_at: string | null;
  created_at: string;
};

export type AuditRow = {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  actor?: { display_name: string | null } | null;
};

export const modListingDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ["admin", "listing", id],
    queryFn: async (): Promise<ModListingDetail> => {
      const { data: base, error } = await supabase
        .from("listings")
        .select(MOD_LISTING_SELECT)
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      if (!base) throw new Error("Listing not found");

      const [evRes, auditRes, statsRes] = await Promise.all([
        supabase
          .from("listing_evidence")
          .select(
            "id,listing_id,uploader_id,storage_path,file_type,review_status,review_notes,reviewer_id,reviewed_at,created_at",
          )
          .eq("listing_id", id)
          .order("created_at", { ascending: true }),
        supabase
          .from("audit_logs")
          .select(
            "id,actor_id,action,entity_type,entity_id,metadata,created_at,actor:profiles!audit_logs_actor_id_profiles_fkey(display_name)",
          )
          .eq("entity_id", id)
          .order("created_at", { ascending: false })
          .limit(100),
        sellerStats((base as unknown as ModListing).seller_id),
      ]);
      if (evRes.error) throw evRes.error;
      if (auditRes.error) throw auditRes.error;

      const b = base as unknown as ModListing & { evidence?: { count: number }[] };
      return {
        ...b,
        evidence_count: (b.evidence?.[0]?.count as number | undefined) ?? evRes.data?.length ?? 0,
        seller_stats: statsRes,
        evidence: (evRes.data ?? []) as EvidenceRow[],
        audit: (auditRes.data ?? []) as unknown as AuditRow[],
      };
    },
  });

async function sellerStats(sellerId: string) {
  const [rej, susp] = await Promise.all([
    supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("seller_id", sellerId)
      .eq("status", "rejected" as never),
    supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("seller_id", sellerId)
      .eq("status", "suspended" as never),
  ]);
  return {
    completed_sales: 0,
    cancellation_count: 0,
    prior_rejected: rej.count ?? 0,
    prior_suspended: susp.count ?? 0,
  };
}

export async function getEvidenceSignedUrl(storagePath: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from("listing-evidence")
    .createSignedUrl(storagePath, 300);
  if (error || !data) throw error ?? new Error("Failed to sign URL");
  return data.signedUrl;
}

// ---------- Event requests ----------

export type ModEventRequest = {
  id: string;
  requester_id: string;
  title: string;
  performer: string | null;
  venue_name: string | null;
  city: string | null;
  state: string | null;
  starts_at: string | null;
  external_url: string | null;
  notes: string | null;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  moderation_reason: string | null;
  staff_notes: string | null;
  duplicate_of_event_id: string | null;
  created_event_id: string | null;
  created_at: string;
  updated_at: string;
  requester: { id: string; display_name: string | null } | null;
};

const MOD_REQUEST_SELECT = `
  id,requester_id,title,performer,venue_name,city,state,starts_at,external_url,notes,status,
  reviewed_by,reviewed_at,moderation_reason,staff_notes,duplicate_of_event_id,created_event_id,
  created_at,updated_at,
  requester:profiles!event_requests_requester_id_profiles_fkey(id,display_name)
`;

export const modEventRequestsQuery = (status: string = "pending") =>
  queryOptions({
    queryKey: ["admin", "event-requests", status],
    queryFn: async (): Promise<ModEventRequest[]> => {
      let q = supabase
        .from("event_requests")
        .select(MOD_REQUEST_SELECT)
        .order("created_at", { ascending: true });
      if (status && status !== "all") q = q.eq("status", status);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as ModEventRequest[];
    },
  });

export async function findDuplicateEvents(req: ModEventRequest) {
  const words = req.title
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 6)
    .join(" | ");
  let q = supabase
    .from("events")
    .select("id,title,performer,starts_at,venue:venues(name,city,state)")
    .limit(10);
  if (words) q = q.textSearch("search_tsv", words, { type: "websearch", config: "simple" });
  const { data } = await q;
  return (data ?? []) as unknown as Array<{
    id: string;
    title: string;
    performer: string | null;
    starts_at: string;
    venue: { name: string; city: string; state: string | null } | null;
  }>;
}

// ---------- Overview counts ----------

export type OverviewCounts = {
  pending: number;
  needs_info: number;
  approved_recent: number;
  rejected_recent: number;
  suspended: number;
  event_requests_pending: number;
  oldest_pending_age_hours: number | null;
  my_actions_24h: number;
};

export const overviewQuery = (staffUserId: string | null) =>
  queryOptions({
    queryKey: ["admin", "overview", staffUserId],
    queryFn: async (): Promise<OverviewCounts> => {
      const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
      const since24 = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const [pend, needs, appr, rej, susp, evReq, oldest, myActs] = await Promise.all([
        supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending_review" as never),
        supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .eq("status", "needs_info" as never),
        supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .eq("status", "active" as never)
          .gte("published_at", since),
        supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .eq("status", "rejected" as never)
          .gte("reviewed_at", since),
        supabase
          .from("listings")
          .select("id", { count: "exact", head: true })
          .eq("status", "suspended" as never),
        supabase
          .from("event_requests")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        supabase
          .from("listings")
          .select("submitted_at")
          .eq("status", "pending_review" as never)
          .order("submitted_at", { ascending: true })
          .limit(1)
          .maybeSingle(),
        staffUserId
          ? supabase
              .from("audit_logs")
              .select("id", { count: "exact", head: true })
              .eq("actor_id", staffUserId)
              .gte("created_at", since24)
          : Promise.resolve({ count: 0 } as { count: number }),
      ]);
      const oldestAt = (oldest as { data?: { submitted_at: string | null } | null }).data
        ?.submitted_at;
      const oldestHours = oldestAt
        ? Math.floor((Date.now() - new Date(oldestAt).getTime()) / 3600_000)
        : null;
      return {
        pending: pend.count ?? 0,
        needs_info: needs.count ?? 0,
        approved_recent: appr.count ?? 0,
        rejected_recent: rej.count ?? 0,
        suspended: susp.count ?? 0,
        event_requests_pending: evReq.count ?? 0,
        oldest_pending_age_hours: oldestHours,
        my_actions_24h: (myActs as { count: number | null }).count ?? 0,
      };
    },
  });
