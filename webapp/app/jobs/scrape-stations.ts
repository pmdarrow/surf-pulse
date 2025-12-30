/**
 * Job: Scrape and store station metadata from all sources.
 */

import type { DrizzleD1Database } from "drizzle-orm/d1";
import { stations } from "@db/schema";
import { listBuoys, listLandStations } from "@scrapers/environment-canada";
import { listStations as listLunaOceanStations } from "@scrapers/luna-ocean";
import { listStations as listSmartAtlanticStations } from "@scrapers/smart-atlantic";

export interface ScrapeStationsResult {
  total: number;
  inserted: number;
  updated: number;
  bySource: {
    environment_canada_buoys: number;
    environment_canada_land: number;
    luna_ocean: number;
    smart_atlantic: number;
  };
}

/**
 * Fetch station metadata from all sources and upsert into the database.
 */
export async function scrapeStations(db: DrizzleD1Database): Promise<ScrapeStationsResult> {
  // Fetch all station lists in parallel
  const [ecBuoys, ecLand, lunaOcean, smartAtlantic] = await Promise.all([
    listBuoys().catch(() => []),
    listLandStations().catch(() => []),
    listLunaOceanStations().catch(() => []),
    listSmartAtlanticStations().catch(() => []),
  ]);

  const allStations = [...ecBuoys, ...ecLand, ...lunaOcean, ...smartAtlantic];

  // Upsert each station
  let inserted = 0;
  let updated = 0;
  const now = new Date().toISOString();

  for (const station of allStations) {
    const result = await db
      .insert(stations)
      .values({
        stationId: station.stationId,
        source: station.source,
        stationName: station.stationName,
        stationType: station.stationType,
        latitude: station.latitude,
        longitude: station.longitude,
        isActive: station.isActive,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [stations.stationId, stations.source],
        set: {
          stationName: station.stationName,
          stationType: station.stationType,
          latitude: station.latitude,
          longitude: station.longitude,
          isActive: station.isActive,
          updatedAt: now,
        },
      })
      .returning();

    if (result.length > 0) {
      const row = result[0];
      if (row.createdAt === row.updatedAt) {
        inserted++;
      } else {
        updated++;
      }
    }
  }

  return {
    total: allStations.length,
    inserted,
    updated,
    bySource: {
      environment_canada_buoys: ecBuoys.length,
      environment_canada_land: ecLand.length,
      luna_ocean: lunaOcean.length,
      smart_atlantic: smartAtlantic.length,
    },
  };
}
