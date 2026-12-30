// SSR-safe formatters. Event times render in the venue's local timezone when
// available so server and client output match regardless of viewer locale.
const FALLBACK_TZ = "America/Los_Angeles";

export function formatCurrency(amount: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

function tz(timeZone?: string | null) {
  return timeZone || FALLBACK_TZ;
}

export function formatEventDate(iso: string, timeZone?: string | null) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: tz(timeZone),
    timeZoneName: "short",
  }).format(new Date(iso));
}

export function formatEventDateOnly(iso: string, timeZone?: string | null) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: tz(timeZone),
  }).format(new Date(iso));
}

export function formatEventTimeOnly(iso: string, timeZone?: string | null) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: tz(timeZone),
    timeZoneName: "short",
  }).format(new Date(iso));
}

export function isPastEvent(iso: string): boolean {
  return new Date(iso).getTime() < Date.now();
}

// Deterministic relative-time. Server + first client render both compute
// against the timestamp itself, so no hydration mismatch. On the client we
// can pass Date.now() after mount for live updates.
export function relativeTime(iso: string, now?: number) {
  const nowMs = now ?? new Date(iso).getTime();
  const diff = nowMs - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diff / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}
