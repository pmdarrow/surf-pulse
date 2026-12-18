import { drizzle } from "drizzle-orm/d1";
import type { Observation } from "@db/schema";
import { cloudflareContext } from "@/lib/cloudflare-context";
import { loadHistoryPage, loadHistoryRange } from "@/lib/station-history.server";
import { HISTORY_PAGE_MS, type HistoryRange } from "@/lib/station-history-range";
import { TRACKED_STATIONS } from "@/lib/stations";
import { dataSourcesPath } from "@/lib/urls";
import type { Route } from "./+types/station-history";

type HistoryField =
  | "timestamp"
  | "windSpeedKmh"
  | "windGustKmh"
  | "windDirDeg"
  | "sigWaveHeightM"
  | "maxWaveHeightM"
  | "meanWaveHeightM"
  | "waveDirDeg"
  | "sigWavePeriodS"
  | "peakWavePeriodS"
  | "meanWavePeriodS"
  | "maxWavePeriodS"
  | "airTempC"
  | "seaTempC";

export interface StationHistory extends HistoryRange {
  readings: (Pick<Observation, HistoryField> & {
    /** The first wave period the station reports, for the charts. */
    wavePeriodS: number | null;
  })[];
  nextBefore: string | null;
  oldest?: string | null;
}

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const station = TRACKED_STATIONS.find(
    (station) => station.source === params.source && station.stationId === params.stationId
  );
  if (!station) return new Response("Station not found", { status: 404 });

  const headers = {
    "Cache-Control": "no-store",
    Link: `<${dataSourcesPath(station.source)}>; rel="describedby"; title="Data sources & licences"`,
  };
  const db = drizzle(context.get(cloudflareContext).env.DB);
  const now = new Date();
  const query = new URL(request.url).searchParams;
  const before = query.get("before");
  // A past day's history starts from the end of that day rather than from now.
  const until = query.get("until");
  const rangeStart = query.get("start");
  const rangeEnd = query.get("end");
  if (rangeStart !== null || rangeEnd !== null) {
    const startTime = Date.parse(rangeStart ?? "");
    const endTime = Date.parse(rangeEnd ?? "");
    if (
      before !== null ||
      until !== null ||
      !Number.isFinite(startTime) ||
      !Number.isFinite(endTime) ||
      startTime < 0 ||
      startTime >= endTime ||
      endTime > now.getTime() ||
      endTime - startTime > HISTORY_PAGE_MS
    ) {
      return new Response("Invalid history range", { status: 400 });
    }
    const start = new Date(startTime).toISOString();
    const end = new Date(endTime).toISOString();
    return Response.json(await loadHistoryRange(db, station, start, end), { headers });
  }
  if (before !== null && until !== null) {
    return new Response("Invalid history cursor", { status: 400 });
  }
  const requested = before ?? until;
  const requestedTime = requested === null ? now.getTime() : Date.parse(requested);
  if (
    !Number.isFinite(requestedTime) ||
    requestedTime < 0 ||
    (before !== null && requestedTime > now.getTime())
  ) {
    return new Response("Invalid history cursor", { status: 400 });
  }
  const boundary = new Date(Math.min(requestedTime, now.getTime()));
  return Response.json(await loadHistoryPage(db, station, boundary, { before: before !== null }), {
    headers,
  });
}
