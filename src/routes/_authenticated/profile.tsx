import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { WEB3_ENABLED } from "@/lib/web3-config";
import { WalletConnectCard } from "@/components/WalletConnectCard";
import { ShieldCheck, Wallet } from "lucide-react";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({ meta: [{ title: "Profile — Jam-on-Tickets" }] }),
  component: ProfilePage,
});

type Profile = {
  id: string;
  display_name: string;
  home_city: string | null;
  bio: string | null;
  verification_level: string;
  seller_rating: number | null;
  buyer_rating: number | null;
  completed_sales_count: number;
  completed_purchase_count: number;
};

function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", u.user.id)
        .maybeSingle();
      setProfile(data as Profile | null);
    })();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    const { error } = await supabase
      .from("profiles")
      .update({
        display_name: profile.display_name,
        home_city: profile.home_city,
        bio: profile.bio,
      })
      .eq("id", profile.id);
    setBusy(false);
    if (error) toast.error(error.message);
    else toast.success("Profile updated.");
  }

  if (!profile) return <div className="container-page py-10">Loading…</div>;

  return (
    <div className="container-page py-10">
      <h1 className="font-display text-5xl">Profile</h1>
      <div className="mt-8 grid gap-8 md:grid-cols-[1fr_320px]">
        <form onSubmit={save} className="space-y-5 rounded-2xl border border-border bg-card p-6">
          <div>
            <Label htmlFor="dn">Display name</Label>
            <Input
              id="dn"
              value={profile.display_name}
              onChange={(e) => setProfile({ ...profile, display_name: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="hc">Home city</Label>
            <Input
              id="hc"
              value={profile.home_city ?? ""}
              onChange={(e) => setProfile({ ...profile, home_city: e.target.value })}
              placeholder="Portland, OR"
            />
          </div>
          <div>
            <Label htmlFor="bio">Bio</Label>
            <textarea
              id="bio"
              rows={3}
              className="w-full rounded-md border border-input bg-background p-2 text-sm"
              value={profile.bio ?? ""}
              onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
            />
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </form>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-primary">
              <ShieldCheck className="h-4 w-4" /> Verification
            </div>
            <div className="mt-2 text-2xl font-display capitalize">
              {profile.verification_level.replace("_", " ")}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 text-sm">
            <div className="font-semibold">Reputation</div>
            <div className="mt-2 grid grid-cols-2 gap-3 text-xs">
              <Stat label="Seller ★" value={profile.seller_rating?.toFixed(1) ?? "—"} />
              <Stat label="Buyer ★" value={profile.buyer_rating?.toFixed(1) ?? "—"} />
              <Stat label="Sales" value={String(profile.completed_sales_count)} />
              <Stat label="Purchases" value={String(profile.completed_purchase_count)} />
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Wallet className="h-4 w-4" /> Wallet
            </div>
            {WEB3_ENABLED ? (
              <WalletConnectCard />
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Wallet checkout is currently switched off.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-muted/60 p-3">
      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-display text-lg">{value}</div>
    </div>
  );
}
