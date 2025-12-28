import { createRequestHandler } from "react-router";
import { drizzle } from "drizzle-orm/d1";
import { observations } from "../db/schema";
import { fetchBuoyData, fetchLandStationData } from "../lib/scrapers/environment-canada";
import { fetchBuoyData as fetchLunaOceanData } from "../lib/scrapers/luna-ocean";
import { fetchStationData } from "../lib/scrapers/smart-atlantic";
import type { ObservationData } from "../lib/scrapers/base";

// Extend React Router's AppLoadContext to include Cloudflare-specific bindings
declare module "react-router" {
  export interface AppLoadContext {
    cloudflare: {
      // Cloudflare Workers environment bindings (KV, D1, R2, etc.)
      env: Env;
      // Execution context for waitUntil() and passThroughOnException()
      ctx: ExecutionContext;
    };
  }
}

// Initialize React Router to handle requests using the compiled app bundle
const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE
);

async function scrapeAndStore(env: Env): Promise<void> {
  const db = drizzle(env.DB);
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
  ]);

  for (const result of fetches) {
    if (result.status === "fulfilled" && result.value) {
      results.push(result.value);
    }
  }

  // Store each observation
  for (const data of results) {
    if (!data.timestamp) continue;

    await db
      .insert(observations)
      .values({
        stationId: data.stationId,
        source: data.source,
        timestamp: data.timestamp.toISOString(),
        stationName: data.stationName,
        latitude: data.latitude,
        longitude: data.longitude,
        elevationM: data.elevationM,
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
      })
      .onConflictDoNothing();
  }

  console.log(`Scraped and stored ${results.length} observations`);
}

// Cloudflare Workers entry point
export default {
  async fetch(request, env, ctx) {
    // Pass Cloudflare bindings to React Router loaders/actions via context
    return requestHandler(request, {
      cloudflare: { env, ctx },
    });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(scrapeAndStore(env));
  },
} satisfies ExportedHandler<Env>;
