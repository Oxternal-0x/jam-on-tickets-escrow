import { useState } from "react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Star } from "lucide-react";
import { replyToReview, reviewsForTxQuery, submitReview, type ReviewRow } from "@/lib/reviews";
import type { TransactionRow } from "@/lib/transaction-queries";
import { Button } from "@/components/ui/button";

type Props = { tx: TransactionRow; currentUserId: string | null };

export function ReviewPanel({ tx, currentUserId }: Props) {
  const { data: reviews } = useSuspenseQuery(reviewsForTxQuery(tx.id));

  const perspective: "buyer" | "seller" | "other" =
    currentUserId === tx.buyer_id ? "buyer" : currentUserId === tx.seller_id ? "seller" : "other";

  const myRole: "buyer" | "seller" | null =
    perspective === "buyer" ? "buyer" : perspective === "seller" ? "seller" : null;

  const alreadyReviewed = myRole ? reviews.some((r) => r.reviewer_role === myRole) : true;

  const canReview = tx.status === "completed" && myRole && !alreadyReviewed;

  return (
    <div className="space-y-4">
      {canReview && <ComposeReview tx={tx} />}
      {reviews.length === 0 && !canReview && (
        <div className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
          {tx.status === "completed"
            ? "No reviews yet."
            : "Reviews open after the transaction completes."}
        </div>
      )}
      {reviews.map((r) => (
        <ReviewCard key={r.id} review={r} currentUserId={currentUserId} tx={tx} />
      ))}
    </div>
  );
}

function ComposeReview({ tx }: { tx: TransactionRow }) {
  const qc = useQueryClient();
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState("");

  const submit = useMutation({
    mutationFn: () => submitReview({ transactionId: tx.id, rating, comment: comment || null }),
    onSuccess: async () => {
      toast.success("Review submitted");
      setComment("");
      await qc.invalidateQueries({ queryKey: ["reviews", "tx", tx.id] });
    },
    onError: (e: Error) => toast.error(e.message || "Failed to submit review"),
  });

  return (
    <form
      className="rounded-2xl border border-border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit.mutate();
      }}
    >
      <h3 className="text-sm font-semibold">Leave a review</h3>
      <div className="mt-3 flex items-center gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            onClick={() => setRating(n)}
            className="p-1"
          >
            <Star
              className={`h-6 w-6 ${n <= rating ? "fill-warning text-warning" : "text-muted-foreground"}`}
            />
          </button>
        ))}
        <span className="ml-2 text-sm text-muted-foreground">{rating}/5</span>
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={3}
        maxLength={1000}
        placeholder="Share your experience (optional)"
        className="mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
      />
      <div className="mt-3 flex justify-end">
        <Button type="submit" size="sm" disabled={submit.isPending}>
          {submit.isPending ? "Submitting…" : "Submit review"}
        </Button>
      </div>
    </form>
  );
}

function ReviewCard({
  review,
  currentUserId,
  tx,
}: {
  review: ReviewRow;
  currentUserId: string | null;
  tx: TransactionRow;
}) {
  const qc = useQueryClient();
  const [reply, setReply] = useState("");
  const [showReply, setShowReply] = useState(false);
  const canReply = currentUserId === review.reviewed_user_id && !review.response;

  const send = useMutation({
    mutationFn: () => replyToReview(review.id, reply),
    onSuccess: async () => {
      toast.success("Response posted");
      setReply("");
      setShowReply(false);
      await qc.invalidateQueries({ queryKey: ["reviews", "tx", tx.id] });
    },
    onError: (e: Error) => toast.error(e.message || "Failed to post response"),
  });

  return (
    <article className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <Star
                key={n}
                className={`h-4 w-4 ${n <= review.rating ? "fill-warning text-warning" : "text-muted-foreground/40"}`}
              />
            ))}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {review.reviewer?.display_name ?? "User"} · {review.reviewer_role} ·{" "}
            {new Date(review.created_at).toLocaleDateString()}
          </div>
        </div>
      </div>
      {review.comment && <p className="mt-3 whitespace-pre-wrap text-sm">{review.comment}</p>}
      {review.response && (
        <div className="mt-3 rounded-lg border border-dashed border-border bg-muted/40 p-3 text-sm">
          <div className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            Response
          </div>
          <p className="mt-1 whitespace-pre-wrap">{review.response}</p>
        </div>
      )}
      {canReply && !showReply && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShowReply(true)}>
          Respond
        </Button>
      )}
      {canReply && showReply && (
        <div className="mt-3 space-y-2">
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="Your response"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowReply(false);
                setReply("");
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => send.mutate()}
              disabled={send.isPending || reply.trim().length < 3}
            >
              {send.isPending ? "Posting…" : "Post response"}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}
