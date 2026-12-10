import { and, eq, gte, lte, max, or, sql, type AnyColumn } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { observations, stations, type Observation } from "@db/schema";
import { toMapStation, type MapStation } from "./station-map";
import { stationKey, type TrackedStation } from "./stations";

/** How far back to look for a station's latest readings. */
const LATEST_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The reading each station shows: its latest observations, or the latest ones
 * inside a time window when looking at a past day.
 */
export async function loadStationSnapshot(
  db: DrizzleD1Database,
  tracked: TrackedStation[],
  now: Date,
  window?: { start: string; end: string }
): Promise<MapStation[]> {
  if (tracked.length === 0) return [];
  // Searching every station's whole history takes seconds and holds up the
  // database for everyone else. Older readings would only show out-of-date values.
  const searchFrom = window?.start ?? new Date(now.getTime() - LATEST_LOOKBACK_MS).toISOString();
  const latestWhen = (...fields: AnyColumn[]) =>
    sql<string>`max(case when ${sql.join(
      fields.map((field) => sql`${field} is not null`),
      sql` or `
    )} then ${observations.timestamp} end)`;
  const latestTimes = db
    .select({
      source: observations.source,
      stationId: observations.stationId,
      timestamp: max(observations.timestamp).as("latest_timestamp"),
      windTimestamp: latestWhen(
        observations.windSpeedKmh,
        observations.windGustKmh,
        observations.windDirDeg
      ).as("latest_wind_timestamp"),
      waveTimestamp: latestWhen(
        observations.sigWaveHeightM,
        observations.peakWavePeriodS,
        observations.sigWavePeriodS,
        observations.meanWavePeriodS,
        observations.maxWavePeriodS,
        observations.waveDirDeg
      ).as("latest_wave_timestamp"),
      airTimestamp: latestWhen(observations.airTempC).as("latest_air_timestamp"),
      seaTimestamp: latestWhen(observations.seaTempC).as("latest_sea_timestamp"),
    })
    .from(observations)
    .where(
      and(
        or(
          ...tracked.map((s) =>
            and(eq(observations.source, s.source), eq(observations.stationId, s.stationId))
          )
        ),
        gte(observations.timestamp, searchFrom),
        window && lte(observations.timestamp, window.end)
      )
    )
    .groupBy(observations.source, observations.stationId)
    .as("latest_times");

  const [metadata, readings] = await Promise.all([
    db
      .select()
      .from(stations)
      .where(
        or(
          ...tracked.map((s) =>
            and(eq(stations.source, s.source), eq(stations.stationId, s.stationId))
          )
        )
      ),
    db
      .select({ observation: observations })
      .from(observations)
      .innerJoin(
        latestTimes,
        and(
          eq(observations.source, latestTimes.source),
          eq(observations.stationId, latestTimes.stationId),
          // Without this the database reads each station's whole history again.
          gte(observations.timestamp, searchFrom),
          or(
            eq(observations.timestamp, latestTimes.timestamp),
            eq(observations.timestamp, latestTimes.windTimestamp),
            eq(observations.timestamp, latestTimes.waveTimestamp),
            eq(observations.timestamp, latestTimes.airTimestamp),
            eq(observations.timestamp, latestTimes.seaTimestamp)
          )
        )
      ),
  ]);

  const metadataById = new Map(metadata.map((station) => [stationKey(station), station]));
  const readingsById = new Map<string, Observation[]>();
  for (const { observation } of readings) {
    const key = stationKey(observation);
    const group = readingsById.get(key) ?? [];
    group.push(observation);
    readingsById.set(key, group);
  }
  return tracked
    .map((station) =>
      toMapStation(
        station,
        metadataById.get(stationKey(station)),
        readingsById.get(stationKey(station)) ?? [],
        now
      )
    )
    .filter((station) => station !== null);
}
