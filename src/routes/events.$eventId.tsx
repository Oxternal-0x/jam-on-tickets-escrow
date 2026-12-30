import { isExternalProvider, PROVIDER_LABEL } from "@/lib/providers";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  CalendarDays,
  ExternalLink,
  MapPin,
  ShieldCheck,
  Ticket as TicketIcon,
} from "lucide-react";
import { eventDetailQuery, listingsForEventQuery } from "@/lib/queries";
import { formatCurrency, formatEventDate, relativeTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { ReserveDialog } from "@/components/ReserveDialog";

export const Route = createFileRoute("/events/$eventId")({
  loader: async ({ context, params }) => {
    const event = await context.queryClient.ensureQueryData(eventDetailQuery(params.eventId));
    if (!event) throw notFound();
    await context.queryClient.ensureQueryData(listingsForEventQuery(params.eventId));
    return null;
  },
  head: ({ loaderData: _ld, params }) => ({
    meta: [
      { title: `Event — Jam-on-Tickets` },
      {
        name: "description",
        content: `View tickets for event ${params.eventId} on Jam-on-Tickets.`,
      },
    ],
  }),
  notFoundComponent: () => (
    <div className="container-page py-24 text-center">
      <h1 className="font-display text-5xl">Event not found</h1>
      <p className="mt-2 text-muted-foreground">This event may have been removed.</p>
      <Button asChild className="mt-6">
        <Link to="/discover">Back to Discover</Link>
      </Button>
    </div>
  ),
  errorComponent: () => (
    <div className="container-page py-24 text-center">
      <h1 className="font-display text-4xl">Couldn't load this event</h1>
      <Button asChild className="mt-6">
        <Link to="/discover">Back to Discover</Link>
      </Button>
    </div>
  ),
  component: EventDetailPage,
});

function EventDetailPage() {
  const { eventId } = Route.useParams();
  const { data: event } = useSuspenseQuery(eventDetailQuery(eventId));
  const { data: listings } = useSuspenseQuery(listingsForEventQuery(eventId));

  if (!event) return null;

  return (
    <>
      <div className="relative h-72 w-full overflow-hidden md:h-96">
        {event.image_url && (
          <img src={event.image_url} alt="" className="h-full w-full object-cover" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/60 to-transparent" />
        <div className="container-page absolute inset-x-0 bottom-0 pb-6">
          <Link
            to="/discover"
            className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-primary/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-primary-foreground">
              {event.category}
            </span>
            {isExternalProvider(event.provider) && (
              <span className="rounded-full border border-border bg-background/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                Data via {PROVIDER_LABEL[event.provider]}
              </span>
            )}
          </div>
          <h1 className="mt-3 font-display text-5xl leading-tight md:text-6xl">{event.title}</h1>
          {event.performer && (
            <p className="mt-1 text-lg text-muted-foreground">{event.performer}</p>
          )}
          {isExternalProvider(event.provider) && (
            <>
              {event.event_url && (
                <a
                  href={event.event_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground underline hover:text-foreground"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Official event on{" "}
                  {PROVIDER_LABEL[event.provider]}
                </a>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground/80">
                Event details sourced from {PROVIDER_LABEL[event.provider]}'s public API. Jam On
                Tickets is not affiliated with, endorsed by, or a reseller for{" "}
                {PROVIDER_LABEL[event.provider]}. Listings shown below are community resale offers
                from Jam On Tickets sellers, not primary-sale inventory.
              </p>
            </>
          )}
        </div>
      </div>

      <div className="container-page mt-10 grid gap-10 lg:grid-cols-[1fr_380px]">
        <section>
          <div className="flex flex-wrap gap-6 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4" /> {formatEventDate(event.starts_at)}
            </div>
            {event.venue && (
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4" />
                {event.venue.name} · {event.venue.city}
                {event.venue.state ? `, ${event.venue.state}` : ""}
              </div>
            )}
          </div>

          {event.description && (
            <p className="mt-6 max-w-2xl text-foreground/90">{event.description}</p>
          )}
          {event.provider === "ticketmaster" &&
            (event.min_price_official || event.max_price_official) && (
              <p className="mt-3 text-xs text-muted-foreground">
                Official face value:{" "}
                {event.min_price_official
                  ? formatCurrency(
                      Number(event.min_price_official),
                      event.official_currency ?? "USD",
                    )
                  : "—"}
                {event.max_price_official
                  ? ` – ${formatCurrency(Number(event.max_price_official), event.official_currency ?? "USD")}`
                  : ""}
                . Resale prices on Jam On Tickets are set independently by sellers.
              </p>
            )}

          <div className="mt-10">
            <h2 className="font-display text-3xl">Available tickets</h2>
            {listings.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-border p-10 text-center">
                <TicketIcon className="mx-auto h-8 w-8 text-muted-foreground" />
                <p className="mt-3 text-sm text-muted-foreground">
                  No listings for this event yet.
                </p>
                <Button asChild className="mt-4" variant="outline">
                  <Link to="/sell">List a ticket</Link>
                </Button>
              </div>
            ) : (
              <ul className="mt-4 space-y-3">
                {listings.map((l) => (
                  <li
                    key={l.id}
                    className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-4"
                  >
                    <div className="flex-1">
                      <div className="text-sm font-semibold">
                        {l.section ? `Section ${l.section}` : "General admission"}
                        {l.row ? ` · Row ${l.row}` : ""}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {l.quantity_available} available · Listed {relativeTime(l.created_at)} ·{" "}
                        {l.delivery_method.replace("_", " ")}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-display text-2xl">
                        {formatCurrency(Number(l.price_per_ticket), l.currency)}
                      </div>
                      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
                        per ticket
                      </div>
                    </div>
                    <ReserveDialog
                      listingId={l.id}
                      pricePerTicket={Number(l.price_per_ticket)}
                      currency={l.currency}
                      maxQuantity={l.quantity_available}
                      sellerId={l.seller_id}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-primary">
              <ShieldCheck className="h-4 w-4" /> Purchase protection
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              We hold your payment in escrow until you confirm the ticket works. If the seller
              doesn't deliver, we refund you.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 text-sm">
            <div className="font-semibold">Report this listing</div>
            <p className="mt-1 text-muted-foreground">
              See a duplicate, suspicious pricing, or a prohibited resale? Let our moderation team
              know.
            </p>
            <Button variant="outline" size="sm" className="mt-3">
              Report
            </Button>
          </div>
        </aside>
      </div>
    </>
  );
}
