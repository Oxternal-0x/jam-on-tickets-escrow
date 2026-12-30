import { supabase } from "@/integrations/supabase/client";

export type ListingAction = "approve" | "reject" | "request_info" | "suspend";

export async function moderateListing(args: {
  listingId: string;
  action: ListingAction;
  reason?: string | null;
  staffNotes?: string | null;
}) {
  const { data, error } = await supabase.rpc("moderate_listing", {
    _listing_id: args.listingId,
    _action: args.action,
    _reason: args.reason ?? undefined,
    _staff_notes: args.staffNotes ?? undefined,
  });
  if (error) throw error;
  return data;
}

export type EvidenceReview = "pending" | "approved" | "insufficient" | "suspicious" | "rejected";

export async function setEvidenceReview(args: {
  evidenceId: string;
  status: EvidenceReview;
  notes?: string | null;
}) {
  const { data, error } = await supabase.rpc("set_evidence_review", {
    _evidence_id: args.evidenceId,
    _status: args.status,
    _notes: args.notes ?? undefined,
  });
  if (error) throw error;
  return data;
}

export type EventRequestAction =
  "approve_new" | "approve_link" | "reject" | "duplicate" | "request_info";

export async function moderateEventRequest(args: {
  requestId: string;
  action: EventRequestAction;
  reason?: string | null;
  staffNotes?: string | null;
  linkEventId?: string | null;
  newEvent?: {
    title?: string;
    performer?: string;
    category?: string;
    venue_name?: string;
    venue_city?: string;
    venue_state?: string;
    venue_timezone?: string;
    starts_at?: string;
    image_url?: string;
    description?: string;
  };
}) {
  const { data, error } = await supabase.rpc("moderate_event_request", {
    _request_id: args.requestId,
    _action: args.action,
    _reason: args.reason ?? undefined,
    _staff_notes: args.staffNotes ?? undefined,
    _link_event_id: args.linkEventId ?? undefined,
    _new_event: args.newEvent ? (args.newEvent as never) : undefined,
  });
  if (error) throw error;
  return data;
}
