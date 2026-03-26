/**
 * Job: Scrape and store observations from all configured stations.
 */

import type { DrizzleD1Database } from "drizzle-orm/d1";
import { and, eq, sql } from "drizzle-orm";
import { observations, stations } from "@db/schema";
import { fetchBuoyData, fetchLandStationData } from "@scrapers/environment-canada";
import { fetchBuoyData as fetchLunaOceanData } from "@scrapers/luna-ocean";
import { fetchBuoyData as fetchNdbcBuoyData } from "@scrapers/ndbc";
import { fetchStationData } from "@scrapers/smart-atlantic";
import type { ObservationData } from "@scrapers/base";

/** Data fields on ObservationData (excludes identity/time fields). */
const DATA_FIELDS = [
  "windSpeedKmh",
  "windGustKmh",
  "windDirDeg",
  "sigWaveHeightM",
  "maxWaveHeightM",
  "sigWavePeriodS",
  "peakWavePeriodS",
  "meanWavePeriodS",
  "maxWavePeriodS",
  "waveDirDeg",
  "waveSpreadDeg",
  "airTempC",
  "seaTempC",
  "dewPointC",
  "windChillC",
  "humidexC",
  "maxTemp1hrC",
  "minTemp1hrC",
  "humidityPct",
  "pressureHpa",
  "precip1hrMm",
  "precip24hrMm",
  "snowDepthCm",
  "currentSpeedMs",
  "currentDirDeg",
  "tideHeightM",
] as const satisfies ReadonlyArray<keyof ObservationData>;

export function hasAnyData(obs: ObservationData): boolean {
  return DATA_FIELDS.some((field) => obs[field] != null);
}

export interface ScrapeObservationsResult {
  scraped: number;
  stored: number;
  duplicates: number;
  stationIds: string[];
  failed: string[];
  skippedNoTimestamp: string[];
}

/** Station fetch configuration for logging purposes */
interface StationFetch {
  name: string;
  fetch: () => Promise<ObservationData | ObservationData[] | null>;
}

/**
 * Fetch observations from all configured stations and store them in the database.
 */
