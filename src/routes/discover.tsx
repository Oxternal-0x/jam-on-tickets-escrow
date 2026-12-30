import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import {
  discoverQuery,
  categoriesQuery,
  citiesQuery,
  type DiscoverFilters as DiscoverFiltersT,
} from "@/lib/queries";
import { EventCard } from "@/components/EventCard";
import { DiscoverFilters, type DiscoverSearch } from "@/components/DiscoverFilters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const SORT_OPTIONS = [
  { value: "recommended", label: "Recommended" },
  { value: "date", label: "Event date" },
  { value: "newest", label: "Newly listed" },
  { value: "price_low", label: "Lowest price" },
  { value: "price_high", label: "Highest price" },
  { value: "total_low", label: "Lowest total" },
];

const searchSchema = z.object({
  q: fallback(z.string(), "").default(""),
  category: fallback(z.string(), "").default(""),
  city: fallback(z.string(), "").default(""),
  date_from: fallback(z.string(), "").default(""),
  date_to: fallback(z.string(), "").default(""),
  price_min: fallback(z.string(), "").default(""),
  price_max: fallback(z.string(), "").default(""),
  quantity: fallback(z.number().int(), 1).default(1),
  delivery_method: fallback(z.string(), "").default(""),
  verified_only: fallback(z.boolean(), false).default(false),
  instant_delivery: fallback(z.boolean(), false).default(false),
  accessibility: fallback(z.boolean(), false).default(false),
  general_admission: fallback(z.boolean(), false).default(false),
  sort: fallback(z.string(), "recommended").default("recommended"),
});

export const Route = createFileRoute("/discover")({
  validateSearch: zodValidator(searchSchema),
  head: () => ({
    meta: [
      { title: "Discover events — Jam-on-Tickets" },
      {
        name: "description",
        content:
          "Search escrow-protected ticket listings across concerts, festivals, sports and comedy.",
      },
      { property: "og:title", content: "Discover events — Jam-on-Tickets" },
      {
        property: "og:description",
        content:
          "Search escrow-protected ticket listings across concerts, festivals, sports and comedy.",
      },
    ],
  }),
  errorComponent: ({ error, reset }) => (
    <div className="container-page py-16 text-center">
      <h1 className="font-display text-4xl">Couldn't load results</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {error instanceof Error ? error.message : "Something went wrong."}
      </p>
      <Button className="mt-4" onClick={reset}>
        Try again
      </Button>
    </div>
  ),
  component: DiscoverPage,
});

function toFilters(s: DiscoverSearch): DiscoverFiltersT {
  const num = (v: string) => (v.trim() === "" ? undefined : Number(v));
  return {
    q: s.q || undefined,
    category: s.category || undefined,
    city: s.city || undefined,
    date_from: s.date_from ? new Date(s.date_from).toISOString() : undefined,
    date_to: s.date_to ? new Date(s.date_to + "T23:59:59").toISOString() : undefined,
    price_min: num(s.price_min),
    price_max: num(s.price_max),
    quantity: s.quantity > 1 ? s.quantity : undefined,
    delivery_method: s.delivery_method || undefined,
    verified_only: s.verified_only || undefined,
    instant_delivery: s.instant_delivery || undefined,
    accessibility: s.accessibility || undefined,
    general_admission: s.general_admission || undefined,
    sort: s.sort,
  };
}

const EMPTY: DiscoverSearch = {
  q: "",
  category: "",
  city: "",
  date_from: "",
  date_to: "",
  price_min: "",
  price_max: "",
  quantity: 1,
  delivery_method: "",
  verified_only: false,
  instant_delivery: false,
  accessibility: false,
  general_admission: false,
  sort: "recommended",
};

