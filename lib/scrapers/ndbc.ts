/**
 * NOAA NDBC (National Data Buoy Center) Weather Data Scraper.
 *
 * Fetches real-time weather and ocean observations from NDBC buoys.
 *
 * Data URL: https://www.ndbc.noaa.gov/data/realtime2/STATION_ID.txt
 *
 * Documentation:
 * - Measurement Descriptions: https://www.ndbc.noaa.gov/faq/measdes.shtml#stdmet
 * - Real-time Data Access: https://www.ndbc.noaa.gov/faq/rt_data_access.shtml
 * - Active Stations: https://www.ndbc.noaa.gov/activestations.xml
 *
 * Reporting Intervals:
 * - Most buoys report every 10 minutes
 *
 * Data Format:
 * - Space-delimited text files
 * - First line: column names
 * - Second line: units
 * - Missing values denoted by "MM"
 * - Time is in UTC
 *
 * Rate Limiting / Terms of Use:
 * - Policy: https://www.ndbc.noaa.gov/faq/rt_data_access.shtml
 * - No explicit rate limit published, but NDBC asks to "limit retrievals to a minimal level."
 * - Most stations report hourly; data is typically available ~25 min after the hour.
 * - Use HTTPS (preferred protocol). FTP access may be discontinued.
 * - Avoid screen scraping or accessing undocumented URLs.
 * - Contact webmaster.ndbc@noaa.gov for questions about data access methods.
 * - Data is public domain (US Government work).
 */

import type { ObservationData, StationInfo } from "./base";
import { msToKmh, parseFloat, parseInt, parseTimestamp } from "./parsing";

const SOURCE = "ndbc" as const;

/** Missing value sentinel used by NDBC */
const MISSING = "MM";

/**
 * Parse a space-delimited NDBC text file into rows of values.
 *
 * @param text - Raw text content from NDBC file.
 * @returns Tuple of [column names, data rows as arrays of strings].
 */
