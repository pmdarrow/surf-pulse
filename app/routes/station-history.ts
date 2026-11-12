import { and, asc, desc, eq, exists, gte, lt, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { observations, type Observation } from "@db/schema";
import { cloudflareContext } from "@/lib/cloudflare-context";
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
  waveDirDeg: observations.waveDirDeg,
};

export interface StationHistory {
  start: string;
  end: string;
  readings: (Pick<Observation, keyof typeof historyFields> & { wavePeriodS: number | null })[];
  nextBefore: string | null;
}

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const station = TRACKED_STATIONS.find(
    (station) => station.source === params.source && station.stationId === params.stationId
  );
  if (!station) return new Response("Station not found", { status: 404 });

  const db = drizzle(context.get(cloudflareContext).env.DB);
  const now = new Date();
  const before = new URL(request.url).searchParams.get("before");
  const historyHours = before === null ? INITIAL_HISTORY_HOURS : OLDER_HISTORY_HOURS;
  const boundary = before === null ? now : new Date(before);
  if (!Number.isFinite(boundary.getTime()) || boundary.getTime() < 0 || boundary > now) {
    return new Response("Invalid history cursor", { status: 400 });
  }
  const stationFilter = and(
    eq(observations.stationId, station.stationId),
    eq(observations.source, station.source)
  );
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
  const rows = await db
    .with(bounds)
    .select({
      start: bounds.start,
      hasOlder: exists(older).mapWith(Boolean),
      reading: {
        ...historyFields,
        wavePeriodS: sql<
          number | null
        >`coalesce(${observations.peakWavePeriodS}, ${observations.sigWavePeriodS}, ${observations.meanWavePeriodS}, ${observations.maxWavePeriodS})`,
      },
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
  const start =
    rows[0]?.start ?? new Date(boundary.getTime() - historyHours * 60 * 60 * 1000).toISOString();
  const readings = rows.map(({ reading }) => reading);

  return Response.json(
    { start, end, readings, nextBefore: rows[0]?.hasOlder ? start : null } satisfies StationHistory,
    {
      headers: { "Cache-Control": "no-store" },
    }
  );
}
