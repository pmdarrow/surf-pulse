import { and, asc, desc, eq, exists, gte, lt, lte, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { observations } from "@db/schema";
import type { StationHistory } from "@/routes/station-history";
import type { TrackedStation } from "./stations";

const INITIAL_HISTORY_HOURS = 48;
const OLDER_HISTORY_HOURS = 24;
const historyFields = {
  timestamp: observations.timestamp,
  windSpeedKmh: observations.windSpeedKmh,
  windGustKmh: observations.windGustKmh,
  windDirDeg: observations.windDirDeg,
  sigWaveHeightM: observations.sigWaveHeightM,
  maxWaveHeightM: observations.maxWaveHeightM,
  meanWaveHeightM: observations.meanWaveHeightM,
  waveDirDeg: observations.waveDirDeg,
  sigWavePeriodS: observations.sigWavePeriodS,
  peakWavePeriodS: observations.peakWavePeriodS,
  meanWavePeriodS: observations.meanWavePeriodS,
  maxWavePeriodS: observations.maxWavePeriodS,
  airTempC: observations.airTempC,
  seaTempC: observations.seaTempC,
  wavePeriodS: sql<
    number | null
  >`coalesce(${observations.sigWavePeriodS}, ${observations.peakWavePeriodS}, ${observations.maxWavePeriodS}, ${observations.meanWavePeriodS})`,
};

const stationFilter = (station: Pick<TrackedStation, "source" | "stationId">) =>
  and(eq(observations.stationId, station.stationId), eq(observations.source, station.source));

/** Every reading from `start` up to, but not including, `end`. */
export async function loadHistoryRange(
  db: DrizzleD1Database,
  station: Pick<TrackedStation, "source" | "stationId">,
  start: string,
  end: string
): Promise<StationHistory> {
  const readings = await db
    .select(historyFields)
    .from(observations)
    .where(
      and(
        stationFilter(station),
        gte(observations.timestamp, start),
        lt(observations.timestamp, end)
      )
    )
    .orderBy(asc(observations.timestamp));
  return { start, end, readings, nextBefore: null };
}

/**
 * The readings that end at `boundary`: the first page a station opens with, or,
 * with `before`, the page just older than one already shown.
 */
export async function loadHistoryPage(
  db: DrizzleD1Database,
  station: Pick<TrackedStation, "source" | "stationId">,
  boundary: Date,
  { before = false }: { before?: boolean } = {}
): Promise<StationHistory> {
  const historyHours = before ? OLDER_HISTORY_HOURS : INITIAL_HISTORY_HOURS;
  const filter = stationFilter(station);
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
        and(filter, before ? lt(observations.timestamp, end) : lte(observations.timestamp, end))
      )
      .orderBy(desc(observations.timestamp))
      .limit(1)
  );
  const older = db
    .select({ timestamp: observations.timestamp })
    .from(observations)
    .where(and(filter, lt(observations.timestamp, bounds.start)));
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
        filter,
        gte(observations.timestamp, bounds.start),
        lte(observations.timestamp, bounds.latest)
      )
    )
    .orderBy(asc(observations.timestamp));
  const [rows, oldestRows] = await Promise.all([
    recent,
    before
      ? []
      : db
          .select({ timestamp: observations.timestamp })
          .from(observations)
          .where(and(filter, lte(observations.timestamp, end)))
          .orderBy(asc(observations.timestamp))
          .limit(1),
  ]);
  const start =
    rows[0]?.start ?? new Date(boundary.getTime() - historyHours * 60 * 60 * 1000).toISOString();
  return {
    start,
    end,
    readings: rows.map(({ reading }) => reading),
    nextBefore: rows[0]?.hasOlder ? start : null,
    oldest: oldestRows[0]?.timestamp ?? null,
  };
}
