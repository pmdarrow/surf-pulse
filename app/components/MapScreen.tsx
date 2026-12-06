import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router";
import { LoaderCircle } from "lucide-react";
import { Brand, HeaderControls, TabBar } from "@/components/AppChrome";
import { StationMap } from "@/components/station-map/StationMap";
import { useAppState, type MapReturn } from "@/lib/app-state";
import type { MapStation } from "@/lib/station-map";
import { mapPath, type HistoryView } from "@/lib/urls";
import { cn } from "@/lib/utils";
import type { ViewDate } from "@/lib/view-date";

export interface MapScreenData {
  stations: MapStation[];
  viewDate: ViewDate;
  currentTime: string;
  until: string | null;
  noon: number | null;
}

/**
 * The map page. The layout keeps it mounted after the first visit and hides it
 * while another page is in front, so returning to the map is instant and the
 * pan, zoom and open station are as they were left. On the first visit it shows
 * its header and tabs straight away, before the stations have loaded.
 */
const NO_STATIONS: MapStation[] = [];

export function MapScreen({
  data,
  viewDate,
  active,
  selection,
}: {
  /** Null on the first visit, while the stations are still on their way. */
  data: MapScreenData | null;
  /** The day to show in the header before the data has arrived. */
  viewDate: ViewDate;
  /** False while another page is showing and the map waits in the background. */
  active: boolean;
  /** The open station and its view, taken from the address while the map is in front. */
  selection: MapReturn | { source: null; stationId: null; view: HistoryView };
}) {
  const stations = data?.stations ?? NO_STATIONS;
  const until = data?.until ?? null;
  const noon = data?.noon ?? null;
  const { date } = viewDate;
  const { preferences, favourites } = useAppState();
  const navigate = useNavigate();
  const { view } = selection;
  const selected = stations.find(
    (station) => station.source === selection.source && station.stationId === selection.stationId
  );
  const selectedId = selected?.id ?? null;

  // The open station and its view live in the address. Replace the entry so
  // that Back leaves the map rather than stepping through stations.
  const handleSelectionChange = useCallback(
    (id: string | null) => {
      if (!active) return;
      const station = stations.find((entry) => entry.id === id) ?? null;
      void navigate(mapPath(station, { view, date }), { replace: true, preventScrollReset: true });
    },
    [active, stations, navigate, view, date]
  );
  const handleViewChange = useCallback(
    (next: HistoryView) => {
      if (!active || !selected) return;
      void navigate(mapPath(selected, { view: next, date }), {
        replace: true,
        preventScrollReset: true,
      });
    },
    [active, selected, navigate, date]
  );
  const details = useMemo(
    () => ({
      view,
      onViewChange: handleViewChange,
      pastDate: date,
      until,
      centerTime: noon ?? undefined,
      timeZone: viewDate.timeZone,
    }),
    [view, handleViewChange, date, until, noon, viewDate.timeZone]
  );
  const headerRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const page = header?.parentElement;
    if (!header || !page) return;
    const update = () => {
      // A hidden page measures as zero; keep the last real height.
      if (header.offsetHeight > 0) {
        page.style.setProperty("--map-header-clearance", `${header.offsetHeight}px`);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => {
      observer.disconnect();
      page.style.removeProperty("--map-header-clearance");
    };
  }, []);

  return (
    <main
      inert={!active}
      data-background={active ? undefined : ""}
      className={cn(
        "station-map-page isolate flex flex-col overflow-hidden bg-background text-foreground",
        // In the background the map keeps its size, out of sight behind the page in
        // front. Collapsing it would make the map re-lay itself out on every return.
        active ? "relative" : "invisible fixed inset-x-0 top-0 -z-10"
      )}
    >
      <header
        ref={headerRef}
        className="station-map-header pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-wrap items-center justify-between gap-2 py-3 select-none [-webkit-touch-callout:none]"
      >
        <h1 className="sr-only">Station map</h1>
        <Brand date={date} />
        <TabBar active="map" date={date} className="hidden md:flex" />
        <HeaderControls viewDate={viewDate} />
      </header>
      {data ? (
        <StationMap
          stations={stations}
          units={preferences}
          currentTime={data.currentTime}
          selectedStationId={selectedId}
          onSelectionChange={handleSelectionChange}
          favouriteIds={favourites.keys}
          onToggleFavourite={favourites.toggle}
          details={details}
        />
      ) : (
        // The page appears at once; the map is built when its stations arrive.
        <div className="relative min-h-0 flex-1 bg-muted">
          <p
            role="status"
            className="pointer-events-none absolute bottom-[calc(0.5rem+var(--map-corner-inset,var(--map-content-bottom-inset)))] left-[max(calc(0.5rem+var(--map-corner-inset,0px)),env(safe-area-inset-left,0px))] flex size-9 items-center justify-center text-slate-500"
          >
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            <span className="sr-only">Loading map…</span>
          </p>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-[calc(0.75rem+var(--map-content-bottom-inset))] z-20 flex justify-center md:hidden">
        <TabBar active="map" date={date} />
      </div>
    </main>
  );
}
