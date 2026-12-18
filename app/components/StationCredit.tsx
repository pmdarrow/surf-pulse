import { Link } from "react-router";
import { formatSource } from "@/lib/formatting";
import type { MapStation } from "@/lib/station-map";
import { dataSourcesPath } from "@/lib/urls";
import { cn } from "@/lib/utils";

const link =
  "control-focus underline decoration-border underline-offset-2 hover:decoration-current";

export function StationCredit({
  station,
  className,
}: {
  station: Pick<MapStation, "source" | "stationId" | "webUrl">;
  className?: string;
}) {
  const { source, stationId, webUrl } = station;
  const credit = formatSource(source, stationId);
  return (
    <footer className={cn("text-xs leading-5 wrap-break-word text-muted-foreground", className)}>
      Source:{" "}
      <Link
        to={dataSourcesPath(source)}
        state={{ fromSurfPulse: true }}
        className={link}
        aria-label={`${credit} — Data sources & licences`}
      >
        {credit}
      </Link>{" "}
      ·{" "}
      {webUrl ? (
        <a
          href={webUrl}
          target="_blank"
          rel="noreferrer"
          className={link}
          title="Open station page"
        >
          {stationId}
        </a>
      ) : (
        stationId
      )}
    </footer>
  );
}
