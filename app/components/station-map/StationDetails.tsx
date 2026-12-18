import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from "react";
import { StaleBadge } from "@/components/StaleBadge";
import { StationCredit } from "@/components/StationCredit";
import { Star, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { formatUpdatedAt } from "@/lib/formatting";
import type { UserPreferences } from "@/lib/preferences";
import type { MapStation } from "@/lib/station-map";
import type { HistoryView } from "@/lib/urls";
import { formatDay, localDate } from "@/lib/view-date";
import { cn } from "@/lib/utils";
import { StationHistoryView } from "./StationHistoryView";
import type { ChipUnits } from "./types";
import type { SheetPosition } from "./station-sheet-motion";
import { loadStationHistoryCharts } from "./use-station-history";
import { useStationSheetDrag } from "./use-station-sheet-drag";

export { loadStationHistoryCharts };

export interface StationDetailsProps {
  station: MapStation;
  units: ChipUnits & Partial<UserPreferences>;
  currentTime: string;
  /** Whether the station is one of the visitor's favourites. */
  favourite?: boolean;
  onToggleFavourite?: () => void;
  /** Charts or table. The switch is hidden without a change handler. */
  view?: HistoryView;
  onViewChange?: (view: HistoryView) => void;
  /** A past day being shown, as YYYY-MM-DD, with the end of its history. */
  pastDate?: string | null;
  /** The visitor's time zone and today's date in it, for when the station last reported. */
  timeZone?: string;
  today?: string;
  until?: string | null;
  centerTime?: number;
  onClose: () => void;
  onCloseStart?: () => void;
  animateEntrance?: boolean;
  /** Attach to the details surface so the map can pan the selected chip clear of it. */
  detailsRef: RefObject<HTMLElement | null>;
  /** Let the map dismiss the card and wait for the animation before onClose. */
  dismissRef?: Ref<() => void>;
}

const panelPadding =
  "pl-[max(var(--details-padding),env(safe-area-inset-left,0px))] pr-[max(var(--details-padding),env(safe-area-inset-right,0px))] md:px-5";

const TITLE_SIZE = 22;
const MIN_TITLE_SIZE = 14;

/** A first guess for the server; the browser then measures the real width. */
function titleSize(name: string) {
  return Math.max(16, Math.min(TITLE_SIZE, TITLE_SIZE - (name.length - 16) * 0.7));
}

/** Long names shrink to stay on one line beside the header buttons. */
function useFittedTitle(name: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const heading = ref.current;
    const container = heading?.parentElement;
    if (!heading || !container) return;
    const fit = () => {
      heading.style.fontSize = `${TITLE_SIZE}px`;
      const available = container.clientWidth;
      const needed = heading.scrollWidth;
      if (available > 0 && needed > available) {
        const size = Math.max(MIN_TITLE_SIZE, Math.floor((TITLE_SIZE * available) / needed));
        heading.style.fontSize = `${size}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    return () => observer.disconnect();
  }, [name]);
  return ref;
}

export function StationDetails({
  station,
  units,
  currentTime,
  onClose,
  onCloseStart,
  detailsRef,
  dismissRef,
  animateEntrance = true,
  favourite,
  onToggleFavourite,
  view = "chart",
  onViewChange,
  pastDate,
  timeZone,
  today,
  until,
  centerTime,
}: StationDetailsProps) {
  const titleId = useId();
  const headingRef = useFittedTitle(station.name);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<SheetPosition>("half");
  const changePosition = useCallback(
    (nextPosition: SheetPosition) => {
      setPosition(nextPosition);
      if (nextPosition === "closed") onCloseStart?.();
    },
    [onCloseStart]
  );
  const { handlers: sheetDrag, snapTo } = useStationSheetDrag(
    detailsRef,
    scrollRef,
    position,
    changePosition
  );
  useImperativeHandle(dismissRef, () => () => snapTo("closed"), [snapTo]);
  const expanded = position === "full";
  const bookmarkKey = `surf-pulse:bookmark:${station.id}`;
  // Used only when the page does not manage favourites itself.
  const [bookmarked, setBookmarked] = useState(() => {
    try {
      return localStorage.getItem(bookmarkKey) === "1";
    } catch {
      return false;
    }
  });
  const saved = favourite ?? bookmarked;
  const toggleSaved =
    onToggleFavourite ??
    (() => {
      setBookmarked(!bookmarked);
      try {
        if (bookmarked) localStorage.removeItem(bookmarkKey);
        else localStorage.setItem(bookmarkKey, "1");
      } catch {
        // The control still works for this visit when storage is disabled.
      }
    });

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [headingRef]);

  useEffect(() => {
    if (position !== "closed") return;
    // Keep the sheet mounted until it finishes sliding off the map.
    const animations = detailsRef.current?.getAnimations() ?? [];
    let cancelled = false;
    void Promise.allSettled(animations.map(({ finished }) => finished)).then(() => {
      if (!cancelled) onClose();
    });
    return () => {
      cancelled = true;
    };
  }, [detailsRef, onClose, position]);

  const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const updated =
    station.timestamp &&
    formatUpdatedAt(
      station.timestamp,
      zone,
      today ?? localDate(Date.parse(currentTime), zone),
      units.timeFormat
    );
  const allStale =
    station.timestamp != null &&
    Date.parse(currentTime) - Date.parse(station.timestamp) > 90 * 60_000;
  const description = pastDate ? (
    station.timestamp ? (
      formatDay(pastDate)
    ) : (
      `No readings on ${formatDay(pastDate)}`
    )
  ) : updated ? (
    <>
      {updated}
      {allStale && <StaleBadge />}
    </>
  ) : (
    "No observations yet"
  );

  return (
    <div
      ref={(element) => {
        detailsRef.current = element;
      }}
      role="region"
      aria-labelledby={titleId}
      className="station-details absolute inset-x-0 bottom-0 z-20 min-w-0 data-[position=closed]:pointer-events-none md:top-[calc(var(--map-header-clearance,0px)+0.75rem)] md:right-auto md:bottom-[calc(0.75rem+var(--map-bottom-inset,0px))] md:left-[max(0.75rem,env(safe-area-inset-left,0px))] md:w-[min(25rem,50%)]"
      data-position={position}
      data-animate-entrance={animateEntrance ? "" : undefined}
      {...sheetDrag}
      onKeyDown={(event) => {
        if (event.key === "Escape") snapTo("closed");
      }}
    >
      <Card className="station-details-card h-full gap-0 overflow-hidden rounded-t-2xl rounded-b-none border-0 py-0 shadow-sheet select-text [--details-padding:clamp(0.875rem,5vw,1.25rem)] md:rounded-2xl md:border md:shadow-lg">
        <div data-sheet-drag className="shrink-0 pb-2 md:pt-5">
          <button
            type="button"
            className="control-focus flex h-[1.625rem] w-full cursor-grab touch-none items-start justify-center pt-2 select-none [--control-focus-offset:-2px] [-webkit-tap-highlight-color:transparent] active:cursor-grabbing md:hidden"
            data-sheet-handle
            aria-label="Resize station details"
            aria-expanded={expanded}
            onClick={() => snapTo(expanded ? "half" : "full")}
          >
            <span className="pointer-events-none h-1 w-10 rounded-full bg-border" />
          </button>
          <CardHeader className={`items-center gap-x-2 px-0 ${panelPadding}`}>
            <div className="min-w-0">
              <h2
                id={titleId}
                ref={headingRef}
                tabIndex={-1}
                className="overflow-hidden leading-7 font-medium text-ellipsis whitespace-nowrap outline-none"
                style={{ fontSize: titleSize(station.name) }}
              >
                {station.name}
              </h2>
            </div>
            <CardAction className="row-span-1 flex gap-2">
              {onViewChange && (
                <Button
                  type="button"
                  className="h-9 px-3.5 text-compact font-semibold"
                  aria-label={view === "table" ? "Show charts" : "Show table"}
                  onClick={() => onViewChange(view === "table" ? "chart" : "table")}
                >
                  {view === "table" ? "Chart" : "Table"}
                </Button>
              )}
              <Button
                type="button"
                size="icon"
                aria-label={saved ? "Remove from my stations" : "Add to my stations"}
                aria-pressed={saved}
                className={cn(
                  saved &&
                    "border-star-edge! text-star! [--control-fill:var(--color-star-tint)] [--control-press:var(--color-star-edge)]"
                )}
                onClick={toggleSaved}
              >
                <Star className={cn("size-4", saved && "fill-current")} />
              </Button>
              <Button
                type="button"
                size="icon"
                aria-label="Close station details"
                onClick={() => snapTo("closed")}
              >
                <X className="size-4" />
              </Button>
            </CardAction>
            <CardDescription className="col-span-full flex flex-wrap items-center justify-between gap-x-2 text-xs leading-4">
              <span>{description}</span>
              <StationCredit station={station} />
            </CardDescription>
          </CardHeader>
        </div>

        <CardContent
          ref={scrollRef}
          data-sheet-drag
          className={cn(
            // The charts and table run to the card's edges; only their titles and notes are inset.
            "station-details-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-0 pb-[calc(0.5rem+var(--map-content-bottom-inset))] [--history-gutter:var(--details-padding)] md:pb-5 md:[--history-gutter:1.25rem]",
            // The table scrolls sideways here too, rather than in a box of its own, so its
            // header stays pinned as it scrolls down.
            view === "table" && "overflow-x-auto overscroll-x-none"
          )}
        >
          <StationHistoryView
            key={until ?? "now"}
            station={station}
            units={units}
            view={view}
            until={until}
            centerTime={centerTime}
            gutter={panelPadding}
          />
          <div className="station-sheet-spacer" aria-hidden="true" />
        </CardContent>
      </Card>
    </div>
  );
}
