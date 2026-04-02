/**
 * LunaOcean Wave Buoy Data Scraper.
 *
 * Fetches real-time wave and weather observations from LunaOcean's Spotter buoys.
 * LunaOcean uses Sofar Ocean Spotter buoys as the underlying hardware/platform.
 *
 * Documentation:
 * - Website: https://lunaocean.app/
 * - Sofar Spotter Docs: https://docs.sofarocean.com/spotter-and-smart-mooring
 *
 * Available Buoys (spotterBuoy type):
 * - SPOT-1285: Cross Island Buoy (Luna Sea Solutions)
 * - SPOT-31011C: Wine Harbour Buoy (Confederacy of Mainland Mi'kmaq)
 *
 * Reporting Intervals:
 * - Wine Harbour buoy: every 30 minutes (at :11 and :41)
 *
 * Rate Limiting / Terms of Use:
 * - LunaOcean Terms: Not publicly documented. This is a regional/community API.
 * - Sofar Terms: https://www.sofarocean.com/legal/terms-of-use
 * - No explicit rate limits published for the LunaOcean API.
 * - The underlying Sofar API uses token-based authentication for official access.
 * - Be respectful of the community-provided data; avoid excessive polling.
 * - Buoys report every 30 minutes, so polling more frequently is unnecessary.
 */

import type { ObservationData, StationInfo } from "./base";
import { feetToM, knotsToKmh, parseFloat, parseInt, parseTimestamp } from "./parsing";

// API endpoints
const POI_URL = "https://lunaocean.app/api/poi/1000100010";
const TIMESERIES_URL = "https://lunaocean.app/api/timeseries/waveBuoy";

const SOURCE = "luna_ocean" as const;

interface SeriesData {
  name?: string;
  data?: Array<Array<number | null>>;
}

interface ChartData {
  title?: string;
  series?: SeriesData[];
}

interface PoiFeature {
  properties?: {
    buoyId?: string;
    buoyType?: string;
    buoySubclass?: string;
    credit?: string;
    locationName?: string;
    isActive?: boolean;
  };
  geometry?: {
    coordinates?: number[];
  };
}

interface PoiResponse {
  features?: PoiFeature[];
}

/** Raw values collected per timestamp before unit conversion. */
interface RawObservation {
  sigWaveHeightFt?: number;
  peakWavePeriodS?: number;
  meanWavePeriodS?: number;
  waveDirDeg?: number;
  windSpeedKts?: number;
  windDirDeg?: number;
  seaTempC?: number;
}

/**
 * Parse the timeseries API response into multiple ObservationData objects.
 *
 * The API returns historical data points across multiple chart series. We collect
 * all data points by timestamp and return recent observations (newest first).
 * Sea surface temperature reports hourly while other series report every 30 minutes,
 * so temperature values are carried forward to the nearest wave/wind timestamp.
 *
 * @param buoyId - The buoy ID for reference.
 * @param data - The parsed JSON response (list of chart data).
 * @returns Array of ObservationData (newest first), empty if no data.
 */
function parseTimeseriesResponse(buoyId: string, data: ChartData[]): ObservationData[] {
  if (!data || data.length === 0) {
    return [];
  }

  // Collect raw values by timestamp (ms)
  const byTimestamp = new Map<number, RawObservation>();

  function getOrCreate(ts: number): RawObservation {
    let entry = byTimestamp.get(ts);
    if (!entry) {
      entry = {};
      byTimestamp.set(ts, entry);
    }
    return entry;
  }

  // Sea surface temperature reports hourly while other series report every 30 min.
  // Collect temperature timestamps separately so we can carry values forward.
  const seaTempByTimestamp = new Map<number, number>();

  for (const chart of data) {
    const title = chart.title ?? "";
    const seriesList = chart.series ?? [];

    if (title === "Wave Height") {
      for (const series of seriesList) {
        if (series.name === "Significant Wave Height" && series.data) {
          for (const point of series.data) {
            const ts = parseInt(point[0]);
            if (ts != null) getOrCreate(ts).sigWaveHeightFt = parseFloat(point[1]);
          }
        }
      }
    } else if (title === "Wave Period and Direction") {
      for (const series of seriesList) {
        const name = series.name ?? "";
        if (name.includes("Peak Period") && series.data) {
          for (const point of series.data) {
            const ts = parseInt(point[0]);
            if (ts != null) {
              const entry = getOrCreate(ts);
              entry.peakWavePeriodS = parseFloat(point[1]);
              if (point.length >= 3) entry.waveDirDeg = parseInt(point[2]);
            }
          }
        } else if (name.includes("Mean Period") && !name.includes("Peak") && series.data) {
          for (const point of series.data) {
            const ts = parseInt(point[0]);
            if (ts != null) getOrCreate(ts).meanWavePeriodS = parseFloat(point[1]);
          }
        }
      }
    } else if (title === "Wind Speed and Direction") {
      for (const series of seriesList) {
        const name = series.name ?? "";
        if (name === "Wind Speed" && series.data) {
          for (const point of series.data) {
            const ts = parseInt(point[0]);
            if (ts != null) getOrCreate(ts).windSpeedKts = parseFloat(point[1]);
          }
        } else if (name === "Wind Direction" && series.data) {
          for (const point of series.data) {
            const ts = parseInt(point[0]);
            if (ts != null && point.length >= 3) getOrCreate(ts).windDirDeg = parseInt(point[2]);
          }
        }
      }
    } else if (title === "Sea Surface Temperature") {
      for (const series of seriesList) {
        if (series.name === "Sea Surface Temperature" && series.data) {
          for (const point of series.data) {
            const ts = parseInt(point[0]);
            const val = parseFloat(point[1]);
            if (ts != null && val != null) seaTempByTimestamp.set(ts, val);
          }
        }
      }
    }
  }

  // Carry sea temperature values forward: for each observation timestamp, use the most
  // recent sea temperature reading at or before that time.
  const seaTempTimes = [...seaTempByTimestamp.keys()].sort((a, b) => a - b);
  for (const [ts, entry] of byTimestamp) {
    // Find latest sea temperature timestamp <= this observation's timestamp
    let bestSeaTemp: number | undefined;
    for (const seaTempTs of seaTempTimes) {
      if (seaTempTs <= ts) bestSeaTemp = seaTempByTimestamp.get(seaTempTs);
      else break;
    }
    if (bestSeaTemp != null) entry.seaTempC = bestSeaTemp;
  }

  // Convert to ObservationData, sorted newest first
  const timestamps = [...byTimestamp.keys()].sort((a, b) => b - a);

  return timestamps
    .map((ts) => {
      const entry = byTimestamp.get(ts)!;
      return {
        stationId: buoyId,
        source: SOURCE,
        timestamp: parseTimestamp(ts),
        sigWaveHeightM: feetToM(entry.sigWaveHeightFt),
        peakWavePeriodS: entry.peakWavePeriodS,
        meanWavePeriodS: entry.meanWavePeriodS,
        waveDirDeg: entry.waveDirDeg,
        windSpeedKmh: knotsToKmh(entry.windSpeedKts),
        windDirDeg: entry.windDirDeg,
        seaTempC: entry.seaTempC,
      };
    })
    .filter((obs) => obs.timestamp != null);
}

