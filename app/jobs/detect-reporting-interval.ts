/**
 * Job: Detect the reporting interval for each station by analyzing observation timestamps.
 *
 * This job examines historical observations for each station and determines:
 * - reportingMinutes: typical minutes of the hour (e.g., [5], [24, 54]) for fixed-schedule stations
 * - reportingIntervalMinutes: the interval between reports (e.g., 60, 30) for all stations
 *
 * Stations with "drifting" schedules (where the minute varies over time) will have
 * reportingMinutes set to null but still have a valid reportingIntervalMinutes.
 */

import type { DrizzleD1Database } from "drizzle-orm/d1";
import { sql, desc, eq, and, gte } from "drizzle-orm";
import { stations, observations } from "@db/schema";
import { getStationsWithObservations } from "./utils";

export interface DetectReportingIntervalResult {
  analyzed: number;
  updated: number;
  skipped: number;
  details: StationIntervalResult[];
}

export interface StationIntervalResult {
  stationId: string;
  source: string;
  observationCount: number;
  reportingMinutes: number[] | null;
  reportingIntervalMinutes: number | null;
  isFixedSchedule: boolean;
  status: "updated" | "skipped_insufficient_data";
}

// Minimum observations needed to reliably detect the interval
const MIN_OBSERVATIONS = 5;

// How far back to look for observations (in days)
// Set high to catch stations that may have gone offline for weeks/months
const LOOKBACK_DAYS = 90;

// Maximum number of distinct "significant" minutes before we consider the schedule as drifting.
// e.g., if a station reports at :05 hourly, it has 1 significant minute (fixed)
// if a station reports at :24 and :54, it has 2 significant minutes (fixed, twice hourly)
// if a station has 5+ significant minutes, it's likely drifting.
//
// Note: Drifting schedules typically indicate a struggling/failing station (power issues,
// frequent resets, poor satellite connectivity) rather than intentional design. The station
// reports at a consistent interval, but the minute-of-hour changes after each reset.
const MAX_FIXED_SCHEDULE_MINUTES = 4;

/**
 * Analyze observation timestamps and extract the most common reporting minutes.
 * Returns null if the station appears to have a drifting schedule.
 */
function detectReportingMinutes(timestamps: Date[]): number[] | null {
  if (timestamps.length < MIN_OBSERVATIONS) {
    return null;
  }

  // Count minute occurrences
  const minuteCounts = new Map<number, number>();
  for (const ts of timestamps) {
    const minute = ts.getMinutes();
    minuteCounts.set(minute, (minuteCounts.get(minute) ?? 0) + 1);
  }

  // Find the maximum count
  const maxCount = Math.max(...minuteCounts.values());

  // Include minutes that appear at least 20% as often as the most common
  // This handles cases where stations report at :24 and :54 (two peaks)
  const threshold = maxCount * 0.2;
  const significantMinutes: number[] = [];

  for (const [minute, count] of minuteCounts) {
    if (count >= threshold) {
      significantMinutes.push(minute);
    }
  }

  // If too many significant minutes, the schedule is drifting (not fixed)
  if (significantMinutes.length > MAX_FIXED_SCHEDULE_MINUTES) {
    return null;
  }

  // Sort by minute value for consistent output
  return significantMinutes.sort((a, b) => a - b);
}

/**
 * Calculate the median interval between consecutive observations in minutes.
 * Filters out outlier gaps (likely outages) to get the typical reporting interval.
 */
