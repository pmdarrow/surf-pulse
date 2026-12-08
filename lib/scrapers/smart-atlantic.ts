/**
 * SmartAtlantic Weather Data Scraper.
 *
 * Fetches real-time weather and ocean observations from SmartAtlantic's ERDDAP server.
 *
 * Documentation:
 * - ERDDAP tabledap: https://www.smartatlantic.ca/erddap/tabledap/documentation.html
 * - Dataset list: https://www.smartatlantic.ca/erddap/tabledap/allDatasets.html
 *
 * Available Datasets (buoys and stations):
 * - SMA_halifax: Halifax Harbour buoy
 * - SMA_st_johns: St. John's buoy
 * - SMA_saint_john: Saint John buoy
 * - SmartAtlantic_XEOS_hkb_buoy: HKB wave sensor near Meagher's Beach
 * - SMA_bay_of_exploits: Bay of Exploits buoy
 * - SMA_bonavista: Bonavista buoy
 * - Plus many more (wharves, shore stations, etc.)
 *
 * Reporting Intervals:
 * - Herring Cove buoy: every 30 minutes (at :23 and :53)
 *
 * Rate Limiting / Terms of Use:
 * - Terms: https://www.smartatlantic.ca/terms.html
 * - No explicit rate limit published. Rate limiting is typically handled at the
 *   web server level for ERDDAP instances.
 * - Data is open under Creative Commons Attribution 4.0 International (CC BY 4.0).
 * - Attribution to the data provider is required.
 * - Individual dataset usage restrictions may be specified in each dataset's
 *   `license` metadata field.
 */

import { magvar } from "magvar";
import type { ObservationData, StationInfo } from "./base";
import { mmsToMs, msToKmh, parseFloat, parseInt, parseTimestamp } from "./parsing";
import { fetchErddapTable, monthRanges, withinRange } from "./history";

const SOURCE = "smart_atlantic" as const;
const HKB_DATASET_ID = "SmartAtlantic_XEOS_hkb_buoy";

function isSmartAtlanticDataset(datasetId: string): boolean {
  return datasetId.startsWith("SMA_") || datasetId === HKB_DATASET_ID;
}

interface WaveDirectionMetadata {
  trueBearing: boolean;
  toDirection: boolean;
}

/**
 * Calculate magnetic declination for a given location.
 *
 * Uses the World Magnetic Model (WMM) via the magvar library.
 *
 * @param lat - Latitude in decimal degrees.
 * @param lon - Longitude in decimal degrees.
 * @returns Magnetic declination in degrees (negative = west).
 */
function getDeclination(lat: number, lon: number): number {
  return magvar(lat, lon);
}

/**
 * Convert magnetic bearing to true bearing.
 *
 * Applies magnetic declination correction based on location and normalizes to 0-360°.
 *
 * @param magneticDeg - Magnetic bearing in degrees.
 * @param lat - Latitude of the observation point.
 * @param lon - Longitude of the observation point.
 * @returns True bearing in degrees, or undefined if inputs are missing.
 */
function magneticToTrue(
  magneticDeg: number | undefined,
  lat: number | undefined,
  lon: number | undefined
): number | undefined {
  if (magneticDeg === undefined || lat === undefined || lon === undefined) {
    return undefined;
  }
  const declination = getDeclination(lat, lon);
  const trueDeg = magneticDeg + declination;
  // Normalize to 0-360
  return Math.floor(((trueDeg % 360) + 360) % 360);
}

/**
 * Fetch the available fields and metadata for a dataset.
 *
 * @param datasetId - The dataset ID.
 * @returns Field names and the convention used by wave direction.
 */
