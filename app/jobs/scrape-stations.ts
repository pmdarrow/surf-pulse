/**
 * Job: Scrape and store station metadata from all sources.
 */

import type { DrizzleD1Database } from "drizzle-orm/d1";
import { sql } from "drizzle-orm";
import { stations } from "@db/schema";
import { listBuoys, listLandStations } from "@scrapers/environment-canada";
import { listStations as listLunaOceanStations } from "@scrapers/luna-ocean";
import { listStations as listNdbcStations } from "@scrapers/ndbc";
import { listStations as listSmartAtlanticStations } from "@scrapers/smart-atlantic";
import { CANDHIS_STATION } from "@scrapers/candhis";
import { listStations as listNeracoosStations } from "@scrapers/neracoos";
import type { StationInfo } from "@scrapers/base";
import { isPausedStation } from "@/lib/stations";

export interface ScrapeStationsResult {
  total: number;
  bySource: {
    environment_canada_buoys: number;
    environment_canada_land: number;
    luna_ocean: number;
    smart_atlantic: number;
    candhis: number;
    ndbc: number;
    neracoos: number;
  };
}

// D1 batch limit is 100 statements per batch
const BATCH_SIZE = 100;

/**
 * Upsert stations in batches using D1's batch API.
 * This avoids hitting the 1000 subrequest limit per Worker invocation.
 */
async function upsertStationsBatched(
  db: DrizzleD1Database,
  stationList: StationInfo[],
  now: string
): Promise<void> {
  // Process in batches
  for (let i = 0; i < stationList.length; i += BATCH_SIZE) {
    const batch = stationList.slice(i, i + BATCH_SIZE);

    // Build batch of upsert queries
    const queries = batch.map((station) =>
      db
        .insert(stations)
        .values({
          stationId: station.stationId,
          source: station.source,
          stationName: station.stationName,
          stationType: station.stationType,
          latitude: station.latitude,
          longitude: station.longitude,
          isActive: station.isActive,
          webUrl: station.webUrl,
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
            webUrl: station.webUrl,
            updatedAt: sql`${now}`,
          },
        })
    );

    // Execute batch (counts as single subrequest)
    await db.batch(queries as [(typeof queries)[0], ...typeof queries]);
  }
}

/**
 * Fetch station metadata from all sources and upsert into the database.
 */
export async function scrapeStations(db: DrizzleD1Database): Promise<ScrapeStationsResult> {
  // Fetch all station lists in parallel
  console.log("[scrape-stations] Fetching station lists from all sources...");

  const [ecBuoys, ecLand, lunaOcean, smartAtlantic, ndbc, neracoos] = (
    await Promise.all([
      listBuoys().catch((e) => {
        console.error("[scrape-stations] Error fetching EC buoys:", e);
        return [];
      }),
      listLandStations().catch((e) => {
        console.error("[scrape-stations] Error fetching EC land stations:", e);
        return [];
      }),
      listLunaOceanStations().catch((e) => {
        console.error("[scrape-stations] Error fetching Luna Ocean stations:", e);
        return [];
      }),
      listSmartAtlanticStations().catch((e) => {
        console.error("[scrape-stations] Error fetching Smart Atlantic stations:", e);
        return [];
      }),
      listNdbcStations({ buoysOnly: true, withMetData: true }).catch((e) => {
        console.error("[scrape-stations] Error fetching NDBC stations:", e);
        return [];
      }),
      listNeracoosStations().catch((e) => {
        console.error("[scrape-stations] Error fetching NERACOOS stations:", e);
        return [];
      }),
    ])
  ).map((stationList) => stationList.filter((station) => !isPausedStation(station)));

  console.log(
    `[scrape-stations] Fetched: EC buoys=${ecBuoys.length}, EC land=${ecLand.length}, Luna=${lunaOcean.length}, SmartAtlantic=${smartAtlantic.length}, NDBC=${ndbc.length}, NERACOOS=${neracoos.length}`
  );

  const candhis = isPausedStation(CANDHIS_STATION) ? [] : [CANDHIS_STATION];
  const allStations = [
    ...ecBuoys,
    ...ecLand,
    ...lunaOcean,
    ...smartAtlantic,
    ...ndbc,
    ...neracoos,
    ...candhis,
  ];
  const now = new Date().toISOString();

  console.log(
    `[scrape-stations] Upserting ${allStations.length} stations in batches of ${BATCH_SIZE}...`
  );

  await upsertStationsBatched(db, allStations, now);

  console.log(`[scrape-stations] Upsert complete`);

  return {
    total: allStations.length,
    bySource: {
      environment_canada_buoys: ecBuoys.length,
      environment_canada_land: ecLand.length,
      luna_ocean: lunaOcean.length,
      smart_atlantic: smartAtlantic.length,
      candhis: candhis.length,
      ndbc: ndbc.length,
      neracoos: neracoos.length,
    },
  };
}