function DiscoverPage() {
  const search = Route.useSearch() as DiscoverSearch;
  const navigate = useNavigate({ from: Route.fullPath });

  // Debounced search input mirrors URL `q` but updates it on a delay so
  // typing doesn't fire a request per keystroke.
  const [qDraft, setQDraft] = useState(search.q);
  useEffect(() => {
    setQDraft(search.q);
  }, [search.q]);
  useEffect(() => {
    if (qDraft === search.q) return;
    const t = setTimeout(() => {
      navigate({ search: (prev: DiscoverSearch) => ({ ...prev, q: qDraft }), replace: true });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qDraft]);

  const patch = (next: Partial<DiscoverSearch>) => {
    navigate({ search: (prev: DiscoverSearch) => ({ ...prev, ...next }) });
  };
  const reset = () => navigate({ search: EMPTY });

  const filters = useMemo(() => toFilters(search), [search]);

  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: cities = [] } = useQuery(citiesQuery);

  const activeChips = useMemo(() => buildChips(search, patch), [search]);

  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <div className="container-page py-8 md:py-12">
      <header className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-primary">
            Marketplace
          </div>
          <h1 className="font-display text-4xl md:text-5xl">Discover</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Escrow-protected listings. Verified sellers. Real seats.
          </p>
        </div>
      </header>

      <form
        className="flex items-center gap-2 rounded-2xl border border-border bg-card p-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          navigate({ search: (prev: DiscoverSearch) => ({ ...prev, q: qDraft }) });
        }}
      >
        <Label htmlFor="discover-q" className="sr-only">
          Search events
        </Label>
        <div className="flex flex-1 items-center gap-2 px-3">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            id="discover-q"
            type="search"
            value={qDraft}
            onChange={(e) => setQDraft(e.target.value)}
            placeholder="Artist, team, venue, city…"
            className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
          />
        </div>
        <div className="hidden items-center gap-2 md:flex">
          <Label htmlFor="discover-sort" className="sr-only">
            Sort
          </Label>
          <Select value={search.sort} onValueChange={(v) => patch({ sort: v })}>
            <SelectTrigger id="discover-sort" className="w-[170px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="md:hidden">
              <SlidersHorizontal className="mr-1 h-4 w-4" aria-hidden="true" />
              Filters
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Filter events</SheetTitle>
            </SheetHeader>
            <div className="mt-4">
              <DiscoverFilters
                values={search}
                categories={categories}
                cities={cities}
                onPatch={patch}
                onReset={reset}
              />
              <Button className="mt-4 w-full" onClick={() => setSheetOpen(false)}>
                Show results
              </Button>
            </div>
          </SheetContent>
        </Sheet>
        <Button type="submit" className="rounded-xl">
          Search
        </Button>
      </form>

      {activeChips.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1 text-xs hover:bg-muted"
              aria-label={`Remove filter ${chip.label}`}
            >
              {chip.label}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={reset}
            className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Clear all
          </button>
        </div>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <div className="sticky top-20 rounded-2xl border border-border bg-card p-5">
            <DiscoverFilters
              values={search}
              categories={categories}
              cities={cities}
              onPatch={patch}
              onReset={reset}
            />
          </div>
        </aside>

        <section aria-live="polite" aria-busy="false">
          <Suspense fallback={<ResultsSkeleton />}>
            <Results filters={filters} onReset={reset} />
          </Suspense>
        </section>
      </div>
    </div>
  );
}

function Results({ filters, onReset }: { filters: DiscoverFiltersT; onReset: () => void }) {
  const { data } = useSuspenseQuery(discoverQuery(filters));

  if (!data.length) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-10 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
          <Search className="h-5 w-5" aria-hidden="true" />
        </div>
        <h2 className="mt-4 font-display text-2xl">No matching events</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Try loosening your filters or clearing the search.
        </p>
        <Button className="mt-4" variant="outline" onClick={onReset}>
          Reset filters
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="mb-3 text-xs text-muted-foreground">
        {data.length} event{data.length === 1 ? "" : "s"}
      </div>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {data.map((e) => (
          <EventCard key={e.id} event={e} />
        ))}
      </div>
    </>
  );
}

function ResultsSkeleton() {
  return (
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="aspect-[16/10] animate-pulse bg-muted" />
          <div className="space-y-2 p-4">
            <div className="h-5 w-3/4 animate-pulse rounded bg-muted" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

type Chip = { key: string; label: string; onRemove: () => void };
function buildChips(s: DiscoverSearch, patch: (n: Partial<DiscoverSearch>) => void): Chip[] {
  const chips: Chip[] = [];
  if (s.q) chips.push({ key: "q", label: `“${s.q}”`, onRemove: () => patch({ q: "" }) });
  if (s.category)
    chips.push({ key: "cat", label: s.category, onRemove: () => patch({ category: "" }) });
  if (s.city) chips.push({ key: "city", label: s.city, onRemove: () => patch({ city: "" }) });
  if (s.date_from)
    chips.push({
      key: "df",
      label: `From ${s.date_from}`,
      onRemove: () => patch({ date_from: "" }),
    });
  if (s.date_to)
    chips.push({ key: "dt", label: `To ${s.date_to}`, onRemove: () => patch({ date_to: "" }) });
  if (s.price_min)
    chips.push({
      key: "pmin",
      label: `≥ $${s.price_min}`,
      onRemove: () => patch({ price_min: "" }),
    });
  if (s.price_max)
    chips.push({
      key: "pmax",
      label: `≤ $${s.price_max}`,
      onRemove: () => patch({ price_max: "" }),
    });
  if (s.quantity > 1)
    chips.push({
      key: "qty",
      label: `${s.quantity}+ tickets`,
      onRemove: () => patch({ quantity: 1 }),
    });
  if (s.delivery_method)
    chips.push({
      key: "dm",
      label: s.delivery_method.replace("_", " "),
      onRemove: () => patch({ delivery_method: "" }),
    });
  if (s.verified_only)
    chips.push({
      key: "v",
      label: "Verified only",
      onRemove: () => patch({ verified_only: false }),
    });
  if (s.instant_delivery)
    chips.push({ key: "i", label: "Instant", onRemove: () => patch({ instant_delivery: false }) });
  if (s.accessibility)
    chips.push({ key: "a", label: "Accessible", onRemove: () => patch({ accessibility: false }) });
  if (s.general_admission)
    chips.push({ key: "ga", label: "GA", onRemove: () => patch({ general_admission: false }) });
  return chips;
}

// Silence unused import — Link exported for future breadcrumb use.
export const _Link = Link;
