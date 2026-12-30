import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { ShieldCheck, Zap, Users, Search, ArrowRight } from "lucide-react";
import { featuredEventsQuery } from "@/lib/queries";
import { EventCard } from "@/components/EventCard";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(featuredEventsQuery),
  component: LandingPage,
});

function LandingPage() {
  return (
    <>
      <Hero />
      <TrustStrip />
      <section className="container-page mt-16">
        <SectionHeader
          eyebrow="Upcoming"
          title="Featured events"
          subtitle="Verified listings, escrow-backed, ready to buy."
        />
        <Suspense fallback={<EventGridSkeleton />}>
          <FeaturedEvents />
        </Suspense>
      </section>
      <HowItWorks />
      <SellerCTA />
    </>
  );
}

function Hero() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  return (
    <section className="relative overflow-hidden border-b border-border/70">
      <div className="absolute inset-0 -z-10 opacity-40 [background:radial-gradient(60%_60%_at_20%_20%,oklch(0.55_0.22_300/0.4),transparent),radial-gradient(50%_50%_at_80%_30%,oklch(0.88_0.19_122/0.25),transparent)]" />
      <div className="container-page grid gap-10 py-20 md:grid-cols-[1.2fr_1fr] md:py-28">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Escrow-protected fan-to-fan resale
          </span>
          <h1 className="mt-5 font-display text-6xl leading-[0.95] text-balance md:text-7xl">
            Live tickets you can <span className="text-primary">actually trust.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted-foreground">
            Jam-on-Tickets holds the money, verifies the seller, and only releases funds after you
            get the ticket. No DMs. No chargeback roulette.
          </p>

          <form
            className="mt-8 flex max-w-xl overflow-hidden rounded-2xl border border-border bg-card p-1.5 shadow-lg"
            onSubmit={(e) => {
              e.preventDefault();
              navigate({ to: "/discover", search: { q } as never });
            }}
          >
            <label htmlFor="hero-q" className="sr-only">
              Search events
            </label>
            <div className="flex flex-1 items-center gap-2 px-3">
              <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <input
                id="hero-q"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search artist, team, event, city..."
                className="w-full bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground/70"
              />
            </div>
            <Button type="submit" className="rounded-xl">
              Search
            </Button>
          </form>

          <div className="mt-5 flex flex-wrap gap-2 text-xs text-muted-foreground">
            <ChipLink label="Concerts" q="concert" />
            <ChipLink label="Festivals" q="festival" />
            <ChipLink label="Sports" q="sports" />
            <ChipLink label="Comedy" q="comedy" />
            <ChipLink label="Theater" q="theater" />
          </div>
        </div>

        <div className="relative hidden md:block">
          <div className="absolute inset-0 -rotate-3 rounded-3xl border border-border bg-card/60" />
          <div className="relative rotate-2 rounded-3xl border border-border bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-widest text-primary">
                Escrow #JT-8241
              </span>
              <span className="rounded-full bg-success/20 px-2 py-0.5 text-[10px] font-semibold text-success">
                Funds protected
              </span>
            </div>
            <div className="mt-6 font-display text-3xl leading-tight">
              Neon Cathedral — Reunion Tour
            </div>
            <div className="mt-1 text-sm text-muted-foreground">
              Sat · Aurora Ballroom · Portland, OR
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3 text-sm">
              <Stat label="Section" value="Floor A" />
              <Stat label="Row" value="12" />
              <Stat label="Qty" value="2" />
              <Stat label="Per ticket" value="$185" />
            </div>
            <div className="mt-6 flex items-center gap-3 border-t border-border pt-4">
              <div className="h-8 w-8 rounded-full bg-secondary" />
              <div className="flex-1 text-sm">
                <div className="font-medium">jules.m</div>
                <div className="text-xs text-muted-foreground">★ 4.9 · 38 sales · Verified</div>
              </div>
              <span className="rounded-md bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">
                Delivery in 2h
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function TrustStrip() {
  const items = [
    {
      icon: ShieldCheck,
      title: "Escrow on every sale",
      body: "Funds are held until the buyer confirms the ticket works.",
    },
    {
      icon: Users,
      title: "Verified sellers",
      body: "Identity checks, ratings, and cancellation history are visible.",
    },
    {
      icon: Zap,
      title: "Optional Web3 checkout",
      body: "Pay on Polygon, Arbitrum, or Ethereum — or skip crypto entirely.",
    },
  ];
  return (
    <section className="border-b border-border/70 bg-card/40">
      <div className="container-page grid gap-6 py-10 md:grid-cols-3">
        {items.map((i) => (
          <div key={i.title} className="flex gap-4">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <i.icon className="h-5 w-5" />
            </span>
            <div>
              <div className="font-semibold">{i.title}</div>
              <div className="text-sm text-muted-foreground">{i.body}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function FeaturedEvents() {
  const { data } = useSuspenseQuery(featuredEventsQuery);
  if (!data.length) {
    return (
      <div className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
        No events yet.
      </div>
    );
  }
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {data.map((e) => (
        <EventCard key={e.id} event={e} />
      ))}
    </div>
  );
}

function EventGridSkeleton() {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="aspect-[16/10] animate-pulse rounded-2xl bg-muted" />
      ))}
    </div>
  );
}

function HowItWorks() {
  const steps = [
    {
      n: "01",
      title: "Find & buy",
      body: "Browse verified listings and check out with card or crypto.",
    },
    {
      n: "02",
      title: "Escrow holds funds",
      body: "The seller can't touch payment until you have your ticket.",
    },
    {
      n: "03",
      title: "Confirm & enjoy",
      body: "You verify the ticket works, and only then is the seller paid.",
    },
  ];
  return (
    <section className="container-page mt-24">
      <SectionHeader eyebrow="How it works" title="Three steps. Zero DM chaos." />
      <div className="grid gap-4 md:grid-cols-3">
        {steps.map((s) => (
          <div key={s.n} className="rounded-2xl border border-border bg-card p-6">
            <div className="font-display text-4xl text-primary">{s.n}</div>
            <div className="mt-3 text-lg font-semibold">{s.title}</div>
            <div className="mt-1 text-sm text-muted-foreground">{s.body}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function SellerCTA() {
  return (
    <section className="container-page mt-24">
      <div className="relative overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-secondary/40 via-card to-primary/10 p-10 md:p-14">
        <div className="max-w-xl">
          <h2 className="font-display text-4xl leading-tight md:text-5xl">
            Got a ticket you can't use?
          </h2>
          <p className="mt-3 text-muted-foreground">
            List in under two minutes. We handle payment, delivery tracking, and buyer disputes so
            you don't have to argue with strangers online.
          </p>
          <Button asChild className="mt-6" size="lg">
            <Link to="/sell">
              Sell a ticket <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

function SectionHeader({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div>
        <div className="text-xs font-semibold uppercase tracking-widest text-primary">
          {eyebrow}
        </div>
        <h2 className="mt-1 font-display text-4xl md:text-5xl">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
  );
}

function ChipLink({ label, q }: { label: string; q: string }) {
  return (
    <Link
      to="/discover"
      search={{ q } as never}
      className="rounded-full border border-border bg-card px-3 py-1 hover:bg-muted"
    >
      {label}
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-display text-xl">{value}</div>
    </div>
  );
}
