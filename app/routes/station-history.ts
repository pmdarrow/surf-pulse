import { and, asc, desc, eq, exists, gte, lt, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { observations, type Observation } from "@db/schema";
import { cloudflareContext } from "@/lib/cloudflare-context";
import { HISTORY_PAGE_MS, type HistoryRange } from "@/lib/station-history-range";
import { TRACKED_STATIONS } from "@/lib/stations";
import type { Route } from "./+types/station-history";

const INITIAL_HISTORY_HOURS = 48;
const OLDER_HISTORY_HOURS = 24;
const historyFields = {
  timestamp: observations.timestamp,
  windSpeedKmh: observations.windSpeedKmh,
  windGustKmh: observations.windGustKmh,
  windDirDeg: observations.windDirDeg,
  sigWaveHeightM: observations.sigWaveHeightM,
  maxWaveHeightM: observations.maxWaveHeightM,
  waveDirDeg: observations.waveDirDeg,
  sigWavePeriodS: observations.sigWavePeriodS,
  peakWavePeriodS: observations.peakWavePeriodS,
  airTempC: observations.airTempC,
  seaTempC: observations.seaTempC,
  wavePeriodS: sql<
    number | null
  >`coalesce(${observations.sigWavePeriodS}, ${observations.peakWavePeriodS}, ${observations.meanWavePeriodS}, ${observations.maxWavePeriodS})`,
};

export interface StationHistory extends HistoryRange {
  readings: (Pick<Observation, Exclude<keyof typeof historyFields, "wavePeriodS">> & {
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

  const db = drizzle(context.get(cloudflareContext).env.DB);
  const now = new Date();
  const query = new URL(request.url).searchParams;
  const before = query.get("before");
  // A past day's history starts from the end of that day rather than from now.
  const until = query.get("until");
  const stationFilter = and(
    eq(observations.stationId, station.stationId),
    eq(observations.source, station.source)
  );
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
    const readings = await db
      .select(historyFields)
      .from(observations)
      .where(
        and(stationFilter, gte(observations.timestamp, start), lt(observations.timestamp, end))
      )
      .orderBy(asc(observations.timestamp));
    return Response.json({ start, end, readings, nextBefore: null } satisfies StationHistory, {
      headers: { "Cache-Control": "no-store" },
    });
  }
  const historyHours = before === null ? INITIAL_HISTORY_HOURS : OLDER_HISTORY_HOURS;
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
  const end = boundary.toISOString();
  // Anchor each page to a reading so pagination can cross gaps in reporting.
  const bounds = db.$with("history_bounds").as(
    db
      .select({
        latest: observations.timestamp,
        start:
          sql<string>`strftime('%Y-%m-%dT%H:%M:%fZ', ${observations.timestamp}, ${`-${historyHours} hours`})`.as(
            "window_start"
          ),
      })
      .from(observations)
      .where(
        and(
          stationFilter,
          before === null ? lte(observations.timestamp, end) : lt(observations.timestamp, end)
        )
      )
      .orderBy(desc(observations.timestamp))
      .limit(1)
  );
  const older = db
    .select({ timestamp: observations.timestamp })
    .from(observations)
    .where(and(stationFilter, lt(observations.timestamp, bounds.start)));
  const recent = db
    .with(bounds)
    .select({
      start: bounds.start,
      hasOlder: exists(older).mapWith(Boolean),
      reading: historyFields,
    })
    .from(bounds)
    .innerJoin(
      observations,
      and(
        stationFilter,
        gte(observations.timestamp, bounds.start),
        lte(observations.timestamp, bounds.latest)
      )
    )
    .orderBy(asc(observations.timestamp));
  const [rows, oldestRows] = await Promise.all([
    recent,
    before === null
      ? db
          .select({ timestamp: observations.timestamp })
          .from(observations)
          .where(and(stationFilter, lte(observations.timestamp, end)))
          .orderBy(asc(observations.timestamp))
          .limit(1)
      : [],
  ]);
  const start =
    rows[0]?.start ?? new Date(boundary.getTime() - historyHours * 60 * 60 * 1000).toISOString();
  const readings = rows.map(({ reading }) => reading);

  return Response.json(
    {
      start,
      end,
      readings,
      nextBefore: rows[0]?.hasOlder ? start : null,
      oldest: oldestRows[0]?.timestamp ?? null,
    } satisfies StationHistory,
    {
      headers: { "Cache-Control": "no-store" },
    }
  );
}
