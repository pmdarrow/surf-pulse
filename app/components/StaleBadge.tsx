import { cn } from "@/lib/utils";

/** Marks a station whose newest reading is old enough that it may have stopped reporting. */
export function StaleBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "ml-1.5 inline-block rounded-full bg-amber-100 px-1.5 align-[1px] text-[0.625rem] leading-4 font-semibold tracking-wide whitespace-nowrap text-amber-800 uppercase",
        className
      )}
    >
      Stale
    </span>
  );
}
