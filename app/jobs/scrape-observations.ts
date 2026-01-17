/**
 * Job: Scrape and store observations from all configured stations.
 */

import type { DrizzleD1Database } from "drizzle-orm/d1";
import { observations } from "@db/schema";
import { fetchBuoyData, fetchLandStationData } from "@scrapers/environment-canada";
import { fetchBuoyData as fetchLunaOceanData } from "@scrapers/luna-ocean";
import { fetchBuoyData as fetchNdbcBuoyData } from "@scrapers/ndbc";
import { fetchStationData } from "@scrapers/smart-atlantic";
import type { ObservationData } from "@scrapers/base";

export interface ScrapeObservationsResult {
  scraped: number;
  stationIds: string[];
}

/**
 * Fetch observations from all configured stations and store them in the database.
 */
export async function scrapeObservations(db: DrizzleD1Database): Promise<ScrapeObservationsResult> {
  const results: ObservationData[] = [];

  // Fetch all stations in parallel
  const fetches = await Promise.allSettled([
    fetchBuoyData("44258"),
    fetchLandStationData("AOS"),
    fetchStationData("SMA_halifax"),
    fetchLunaOceanData("SPOT-31011C"),
    fetchBuoyData("44150"),
    fetchBuoyData("44137"),
    fetchBuoyData("44139"),
    fetchNdbcBuoyData("44011"),
  ]);

  for (const result of fetches) {
    if (result.status === "fulfilled" && result.value) {
      results.push(result.value);
    }
  }

  // Store each observation
  const now = new Date().toISOString();

  for (const data of results) {
    if (!data.timestamp) continue;

    await db
      .insert(observations)
      .values({
        stationId: data.stationId,
        source: data.source,
        timestamp: data.timestamp.toISOString(),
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
      })
      .onConflictDoNothing();
  }

  return {
    scraped: results.length,
    stationIds: results.map((r) => `${r.source}:${r.stationId}`),
  };
}
