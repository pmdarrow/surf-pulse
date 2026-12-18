import { ArrowUpRight, Info } from "lucide-react";
import { Link } from "react-router";
import { formatSource } from "@/lib/formatting";
import type { MapStation } from "@/lib/station-map";
import { dataSourcesPath } from "@/lib/urls";

const link =
  "control-focus inline-flex items-center gap-1 underline decoration-border underline-offset-2 hover:decoration-current";

export function StationCredit({
  station,
}: {
  station: Pick<MapStation, "source" | "stationId" | "webUrl">;
}) {
  const { source, stationId, webUrl } = station;
  const credit = formatSource(source, stationId);
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-xs leading-6 text-muted-foreground">
      <Link
        to={dataSourcesPath(source)}
        state={{ fromSurfPulse: true }}
        className={link}
        aria-label={`${credit} — Data sources & licences`}
      >
        <Info className="size-3.5" aria-hidden />
        {credit}
      </Link>
      {webUrl && (
        <a
          href={webUrl}
          target="_blank"
          rel="noreferrer"
          className={link}
          title={`Open station ${stationId}`}
        >
          {source === "smart_atlantic" ? "Buoy" : stationId}
          <ArrowUpRight className="size-3.5" aria-hidden />
        </a>
      )}
    </p>
  );
}
