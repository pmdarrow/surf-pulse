import { Activity } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatSource } from "@/lib/formatting";
import { DEFAULT_PREFERENCES, type UserPreferences } from "@/lib/preferences";
import type { StationHistory } from "@/routes/station-history";
import type { MapStation } from "@/lib/station-map";
import type { HistoryView } from "@/lib/urls";
import { cn } from "@/lib/utils";
import StationHistoryTable from "./StationHistoryTable";
import type { ChipUnits } from "./types";
import { type HistoryCharts, useHistoryCharts, useStationHistory } from "./use-station-history";

const sectionTitle = "text-sm font-medium";

const headings = (station: MapStation) => ({
  wind: station.waveOnly ? null : <h3 className={sectionTitle}>Wind</h3>,
  waves: station.kind === "buoy" ? <h3 className={sectionTitle}>Waves</h3> : null,
  period: station.kind === "buoy" ? <h3 className={sectionTitle}>Period</h3> : null,
});

/** Holds the place of the charts or the table while they load. */
function StationHistorySkeleton({
  station,
  view,
  gutter = "",
}: {
  station: MapStation;
  view: HistoryView;
  gutter?: string;
}) {
  if (view === "table") {
    return (
      <div role="status" className={cn("space-y-2 py-3", gutter)}>
        <span className="sr-only">Loading readings…</span>
        {Array.from({ length: 8 }, (_, row) => (
          <Skeleton key={row} className="h-7" />
        ))}
      </div>
    );
  }
  const { wind, waves, period } = headings(station);
  return (
    <div role="status" className={cn("space-y-1.5", gutter)}>
      <span className="sr-only">Loading charts…</span>
      {[waves, period, wind].map(
        (heading, index) =>
          heading && (
            <div key={index} className="space-y-1.5">
              {heading}
              <Skeleton className="h-56 min-[360px]:h-62" />
            </div>
          )
      )}
    </div>
  );
}

/**
 * A station's history as charts or as a table. Mount it with a key of the
 * station and day so that each has its own readings.
 */
export function StationHistoryView({
  station,
  units,
  view,
  until,
  centerTime,
  gutter = "",
  fill = false,
  initialHistory,
  charts,
  timeZone,
}: {
  station: MapStation;
  units: ChipUnits & Partial<UserPreferences>;
  view: HistoryView;
  /** Show the history that ends at this time rather than now. */
  until?: string | null;
  /** Start the charts with this time in the middle of the view. */
  centerTime?: number;
  /** Side padding for headings and notices when the history runs edge to edge. */
  gutter?: string;
  /**
   * The table belongs to a page rather than a card in a sheet, and scrolls with the page.
   */
  fill?: boolean;
  /** The first page of readings, when the page brought them along. */
  initialHistory?: StationHistory | null;
  /** The chart component, when the page bundles the charts itself. */
  charts?: HistoryCharts;
  /** The zone the table shows times in. The browser's own zone when left out. */
  timeZone?: string;
}) {
  const { loaded, olderPages, olderLoading, failedRanges, loadOlder, retry, retryOlder } =
    useStationHistory(station, until, initialHistory);
  const { Charts, failed: chartsFailed, retry: retryCharts } = useHistoryCharts(charts);
  const { wind: windHeading, waves: waveHeading, period: periodHeading } = headings(station);
  const temperatureHeading = <h3 className={sectionTitle}>Temperature</h3>;
  const preferences = { ...DEFAULT_PREFERENCES, ...units };
  const table = view === "table";
  const failed = loaded === null || (!table && chartsFailed);
  const waiting = !failed && (loaded === undefined || (!table && !Charts));

  return (
    <div className="station-history" aria-busy={waiting}>
      {failed ? (
        <div className={gutter}>
          <Alert variant="destructive" className="mt-2 py-1">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0">
              <p>Couldn’t load station history.</p>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (loaded === null) retry();
                  if (chartsFailed) retryCharts();
                }}
              >
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : waiting || !loaded ? (
        <StationHistorySkeleton station={station} view={view} gutter={gutter} />
      ) : (
        // The view not on show is built while the page is idle and kept, so switching
        // between them only has to show one and hide the other.
        <>
          <Activity mode={table ? "visible" : "hidden"}>
            <StationHistoryTable
              history={loaded}
              olderPages={olderPages}
              units={preferences}
              fill={fill}
              timeZone={timeZone}
              schedule={station.schedule}
              onLoadOlder={loadOlder}
            />
          </Activity>
          {Charts && (
            <Activity mode={table ? "hidden" : "visible"}>
              <Charts
                history={loaded}
                olderPages={olderPages}
                windHeading={windHeading}
                waveHeading={waveHeading}
                periodHeading={periodHeading}
                temperatureHeading={temperatureHeading}
                units={preferences}
                centerTime={centerTime}
                headingClassName={gutter}
                schedule={station.schedule}
                onLoadOlder={loadOlder}
              />
            </Activity>
          )}
        </>
      )}
      {olderLoading && (
        <p role="status" className="sr-only">
          Loading older readings…
        </p>
      )}
      {failedRanges.length > 0 && (
        <div className={cn("mt-2 flex items-center gap-2 text-xs text-muted-foreground", gutter)}>
          <p role="alert">Couldn’t load older readings.</p>
          <Button type="button" size="sm" onClick={() => retryOlder(failedRanges)}>
            Try again
          </Button>
        </div>
      )}
      {loaded !== undefined && !(fill && table) && (
        <p className={cn("mt-5 text-xs leading-4 wrap-break-word text-muted-foreground", gutter)}>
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
        </p>
      )}
    </div>
  );
}
