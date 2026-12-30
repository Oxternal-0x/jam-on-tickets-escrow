import { useEffect, useState } from "react";

export function Countdown({ iso }: { iso: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [iso]);
  if (!iso) return null;
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return <span className="text-destructive">overdue</span>;
  const hours = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  if (hours > 0)
    return (
      <span>
        {hours}h {mins}m left
      </span>
    );
  return (
    <span>
      {mins}:{String(secs).padStart(2, "0")} left
    </span>
  );
}
