import { Link, useRouter } from "@tanstack/react-router";
import { Ticket, Search, Menu, X, LogOut, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useSession } from "@/hooks/useSession";
import { useStaffRole } from "@/hooks/useStaffRole";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

const links = [
  { to: "/discover", label: "Discover" },
  { to: "/sell", label: "Sell" },
  { to: "/my-listings", label: "My Listings" },
  { to: "/my-purchases", label: "Purchases" },
  { to: "/sales", label: "Sales" },
  { to: "/messages", label: "Messages" },
  { to: "/profile", label: "Profile" },
] as const;

export function Header() {
  const { user } = useSession();
  const { isStaff } = useStaffRole();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function signOut() {
    await supabase.auth.signOut();
    router.navigate({ to: "/" });
  }

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md">
      <div className="container-page flex h-16 items-center justify-between gap-6">
        <Link to="/" className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-md bg-primary text-primary-foreground">
            <Ticket className="h-5 w-5" />
          </span>
          <span className="font-display text-2xl tracking-wide">
            JAM<span className="text-primary">.</span>TICKETS
          </span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              activeProps={{ className: "!text-foreground bg-muted" }}
              activeOptions={{ exact: l.to === "/discover" }}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <Link
            to="/discover"
            aria-label="Search events"
            className="grid h-9 w-9 place-items-center rounded-md border border-border text-muted-foreground hover:bg-muted"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </Link>
          {isStaff && (
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 rounded-md border border-primary/60 bg-primary/10 px-2.5 py-1.5 text-xs font-semibold uppercase tracking-widest text-primary hover:bg-primary/20"
              activeProps={{ className: "!bg-primary !text-primary-foreground" }}
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Staff
            </Link>
          )}
          {user ? (
            <Button variant="ghost" size="sm" onClick={signOut}>
              <LogOut className="mr-2 h-4 w-4" />
              Sign out
            </Button>
          ) : (
            <Button asChild size="sm">
              <Link to="/auth" search={{}}>
                Sign in
              </Link>
            </Button>
          )}
        </div>

        <button
          type="button"
          aria-label="Menu"
          onClick={() => setOpen((v) => !v)}
          className="grid h-10 w-10 place-items-center rounded-md border border-border md:hidden"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="border-t border-border/70 md:hidden">
          <div className="container-page flex flex-col py-2">
            {links.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setOpen(false)}
                className="rounded-md px-3 py-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                activeProps={{ className: "!text-foreground bg-muted" }}
                activeOptions={{ exact: l.to === "/discover" }}
              >
                {l.label}
              </Link>
            ))}
            {user ? (
              <button
                onClick={() => {
                  setOpen(false);
                  void signOut();
                }}
                className="mt-2 rounded-md border border-border px-3 py-3 text-left text-sm"
              >
                Sign out
              </button>
            ) : (
              <Link
                to="/auth"
                search={{}}
                onClick={() => setOpen(false)}
                className="mt-2 rounded-md bg-primary px-3 py-3 text-center text-sm font-semibold text-primary-foreground"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
