import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type DisputeStatus =
  "open" | "under_review" | "resolved_buyer" | "resolved_seller" | "cancelled";

export type DisputeEvidence = {
  path: string;
  name: string;
  mime: string;
  size: number;
};

export type DisputeRow = {
  id: string;
  transaction_id: string;
  opened_by: string;
  reason: string;
  description: string | null;
  status: DisputeStatus;
  category: string | null;
  desired_outcome: string | null;
  requested_amount: number | null;
  resolution: string | null;
  resolution_type: string | null;
  refund_amount: number | null;
  assigned_to: string | null;
  resolved_by: string | null;
  opened_at: string;
  resolved_at: string | null;
  evidence: DisputeEvidence[];
  opener?: { display_name: string | null } | null;
  transaction?: {
    id: string;
    status: string;
    total: number;
    currency: string;
    buyer_id: string;
    seller_id: string;
    buyer: { display_name: string | null } | null;
    seller: { display_name: string | null } | null;
    listing: {
      event: { title: string; starts_at: string } | null;
    } | null;
  } | null;
};

export const DISPUTE_CATEGORIES = [
  { id: "not_delivered", label: "Tickets not delivered" },
  { id: "invalid_tickets", label: "Tickets invalid or don't work" },
  { id: "wrong_seats", label: "Wrong seats or section" },
  { id: "listing_misrepresented", label: "Listing was misrepresented" },
  { id: "event_cancelled", label: "Event was cancelled or postponed" },
  { id: "other", label: "Other issue" },
] as const;

export const DESIRED_OUTCOMES = [
  { id: "full_refund", label: "Full refund" },
  { id: "partial_refund", label: "Partial refund" },
  { id: "replacement", label: "Replacement tickets" },
  { id: "release_funds", label: "Release funds to seller" },
] as const;

export const DISPUTE_EVIDENCE_MAX = 5 * 1024 * 1024;
export const DISPUTE_EVIDENCE_ALLOWED = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

const DISPUTE_SELECT_BASE = `
  id,transaction_id,opened_by,reason,description,status,category,desired_outcome,requested_amount,
  resolution,resolution_type,refund_amount,assigned_to,resolved_by,opened_at,resolved_at,evidence
`;

export const disputesForTxQuery = (txId: string) =>
  queryOptions({
    queryKey: ["disputes", "tx", txId],
    queryFn: async (): Promise<DisputeRow[]> => {
      const { data, error } = await supabase
        .from("disputes")
        .select(DISPUTE_SELECT_BASE)
        .eq("transaction_id", txId)
        .order("opened_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as DisputeRow[];
    },
    staleTime: 10_000,
  });

export const adminDisputesQuery = (status: string = "open") =>
  queryOptions({
    queryKey: ["admin", "disputes", status],
    queryFn: async (): Promise<DisputeRow[]> => {
      let q = supabase
        .from("disputes")
        .select(
          `${DISPUTE_SELECT_BASE},
           opener:profiles!disputes_opened_by_fkey(display_name),
           transaction:transactions!disputes_transaction_id_fkey(
             id,status,total,currency,buyer_id,seller_id,
             buyer:profiles!transactions_buyer_id_fkey(display_name),
             seller:profiles!transactions_seller_id_fkey(display_name),
             listing:listings(event:events(title,starts_at)))
          `,
        )
        .order("opened_at", { ascending: true })
        .limit(200);
      if (status && status !== "all") q = q.eq("status", status as DisputeStatus);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as DisputeRow[];
    },
    staleTime: 10_000,
  });

export const adminDisputeDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ["admin", "disputes", "detail", id],
    queryFn: async (): Promise<DisputeRow | null> => {
      const { data, error } = await supabase
        .from("disputes")
        .select(
          `${DISPUTE_SELECT_BASE},
           opener:profiles!disputes_opened_by_fkey(display_name),
           transaction:transactions!disputes_transaction_id_fkey(
             id,status,total,currency,buyer_id,seller_id,
             buyer:profiles!transactions_buyer_id_fkey(display_name),
             seller:profiles!transactions_seller_id_fkey(display_name),
             listing:listings(event:events(title,starts_at)))
          `,
        )
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return (data as unknown as DisputeRow | null) ?? null;
    },
  });

export const adminDisputeCountsQuery = queryOptions({
  queryKey: ["admin", "disputes", "counts"],
  queryFn: async () => {
    const [open, review, resolved] = await Promise.all([
      supabase.from("disputes").select("id", { count: "exact", head: true }).eq("status", "open"),
      supabase
        .from("disputes")
        .select("id", { count: "exact", head: true })
        .eq("status", "under_review"),
      supabase
        .from("disputes")
        .select("id", { count: "exact", head: true })
        .in("status", ["resolved_buyer", "resolved_seller", "cancelled"])
        .gte("resolved_at", new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString()),
    ]);
    return {
      open: open.count ?? 0,
      under_review: review.count ?? 0,
      resolved_recent: resolved.count ?? 0,
    };
  },
  staleTime: 30_000,
});

export async function uploadDisputeEvidence(
  disputeIdOrDraft: string,
  file: File,
): Promise<DisputeEvidence> {
  if (!DISPUTE_EVIDENCE_ALLOWED.has(file.type)) throw new Error("Unsupported file type");
  if (file.size > DISPUTE_EVIDENCE_MAX) throw new Error("File exceeds 5 MB");
  const { data: u } = await supabase.auth.getUser();
  const uid = u.user?.id;
  if (!uid) throw new Error("Not signed in");
  const ext = file.name.split(".").pop() ?? "bin";
  const path = `${disputeIdOrDraft}/${uid}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("dispute-evidence").upload(path, file, {
    cacheControl: "3600",
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;
  return { path, name: file.name, mime: file.type, size: file.size };
}

export async function signDisputeEvidence(path: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from("dispute-evidence")
    .createSignedUrl(path, 300);
  if (error || !data) throw error ?? new Error("Failed to sign URL");
  return data.signedUrl;
}

export async function openDispute(input: {
  transactionId: string;
  category: string;
  reason: string;
  description: string;
  desiredOutcome: string;
  requestedAmount?: number | null;
  evidence: DisputeEvidence[];
}): Promise<string> {
  const { data, error } = await supabase.rpc("open_dispute", {
    _transaction_id: input.transactionId,
    _category: input.category,
    _reason: input.reason,
    _description: input.description,
    _desired_outcome: input.desiredOutcome,
    _requested_amount: input.requestedAmount ?? undefined,
    _evidence: input.evidence as unknown as never,
  });
  if (error) throw error;
  return data as unknown as string;
}

export type ResolutionType =
  "refund_buyer" | "partial_refund" | "release_seller" | "cancel_dispute";

export async function resolveDispute(input: {
  disputeId: string;
  resolutionType: ResolutionType;
  note: string;
  refundAmount?: number | null;
}) {
  const { error } = await supabase.rpc("resolve_dispute", {
    _dispute_id: input.disputeId,
    _resolution_type: input.resolutionType,
    _resolution_note: input.note,
    _refund_amount: input.refundAmount ?? undefined,
  });
  if (error) throw error;
}
