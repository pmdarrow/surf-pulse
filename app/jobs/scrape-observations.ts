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
import type { DataSource, ObservationData } from "@scrapers/base";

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
 * Process fetched observations: filter, validate, and upsert into the database.
 *
 * Extracted from scrapeObservations so it can be tested without mocking scrapers.
 */
export async function storeObservations(
  db: DrizzleD1Database,
  fetchResults: ObservationData[]
): Promise<{ stored: number; skippedNoTimestamp: string[]; skippedEmpty: number }> {
  const now = new Date().toISOString();
  const skippedNoTimestamp: string[] = [];
  let skippedEmpty = 0;

  const validObs: Array<{ data: ObservationData; timestampIso: string }> = [];
  for (const data of fetchResults) {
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
      skippedEmpty++;
      continue;
    }

    validObs.push({ data, timestampIso: data.timestamp.toISOString() });
  }

  // Upsert all valid observations via db.batch() — individual statements executed
  // in a single HTTP round-trip as an atomic transaction. Each statement stays well
  // under D1's 100-parameter limit (~34 params per row). The scrapedAt comparison
  // in the WHERE clause makes the update a no-op for rows already stored this cycle.
  if (validObs.length > 0) {
    const upsertQueries = validObs.map(({ data, timestampIso }) => {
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

      return db
        .insert(observations)
        .values(values)
        .onConflictDoUpdate({
          target: [observations.stationId, observations.source, observations.timestamp],
          set: values,
          where: sql`${observations.scrapedAt} != ${now}`,
        });
    });

    await db.batch(upsertQueries as [(typeof upsertQueries)[0], ...typeof upsertQueries]);

    console.log(
      `[scrape] Batch upsert: ${validObs.length} observations across ${new Set(validObs.map((o) => `${o.data.source}:${o.data.stationId}`)).size} stations`
    );

    // Update latestObservationAt for each station. Compute max timestamp per
    // station from all valid observations — the WHERE clause on the update
    // prevents regression if the DB already has a newer one.
    const latestByStation = new Map<
      string,
      { source: DataSource; stationId: string; timestamp: string }
    >();
    for (const { data, timestampIso } of validObs) {
      const key = `${data.source}:${data.stationId}`;
      const existing = latestByStation.get(key);
      if (!existing || timestampIso > existing.timestamp) {
        latestByStation.set(key, {
          source: data.source,
          stationId: data.stationId,
          timestamp: timestampIso,
        });
      }
    }

    const stationQueries = [...latestByStation.values()].map(({ source, stationId, timestamp }) =>
      db
        .update(stations)
        .set({
          latestObservationAt: timestamp,
          updatedAt: sql`(datetime('now'))`,
        })
        .where(
          and(
            eq(stations.source, source),
            eq(stations.stationId, stationId),
            sql`(${stations.latestObservationAt} IS NULL OR ${stations.latestObservationAt} < ${timestamp})`
          )
        )
    );

    if (stationQueries.length > 0) {
      await db.batch(stationQueries as [(typeof stationQueries)[0], ...typeof stationQueries]);
    }
  }

  return { stored: validObs.length, skippedNoTimestamp, skippedEmpty };
}

/**
 * Fetch observations from all configured stations and store them in the database.
 */
export async function scrapeObservations(db: DrizzleD1Database): Promise<ScrapeObservationsResult> {
  const results: ObservationData[] = [];
  const failed: string[] = [];
  const scrapeStartTime = new Date();

  console.log(`[scrape] Starting observation scrape at ${scrapeStartTime.toISOString()}`);

  // Define stations with names for better logging
  const stationFetches: StationFetch[] = [
    { name: "environment_canada:44258", fetch: () => fetchBuoyData("44258") },
    { name: "environment_canada:AOS", fetch: () => fetchLandStationData("AOS") },
    { name: "environment_canada:XLB", fetch: () => fetchLandStationData("XLB") },
    { name: "environment_canada:WWE", fetch: () => fetchLandStationData("WWE") },
    { name: "environment_canada:CESB", fetch: () => fetchLandStationData("CESB") },
    { name: "environment_canada:CACP", fetch: () => fetchLandStationData("CACP") },
    { name: "environment_canada:CYQI", fetch: () => fetchLandStationData("CYQI") },
    { name: "environment_canada:CWVU", fetch: () => fetchLandStationData("CWVU") },
    { name: "environment_canada:CWBV", fetch: () => fetchLandStationData("CWBV") },
    { name: "environment_canada:CWRN", fetch: () => fetchLandStationData("CWRN") },
    { name: "environment_canada:CAUU", fetch: () => fetchLandStationData("CAUU") },
    { name: "environment_canada:CYQY", fetch: () => fetchLandStationData("CYQY") },
    { name: "environment_canada:CXIB", fetch: () => fetchLandStationData("CXIB") },
    { name: "environment_canada:CWEF", fetch: () => fetchLandStationData("CWEF") },
    { name: "environment_canada:CAHK", fetch: () => fetchLandStationData("CAHK") },
    { name: "smart_atlantic:SMA_halifax", fetch: () => fetchStationData("SMA_halifax") },
    { name: "luna_ocean:SPOT-31011C", fetch: () => fetchLunaOceanData("SPOT-31011C") },
    { name: "luna_ocean:SPOT-1285", fetch: () => fetchLunaOceanData("SPOT-1285") },
    { name: "environment_canada:44150", fetch: () => fetchBuoyData("44150") },
    { name: "environment_canada:44137", fetch: () => fetchBuoyData("44137") },
    { name: "environment_canada:44139", fetch: () => fetchBuoyData("44139") },
    { name: "environment_canada:4400488", fetch: () => fetchBuoyData("4400488") },
    { name: "environment_canada:4400489", fetch: () => fetchBuoyData("4400489") },
    { name: "ndbc:44011", fetch: () => fetchNdbcBuoyData("44011") },
    { name: "ndbc:44027", fetch: () => fetchNdbcBuoyData("44027") },
    { name: "ndbc:44037", fetch: () => fetchNdbcBuoyData("44037") },
    { name: "ndbc:44034", fetch: () => fetchNdbcBuoyData("44034") },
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

  const { stored, skippedNoTimestamp, skippedEmpty } = await storeObservations(db, results);

  const duration = Date.now() - scrapeStartTime.getTime();
  console.log(
    `[scrape] Completed in ${duration}ms: ${results.length} fetched, ${stored} upserted, ` +
      `${failed.length} failed, ${skippedNoTimestamp.length} skipped (no timestamp), ` +
      `${skippedEmpty} skipped (no data)`
  );

  return {
    scraped: results.length,
    stored,
    duplicates: 0,
    stationIds: results.map((r) => `${r.source}:${r.stationId}`),
    failed,
    skippedNoTimestamp,
  };
}
