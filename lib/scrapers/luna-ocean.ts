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

/**
 * Extract latest timestamp and value from series data.
 *
 * @param seriesData - List of data points, each is [timestamp, value] or [timestamp, value, direction]
 * @returns Tuple of [timestamp, value] from the latest data point.
 */
function extractLatestValue(
  seriesData: Array<Array<number | null>> | undefined
): [number | undefined, number | undefined] {
  if (!seriesData || seriesData.length === 0) {
    return [undefined, undefined];
  }

  const latest = seriesData.at(-1);
  if (!latest || latest.length < 2) {
    return [undefined, undefined];
  }

  return [parseInt(latest[0]), parseFloat(latest[1])];
}

/**
 * Extract latest timestamp, value, and direction from series data.
 *
 * @param seriesData - List of data points, each is [timestamp, value, direction]
 * @returns Tuple of [timestamp, value, direction] from the latest data point.
 */
function extractLatestWithDirection(
  seriesData: Array<Array<number | null>> | undefined
): [number | undefined, number | undefined, number | undefined] {
  if (!seriesData || seriesData.length === 0) {
    return [undefined, undefined, undefined];
  }

  const latest = seriesData.at(-1);
  if (!latest || latest.length < 3) {
    return [undefined, undefined, undefined];
  }

  return [parseInt(latest[0]), parseFloat(latest[1]), parseInt(latest[2])];
}

/**
 * Parse the timeseries API response into an ObservationData object.
 *
 * @param buoyId - The buoy ID for reference.
 * @param data - The parsed JSON response (list of chart data).
 * @returns ObservationData with the latest observation, or null if no data.
 */
function parseTimeseriesResponse(buoyId: string, data: ChartData[]): ObservationData | null {
  if (!data || data.length === 0) {
    return null;
  }

  // Temporary storage for raw values before conversion
  let timestampMs: number | undefined;
  let sigWaveHeightFt: number | undefined;
  let peakWavePeriodS: number | undefined;
  let meanWavePeriodS: number | undefined;
  let waveDirDeg: number | undefined;
  let windSpeedKts: number | undefined;
  let windDirDeg: number | undefined;
  let seaTempC: number | undefined;

  for (const chart of data) {
    const title = chart.title ?? "";
    const seriesList = chart.series ?? [];

    if (title === "Wave Height") {
      for (const series of seriesList) {
        if (series.name === "Significant Wave Height") {
          const [ts, val] = extractLatestValue(series.data);
          if (ts && (!timestampMs || ts > timestampMs)) timestampMs = ts;
          sigWaveHeightFt = val;
        }
      }
    } else if (title === "Wave Period and Direction") {
      for (const series of seriesList) {
        const name = series.name ?? "";
        if (name.includes("Peak Period")) {
          const [ts, val, dir] = extractLatestWithDirection(series.data);
          if (ts && (!timestampMs || ts > timestampMs)) timestampMs = ts;
          peakWavePeriodS = val;
          waveDirDeg = dir;
        } else if (name.includes("Mean Period") && !name.includes("Peak")) {
          const [, val] = extractLatestWithDirection(series.data);
          meanWavePeriodS = val;
        }
      }
    } else if (title === "Wind Speed and Direction") {
      for (const series of seriesList) {
        const name = series.name ?? "";
        if (name === "Wind Speed") {
          const [ts, val] = extractLatestValue(series.data);
          if (ts && (!timestampMs || ts > timestampMs)) timestampMs = ts;
          windSpeedKts = val;
        } else if (name === "Wind Direction") {
          const [, , dir] = extractLatestWithDirection(series.data);
          windDirDeg = dir;
        }
      }
    } else if (title === "Sea Surface Temperature") {
      for (const series of seriesList) {
        if (series.name === "Sea Surface Temperature") {
          const [, val] = extractLatestValue(series.data);
          // Don't update timestamp from SST - it only reports hourly at :24
          // while other series report every 30 min at :24 and :54
          seaTempC = val;
        }
      }
    }
  }

  return {
    stationId: buoyId,
    source: SOURCE,
    timestamp: parseTimestamp(timestampMs),
    sigWaveHeightM: feetToM(sigWaveHeightFt),
    peakWavePeriodS,
    meanWavePeriodS,
    waveDirDeg,
    windSpeedKmh: knotsToKmh(windSpeedKts),
    windDirDeg,
    seaTempC,
  };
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
 * Fetch the latest real-time data from a LunaOcean Spotter buoy.
 *
 * @param buoyId - The Spotter buoy ID (e.g., "SPOT-31011C", "SPOT-1285").
 * @returns ObservationData with observation data, or null if fetch failed.
 */
export async function fetchBuoyData(buoyId: string): Promise<ObservationData | null> {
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
    return parseTimeseriesResponse(buoyId, data);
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
