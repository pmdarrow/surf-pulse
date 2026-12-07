import { cn } from "@/lib/utils";

/**
 * Stands in for the map while it loads: the map's own water colour with a slow shimmer moving
 * across it, so the screen already reads as the map. Once `done`, it fades away to the real map.
 */
export function MapLoading({ done = false, className }: { done?: boolean; className?: string }) {
  return (
    <div
      role={done ? undefined : "status"}
      aria-hidden={done || undefined}
      className={cn(
        "map-loading pointer-events-none absolute inset-0 transition-opacity duration-500",
        done && "opacity-0 [animation:none]",
        className
      )}
    >
      {!done && <span className="sr-only">Loading map…</span>}
    </div>
  );
}