function calculateMedianInterval(timestamps: Date[]): number | null {
  if (timestamps.length < 2) {
    return null;
  }

  // Sort chronologically (oldest first)
  const sorted = [...timestamps].sort((a, b) => a.getTime() - b.getTime());

  // Calculate intervals between consecutive observations
  const intervals: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const intervalMs = sorted[i].getTime() - sorted[i - 1].getTime();
    const intervalMinutes = intervalMs / 1000 / 60;

    // Only include reasonable intervals (1 minute to 6 hours)
    // This filters out gaps from outages or missing data
    if (intervalMinutes >= 1 && intervalMinutes <= 360) {
      intervals.push(intervalMinutes);
    }
  }

  if (intervals.length === 0) {
    return null;
  }

  // Use median to be robust against outliers
  intervals.sort((a, b) => a - b);
  const mid = Math.floor(intervals.length / 2);
  const median =
    intervals.length % 2 === 0 ? (intervals[mid - 1] + intervals[mid]) / 2 : intervals[mid];

  // Round to nearest common interval (15, 30, 60, 120, etc.)
  const commonIntervals = [10, 15, 20, 30, 60, 120, 180, 240, 360];
  let closest = commonIntervals[0];
  let closestDiff = Math.abs(median - closest);

  for (const interval of commonIntervals) {
    const diff = Math.abs(median - interval);
    if (diff < closestDiff) {
      closest = interval;
      closestDiff = diff;
    }
  }

  return closest;
}

/**
 * Detect reporting intervals for all stations and update their records.
 */
export async function detectReportingInterval(
  db: DrizzleD1Database
): Promise<DetectReportingIntervalResult> {
  const startTime = new Date();
  console.log(`[detect-reporting-interval] Starting at ${startTime.toISOString()}`);

  // Calculate the cutoff timestamp for lookback period
  const cutoffTime = new Date(startTime.getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const cutoffIso = cutoffTime.toISOString();

  // Only process stations that have observations (much faster than iterating all 1000+ stations)
  const stationsToProcess = await getStationsWithObservations(db);
  console.log(
    `[detect-reporting-interval] Found ${stationsToProcess.length} stations with observations to analyze`
  );

  const results: StationIntervalResult[] = [];
  let updated = 0;
  let skipped = 0;

  // Process each station that has observations
  for (const station of stationsToProcess) {
    // Get recent observations for this station
    const recentObs = await db
      .select({ timestamp: observations.timestamp })
      .from(observations)
      .where(
        and(
          eq(observations.stationId, station.stationId),
          eq(observations.source, station.source),
          gte(observations.timestamp, cutoffIso)
        )
      )
      .orderBy(desc(observations.timestamp))
      .limit(100); // Limit to avoid processing too many

    const timestamps = recentObs.map((o) => new Date(o.timestamp));

    if (timestamps.length < MIN_OBSERVATIONS) {
      console.log(
        `[detect-reporting-interval] ${station.source}:${station.stationId} - ` +
          `skipped (only ${timestamps.length} observations)`
      );
      results.push({
        stationId: station.stationId,
        source: station.source,
        observationCount: timestamps.length,
        reportingMinutes: null,
        reportingIntervalMinutes: null,
        isFixedSchedule: false,
        status: "skipped_insufficient_data",
      });
      skipped++;
      continue;
    }

    // Detect the reporting pattern
    const reportingMinutes = detectReportingMinutes(timestamps);
    const reportingIntervalMinutes = calculateMedianInterval(timestamps);
    const isFixedSchedule = reportingMinutes !== null;

    console.log(
      `[detect-reporting-interval] ${station.source}:${station.stationId} - ` +
        `${timestamps.length} obs, interval: ${reportingIntervalMinutes ?? "null"}min, ` +
        `fixed: ${isFixedSchedule}, minutes: [${reportingMinutes?.join(", ") ?? "drifting"}]`
    );

    // Update the station record
    await db
      .update(stations)
      .set({
        reportingMinutes: reportingMinutes ? JSON.stringify(reportingMinutes) : null,
        reportingIntervalMinutes,
        reportingIntervalDetectedAt: startTime.toISOString(),
        updatedAt: sql`(datetime('now'))`,
      })
      .where(and(eq(stations.stationId, station.stationId), eq(stations.source, station.source)));

    results.push({
      stationId: station.stationId,
      source: station.source,
      observationCount: timestamps.length,
      reportingMinutes,
      reportingIntervalMinutes,
      isFixedSchedule,
      status: "updated",
    });
    updated++;
  }

  const duration = Date.now() - startTime.getTime();
  console.log(
    `[detect-reporting-interval] Completed in ${duration}ms: ${updated} updated, ${skipped} skipped`
  );

  return {
    analyzed: stationsToProcess.length,
    updated,
    skipped,
    details: results,
  };
}
