import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import { formatSource } from "@/lib/formatting";
import type { MapStation } from "@/lib/station-map";
import { dataSourcesPath } from "@/lib/urls";

const link =
  "control-focus inline-flex min-h-6 items-center gap-0.5 underline decoration-border underline-offset-2 hover:decoration-current";

export function StationCredit({
  station,
}: {
  station: Pick<MapStation, "source" | "stationId" | "webUrl">;
}) {
  const { source, stationId, webUrl } = station;
  const credit = formatSource(source, stationId);
  return (
    <span className="inline-flex items-center gap-2">
      <Link
        to={dataSourcesPath(source)}
        state={{ fromSurfPulse: true }}
        className={link}
        aria-label={`${credit} — Data sources & licences`}
      >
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
    </span>
  );
}
