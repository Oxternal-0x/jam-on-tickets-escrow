import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Paperclip, Send, ShieldAlert, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  conversationForTxQuery,
  ensureConversation,
  markConversationRead,
  newClientId,
  sendMessage,
  uploadAttachment,
  signedAttachmentUrl,
  MESSAGE_MAX_LEN,
  ATTACH_MAX_BYTES,
  ATTACH_ALLOWED,
  type MessageRow,
} from "@/lib/messaging";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  txId: string;
  currentUserId: string | null;
  canMessage: boolean;
  disabledReason?: string;
  counterpartyName?: string | null;
};

export function MessagePanel({
  txId,
  currentUserId,
  canMessage,
  disabledReason,
  counterpartyName,
}: Props) {
  const qc = useQueryClient();
  const { data } = useSuspenseQuery(conversationForTxQuery(txId));
  const [conversationId, setConversationId] = useState<string | null>(data.conversationId);
  const [messages, setMessages] = useState<MessageRow[]>(data.messages);
  const [text, setText] = useState("");
  const [attaching, setAttaching] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Reconcile server data
  useEffect(() => {
    setConversationId(data.conversationId);
    setMessages(data.messages);
  }, [data.conversationId, data.messages]);

  // Ensure conversation on mount when allowed
  useEffect(() => {
    if (conversationId || !canMessage) return;
    let cancelled = false;
    (async () => {
      try {
        const id = await ensureConversation(txId);
        if (!cancelled) {
          setConversationId(id);
          qc.invalidateQueries({ queryKey: ["conversation", txId] });
        }
      } catch {
        /* silent */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [conversationId, canMessage, txId, qc]);

  // Realtime subscription
  useEffect(() => {
    if (!conversationId) return;
    const channel = supabase
      .channel(`conv:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const m = payload.new as MessageRow;
          setMessages((cur) => {
            // dedupe by id or optimistic client_id
            if (cur.some((x) => x.id === m.id)) return cur;
            if (m.client_id) {
              const withClient = cur.filter(
                (x) => !(x.id.startsWith("temp:") && x.client_id === m.client_id),
              );
              return [...withClient, m];
            }
            return [...cur, m];
          });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const m = payload.new as MessageRow;
          setMessages((cur) => cur.map((x) => (x.id === m.id ? { ...x, ...m } : x)));
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [conversationId]);

  // Autoscroll
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  // Mark read when visible
  useEffect(() => {
    if (!conversationId || !currentUserId) return;
    const hasUnread = messages.some(
      (m) => m.sender_id && m.sender_id !== currentUserId && !m.read_at,
    );
    if (!hasUnread) return;
    markConversationRead(conversationId)
      .then(() => {
        qc.invalidateQueries({ queryKey: ["transactions"] });
      })
      .catch(() => {});
  }, [conversationId, currentUserId, messages, qc]);

  const send = useMutation({
    mutationFn: async (payload: { body: string; attachmentFile: File | null }) => {
      const clientId = newClientId();
      const optimistic: MessageRow = {
        id: `temp:${clientId}`,
        conversation_id: conversationId ?? "",
        sender_id: currentUserId,
        body: payload.body || null,
        message_type: "user",
        attachment_path: null,
        attachment_mime: null,
        attachment_size: null,
        attachment_original_name: payload.attachmentFile?.name ?? null,
        client_id: clientId,
        read_at: null,
        created_at: new Date().toISOString(),
      };
      setMessages((cur) => [...cur, optimistic]);
      let attachment = null;
      if (payload.attachmentFile && currentUserId) {
        attachment = await uploadAttachment(txId, currentUserId, payload.attachmentFile);
      }
      return sendMessage({ txId, body: payload.body, clientId, attachment });
    },
    onError: (err: Error, _v, _ctx) => {
      toast.error(err.message || "Failed to send");
      setMessages((cur) => cur.filter((m) => !m.id.startsWith("temp:")));
    },
    onSuccess: () => {
      setText("");
      if (fileRef.current) fileRef.current.value = "";
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    const file = fileRef.current?.files?.[0] ?? null;
    if (!body && !file) return;
    if (body.length > MESSAGE_MAX_LEN) {
      toast.error(`Message too long (max ${MESSAGE_MAX_LEN})`);
      return;
    }
    if (file && !ATTACH_ALLOWED.has(file.type)) {
      toast.error("Unsupported file type");
      return;
    }
    if (file && file.size > ATTACH_MAX_BYTES) {
      toast.error("File exceeds 10 MB");
      return;
    }
    setAttaching(!!file);
    try {
      await send.mutateAsync({ body, attachmentFile: file });
    } finally {
      setAttaching(false);
    }
  };

  return (
    <div className="flex h-[600px] flex-col rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Messages</h2>
          {counterpartyName && (
            <p className="text-xs text-muted-foreground">with {counterpartyName}</p>
          )}
        </div>
        <div className="flex items-center gap-1 text-[11px] text-warning">
          <ShieldAlert className="h-3 w-3" /> Keep the deal on-platform
        </div>
      </div>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {messages.length === 0 && (
          <p className="mt-16 text-center text-sm text-muted-foreground">
            No messages yet. Say hello to coordinate the delivery.
          </p>
        )}
        {messages.map((m) => (
          <MessageBubble key={m.id} m={m} isMe={m.sender_id === currentUserId} />
        ))}
      </div>

      {canMessage ? (
        <form onSubmit={handleSubmit} className="border-t border-border p-3">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a message…"
            className="min-h-[70px] resize-none"
            maxLength={MESSAGE_MAX_LEN}
            aria-label="Message body"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <Paperclip className="h-4 w-4" />
              <span>Attach (PDF/PNG/JPG/WebP, ≤10MB)</span>
              <input
                ref={fileRef}
                type="file"
                className="sr-only"
                accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*"
              />
            </label>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-muted-foreground">
                {text.length}/{MESSAGE_MAX_LEN}
              </span>
              <Button type="submit" size="sm" disabled={send.isPending || attaching}>
                {send.isPending || attaching ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span className="ml-1">Send</span>
              </Button>
            </div>
          </div>
        </form>
      ) : (
        <div className="border-t border-border p-4 text-center text-xs text-muted-foreground">
          {disabledReason || "Messaging is not available in this state."}
        </div>
      )}
    </div>
  );
}

function MessageBubble({ m, isMe }: { m: MessageRow; isMe: boolean }) {
  const isSystem = m.message_type !== "user";
  if (isSystem) {
    return (
      <div className="mx-auto max-w-md rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2 text-center text-xs text-muted-foreground">
        {m.body}
      </div>
    );
  }
  return (
    <div className={`flex ${isMe ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm ${isMe ? "bg-primary text-primary-foreground" : "bg-muted"}`}
      >
        {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
        {m.attachment_path && (
          <Attachment
            path={m.attachment_path}
            name={m.attachment_original_name}
            mime={m.attachment_mime}
          />
        )}
        <div className="mt-1 text-[10px] opacity-70">
          {new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          {isMe && (m.read_at ? " · Read" : " · Sent")}
        </div>
      </div>
    </div>
  );
}

function Attachment({
  path,
  name,
  mime,
}: {
  path: string;
  name: string | null;
  mime: string | null;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const load = async () => {
    try {
      const u = await signedAttachmentUrl(path);
      setUrl(u);
      window.open(u, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error((e as Error).message || "Attachment unavailable");
    }
  };
  return (
    <button
      type="button"
      onClick={load}
      className="mt-1 inline-flex items-center gap-1 rounded-md border border-current/30 px-2 py-1 text-xs underline-offset-2 hover:underline"
    >
      <Paperclip className="h-3.5 w-3.5" />
      <span className="max-w-[240px] truncate">{name || "Attachment"}</span>
      {mime && <span className="opacity-60">· {mime.split("/")[1]}</span>}
      {url && <span className="sr-only">Opened</span>}
    </button>
  );
}
