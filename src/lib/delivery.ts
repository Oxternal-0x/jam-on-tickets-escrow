import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type DeliveryStatus =
  "pending" | "uploaded" | "delivered" | "viewed" | "accepted" | "replaced" | "cancelled";

export type DeliveryRow = {
  id: string;
  transaction_id: string;
  seller_id: string;
  storage_path: string | null;
  original_filename: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  transfer_reference: string | null;
  seller_note: string | null;
  delivery_method: string;
  status: DeliveryStatus;
  delivered_at: string | null;
  first_accessed_at: string | null;
  viewed_at: string | null;
  accepted_at: string | null;
  created_at: string;
  updated_at: string;
};

export const TICKET_ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
export const TICKET_MAX_BYTES = 15 * 1024 * 1024;

export const deliveryForTxQuery = (txId: string) =>
  queryOptions({
    queryKey: ["delivery", txId],
    queryFn: async (): Promise<DeliveryRow | null> => {
      const { data, error } = await supabase
        .from("ticket_deliveries")
        .select("*")
        .eq("transaction_id", txId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as unknown as DeliveryRow | null) ?? null;
    },
    staleTime: 5_000,
  });

export async function startDelivery(txId: string): Promise<DeliveryRow> {
  const { data, error } = await supabase.rpc("start_ticket_delivery", { _tx_id: txId });
  if (error) throw error;
  return data as DeliveryRow;
}

export async function uploadTicketFile(input: {
  txId: string;
  sellerId: string;
  deliveryId: string;
  file: File;
}): Promise<{ path: string; mime: string; size: number; originalName: string }> {
  const { file, txId, sellerId, deliveryId } = input;
  if (!TICKET_ALLOWED_MIME.has(file.type)) throw new Error("Unsupported ticket file type");
  if (file.size > TICKET_MAX_BYTES) throw new Error("File exceeds 15 MB");
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().slice(0, 8);
  const uuid = crypto.randomUUID();
  const path = `${txId}/${sellerId}/${deliveryId}/${uuid}.${ext}`;
  const { error } = await supabase.storage
    .from("delivered-tickets")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return { path, mime: file.type, size: file.size, originalName: file.name };
}

export async function finalizeDelivery(input: {
  deliveryId: string;
  storagePath: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sellerNote?: string | null;
}): Promise<DeliveryRow> {
  const params: Record<string, unknown> = {
    _delivery_id: input.deliveryId,
    _storage_path: input.storagePath,
    _original_filename: input.originalFilename,
    _mime_type: input.mimeType,
    _size_bytes: input.sizeBytes,
  };
  if (input.sellerNote) params._seller_note = input.sellerNote;
  const { data, error } = await supabase.rpc("finalize_ticket_delivery", params as never);
  if (error) throw error;
  return data as unknown as DeliveryRow;
}

export async function recordExternalTransfer(input: {
  txId: string;
  reference: string;
  sellerNote?: string | null;
}): Promise<DeliveryRow> {
  const params: Record<string, unknown> = {
    _tx_id: input.txId,
    _transfer_reference: input.reference,
  };
  if (input.sellerNote) params._seller_note = input.sellerNote;
  const { data, error } = await supabase.rpc("record_external_transfer_delivery", params as never);
  if (error) throw error;
  return data as unknown as DeliveryRow;
}

export async function markProviderTransferSent(input: {
  txId: string;
  reference: string;
  sellerNote?: string | null;
}): Promise<DeliveryRow> {
  const params: Record<string, unknown> = {
    _tx_id: input.txId,
    _reference: input.reference,
  };
  if (input.sellerNote) params._seller_note = input.sellerNote;
  const { data, error } = await supabase.rpc("mark_provider_transfer_sent", params as never);
  if (error) throw error;
  return data as unknown as DeliveryRow;
}

export async function accessDelivery(deliveryId: string): Promise<{
  delivery: DeliveryRow;
  signedUrl: string | null;
}> {
  const { data, error } = await supabase.rpc("record_delivery_access", {
    _delivery_id: deliveryId,
  });
  if (error) throw error;
  const delivery = data as unknown as DeliveryRow;
  if (!delivery.storage_path) return { delivery, signedUrl: null };
  const signed = await supabase.storage
    .from("delivered-tickets")
    .createSignedUrl(delivery.storage_path, 300);
  if (signed.error) throw signed.error;
  return { delivery, signedUrl: signed.data.signedUrl };
}

export async function acceptDelivery(txId: string) {
  const { data, error } = await supabase.rpc("accept_ticket_delivery", { _tx_id: txId });
  if (error) throw error;
  return data;
}
