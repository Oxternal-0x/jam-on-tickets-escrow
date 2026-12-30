import { supabase } from "@/integrations/supabase/client";
import type { SellerListing } from "./sell-queries";

export const EVIDENCE_BUCKET = "listing-evidence";
export const MAX_EVIDENCE_MB = 15;
export const ALLOWED_EVIDENCE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "application/pdf",
];

export type DraftPayload = Partial<{
  ticket_type: string;
  quantity_total: number;
  section: string | null;
  row: string | null;
  seat_start: string | null;
  seat_end: string | null;
  general_admission: boolean;
  accessibility_seating: boolean;
  original_provider: string | null;
  restrictions: string | null;
  seller_notes: string | null;
  instant_delivery: boolean;
  delivery_method: string;
  price_per_ticket: number;
  currency: string;
}>;

async function requireUser() {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Not signed in");
  return data.user;
}

export async function createDraftListing(eventId: string): Promise<SellerListing> {
  const user = await requireUser();
  const { data, error } = await supabase
    .from("listings")
    .insert({
      seller_id: user.id,
      event_id: eventId,
      quantity_total: 1,
      quantity_available: 1,
      price_per_ticket: 0,
      currency: "USD",
      // delivery_method is NOT NULL — pick a placeholder the user can change.
      delivery_method: "mobile_transfer" as never,
      status: "draft" as never,
      // Must match the insert guard / RLS policy, independent of the column default.
      verification_status: "pending",
    })
    .select("*")
    .single();
  if (error) throw error;
  return data as unknown as SellerListing;
}

export async function updateDraftListing(id: string, patch: DraftPayload): Promise<SellerListing> {
  const clean = { ...patch };
  if (clean.quantity_total !== undefined) {
    // Keep quantity_available in step with total while the listing is a draft
    (clean as Record<string, unknown>).quantity_available = clean.quantity_total;
  }
  const { data, error } = await supabase
    .from("listings")
    .update(clean as never)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as unknown as SellerListing;
}

export async function submitListing(id: string): Promise<SellerListing> {
  const { data, error } = await supabase.rpc(
    "submit_listing" as never,
    {
      _listing_id: id,
    } as never,
  );
  if (error) throw error;
  return data as unknown as SellerListing;
}

export async function cancelListing(id: string): Promise<SellerListing> {
  const { data, error } = await supabase.rpc(
    "cancel_listing" as never,
    {
      _listing_id: id,
    } as never,
  );
  if (error) throw error;
  return data as unknown as SellerListing;
}

export async function deleteDraftListing(id: string): Promise<void> {
  const { error } = await supabase.rpc(
    "delete_draft_listing" as never,
    {
      _listing_id: id,
    } as never,
  );
  if (error) throw error;
}

export async function uploadEvidence(listingId: string, file: File) {
  const user = await requireUser();
  if (file.size > MAX_EVIDENCE_MB * 1024 * 1024) {
    throw new Error(`File too large (max ${MAX_EVIDENCE_MB}MB)`);
  }
  if (file.type && !ALLOWED_EVIDENCE_TYPES.includes(file.type)) {
    throw new Error("Unsupported file type");
  }
  const ext = file.name.split(".").pop() ?? "bin";
  const path = `${user.id}/${listingId}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (up.error) throw up.error;
  const { data, error } = await supabase
    .from("listing_evidence")
    .insert({
      listing_id: listingId,
      uploader_id: user.id,
      storage_path: path,
      file_type: file.type || null,
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteEvidence(evidenceId: string, storagePath: string) {
  const { error: sErr } = await supabase.storage.from(EVIDENCE_BUCKET).remove([storagePath]);
  if (sErr) throw sErr;
  const { error } = await supabase.from("listing_evidence").delete().eq("id", evidenceId);
  if (error) throw error;
}

export async function createEventRequest(payload: {
  title: string;
  performer?: string;
  venue_name?: string;
  city?: string;
  state?: string;
  starts_at?: string;
  external_url?: string;
  notes?: string;
}) {
  const user = await requireUser();
  const { data, error } = await supabase
    .from("event_requests")
    .insert({ ...payload, requester_id: user.id })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}
