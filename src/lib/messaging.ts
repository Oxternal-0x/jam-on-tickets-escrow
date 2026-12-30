import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  body: string | null;
  message_type: "user" | "system" | "delivery_update" | "support";
  attachment_path: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  attachment_original_name: string | null;
  client_id: string | null;
  read_at: string | null;
  created_at: string;
};

export const MESSAGE_MAX_LEN = 2000;
export const ATTACH_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACH_ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

export function newClientId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export const conversationForTxQuery = (txId: string) =>
  queryOptions({
    queryKey: ["conversation", txId],
    queryFn: async (): Promise<{ conversationId: string | null; messages: MessageRow[] }> => {
      const conv = await supabase
        .from("conversations")
        .select("id")
        .eq("transaction_id", txId)
        .maybeSingle();
      if (conv.error) throw conv.error;
      if (!conv.data) return { conversationId: null, messages: [] };
      const msgs = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", conv.data.id)
        .order("created_at", { ascending: true })
        .limit(200);
      if (msgs.error) throw msgs.error;
      return {
        conversationId: conv.data.id,
        messages: (msgs.data ?? []) as unknown as MessageRow[],
      };
    },
    staleTime: 5_000,
  });

export async function ensureConversation(txId: string): Promise<string> {
  const { data, error } = await supabase.rpc("ensure_transaction_conversation", { _tx_id: txId });
  if (error) throw error;
  return data as string;
}

export async function sendMessage(input: {
  txId: string;
  body: string;
  clientId?: string;
  attachment?: {
    path: string;
    mime: string;
    size: number;
    originalName: string;
  } | null;
}): Promise<MessageRow> {
  const params: Record<string, unknown> = { _tx_id: input.txId, _body: input.body };
  if (input.clientId) params._client_id = input.clientId;
  if (input.attachment) {
    params._attachment_path = input.attachment.path;
    params._attachment_mime = input.attachment.mime;
    params._attachment_size = input.attachment.size;
    params._attachment_name = input.attachment.originalName;
  }
  const { data, error } = await supabase.rpc("send_transaction_message", params as never);
  if (error) throw error;
  return data as unknown as MessageRow;
}

export async function markConversationRead(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc("mark_conversation_read", {
    _conversation_id: conversationId,
  });
  if (error) throw error;
}

export async function uploadAttachment(
  txId: string,
  userId: string,
  file: File,
): Promise<{ path: string; mime: string; size: number; originalName: string }> {
  if (!ATTACH_ALLOWED.has(file.type)) throw new Error("Unsupported file type");
  if (file.size > ATTACH_MAX_BYTES) throw new Error("File exceeds 10 MB");
  const ext = (file.name.split(".").pop() || "bin").toLowerCase().slice(0, 8);
  const uuid = crypto.randomUUID();
  const path = `${txId}/${userId}/${uuid}.${ext}`;
  const { error } = await supabase.storage
    .from("message-attachments")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return { path, mime: file.type, size: file.size, originalName: file.name };
}

export async function signedAttachmentUrl(path: string, expiresIn = 300): Promise<string> {
  const { data, error } = await supabase.storage
    .from("message-attachments")
    .createSignedUrl(path, expiresIn);
  if (error) throw error;
  return data.signedUrl;
}
