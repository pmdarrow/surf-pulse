import { drizzle } from "drizzle-orm/d1";
import { stations } from "../../db/schema";
import { listBuoys, listLandStations } from "../../lib/scrapers/environment-canada";
import { listStations as listLunaOceanStations } from "../../lib/scrapers/luna-ocean";
import { listStations as listSmartAtlanticStations } from "../../lib/scrapers/smart-atlantic";
import type { StationInfo } from "../../lib/scrapers/base";
import type { Route } from "./+types/api.scrape-stations";

export async function loader({ context }: Route.LoaderArgs) {
  const db = drizzle(context.cloudflare.env.DB);
  const allStations: StationInfo[] = [];

  // Fetch all station lists in parallel
  const [ecBuoys, ecLand, lunaOcean, smartAtlantic] = await Promise.all([
    listBuoys().catch(() => []),
    listLandStations().catch(() => []),
    listLunaOceanStations().catch(() => []),
    listSmartAtlanticStations().catch(() => []),
  ]);

  allStations.push(...ecBuoys, ...ecLand, ...lunaOcean, ...smartAtlantic);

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
      // Check if this was an insert or update by comparing createdAt and updatedAt
      const row = result[0];
      if (row.createdAt === row.updatedAt) {
        inserted++;
      } else {
        updated++;
      }
    }
  }

  return Response.json({
    success: true,
    total: allStations.length,
    inserted,
    updated,
    bySource: {
      environment_canada_buoys: ecBuoys.length,
      environment_canada_land: ecLand.length,
      luna_ocean: lunaOcean.length,
      smart_atlantic: smartAtlantic.length,
    },
  });
}

