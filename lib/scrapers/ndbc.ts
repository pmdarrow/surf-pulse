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
 * - Contact webmaster.ndbc\@noaa.gov for questions about data access methods.
 * - Data is public domain (US Government work).
 */

import type { ObservationData, StationInfo } from "./base";
import { msToKmh, parseFloat, parseInt, parseTimestamp } from "./parsing";
import { withinRange } from "./history";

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
  let year =
    getValue(columns, row, "#YY") ?? getValue(columns, row, "YY") ?? getValue(columns, row, "YYYY");
  const month = getValue(columns, row, "MM");
  const day = getValue(columns, row, "DD");
  const hour = getValue(columns, row, "hh");
  // Archive files before 2005 have no minute column; those reports are on the hour.
  const minute = columns.includes("mm") ? getValue(columns, row, "mm") : "00";

  if (!year || !month || !day || !hour || !minute) {
    return undefined;
  }
  if (year.length === 2) year = `19${year}`;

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
 * Fetch recent real-time observations from an NDBC buoy.
 *
 * Fetches all observations from the last 12 hours (typically ~72 rows for a
 * 10-minute reporting interval). This enables natural backfill: if the scraper
 * misses a cycle, subsequent scrapes will re-fetch and upsert those observations.
 *
 * @param stationId - The NDBC station ID (e.g., "44011", "46011").
 * @returns Recent observations (newest first), or null if unavailable.
 */
export async function fetchBuoyData(stationId: string): Promise<ObservationData[] | null> {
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

    // Take the last ~12 hours of data (72 rows at 10-minute intervals)
    const results = rows
      .slice(0, 72)
      .map((row) => parseStandardMetData(stationId, columns, row))
      .filter((obs) => obs.timestamp != null);

    return results.length > 0 ? results : null;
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

/**
 * Archive files mark missing values with runs of 9s (99.00, 999, 9999.0)
 * rather than "MM". Each of these is far outside what the column can hold.
 */
const ARCHIVE_MISSING: Record<string, number> = {
  WDIR: 999,
  WSPD: 99,
  GST: 99,
  WVHT: 99,
  DPD: 99,
  APD: 99,
  MWD: 999,
  PRES: 9999,
  ATMP: 999,
  WTMP: 999,
  DEWP: 999,
};

function clearArchiveMissing(columns: string[], row: string[]): string[] {
  return row.map((value, index) => {
    const missing = ARCHIVE_MISSING[columns[index]];
    return missing !== undefined && Number(value) === missing ? MISSING : value;
  });
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Fetch a text file, unzipping it if it is gzipped. Returns null when it doesn't exist. */
async function fetchArchiveText(url: string): Promise<string | null> {
  const response = await fetch(url);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  if (!url.endsWith(".gz")) return response.text();
  const unzipped = response.body!.pipeThrough(new DecompressionStream("gzip"));
  return new Response(unzipped).text();
}

function parseArchiveFile(stationId: string, text: string): ObservationData[] {
  // Files before 2007 call wind direction "WD" and pressure "BAR".
  const [header, rows] = parseNdbcText(text);
  const columns = header.map((name) => ({ WD: "WDIR", BAR: "PRES" })[name] ?? name);
  return rows
    .filter((row) => row.length === columns.length)
    .map((row) => parseStandardMetData(stationId, columns, clearArchiveMissing(columns, row)));
}

/**
 * Fetch a buoy's past observations in [from, to).
 *
 * NDBC publishes a file per finished year, a file per finished month of the
 * current year (until the year is archived), and the last 45 days in realtime2.
 * Some stations, such as those NERACOOS runs, only have the realtime file.
 */
export async function fetchBuoyHistory(
  stationId: string,
  from: Date,
  to: Date
): Promise<ObservationData[]> {
  const base = "https://www.ndbc.noaa.gov/data";
  const byTime = new Map<number, ObservationData>();
  const add = (observations: ObservationData[]) => {
    for (const observation of observations) {
      const time = observation.timestamp?.getTime();
      if (time !== undefined && !byTime.has(time)) byTime.set(time, observation);
    }
  };

  for (let year = from.getUTCFullYear(); year <= to.getUTCFullYear(); year++) {
    const yearly = await fetchArchiveText(
      `${base}/historical/stdmet/${stationId.toLowerCase()}h${year}.txt.gz`
    );
    if (yearly !== null) {
      add(parseArchiveFile(stationId, yearly));
      continue;
    }
    for (let month = 0; month < 12; month++) {
      const start = new Date(Date.UTC(year, month, 1));
      const end = new Date(Date.UTC(year, month + 1, 1));
      if (end <= from || start >= to) continue;
      // Earlier months are zipped and named by month number; the latest is plain.
      const text =
        (await fetchArchiveText(
          `${base}/stdmet/${MONTHS[month]}/${stationId.toLowerCase()}${month + 1}${year}.txt.gz`
        )) ?? (await fetchArchiveText(`${base}/stdmet/${MONTHS[month]}/${stationId}.txt`));
      if (text !== null) add(parseArchiveFile(stationId, text));
    }
  }

  // The realtime file fills in the weeks not yet in a monthly file.
  if (to.getTime() > Date.now() - 46 * 86_400_000) {
    const realtime = await fetchArchiveText(`${base}/realtime2/${stationId}.txt`);
    if (realtime !== null) {
      const [columns, rows] = parseNdbcText(realtime);
      add(rows.map((row) => parseStandardMetData(stationId, columns, row)));
    }
  }

  return withinRange([...byTime.values()], from, to).sort(
    (a, b) => a.timestamp!.getTime() - b.timestamp!.getTime()
  );
}
