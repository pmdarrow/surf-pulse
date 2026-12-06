import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatSource } from "@/lib/formatting";
import { DEFAULT_PREFERENCES, type UserPreferences } from "@/lib/preferences";
import type { MapStation } from "@/lib/station-map";
import type { HistoryView } from "@/lib/urls";
import { cn } from "@/lib/utils";
import StationHistoryTable from "./StationHistoryTable";
import type { ChipUnits } from "./types";
import { useStationHistory } from "./use-station-history";

const sectionTitle = "text-sm font-medium";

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
   * The table belongs to a page rather than a card in a sheet: on wide screens it
   * fills its parent and scrolls inside it, on a phone it scrolls with the page.
   */
  fill?: boolean;
}) {
  const { loaded, olderPages, olderLoading, failedRanges, loadOlder, retry, retryOlder } =
    useStationHistory(station, until);
  const windHeading = station.waveOnly ? null : <h3 className={sectionTitle}>Wind</h3>;
  const waveHeading = station.kind === "buoy" ? <h3 className={sectionTitle}>Waves</h3> : null;
  const temperatureHeading = <h3 className={sectionTitle}>Temperature</h3>;
  const preferences = { ...DEFAULT_PREFERENCES, ...units };
  const table = view === "table";

  return (
    <div
      className={cn("station-history", fill && table && "md:flex md:h-full md:min-h-0 md:flex-col")}
      aria-busy={loaded === undefined}
    >
      {!loaded && !table && (
        <div className={cn("space-y-1.5", gutter)}>
          {[waveHeading, windHeading].map(
            (heading, index) =>
              heading && (
                <div key={index} className="space-y-1.5">
                  {heading}
                  {/* Holds the chart's place while its readings load. */}
                  {loaded === undefined && <Skeleton className="h-56 min-[360px]:h-62" />}
                </div>
              )
          )}
        </div>
      )}
      {loaded === undefined && table && (
        <div role="status" className={cn("space-y-2 py-3", gutter)}>
          <span className="sr-only">Loading readings…</span>
          {Array.from({ length: 8 }, (_, row) => (
            <Skeleton key={row} className="h-7" />
          ))}
        </div>
      )}
      {loaded === null ? (
        <div className={gutter}>
          <Alert variant="destructive" className="mt-2 py-1">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0">
              <p>Couldn’t load station history.</p>
              <Button type="button" size="sm" onClick={retry}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : loaded && table ? (
        <div className={cn(fill && "md:min-h-0 md:flex-1")}>
          <StationHistoryTable
            history={loaded.data}
            olderPages={olderPages}
            units={preferences}
            fill={fill}
            onLoadOlder={loadOlder}
          />
        </div>
      ) : loaded ? (
        <loaded.Charts
          history={loaded.data}
          olderPages={olderPages}
          windHeading={windHeading}
          waveHeading={waveHeading}
          temperatureHeading={temperatureHeading}
          units={preferences}
          centerTime={centerTime}
          headingClassName={gutter}
          onLoadOlder={loadOlder}
        />
      ) : null}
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
