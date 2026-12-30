import { useState } from "react";
import { Ticket } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  src?: string | null;
  alt: string;
  className?: string;
  aspect?: "video" | "landscape" | "square";
};

const aspectClass = {
  video: "aspect-video",
  landscape: "aspect-[16/10]",
  square: "aspect-square",
} as const;

export function EventImage({ src, alt, className, aspect = "landscape" }: Props) {
  const [errored, setErrored] = useState(false);
  const showImage = Boolean(src) && !errored;

  return (
    <div className={cn("relative overflow-hidden bg-muted", aspectClass[aspect], className)}>
      {showImage ? (
        <img
          src={src!}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setErrored(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="grid h-full w-full place-items-center bg-gradient-to-br from-secondary/40 via-muted to-primary/10 text-muted-foreground">
          <Ticket className="h-10 w-10" aria-hidden="true" />
          <span className="sr-only">{alt || "Event image unavailable"}</span>
        </div>
      )}
    </div>
  );
}
