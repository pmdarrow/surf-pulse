import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from "react";
import { Bookmark, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { formatCompactElapsedTime, formatDir, formatSource } from "@/lib/formatting";
import type { MapStation } from "@/lib/station-map";
import type { HistoryRange } from "@/lib/station-history-range";
import { traceHistory } from "./history-scroll-trace";
import { cn } from "@/lib/utils";
import type { StationHistory } from "@/routes/station-history";
import { fmtHeight, fmtWind, heightUnit, HISTORY_COLORS, windUnit } from "./scales";
import type { ChipUnits } from "./types";
import type { SheetPosition } from "./station-sheet-motion";
import { useStationSheetDrag } from "./use-station-sheet-drag";

export function loadStationHistoryCharts() {
  return import("./StationHistoryCharts");
}

type LoadedHistory = {
  data: StationHistory;
  Charts: typeof import("./StationHistoryCharts").default;
};

export interface StationDetailsProps {
  station: MapStation;
  units: ChipUnits;
  currentTime: string;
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
const sectionTitle = "text-sm font-medium";
const statValue = "text-base leading-5 font-semibold tabular-nums";
const statDetail = "text-xs font-normal text-muted-foreground";

function ageText(timestamp: string, now: string) {
  return formatCompactElapsedTime(timestamp, now, { includeMinutes: true })?.replace(
    /(\d+)(min|hr|d)/g,
    "$1 $2"
  );
}

async function fetchHistory(path: string, signal: AbortSignal): Promise<StationHistory> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error(`Station history request failed: ${response.status}`);
  return response.json();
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
}: StationDetailsProps) {
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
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
  const [loadedHistory, setLoadedHistory] = useState<LoadedHistory | null>();
  const history = loadedHistory?.data;
  const [request, setRequest] = useState(0);
  const [olderPages, setOlderPages] = useState<StationHistory[]>([]);
  const [olderLoading, setOlderLoading] = useState(false);
  const [failedRanges, setFailedRanges] = useState<HistoryRange[]>([]);
  const olderRequests = useRef(new Map<string, AbortController>());
  const requestedRanges = useRef(new Set<string>());
  const historyPath = `/map/stations/${encodeURIComponent(station.source)}/${encodeURIComponent(station.stationId)}`;
  const bookmarkKey = `surf-pulse:bookmark:${station.id}`;
  const [saved, setSaved] = useState(() => {
    try {
      return localStorage.getItem(bookmarkKey) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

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

  useEffect(() => {
    const controller = new AbortController();
    const requests = olderRequests.current;
    const requested = requestedRanges.current;
    async function load() {
      try {
        const [data, { default: Charts }] = await Promise.all([
          fetchHistory(historyPath, controller.signal),
          loadStationHistoryCharts(),
        ]);
        if (!controller.signal.aborted) {
          setOlderPages([]);
          setOlderLoading(false);
          setFailedRanges([]);
          setLoadedHistory({ data, Charts });
        }
      } catch {
        if (!controller.signal.aborted) setLoadedHistory(null);
      }
    }
    void load();
    return () => {
      controller.abort();
      for (const request of requests.values()) request.abort();
      requests.clear();
      requested.clear();
    };
  }, [historyPath, request]);

  const loadOlderHistory = useCallback(
    async (range: HistoryRange) => {
      const { start, end } = range;
      if (requestedRanges.current.has(start)) return;
      const controller = new AbortController();
      requestedRanges.current.add(start);
      olderRequests.current.set(start, controller);
      setOlderLoading(true);
      const started = performance.now();
      traceHistory("page.fetchStart", { station: station.id, start, end });
      try {
        const page = await fetchHistory(
          `${historyPath}?${new URLSearchParams(range)}`,
          controller.signal
        );
        if (controller.signal.aborted) return;
        traceHistory("page.fetchDone", {
          station: station.id,
          start,
          end,
          count: page.readings.length,
          elapsed: performance.now() - started,
        });
        setOlderPages((pages) => [...pages, page]);
      } catch {
        if (controller.signal.aborted) return;
        traceHistory("page.fetchError", {
          station: station.id,
          start,
          end,
          elapsed: performance.now() - started,
        });
        setFailedRanges((ranges) => [...ranges, range]);
      } finally {
        if (!controller.signal.aborted) {
          olderRequests.current.delete(start);
          setOlderLoading(olderRequests.current.size > 0);
        }
      }
    },
    [historyPath, station.id]
  );

  const now = history?.end ?? currentTime;
  const updated = station.timestamp && ageText(station.timestamp, now);
  const stale = (timestamp: string | null) =>
    timestamp != null && Date.parse(now) - Date.parse(timestamp) > 90 * 60_000;
  const allStale = stale(station.timestamp);
  const wind = station.wind;
  const swell = station.swell;
  const windSpeed = wind?.speedKmh != null ? fmtWind(wind.speedKmh, units) : null;
  const windDirection = wind?.dirDeg != null ? formatDir(wind.dirDeg) : null;
  const windGust = wind?.gustKmh != null ? fmtWind(wind.gustKmh, units) : null;
  const waveHeight = swell?.heightM != null ? fmtHeight(swell.heightM, units) : null;
  const wavePeriod = swell?.periodS != null ? Math.round(swell.periodS) : null;
  const hasWind = windSpeed != null || windDirection != null || windGust != null;
  const hasWaves = waveHeight != null || wavePeriod != null;
  const windHeading = !station.waveOnly ? (
    <h3 className={sectionTitle}>
      Wind
      {(windSpeed != null || windDirection != null) && (
        <>
          {" "}
          <span className="inline-block whitespace-nowrap">
            {windSpeed != null && (
              <>
                <span className={statValue} style={{ color: HISTORY_COLORS.speed }}>
                  {windSpeed}
                </span>{" "}
                <span className={statDetail}>{windUnit(units)}</span>
              </>
            )}
            {windDirection != null && (
              <span className={statDetail}>
                {windSpeed != null && " "}
                {windDirection}
              </span>
            )}
          </span>
        </>
      )}
      {windGust != null && (
        <>
          {" "}
          <span
            className="inline-block text-xs font-normal whitespace-nowrap"
            style={{ color: HISTORY_COLORS.gust }}
          >
            {(windSpeed != null || windDirection != null) && "· "}
            gusts <span className={statValue}>{windGust}</span>
            {windSpeed == null && <> {windUnit(units)}</>}
          </span>
        </>
      )}
      {!hasWind && <span className={statDetail}> Not reported</span>}
      {hasWind && stale(station.windTimestamp) && !allStale && (
        <span className={statDetail}> · stale</span>
      )}
    </h3>
  ) : null;
  const waveHeading =
    station.kind === "buoy" ? (
      <h3 className={sectionTitle}>
        Waves
        {waveHeight != null && (
          <>
            {" "}
            <span className="inline-block whitespace-nowrap">
              <span className={statValue} style={{ color: HISTORY_COLORS.height }}>
                {waveHeight}
              </span>{" "}
              <span className={statDetail}>{heightUnit(units)}</span>
            </span>
          </>
        )}
        {wavePeriod != null && (
          <>
            {" "}
            <span className="inline-block whitespace-nowrap">
              {waveHeight != null && <span className={statDetail}>@ </span>}
              <span className={statValue}>{wavePeriod}</span> <span className={statDetail}>s</span>
            </span>
          </>
        )}
        {!hasWaves && <span className={statDetail}> Not reported</span>}
        {hasWaves && stale(station.waveTimestamp) && !allStale && (
          <span className={statDetail}> · stale</span>
        )}
      </h3>
    ) : null;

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
      <Card className="station-details-card h-full gap-0 overflow-hidden rounded-t-[1.25rem] rounded-b-none border-0 py-0 shadow-[0_-8px_30px_rgb(15_23_42/0.18)] select-text [--details-padding:clamp(0.875rem,5vw,1.25rem)] md:rounded-2xl md:border md:shadow-lg">
        <div data-sheet-drag className="shrink-0 pb-3 md:pt-5">
          <Button
            type="button"
            variant="ghost"
            className="h-[1.625rem] w-full cursor-grab touch-none items-start rounded-none p-0 pt-2 select-none [--control-focus-offset:-2px] active:cursor-grabbing md:hidden"
            data-sheet-handle
            aria-label="Resize station details"
            aria-expanded={expanded}
            onClick={() => snapTo(expanded ? "half" : "full")}
          >
            <span className="pointer-events-none h-1 w-10 rounded-full bg-slate-300" />
          </Button>
          <CardHeader className={`gap-x-2 px-0 ${panelPadding}`}>
            <div className="min-w-0">
              <h2
                id={titleId}
                ref={headingRef}
                tabIndex={-1}
                className="text-[1.375rem] leading-7 font-medium wrap-break-word outline-none"
              >
                {station.name}
              </h2>
              <CardDescription className="text-xs leading-4">
                {updated
                  ? `Updated ${updated} ago${allStale ? " · stale" : ""}`
                  : "No observations yet"}
              </CardDescription>
            </div>
            <CardAction className="flex gap-2">
              <Button
                type="button"
                size="icon"
                aria-label="Bookmark station"
                aria-pressed={saved}
                onClick={() => {
                  setSaved(!saved);
                  try {
                    if (saved) localStorage.removeItem(bookmarkKey);
                    else localStorage.setItem(bookmarkKey, "1");
                  } catch {
                    // The control still works for this visit when storage is disabled.
                  }
                }}
              >
                <Bookmark className={cn("size-4", saved && "fill-current")} />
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
          </CardHeader>
        </div>

        <CardContent
          ref={scrollRef}
          data-sheet-drag
          className={cn(
            "station-details-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-0 pb-[calc(0.5rem+var(--map-content-bottom-inset))] md:pb-5",
            panelPadding
          )}
        >
          <div className="station-history" aria-busy={loadedHistory === undefined}>
            {!loadedHistory && (
              <div className="space-y-1.5">
                {windHeading}
                {waveHeading}
              </div>
            )}
            {loadedHistory === null ? (
              <Alert variant="destructive" className="mt-2 py-1">
                <AlertDescription className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0">
                  <p>Couldn’t load station history.</p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setLoadedHistory(undefined);
                      setRequest((value) => value + 1);
                    }}
                  >
                    Try again
                  </Button>
                </AlertDescription>
              </Alert>
            ) : loadedHistory ? (
              <loadedHistory.Charts
                history={loadedHistory.data}
                olderPages={olderPages}
                windHeading={windHeading}
                waveHeading={waveHeading}
                units={units}
                onLoadOlder={loadOlderHistory}
              />
            ) : null}
            {olderLoading && (
              <p role="status" className="sr-only">
                Loading older readings…
              </p>
            )}
            {failedRanges.length > 0 && (
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                <p role="alert">Couldn’t load older readings.</p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setFailedRanges([]);
                    for (const range of failedRanges) {
                      requestedRanges.current.delete(range.start);
                      void loadOlderHistory(range);
                    }
                  }}
                >
                  Try again
                </Button>
              </div>
            )}
            {loadedHistory !== undefined && (
              <CardDescription className="mt-3 text-xs leading-4 wrap-break-word">
                Source: {formatSource(station.source)} ·{" "}
                {station.webUrl ? (
                  <a
                    href={station.webUrl}
                    target="_blank"
                    rel="noreferrer"
                    title="Open station page"
                    className="underline decoration-border underline-offset-2 hover:decoration-current"
                  >
                    {station.stationId}
                  </a>
                ) : (
                  station.stationId
                )}
              </CardDescription>
            )}
          </div>
          <div className="station-sheet-spacer" aria-hidden="true" />
        </CardContent>
      </Card>
    </div>
  );
}