async function getDatasetInfo(
  datasetId: string
): Promise<{ fields: string[]; waveDirection: WaveDirectionMetadata }> {
  const infoUrl = `https://www.smartatlantic.ca/erddap/info/${datasetId}/index.json`;
  const response = await fetch(infoUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch dataset info: ${response.status}`);
  }

  const data = (await response.json()) as {
    table?: {
      rows?: Array<[string, string, string, string, string]>;
    };
  };
  const fields: string[] = [];
  const waveDirection = { trueBearing: false, toDirection: false };

  for (const [type, name, attribute, , value] of data.table?.rows ?? []) {
    if (type === "variable") {
      fields.push(name);
    } else if (type === "attribute" && name === "wave_dir_avg") {
      if (attribute === "bearing") waveDirection.trueBearing = value === "true";
      if (attribute === "standard_name") {
        waveDirection.toDirection = value === "sea_surface_wave_to_direction";
      }
    }
  }

  return { fields, waveDirection };
}

/**
 * Build an ERDDAP tabledap URL for fetching recent observations.
 *
 * Fetches all observations from the last 12 hours (typically ~24 rows for a
 * 30-minute reporting interval). This enables natural backfill: if the scraper
 * misses a cycle, subsequent scrapes will re-fetch and upsert those observations.
 *
 * @param datasetId - The dataset ID (e.g., "SMA_halifax").
 * @param fields - List of field names to request.
 * @returns The URL for fetching JSON data.
 */
function buildErddapUrl(datasetId: string, fields: string[]): string {
  const baseUrl = `https://www.smartatlantic.ca/erddap/tabledap/${datasetId}.json`;

  const query = `?${fields.join(",")}&time>now-12hours&orderBy("time")`;

  return baseUrl + query;
}

/**
 * Parse a single ERDDAP row into an ObservationData object.
 *
 * Maps ERDDAP column names to our normalized ObservationData fields, applying
 * unit conversions (m/s to km/h, mm/s to m/s) and magnetic-to-true bearing
 * corrections for directional fields.
 *
 * @param datasetId - Used as stationId (the API returns an internal name like
 *                    "smb_halifax" in station_name, but we use the ERDDAP dataset ID).
 * @param columnNames - Column names from the ERDDAP response.
 * @param row - A single data row from the ERDDAP response.
 * @param waveDirection - How the dataset expresses wave direction.
 */
function parseRow(
  datasetId: string,
  columnNames: string[],
  row: Array<string | number | null>,
  waveDirection: WaveDirectionMetadata
): ObservationData {
  const values: Record<string, string | number | null> = {};
  columnNames.forEach((name, index) => {
    values[name] = row[index];
  });

  // Parse raw values that need unit conversion
  const windSpeedMs = parseFloat(values.wind_spd_avg);
  const windGustMs = parseFloat(values.wind_spd_max);
  const currentSpeedMms = parseInt(values.curr_spd_avg);
  const latitude = parseFloat(values.latitude);
  const longitude = parseFloat(values.longitude);
  const reportedWaveDirection = parseInt(parseFloat(values.wave_dir_avg));
  const trueWaveDirection = waveDirection.trueBearing
    ? reportedWaveDirection
    : magneticToTrue(reportedWaveDirection, latitude, longitude);
  // Surf Pulse stores the direction waves come from.
  const waveDirDeg =
    waveDirection.toDirection && trueWaveDirection !== undefined
      ? (trueWaveDirection + 180) % 360
      : trueWaveDirection;
  const wavePeriod = parseFloat(values.wave_period_max);
  // HKB's Brizo sensor publishes spectral peak period under wave_period_max.
  const isHkb = datasetId === HKB_DATASET_ID;

  return {
    stationId: datasetId,
    source: SOURCE,
    timestamp: parseTimestamp(values.time),
    windSpeedKmh: msToKmh(windSpeedMs),
    windGustKmh: msToKmh(windGustMs),
    windDirDeg: magneticToTrue(parseInt(values.wind_dir_avg), latitude, longitude),
    windChillC: parseFloat(values.wind_chill),
    airTempC: parseFloat(values.air_temp_avg),
    dewPointC: parseFloat(values.air_dewpoint_avg),
    humidexC: parseFloat(values.humidex),
    seaTempC: parseFloat(values.surface_temp_avg),
    humidityPct: parseFloat(values.air_humidity_avg),
    pressureHpa: parseFloat(values.air_pressure_avg),
    sigWaveHeightM: parseFloat(values.wave_ht_sig),
    maxWaveHeightM: parseFloat(values.wave_ht_max),
    peakWavePeriodS: isHkb ? wavePeriod : undefined,
    meanWavePeriodS: parseFloat(values.sea_surface_wave_mean_period),
    maxWavePeriodS: isHkb ? undefined : wavePeriod,
    waveDirDeg,
    waveSpreadDeg: parseFloat(values.wave_spread_avg),
    currentSpeedMs: mmsToMs(parseFloat(currentSpeedMms)),
    currentDirDeg: magneticToTrue(parseInt(values.curr_dir_avg), latitude, longitude),
    tideHeightM: parseFloat(values.tide_ht_avg),
  };
}

/**
 * Parse the ERDDAP JSON response into ObservationData objects.
 *
 * @param datasetId - The dataset ID for reference.
 * @param data - The parsed JSON response.
 * @param waveDirection - How the dataset expresses wave direction.
 * @returns Array of observations (may be empty).
 */
function parseResponse(
  datasetId: string,
  data: {
    table?: {
      columnNames?: string[];
      rows?: Array<Array<string | number | null>>;
    };
  },
  waveDirection: WaveDirectionMetadata
): ObservationData[] {
  const table = data.table ?? {};
  const columnNames = table.columnNames ?? [];
  const rows = table.rows ?? [];

  return rows.map((row) => parseRow(datasetId, columnNames, row, waveDirection));
}

/**
 * Fetch recent observations from a SmartAtlantic station.
 *
 * Returns all observations from the last 12 hours (typically ~24 for a 30-min
 * reporting buoy). This enables natural backfill when individual observations
 * initially arrive with empty data fields.
 *
 * @param datasetId - A full dataset ID or the suffix of an SMA_ dataset.
 * @returns Array of observations, or null if fetch failed entirely.
 */
export async function fetchStationData(datasetId: string): Promise<ObservationData[] | null> {
  if (!isSmartAtlanticDataset(datasetId)) {
    datasetId = `SMA_${datasetId}`;
  }

  try {
    // First, get available fields and metadata for this dataset
    const { fields, waveDirection } = await getDatasetInfo(datasetId);

    if (fields.length === 0) {
      return null;
    }

    // Build URL with the available fields
    const url = buildErddapUrl(datasetId, fields);

    const response = await fetch(url);
    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      table?: {
        columnNames?: string[];
        rows?: Array<Array<string | number | null>>;
      };
    };
    const results = parseResponse(datasetId, data, waveDirection);
    return results.length > 0 ? results : null;
  } catch {
    return null;
  }
}

