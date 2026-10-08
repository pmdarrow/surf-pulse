/**
 * Job: Detect which fields each station reports by analyzing historical observations.
 *
 * This job examines observations for each station and determines which fields
 * consistently have data (non-null values). The results are stored in the
 * station's `availableFields` column for use in the UI.
 */

import type { DrizzleD1Database } from "drizzle-orm/d1";
import { sql, eq, and } from "drizzle-orm";
import { stations, observations, type Observation } from "@db/schema";
import { getStationsWithObservations } from "./utils";

export interface DetectAvailableFieldsResult {
  analyzed: number;
  updated: number;
  skipped: number;
  details: StationFieldsResult[];
}

export interface StationFieldsResult {
  stationId: string;
  source: string;
  observationCount: number;
  availableFields: string[];
  status: "updated" | "skipped_insufficient_data";
}

// Minimum observations needed to reliably detect available fields
const MIN_OBSERVATIONS = 5;

// Minimum percentage of observations that must have a field for it to be considered "available"
// This filters out fields that only occasionally have data
const MIN_FIELD_PRESENCE_PCT = 50;

// All the data fields we track (excluding metadata like timestamp, stationId, source, scrapedAt)
const DATA_FIELDS: (keyof Observation)[] = [
  "windSpeedKmh",
  "windGustKmh",
  "maxAvgWindSpeedKmh",
  "windDirDeg",
  "sigWaveHeightM",
  "maxWaveHeightM",
  "meanWaveHeightM",
  "peakWaveHeightM",
  "maxAvgWaveHeightM",
  "maxAvgWavePeriodS",
  "sigWavePeriodS",
  "peakWavePeriodS",
  "meanWavePeriodS",
  "maxWavePeriodS",
  "waveDirDeg",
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
];

/**
 * Analyze observations and determine which fields have data.
 */
function detectFields(observationRows: Observation[]): string[] {
  if (observationRows.length === 0) {
    return [];
  }

  const threshold = observationRows.length * (MIN_FIELD_PRESENCE_PCT / 100);
  const availableFields: string[] = [];

  for (const field of DATA_FIELDS) {
    // Count how many observations have a non-null value for this field
    const countWithData = observationRows.filter((obs) => obs[field] !== null).length;

    if (countWithData >= threshold) {
      availableFields.push(field);
    }
  }

  return availableFields;
}

/**
 * Detect available fields for all stations and update their records.
 */
export async function detectAvailableFields(
  db: DrizzleD1Database
): Promise<DetectAvailableFieldsResult> {
  const startTime = new Date();
  console.log(`[detect-available-fields] Starting at ${startTime.toISOString()}`);

  // Only process stations that have observations (much faster than iterating all 1000+ stations)
  const stationsToProcess = await getStationsWithObservations(db);
  console.log(
    `[detect-available-fields] Found ${stationsToProcess.length} stations with observations to analyze`
  );

  const results: StationFieldsResult[] = [];
  let updated = 0;
  let skipped = 0;

  // Process each station that has observations
  for (const station of stationsToProcess) {
    // Get observations for this station (use a reasonable limit)
    const stationObs = await db
      .select()
      .from(observations)
      .where(
        and(eq(observations.stationId, station.stationId), eq(observations.source, station.source))
      )
      .limit(500);

    if (stationObs.length < MIN_OBSERVATIONS) {
      console.log(
        `[detect-available-fields] ${station.source}:${station.stationId} - ` +
          `skipped (only ${stationObs.length} observations)`
      );
      results.push({
        stationId: station.stationId,
        source: station.source,
        observationCount: stationObs.length,
        availableFields: [],
        status: "skipped_insufficient_data",
      });
      skipped++;
      continue;
    }

    // Detect available fields
    const availableFields = detectFields(stationObs);

    console.log(
      `[detect-available-fields] ${station.source}:${station.stationId} - ` +
        `${stationObs.length} obs, fields: [${availableFields.join(", ")}]`
    );

    // Update the station record
    await db
      .update(stations)
      .set({
        availableFields: JSON.stringify(availableFields),
        availableFieldsDetectedAt: startTime.toISOString(),
        updatedAt: sql`(datetime('now'))`,
      })
      .where(and(eq(stations.stationId, station.stationId), eq(stations.source, station.source)));

    results.push({
      stationId: station.stationId,
      source: station.source,
      observationCount: stationObs.length,
      availableFields,
      status: "updated",
    });
    updated++;
  }

  const duration = Date.now() - startTime.getTime();
  console.log(
    `[detect-available-fields] Completed in ${duration}ms: ${updated} updated, ${skipped} skipped`
  );

  return {
    analyzed: stationsToProcess.length,
    updated,
    skipped,
    details: results,
  };
}