/**
 * Fetch buoy metadata from the POI endpoint.
 *
 * @param buoyId - The Spotter buoy ID to find.
 * @returns Buoy metadata if found, or null.
 */
async function fetchBuoyMetadata(buoyId: string): Promise<{
  buoyType: string;
  buoyId: string;
  buoySubclass: string;
  credit: string;
  locationName?: string;
  latitude?: number;
  longitude?: number;
} | null> {
  const response = await fetch(POI_URL);
  if (!response.ok) {
    return null;
  }

  const data = (await response.json()) as PoiResponse;
  const features = data.features ?? [];

  for (const feature of features) {
    const props = feature.properties ?? {};
    if (props.buoyId === buoyId && props.buoyType === "spotterBuoy") {
      const coords = feature.geometry?.coordinates ?? [];
      return {
        buoyType: props.buoyType,
        buoyId: props.buoyId,
        buoySubclass: props.buoySubclass ?? "nan",
        credit: props.credit ?? "",
        locationName: props.locationName,
        latitude: coords.length > 1 ? coords[1] : undefined,
        longitude: coords.length > 0 ? coords[0] : undefined,
      };
    }
  }

  return null;
}

/**
 * Fetch recent observations from a LunaOcean Spotter buoy.
 *
 * Returns multiple observations from the timeseries history (newest first).
 * The API typically returns several hours of data at 30-minute intervals.
 *
 * @param buoyId - The Spotter buoy ID (e.g., "SPOT-31011C", "SPOT-1285").
 * @returns Array of ObservationData (newest first), or null if fetch failed.
 */
export async function fetchBuoyData(buoyId: string): Promise<ObservationData[] | null> {
  try {
    // First, get buoy info from POI endpoint to get metadata needed for timeseries request
    const buoyInfo = await fetchBuoyMetadata(buoyId);
    if (!buoyInfo) {
      return null;
    }

    // Fetch timeseries data
    const response = await fetch(TIMESERIES_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        buoyType: buoyInfo.buoyType,
        buoyId: buoyInfo.buoyId,
        buoySubclass: buoyInfo.buoySubclass,
        credit: buoyInfo.credit,
      }),
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as ChartData[];
    const observations = parseTimeseriesResponse(buoyId, data);
    return observations.length > 0 ? observations : null;
  } catch {
    return null;
  }
}

/**
 * List all available LunaOcean Spotter buoys.
 *
 * @returns A list of StationInfo objects for each Spotter buoy.
 */
export async function listStations(): Promise<StationInfo[]> {
  try {
    const response = await fetch(POI_URL);
    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as PoiResponse;
    const features = data.features ?? [];

    const stations: StationInfo[] = [];
    for (const feature of features) {
      const props = feature.properties ?? {};
      if (props.buoyType === "spotterBuoy") {
        const coords = feature.geometry?.coordinates ?? [];
        stations.push({
          stationId: props.buoyId ?? "",
          source: SOURCE,
          stationName: props.locationName,
          latitude: coords.length > 1 ? coords[1] : undefined,
          longitude: coords.length > 0 ? coords[0] : undefined,
          stationType: "buoy",
          isActive: props.isActive ?? true,
        });
      }
    }

    return stations;
  } catch {
    return [];
  }
}
