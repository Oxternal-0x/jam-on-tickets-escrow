import { useMemo, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { calculateFees } from "@/lib/fees";
import { formatCurrency } from "@/lib/format";
import { newIdempotencyKey, reserveListing } from "@/lib/transaction-mutations";
import { ShieldCheck, Timer } from "lucide-react";

type Props = {
  listingId: string;
  pricePerTicket: number;
  currency: string;
  maxQuantity: number;
  sellerId: string;
  trigger?: React.ReactNode;
};

export function ReserveDialog({
  listingId,
  pricePerTicket,
  currency,
  maxQuantity,
  sellerId,
  trigger,
}: Props) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [idem] = useState(() => newIdempotencyKey());
  const [ownerBlock, setOwnerBlock] = useState<string | null>(null);
  const router = useRouter();
  const queryClient = useQueryClient();

  const options = useMemo(
    () => Array.from({ length: Math.min(maxQuantity, 10) }, (_, i) => i + 1),
    [maxQuantity],
  );

  const quote = useMemo(
    () => calculateFees({ pricePerTicket, quantity, currency }),
    [pricePerTicket, quantity, currency],
  );

  const mutation = useMutation({
    mutationFn: async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        router.navigate({ to: "/auth", search: {} });
        throw new Error("Please sign in to reserve tickets");
      }
      if (data.user.id === sellerId) {
        throw new Error("You cannot reserve your own listing");
      }
      return reserveListing({ listingId, quantity, idempotencyKey: idem });
    },
    onSuccess: async (res) => {
      toast.success("Tickets reserved. Complete checkout before the hold expires.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["discover"] }),
        queryClient.invalidateQueries({ queryKey: ["listings"] }),
        queryClient.invalidateQueries({ queryKey: ["events"] }),
        queryClient.invalidateQueries({ queryKey: ["transactions"] }),
      ]);
      setOpen(false);
      router.navigate({
        to: "/transactions/$transactionId",
        params: { transactionId: res.transactionId },
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Could not reserve tickets");
    },
  });

  async function handleOpen(next: boolean) {
    if (next) {
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        router.navigate({ to: "/auth", search: {} });
        return;
      }
      if (data.user.id === sellerId) {
        setOwnerBlock("You cannot reserve your own listing.");
      } else {
        setOwnerBlock(null);
      }
    }
    setOpen(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogTrigger asChild>{trigger ?? <Button size="sm">Reserve tickets</Button>}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reserve tickets</DialogTitle>
          <DialogDescription>
            Tickets are held for you while you complete checkout. No payment happens yet.
          </DialogDescription>
        </DialogHeader>

        {ownerBlock ? (
          <p className="text-sm text-destructive">{ownerBlock}</p>
        ) : (
          <div className="space-y-4">
            <div>
              <Label htmlFor="qty">Quantity</Label>
              <select
                id="qty"
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="mt-1 h-11 w-full rounded-md border border-border bg-background px-3 text-sm"
              >
                {options.map((n) => (
                  <option key={n} value={n}>
                    {n} ticket{n === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted-foreground">{maxQuantity} available</p>
            </div>

            <dl className="space-y-1 rounded-lg border border-border bg-muted/30 p-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd>{formatCurrency(quote.subtotal, currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Buyer fee (est.)</dt>
                <dd>{formatCurrency(quote.buyerFee, currency)}</dd>
              </div>
              <div className="flex justify-between border-t border-border pt-1 font-semibold">
                <dt>Estimated total</dt>
                <dd>{formatCurrency(quote.buyerTotal, currency)}</dd>
              </div>
            </dl>

            <ul className="space-y-1.5 text-xs text-muted-foreground">
              <li className="flex items-start gap-2">
                <Timer className="mt-0.5 h-3.5 w-3.5 flex-none" />
                Tickets are held temporarily. The hold expires automatically if you don't complete
                checkout.
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-none" />
                No payment is charged in this step. Payment ships in the next phase.
              </li>
            </ul>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={() => mutation.mutate()} disabled={mutation.isPending || !!ownerBlock}>
            {mutation.isPending ? "Reserving…" : "Confirm reservation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