function parseNdbcText(text: string): [string[], string[][]] {
  const lines = text.trim().split("\n");

  if (lines.length < 3) {
    return [[], []];
  }

  // First line is header with column names (starts with #)
  const headerLine = lines[0].replace(/^#/, "").trim();
  const columns = headerLine.split(/\s+/);

  // Second line is units (skip it)
  // Data rows start from line 3 (index 2)
  const dataRows = lines.slice(2).map((line) => line.trim().split(/\s+/));

  return [columns, dataRows];
}

/**
 * Get a value from a row by column name, handling missing values.
 *
 * @param columns - Array of column names.
 * @param row - Array of values.
 * @param name - Column name to look up.
 * @returns The value or undefined if missing.
 */
function getValue(columns: string[], row: string[], name: string): string | undefined {
  const idx = columns.indexOf(name);
  if (idx === -1) return undefined;
  const val = row[idx];
  return val === MISSING ? undefined : val;
}

/**
 * Parse timestamp from NDBC date/time columns.
 *
 * NDBC uses separate columns: #YY MM DD hh mm
 *
 * @param columns - Array of column names.
 * @param row - Array of values.
 * @returns Date object in UTC, or undefined if parsing fails.
 */
function parseNdbcTimestamp(columns: string[], row: string[]): Date | undefined {
  const year = getValue(columns, row, "#YY") ?? getValue(columns, row, "YY");
  const month = getValue(columns, row, "MM");
  const day = getValue(columns, row, "DD");
  const hour = getValue(columns, row, "hh");
  const minute = getValue(columns, row, "mm");

  if (!year || !month || !day || !hour || !minute) {
    return undefined;
  }

  // Construct ISO 8601 string (NDBC times are UTC)
  const isoString = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T${hour.padStart(2, "0")}:${minute.padStart(2, "0")}:00Z`;
  return parseTimestamp(isoString);
}

/**
 * Parse standard meteorological data from .txt file.
 *
 * Columns (from https://www.ndbc.noaa.gov/faq/measdes.shtml#stdmet):
 * - WDIR: Wind direction (degrees true)
 * - WSPD: Wind speed (m/s)
 * - GST: Gust speed (m/s)
 * - WVHT: Significant wave height (m)
 * - DPD: Dominant wave period (s)
 * - APD: Average wave period (s)
 * - MWD: Mean wave direction (degrees true)
 * - PRES: Sea level pressure (hPa)
 * - ATMP: Air temperature (°C)
 * - WTMP: Sea surface temperature (°C)
 * - DEWP: Dewpoint temperature (°C)
 * - VIS: Station visibility (nautical miles)
 * - PTDY: Pressure tendency (hPa)
 * - TIDE: Water level above or below MLLW (ft)
 */
function parseStandardMetData(
  stationId: string,
  columns: string[],
  row: string[]
): ObservationData {
  const windSpeedMs = parseFloat(getValue(columns, row, "WSPD"));
  const gustMs = parseFloat(getValue(columns, row, "GST"));

  return {
    stationId,
    source: SOURCE,
    timestamp: parseNdbcTimestamp(columns, row),
    windDirDeg: parseInt(getValue(columns, row, "WDIR")),
    windSpeedKmh: msToKmh(windSpeedMs),
    windGustKmh: msToKmh(gustMs),
    sigWaveHeightM: parseFloat(getValue(columns, row, "WVHT")),
    peakWavePeriodS: parseFloat(getValue(columns, row, "DPD")),
    meanWavePeriodS: parseFloat(getValue(columns, row, "APD")),
    waveDirDeg: parseInt(getValue(columns, row, "MWD")),
    pressureHpa: parseFloat(getValue(columns, row, "PRES")),
    airTempC: parseFloat(getValue(columns, row, "ATMP")),
    seaTempC: parseFloat(getValue(columns, row, "WTMP")),
    dewPointC: parseFloat(getValue(columns, row, "DEWP")),
  };
}

/**
 * Fetch the latest real-time data from an NDBC buoy.
 *
 * Prefers the most recent row with complete wave data (DPD present),
 * since NDBC only reports peak wave period at :20 and :50 past the hour.
 * Falls back to the most recent row if no complete wave data found within the last hour.
 *
 * @param stationId - The NDBC station ID (e.g., "44011", "46011").
 * @returns The most recent observation with wave data, or null if unavailable.
 */
export async function fetchBuoyData(stationId: string): Promise<ObservationData | null> {
  const baseUrl = "https://www.ndbc.noaa.gov/data/realtime2";

  try {
    const response = await fetch(`${baseUrl}/${stationId}.txt`);

    if (!response.ok) {
      return null;
    }

    const text = await response.text();
    const [columns, rows] = parseNdbcText(text);

    if (rows.length === 0) {
      return null;
    }

    // Find the DPD column index for checking wave data completeness
    const dpdIdx = columns.indexOf("DPD");

    // Look for the most recent row with DPD present (within first 12 rows = ~2 hours)
    // DPD is only reported at :20 and :50, so we need to look back a bit
    const maxRowsToCheck = Math.min(12, rows.length);
    for (let i = 0; i < maxRowsToCheck; i++) {
      const row = rows[i];
      if (dpdIdx !== -1 && row[dpdIdx] !== MISSING) {
        return parseStandardMetData(stationId, columns, row);
      }
    }

    // Fallback: return the most recent row even without complete wave data
    return parseStandardMetData(stationId, columns, rows[0]);
  } catch {
    return null;
  }
}

/**
 * Station metadata from activestations.xml.
 */
interface ActiveStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  type: string;
  owner: string;
  met: boolean;
  elev?: number;
}

/**
 * Parse the activestations.xml file.
 *
 * @param xmlText - Raw XML content.
 * @returns Array of station metadata.
 */
function parseActiveStationsXml(xmlText: string): ActiveStation[] {
  const stations: ActiveStation[] = [];
  const stationRegex = /<station\s+([^>]+)>/g;
  let match;

  while ((match = stationRegex.exec(xmlText)) !== null) {
    const attrs = match[1];

    const getAttr = (name: string): string | undefined => {
      const attrMatch = attrs.match(new RegExp(`${name}="([^"]*)"`));
      return attrMatch?.[1];
    };

    const id = getAttr("id");
    const lat = getAttr("lat");
    const lon = getAttr("lon");

    if (!id || !lat || !lon) continue;

    stations.push({
      id,
      name: getAttr("name") ?? "",
      lat: Number(lat),
      lon: Number(lon),
      type: getAttr("type") ?? "unknown",
      owner: getAttr("owner") ?? "",
      met: getAttr("met") === "y",
      elev: getAttr("elev") ? Number(getAttr("elev")) : undefined,
    });
  }

  return stations;
}

/**
 * Determine station type from NDBC type attribute.
 */
function mapStationType(ndbcType: string): "buoy" | "land" {
  const buoyTypes = ["buoy", "dart", "tao", "usv", "other"];
  return buoyTypes.includes(ndbcType.toLowerCase()) ? "buoy" : "land";
}

/**
 * List all available NDBC stations.
 *
 * Uses the activestations.xml endpoint which provides metadata for all
 * NDBC stations including location, owner, and data availability.
 *
 * @param options - Optional filters: buoysOnly (exclude land stations), withMetData (only stations with met data).
 * @returns A list of StationInfo objects.
 */
export async function listStations(options?: {
  buoysOnly?: boolean;
  withMetData?: boolean;
}): Promise<StationInfo[]> {
  const url = "https://www.ndbc.noaa.gov/activestations.xml";

  try {
    const response = await fetch(url);
    if (!response.ok) {
      return [];
    }

    const xmlText = await response.text();
    const activeStations = parseActiveStationsXml(xmlText);

    let stations = activeStations;

    // Apply filters
    if (options?.buoysOnly) {
      stations = stations.filter((s) => mapStationType(s.type) === "buoy");
    }
    if (options?.withMetData) {
      stations = stations.filter((s) => s.met);
    }

    return stations.map((s) => ({
      stationId: s.id,
      source: SOURCE,
      stationName: s.name || undefined,
      latitude: s.lat,
      longitude: s.lon,
      stationType: mapStationType(s.type),
      isActive: true, // Only active stations are in the XML
    }));
  } catch {
    return [];
  }
}