export async function scrapeObservations(db: DrizzleD1Database): Promise<ScrapeObservationsResult> {
  const results: ObservationData[] = [];
  const failed: string[] = [];
  const skippedNoTimestamp: string[] = [];
  const scrapeStartTime = new Date();

  console.log(`[scrape] Starting observation scrape at ${scrapeStartTime.toISOString()}`);

  // Define stations with names for better logging
  const stationFetches: StationFetch[] = [
    { name: "environment_canada:44258", fetch: () => fetchBuoyData("44258") },
    { name: "environment_canada:AOS", fetch: () => fetchLandStationData("AOS") },
    { name: "environment_canada:XLB", fetch: () => fetchLandStationData("XLB") },
    { name: "environment_canada:WWE", fetch: () => fetchLandStationData("WWE") },
    { name: "smart_atlantic:SMA_halifax", fetch: () => fetchStationData("SMA_halifax") },
    { name: "luna_ocean:SPOT-31011C", fetch: () => fetchLunaOceanData("SPOT-31011C") },
    { name: "luna_ocean:SPOT-1285", fetch: () => fetchLunaOceanData("SPOT-1285") },
    { name: "environment_canada:44150", fetch: () => fetchBuoyData("44150") },
    { name: "environment_canada:44137", fetch: () => fetchBuoyData("44137") },
    { name: "environment_canada:44139", fetch: () => fetchBuoyData("44139") },
    { name: "ndbc:44011", fetch: () => fetchNdbcBuoyData("44011") },
  ];

  // Fetch all stations in parallel
  const fetches = await Promise.allSettled(stationFetches.map((s) => s.fetch()));

  // Process results with detailed logging
  for (let i = 0; i < fetches.length; i++) {
    const stationName = stationFetches[i].name;
    const result = fetches[i];

    if (result.status === "rejected") {
      console.error(`[scrape] ${stationName} - REJECTED: ${result.reason}`);
      failed.push(stationName);
    } else if (result.value === null) {
      console.warn(`[scrape] ${stationName} - returned null (fetch failed or no data)`);
      failed.push(stationName);
    } else {
      const obsList = Array.isArray(result.value) ? result.value : [result.value];

      for (const obs of obsList) {
        const ageMinutes = obs.timestamp
          ? Math.round((scrapeStartTime.getTime() - obs.timestamp.getTime()) / 1000 / 60)
          : null;

        console.log(
          `[scrape] ${stationName} - OK, timestamp: ${obs.timestamp?.toISOString() ?? "null"}, ` +
            `age: ${ageMinutes !== null ? `${ageMinutes}m` : "unknown"}`
        );

        results.push(obs);
      }
    }
  }

  // Store each observation via upsert. New rows are inserted; existing rows
  // (same station+source+timestamp) are overwritten with the latest data. This
  // allows the SmartAtlantic multi-observation fetch to naturally backfill rows
  // that were previously stored with empty data fields.
  const now = new Date().toISOString();
  let storedCount = 0;
  let duplicateCount = 0;
  let skippedEmptyCount = 0;

  for (const data of results) {
    const stationKey = `${data.source}:${data.stationId}`;

    if (!data.timestamp) {
      console.warn(`[scrape] Skipping ${stationKey} - no timestamp`);
      skippedNoTimestamp.push(stationKey);
      continue;
    }

    if (!hasAnyData(data)) {
      console.warn(
        `[scrape] Skipping ${stationKey} - timestamp ${data.timestamp.toISOString()} has no data fields`
      );
      skippedEmptyCount++;
      continue;
    }

    const timestampIso = data.timestamp.toISOString();

    const values = {
      stationId: data.stationId,
      source: data.source,
      timestamp: timestampIso,
      windSpeedKmh: data.windSpeedKmh,
      windGustKmh: data.windGustKmh,
      windDirDeg: data.windDirDeg,
      sigWaveHeightM: data.sigWaveHeightM,
      maxWaveHeightM: data.maxWaveHeightM,
      sigWavePeriodS: data.sigWavePeriodS,
      peakWavePeriodS: data.peakWavePeriodS,
      meanWavePeriodS: data.meanWavePeriodS,
      maxWavePeriodS: data.maxWavePeriodS,
      waveDirDeg: data.waveDirDeg,
      waveSpreadDeg: data.waveSpreadDeg,
      airTempC: data.airTempC,
      seaTempC: data.seaTempC,
      dewPointC: data.dewPointC,
      windChillC: data.windChillC,
      humidexC: data.humidexC,
      maxTemp1hrC: data.maxTemp1hrC,
      minTemp1hrC: data.minTemp1hrC,
      humidityPct: data.humidityPct,
      pressureHpa: data.pressureHpa,
      precip1hrMm: data.precip1hrMm,
      precip24hrMm: data.precip24hrMm,
      snowDepthCm: data.snowDepthCm,
      currentSpeedMs: data.currentSpeedMs,
      currentDirDeg: data.currentDirDeg,
      tideHeightM: data.tideHeightM,
      scrapedAt: now,
    };

    // Use INSERT ... ON CONFLICT DO UPDATE to upsert. The scrapedAt comparison
    // in the WHERE clause makes the update a no-op when we already have this
    // exact observation from a previous scrape cycle, so RETURNING only yields
    // a row for genuinely new or changed data.
    const upsertResult = await db
      .insert(observations)
      .values(values)
      .onConflictDoUpdate({
        target: [observations.stationId, observations.source, observations.timestamp],
        set: values,
        where: sql`${observations.scrapedAt} != ${now}`,
      })
      .returning({ stationId: observations.stationId });

    if (upsertResult.length > 0) {
      console.log(`[scrape] Stored ${stationKey} observation: ${timestampIso}`);
      storedCount++;

      // Update station's latestObservationAt if this observation is newer
      await db
        .update(stations)
        .set({
          latestObservationAt: timestampIso,
          updatedAt: sql`(datetime('now'))`,
        })
        .where(
          and(
            eq(stations.source, data.source),
            eq(stations.stationId, data.stationId),
            // Only update if this is actually newer (or if latestObservationAt is null)
            sql`(${stations.latestObservationAt} IS NULL OR ${stations.latestObservationAt} < ${timestampIso})`
          )
        );
    } else {
      // Row already exists with data from this scrape cycle
      console.log(`[scrape] Duplicate ${stationKey} observation (already in DB): ${timestampIso}`);
      duplicateCount++;
    }
  }

  const duration = Date.now() - scrapeStartTime.getTime();
  console.log(
    `[scrape] Completed in ${duration}ms: ${results.length} fetched, ${storedCount} stored, ` +
      `${duplicateCount} duplicates, ${failed.length} failed, ` +
      `${skippedNoTimestamp.length} skipped (no timestamp), ${skippedEmptyCount} skipped (no data)`
  );

  // Warn if we're getting a lot of duplicates - suggests source data isn't updating
  if (duplicateCount > 0 && storedCount === 0) {
    console.warn(
      `[scrape] WARNING: All ${duplicateCount} observations were duplicates! ` +
        `Source data may not be updating.`
    );
  }

  return {
    scraped: results.length,
    stored: storedCount,
    duplicates: duplicateCount,
    stationIds: results.map((r) => `${r.source}:${r.stationId}`),
    failed,
    skippedNoTimestamp,
  };
}
