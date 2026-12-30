import { Link } from "@tanstack/react-router";
import { Compass, PlusSquare, Ticket, MessageCircle, User } from "lucide-react";

const tabs = [
  { to: "/", label: "Discover", icon: Compass, exact: true },
  { to: "/sell", label: "Sell", icon: PlusSquare, exact: false },
  { to: "/my-purchases", label: "Purchases", icon: Ticket, exact: false },
  { to: "/messages", label: "Messages", icon: MessageCircle, exact: false },
  { to: "/profile", label: "Profile", icon: User, exact: false },
] as const;

export function MobileNav() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <ul className="grid grid-cols-5">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <li key={t.to}>
              <Link
                to={t.to}
                activeOptions={{ exact: t.exact }}
                className="flex flex-col items-center gap-1 px-1 py-2 text-[11px] text-muted-foreground"
                activeProps={{ className: "!text-primary" }}
              >
                <Icon className="h-5 w-5" />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
