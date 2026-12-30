import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Ticket, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { next?: string } =>
    typeof s.next === "string" ? { next: s.next } : {},
  head: () => ({
    meta: [
      { title: "Sign in — Jam-on-Tickets" },
      { name: "description", content: "Sign in or create your Jam-on-Tickets account." },
    ],
  }),
  component: AuthPage,
});

/** Only same-origin relative paths may be used as a post-sign-in redirect. */
function safeNext(next: string | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith("/") || next.startsWith("//")) return null;
  return next;
}

function AuthPage() {
  const navigate = useNavigate();
  const { next } = Route.useSearch();
  const redirectTo = safeNext(next);
  const [mode, setMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);

  function goAfterAuth() {
    if (redirectTo) {
      window.location.href = redirectTo;
      return;
    }
    navigate({ to: "/" });
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) return;
      if (redirectTo) {
        window.location.href = redirectTo;
        return;
      }
      navigate({ to: "/" });
    });
  }, [navigate, redirectTo]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "sign_up") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: redirectTo
              ? `${window.location.origin}${redirectTo}`
              : window.location.origin,
            data: { display_name: displayName || email.split("@")[0] },
          },
        });
        if (error) throw error;
        toast.success("Account created — you're signed in!");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast.success("Welcome back.");
      }
      goAfterAuth();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function googleSignIn() {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectTo ? `${window.location.origin}${redirectTo}` : window.location.origin,
      },
    });
    if (error) {
      toast.error(error.message ?? "Google sign-in failed");
      setBusy(false);
    }
  }

  return (
    <div className="container-page grid min-h-[calc(100vh-4rem)] items-center py-10 md:grid-cols-2 md:gap-16">
      <div className="hidden md:block">
        <div className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
          <ShieldCheck className="h-3 w-3" /> Escrow-backed marketplace
        </div>
        <h1 className="mt-4 font-display text-6xl leading-[0.95]">
          Ticket resale, <span className="text-primary">without the dread.</span>
        </h1>
        <p className="mt-4 max-w-md text-muted-foreground">
          Create an account to buy protected tickets, list your own, and message buyers or sellers
          safely.
        </p>
        <ul className="mt-8 space-y-3 text-sm">
          <li className="flex gap-3">
            <Ticket className="mt-0.5 h-4 w-4 text-primary" /> Verified listings and sellers
          </li>
          <li className="flex gap-3">
            <Ticket className="mt-0.5 h-4 w-4 text-primary" /> Funds held until you get the ticket
          </li>
          <li className="flex gap-3">
            <Ticket className="mt-0.5 h-4 w-4 text-primary" /> Optional on-chain settlement
          </li>
        </ul>
      </div>

      <div className="mx-auto w-full max-w-md rounded-2xl border border-border bg-card p-6 md:p-8">
        <div className="flex gap-2 rounded-lg bg-muted p-1">
          {(["sign_in", "sign_up"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors ${mode === m ? "bg-background text-foreground shadow" : "text-muted-foreground"}`}
            >
              {m === "sign_in" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          {mode === "sign_up" && (
            <div>
              <Label htmlFor="display_name">Display name</Label>
              <Input
                id="display_name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="jules.m"
              />
            </div>
          )}
          <div>
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </div>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? "Please wait…" : mode === "sign_in" ? "Sign in" : "Create account"}
          </Button>
        </form>

        <div className="relative my-6 text-center text-xs uppercase tracking-widest text-muted-foreground">
          <span className="relative z-10 bg-card px-3">or continue with</span>
          <span className="absolute inset-x-0 top-1/2 -z-0 h-px bg-border" />
        </div>

        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={googleSignIn}
          disabled={busy}
        >
          <GoogleIcon className="mr-2 h-4 w-4" /> Google
        </Button>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          By continuing you agree to the{" "}
          <a href="/legal/terms" className="underline">
            Terms
          </a>{" "}
          and{" "}
          <a href="/legal/privacy" className="underline">
            Privacy Policy
          </a>
          .
        </p>
      </div>
    </div>
  );
}

function GoogleIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" {...props}>
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.2 1.4-1.6 4-5.5 4a6.1 6.1 0 1 1 0-12.2c1.8 0 3 .7 3.7 1.4L18.5 5A9.7 9.7 0 0 0 12 2.2 9.8 9.8 0 1 0 12 22c5.7 0 9.5-4 9.5-9.6 0-.7-.1-1.1-.2-1.6L12 10.2z"
      />
    </svg>
  );
}
