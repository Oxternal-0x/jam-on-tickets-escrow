import { isExternalProvider, PROVIDER_LABEL } from "@/lib/providers";
import { Link } from "@tanstack/react-router";
import { CalendarDays, ExternalLink, MapPin, ShieldCheck, Ticket } from "lucide-react";
import { formatCurrency, formatEventDate, isPastEvent } from "@/lib/format";
import { EventImage } from "@/components/EventImage";
import type { EventWithStats } from "@/lib/queries";

export function EventCard({ event }: { event: EventWithStats }) {
  const hasListings = event.listing_count > 0 && event.min_price !== null;
  const past = isPastEvent(event.starts_at);

  return (
    <Link
      to="/events/$eventId"
      params={{ eventId: event.id }}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-[0_20px_50px_-25px_oklch(0.88_0.19_122/0.5)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      aria-label={`${event.title}${event.performer ? ` — ${event.performer}` : ""}`}
    >
      <div className="relative">
        <EventImage src={event.image_url} alt="" aspect="landscape" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background/80 via-background/10 to-transparent" />
        <span className="absolute left-3 top-3 rounded-full bg-background/80 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-foreground backdrop-blur">
          {event.category}
        </span>
        {past ? (
          <span className="absolute right-3 top-3 rounded-full bg-muted px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
            Past
          </span>
        ) : (
          <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-primary/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-primary-foreground">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Escrow
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {isExternalProvider(event.provider) && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
              <Ticket className="h-3 w-3" aria-hidden="true" /> Event data from{" "}
              {PROVIDER_LABEL[event.provider]}
            </span>
          )}
        </div>
        <h3 className="font-display text-xl leading-tight text-balance line-clamp-2">
          {event.title}
        </h3>
        {event.performer && (
          <p className="text-sm text-muted-foreground line-clamp-1">{event.performer}</p>
        )}

        <div className="mt-2 space-y-1 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {formatEventDate(event.starts_at, event.venue?.timezone)}
            </span>
          </div>
          {event.venue && (
            <div className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {event.venue.name} · {event.venue.city}
                {event.venue.state ? `, ${event.venue.state}` : ""}
              </span>
            </div>
          )}
        </div>

        <div className="mt-auto flex items-end justify-between gap-3 pt-3">
          {hasListings ? (
            <>
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  From
                </div>
                <div className="font-display text-2xl leading-none">
                  {formatCurrency(event.min_price!, event.currency ?? "USD")}
                </div>
              </div>
              <div className="text-right text-[11px] text-muted-foreground">
                {event.listing_count} listing{event.listing_count === 1 ? "" : "s"}
              </div>
            </>
          ) : (
            <div className="text-xs text-muted-foreground">
              {past ? "Event has passed" : "No listings yet"}
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}
