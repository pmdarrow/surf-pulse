/**
 * Shared utilities for job modules.
 */

import type { DrizzleD1Database } from "drizzle-orm/d1";
import { stations, observations, type Station } from "@db/schema";

/**
 * Get only stations that have observation data.
 * Much faster than iterating all 1000+ stations when most have no data.
 */
export async function getStationsWithObservations(db: DrizzleD1Database): Promise<Station[]> {
  // Get distinct station/source pairs that have observations
  const stationsWithObs = await db
    .selectDistinct({
      stationId: observations.stationId,
      source: observations.source,
    })
    .from(observations);

  // Get full station data
  const allStations = await db.select().from(stations);
  const stationMap = new Map(allStations.map((s) => [`${s.source}:${s.stationId}`, s]));

  // Return only stations that have observations
  return stationsWithObs
    .map((s) => stationMap.get(`${s.source}:${s.stationId}`))
    .filter((s): s is Station => s !== undefined);
}
