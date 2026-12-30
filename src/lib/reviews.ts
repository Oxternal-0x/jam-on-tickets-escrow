import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type ReviewRow = {
  id: string;
  transaction_id: string;
  reviewer_id: string;
  reviewed_user_id: string;
  reviewer_role: "buyer" | "seller";
  rating: number;
  comment: string | null;
  response: string | null;
  response_at: string | null;
  created_at: string;
  reviewer?: { display_name: string | null; avatar_url: string | null } | null;
};

export const reviewsForTxQuery = (txId: string) =>
  queryOptions({
    queryKey: ["reviews", "tx", txId],
    queryFn: async (): Promise<ReviewRow[]> => {
      const { data, error } = await supabase
        .from("reviews")
        .select(
          `id,transaction_id,reviewer_id,reviewed_user_id,reviewer_role,rating,comment,response,response_at,created_at,
           reviewer:profiles!reviews_reviewer_id_fkey(display_name,avatar_url)`,
        )
        .eq("transaction_id", txId)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as ReviewRow[];
    },
    staleTime: 15_000,
  });

export const reviewsForUserQuery = (userId: string) =>
  queryOptions({
    queryKey: ["reviews", "user", userId],
    queryFn: async (): Promise<ReviewRow[]> => {
      const { data, error } = await supabase
        .from("reviews")
        .select(
          `id,transaction_id,reviewer_id,reviewed_user_id,reviewer_role,rating,comment,response,response_at,created_at,
           reviewer:profiles!reviews_reviewer_id_fkey(display_name,avatar_url)`,
        )
        .eq("reviewed_user_id", userId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as unknown as ReviewRow[];
    },
  });

export async function submitReview(input: {
  transactionId: string;
  rating: number;
  comment?: string | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc("submit_review", {
    _transaction_id: input.transactionId,
    _rating: input.rating,
    _comment: input.comment ?? "",
  });
  if (error) throw error;
  return data as unknown as string;
}

export async function replyToReview(reviewId: string, response: string) {
  const { error } = await supabase.rpc("reply_to_review", {
    _review_id: reviewId,
    _response: response,
  });
  if (error) throw error;
}

export async function autoCompleteTransactions(limit = 50): Promise<number> {
  const { data, error } = await supabase.rpc("auto_complete_transactions", { _limit: limit });
  if (error) throw error;
  return (data as number) ?? 0;
}
