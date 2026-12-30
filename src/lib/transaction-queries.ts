import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type TransactionStatus =
  | "draft"
  | "reserved"
  | "awaiting_payment"
  | "payment_authorizing"
  | "payment_processing"
  | "payment_failed"
  | "funds_protected"
  | "awaiting_delivery"
  | "delivered"
  | "buyer_review_period"
  | "completed"
  | "cancelled"
  | "reservation_expired"
  | "refunded"
  | "disputed";

export type TransactionRow = {
  id: string;
  listing_id: string;
  buyer_id: string;
  seller_id: string;
  quantity: number;
  price_per_ticket?: number | null;
  subtotal: number;
  buyer_fee: number;
  seller_fee: number;
  network_fee: number;
  total: number;
  seller_proceeds: number;
  currency: string;
  status: TransactionStatus;
  reservation_expires_at: string | null;
  seller_delivery_deadline: string | null;
  buyer_review_deadline: string | null;
  payment_method: string | null;
  escrow_provider: string | null;
  created_at: string;
  cancelled_at: string | null;
  completed_at: string | null;
  provider_transfer_reference: string | null;
  provider_transfer_sent_at: string | null;
  listing: {
    id: string;
    price_per_ticket: number;
    section: string | null;
    row: string | null;
    seat_start: string | null;
    seat_end: string | null;
    general_admission: boolean;
    delivery_method: string;
    original_provider: string | null;
    event: {
      id: string;
      title: string;
      performer: string | null;
      starts_at: string;
      image_url: string | null;
      provider: string;
      event_url: string | null;
      venue: { name: string; city: string; state: string | null } | null;
    } | null;
  } | null;
  buyer: { display_name: string } | null;
  seller: { display_name: string; seller_rating: number | null } | null;
};

const TX_SELECT = `
  id,listing_id,buyer_id,seller_id,quantity,subtotal,buyer_fee,seller_fee,network_fee,total,seller_proceeds,
  currency,status,reservation_expires_at,seller_delivery_deadline,buyer_review_deadline,payment_method,escrow_provider,
  created_at,cancelled_at,completed_at,provider_transfer_reference,provider_transfer_sent_at,
  listing:listings(id,price_per_ticket,section,row,seat_start,seat_end,general_admission,delivery_method,original_provider,
    event:events(id,title,performer,starts_at,image_url,provider,event_url,venue:venues(name,city,state))),
  buyer:profiles!transactions_buyer_id_fkey(display_name),
  seller:profiles!transactions_seller_id_fkey(display_name,seller_rating)
`;

export const myPurchasesQuery = queryOptions({
  queryKey: ["transactions", "purchases"],
  queryFn: async (): Promise<TransactionRow[]> => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return [];
    const { data, error } = await supabase
      .from("transactions")
      .select(TX_SELECT)
      .eq("buyer_id", u.user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as unknown as TransactionRow[];
  },
  staleTime: 10_000,
});

export const mySalesQuery = queryOptions({
  queryKey: ["transactions", "sales"],
  queryFn: async (): Promise<TransactionRow[]> => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) return [];
    const { data, error } = await supabase
      .from("transactions")
      .select(TX_SELECT)
      .eq("seller_id", u.user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as unknown as TransactionRow[];
  },
  staleTime: 10_000,
});

export type TransactionEvent = {
  id: string;
  transaction_id: string;
  actor_id: string | null;
  event_type: string;
  previous_status: string | null;
  new_status: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

export const transactionDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ["transactions", id],
    queryFn: async (): Promise<{ tx: TransactionRow | null; events: TransactionEvent[] }> => {
      const [txRes, evRes] = await Promise.all([
        supabase.from("transactions").select(TX_SELECT).eq("id", id).maybeSingle(),
        supabase
          .from("transaction_events")
          .select("*")
          .eq("transaction_id", id)
          .order("created_at", { ascending: true }),
      ]);
      if (txRes.error) throw txRes.error;
      if (evRes.error) throw evRes.error;
      return {
        tx: (txRes.data as unknown as TransactionRow | null) ?? null,
        events: (evRes.data ?? []) as unknown as TransactionEvent[],
      };
    },
    staleTime: 5_000,
  });