/**
 * Fetch a station's past observations in [from, to), a month per request.
 * SmartAtlantic keeps each dataset's full record, back to 2013 for some buoys.
 */
export async function fetchStationHistory(
  datasetId: string,
  from: Date,
  to: Date
): Promise<ObservationData[]> {
  if (!isSmartAtlanticDataset(datasetId)) {
    datasetId = `SMA_${datasetId}`;
  }
  const { fields, waveDirection } = await getDatasetInfo(datasetId);
  if (fields.length === 0) return [];

  const results: ObservationData[] = [];
  for (const range of monthRanges(from, to)) {
    const url =
      `https://www.smartatlantic.ca/erddap/tabledap/${datasetId}.json?${fields.join(",")}` +
      `&time>=${range.from.toISOString()}&time<${range.to.toISOString()}` +
      `&orderBy(${encodeURIComponent('"time"')})`;
    results.push(...parseResponse(datasetId, await fetchErddapTable(url), waveDirection));
  }
  return withinRange(results, from, to);
}

/**
 * Determine station type from dataset ID.
 *
 * SmartAtlantic uses naming conventions:
 * - Names with "wharf", "pier", "terminal", or "dock" suggest land stations.
 */
function inferStationType(datasetId: string, title?: string): "buoy" | "land" {
  const lowerTitle = (title ?? "").toLowerCase();
  const lowerId = datasetId.toLowerCase();

  // Check for land-based indicators
  if (
    lowerTitle.includes("wharf") ||
    lowerTitle.includes("pier") ||
    lowerTitle.includes("terminal") ||
    lowerTitle.includes("dock") ||
    lowerId.includes("wharf") ||
    lowerId.includes("pier")
  ) {
    return "land";
  }

  // Default to buoy for supported datasets.
  return "buoy";
}

/**
 * List all available SmartAtlantic stations with metadata.
 *
 * Uses the ERDDAP allDatasets endpoint to get dataset info including
 * titles and bounding boxes for location.
 *
 * @returns Station metadata for the supported datasets.
 */
export async function listStations(): Promise<StationInfo[]> {
  const url =
    "https://www.smartatlantic.ca/erddap/tabledap/allDatasets.json?datasetID,title,infoUrl,minLongitude,maxLongitude,minLatitude,maxLatitude";

  try {
    const response = await fetch(url);
    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as {
      table?: {
        columnNames?: string[];
        rows?: Array<Array<string | number | null>>;
      };
    };
    const columnNames = data.table?.columnNames ?? [];
    const rows = data.table?.rows ?? [];

    // Find column indices
    const idIdx = columnNames.indexOf("datasetID");
    const titleIdx = columnNames.indexOf("title");
    const infoUrlIdx = columnNames.indexOf("infoUrl");
    const minLonIdx = columnNames.indexOf("minLongitude");
    const maxLonIdx = columnNames.indexOf("maxLongitude");
    const minLatIdx = columnNames.indexOf("minLatitude");
    const maxLatIdx = columnNames.indexOf("maxLatitude");

    const stations: StationInfo[] = [];

    for (const row of rows) {
      const datasetId = row[idIdx] as string;

      if (!datasetId || !isSmartAtlanticDataset(datasetId)) {
        continue;
      }

      const title = row[titleIdx] as string | null;
      const infoUrl = row[infoUrlIdx] as string | null;
      const minLon = row[minLonIdx] as number | null;
      const maxLon = row[maxLonIdx] as number | null;
      const minLat = row[minLatIdx] as number | null;
      const maxLat = row[maxLatIdx] as number | null;

      // Calculate center point from bounding box
      let latitude: number | undefined;
      let longitude: number | undefined;
      if (minLat != null && maxLat != null) {
        latitude = (minLat + maxLat) / 2;
      }
      if (minLon != null && maxLon != null) {
        longitude = (minLon + maxLon) / 2;
      }

      // Build station page URL from infoUrl's id param
      let webUrl: string | undefined;
      if (infoUrl) {
        const match = infoUrl.match(/[?&]id=([^&]+)/);
        if (match) {
          webUrl = `https://www.smartatlantic.ca/station.php?id=${match[1]}`;
        }
      }

      stations.push({
        stationId: datasetId,
        source: SOURCE,
        stationName: title ?? undefined,
        latitude,
        longitude,
        stationType: inferStationType(datasetId, title ?? undefined),
        isActive: true, // ERDDAP only lists active datasets
        webUrl,
      });
    }

    return stations;
  } catch {
    return [];
  }
}
