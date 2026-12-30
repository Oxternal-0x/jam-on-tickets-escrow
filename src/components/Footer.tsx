import { Link } from "@tanstack/react-router";

export function Footer() {
  return (
    <footer className="mt-24 border-t border-border/70 bg-card/50">
      <div className="container-page grid gap-10 py-12 md:grid-cols-4">
        <div>
          <div className="font-display text-2xl">
            JAM<span className="text-primary">.</span>TICKETS
          </div>
          <p className="mt-3 max-w-xs text-sm text-muted-foreground">
            The safer way to buy and resell live event tickets. Escrow-backed transactions, verified
            sellers, no chargeback drama.
          </p>
        </div>
        <FooterCol
          title="Marketplace"
          links={[
            { to: "/", label: "Discover" },
            { to: "/sell", label: "Sell a ticket" },
            { to: "/tickets", label: "My tickets" },
          ]}
        />
        <FooterCol
          title="Trust & Safety"
          links={[
            { to: "/legal/buyer-protection", label: "Buyer protection" },
            { to: "/legal/seller-policy", label: "Seller policy" },
            { to: "/legal/prohibited", label: "Prohibited events" },
          ]}
        />
        <FooterCol
          title="Company"
          links={[
            { to: "/legal/terms", label: "Terms" },
            { to: "/legal/privacy", label: "Privacy" },
            { to: "/legal/refunds", label: "Refunds" },
          ]}
        />
      </div>
      <div className="border-t border-border/70">
        <div className="container-page flex flex-col items-start justify-between gap-2 py-6 text-xs text-muted-foreground md:flex-row md:items-center">
          <span>© {new Date().getFullYear()} Jam-on-Tickets. Fan-to-fan ticket resale.</span>
          <span>Payments held in escrow on Base until delivery is confirmed.</span>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: { to: string; label: string }[] }) {
  return (
    <div>
      <h4 className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        {title}
      </h4>
      <ul className="space-y-2 text-sm">
        {links.map((l) => (
          <li key={l.to}>
            <Link to={l.to} className="text-foreground/80 hover:text-primary">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
