/**
 * LunaOcean Wave Buoy Data Scraper.
 *
 * Fetches real-time wave and weather observations from LunaOcean's Spotter buoys.
 *
 * Documentation:
 * - Website: https://lunaocean.app/
 *
 * Available Buoys (spotterBuoy type):
 * - SPOT-1285: Cross Island Buoy (Luna Sea Solutions)
 * - SPOT-31011C: Wine Harbour Buoy (Confederacy of Mainland Mi'kmaq)
 *
 * Reporting Intervals:
 * - Wine Harbour buoy: every 30 minutes (at :11 and :41)
 */

import type { ObservationData } from "./base";
import { feetToM, knotsToKmh, parseFloat, parseInt, parseTimestamp } from "./parsing";

// API endpoints
const POI_URL = "https://lunaocean.app/api/poi/1000100010";
const TIMESERIES_URL = "https://lunaocean.app/api/timeseries/waveBuoy";

const SOURCE = "luna_ocean" as const;

/**
 * LunaOcean buoy metadata.
 */
export interface BuoyInfo {
  buoyId: string;
  locationName: string;
  latitude: number;
  longitude: number;
  credit?: string;
  isActive: boolean;
}

interface SeriesData {
  name?: string;
  data?: Array<Array<number | null>>;
}

interface ChartData {
  title?: string;
  series?: SeriesData[];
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
          if (ts) timestampMs = ts;
          sigWaveHeightFt = val;
        }
      }
    } else if (title === "Wave Period and Direction") {
      for (const series of seriesList) {
        const name = series.name ?? "";
        if (name.includes("Peak Period")) {
          const [ts, val, dir] = extractLatestWithDirection(series.data);
          if (ts) timestampMs = ts;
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
          if (ts) timestampMs = ts;
          windSpeedKts = val;
        } else if (name === "Wind Direction") {
          const [, , dir] = extractLatestWithDirection(series.data);
          windDirDeg = dir;
        }
      }
    } else if (title === "Sea Surface Temperature") {
      for (const series of seriesList) {
        if (series.name === "Sea Surface Temperature") {
          const [ts, val] = extractLatestValue(series.data);
          if (ts) timestampMs = ts;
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
 * Fetch the latest real-time data from a LunaOcean Spotter buoy.
 *
 * @param buoyId - The Spotter buoy ID (e.g., "SPOT-31011C", "SPOT-1285").
 * @returns ObservationData with observation data, or null if fetch failed.
 */
export async function fetchBuoyData(buoyId: string): Promise<ObservationData | null> {
  try {
    // First, get buoy info from POI endpoint to get metadata
    const poiResponse = await fetch(POI_URL);
    if (!poiResponse.ok) {
      return null;
    }

    const poiData = (await poiResponse.json()) as {
      features?: Array<{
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
      }>;
    };
    const features = poiData.features ?? [];

    // Find the buoy in the POI data
    let buoyInfo:
      | {
          buoyType: string;
          buoyId: string;
          buoySubclass: string;
          credit: string;
          locationName?: string;
          latitude?: number;
          longitude?: number;
        }
      | undefined;

    for (const feature of features) {
      const props = feature.properties ?? {};
      if (props.buoyId === buoyId && props.buoyType === "spotterBuoy") {
        const coords = feature.geometry?.coordinates ?? [];
        buoyInfo = {
          buoyType: props.buoyType,
          buoyId: props.buoyId,
          buoySubclass: props.buoySubclass ?? "nan",
          credit: props.credit ?? "",
          locationName: props.locationName,
          latitude: coords.length > 1 ? coords[1] : undefined,
          longitude: coords.length > 0 ? coords[0] : undefined,
        };
        break;
      }
    }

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
    const result = parseTimeseriesResponse(buoyId, data);

    if (result) {
      result.stationName = buoyInfo.locationName;
      result.latitude = buoyInfo.latitude;
      result.longitude = buoyInfo.longitude;
    }

    return result;
  } catch {
    return null;
  }
}

/**
 * List all available LunaOcean Spotter buoys.
 *
 * @returns A list of BuoyInfo objects for each active Spotter buoy.
 */
export async function listBuoys(): Promise<BuoyInfo[]> {
  try {
    const response = await fetch(POI_URL);
    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as {
      features?: Array<{
        properties?: {
          buoyId?: string;
          buoyType?: string;
          locationName?: string;
          credit?: string;
          isActive?: boolean;
        };
        geometry?: {
          coordinates?: number[];
        };
      }>;
    };
    const features = data.features ?? [];

    const buoys: BuoyInfo[] = [];
    for (const feature of features) {
      const props = feature.properties ?? {};
      if (props.buoyType === "spotterBuoy") {
        const coords = feature.geometry?.coordinates ?? [];
        buoys.push({
          buoyId: props.buoyId ?? "",
          locationName: props.locationName ?? "",
          latitude: coords.length > 1 ? coords[1] : 0,
          longitude: coords.length > 0 ? coords[0] : 0,
          credit: props.credit,
          isActive: props.isActive ?? true,
        });
      }
    }

    return buoys;
  } catch {
    return [];
  }
}
