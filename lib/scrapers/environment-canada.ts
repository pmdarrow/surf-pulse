/**
 * Environment Canada Weather Data Scraper.
 *
 * Fetches real-time weather observations from Environment Canada's MSC Datamart
 * using the SWOB-ML (Surface Weather Observation Markup Language) format.
 *
 * Documentation:
 * - SWOB-ML Datamart Guide: https://eccc-msc.github.io/open-data/msc-data/obs_station/readme_obs_insitu_swobdatamart_en/
 * - Observations Overview: https://eccc-msc.github.io/open-data/msc-data/obs_station/readme_obs_insitu_en/
 * - MSC Datamart: https://dd.weather.gc.ca/
 * - MSC GeoMet API: https://api.weather.gc.ca/
 *
 * Station Lists (GeoMet API):
 * - All SWOB stations: https://api.weather.gc.ca/collections/swob-stations/items?f=json
 * - Marine stations: https://api.weather.gc.ca/collections/swob-marine-stations/items?f=json
 *
 * Data Paths:
 * - Land stations (latest): https://dd.weather.gc.ca/today/observations/swob-ml/latest/TC_ID-AUTO-swob.xml
 * - Land stations (by date): https://dd.weather.gc.ca/today/observations/swob-ml/YYYYMMDD/TC_ID/
 * - Marine buoys (by date): https://dd.weather.gc.ca/today/observations/swob-ml/marine/moored-buoys/YYYYMMDD/WMO_ID_7DIGIT/
 *
 * Reporting Intervals:
 * - Halifax Harbour buoy: hourly at :05
 * - Osborne Head station: every 30 minutes (at :00 and :30)
 *
 * Rate Limiting / Terms of Use:
 * - Policy: https://eccc-msc.github.io/open-data/usage-policy/readme_en/
 * - Threshold: 86,400 requests/day (~1 request/second). Contact ECCC if usage exceeds this.
 * - For systematic real-time data retrieval, use AMQPS push notifications instead of polling.
 * - Do not request directory listings to check for new data; use AMQPS notifications.
 * - wget/curl are for ad hoc retrieval only; systematic retrieval must use AMQPS.
 * - Add a meaningful HTTP User-Agent header and avoid 'no-cache' headers.
 * - ECCC reserves the right to block users who saturate services.
 * - License: Open Government Licence - Canada.
 */

import type { ObservationData, StationInfo } from "./base";
import { fetchBuoyData as fetchNdbcBuoyData } from "./ndbc";
import { parseFloat, parseInt, parseTimestamp } from "./parsing";
import { kmhToKnots, mToFeet } from "@/lib/formatting";

const SOURCE = "environment_canada" as const;

/**
 * Parse SWOB XML to extract an element value by name.
 */
function parseSwobXml(xmlText: string, name: string): string | undefined {
  // Match: <om:element name="NAME" ... value="VALUE" ... />
  // or: <om:element ... name="NAME" ... value="VALUE" ... />
  const regex = new RegExp(
    `<[^>]*element[^>]*name=["']${name}["'][^>]*value=["']([^"']*)["'][^>]*>|` +
      `<[^>]*element[^>]*value=["']([^"']*)["'][^>]*name=["']${name}["'][^>]*>`,
    "i"
  );
  const match = xmlText.match(regex);
  return match?.[1] ?? match?.[2] ?? undefined;
}

/** Preserve the distinct statistics defined in the SWOB-ML product guide. */
function parseBuoyObservation(stationId: string, xmlText: string): ObservationData {
  const get = (name: string) => parseSwobXml(xmlText, name);
  const number = (...names: string[]) => {
    for (const name of names) {
      const value = parseFloat(get(name));
      if (value !== undefined) return value;
    }
    return undefined;
  };

  return {
    stationId,
    source: SOURCE,
    timestamp: parseTimestamp(get("date_tm")),
    windSpeedKmh: number("avg_wnd_spd_pst10mts"),
    windGustKmh: number("max_wnd_spd_pst10mts"),
    maxAvgWindSpeedKmh: number("max_avg_wnd_spd_pst10mts"),
    windDirDeg: parseInt(get("avg_wnd_dir_pst10mts")),
    sigWaveHeightM: number("avg_sig_wave_hgt_pst20mts", "sig_wave_hgt_pst20mts"),
    sigWavePeriodS: number("avg_sig_wave_pd_pst20mts", "sig_wave_pd_pst20mts"),
    maxWaveHeightM: number("max_wave_hgt_pst20mts"),
    meanWaveHeightM: number("avg_wave_hgt_pst20mts"),
    peakWaveHeightM: number("pk_wave_hgt_pst20mts"),
    maxAvgWaveHeightM: number("avg_max_wave_hgt_pst20mts"),
    maxAvgWavePeriodS: number("avg_max_wave_pd_pst20mts"),
    peakWavePeriodS: number("pk_wave_pd_pst20mts"),
    meanWavePeriodS: number("avg_wave_pd_pst20mts"),
    waveDirDeg: number("avg_pk_wave_dir_pst20mts", "avg_wave_dir_pst20mts"),
    waveSpreadDeg: number("pk_wave_dir_sprd_pst20mts", "avg_wave_dir_sprd_pst20mts"),
    airTempC: number("avg_air_temp_pst10mts"),
    seaTempC: number("avg_sea_sfc_temp_pst10mts"),
    pressureHpa: number("avg_mslp_pst10mts", "avg_stn_pres_pst10mts"),
  };
}

function buoyDirectory(stationId: string, date: Date, now: Date): string {
  const extendedId =
    stationId.length === 5
      ? stationId.slice(0, 2) + "00" + stationId.slice(2)
      : stationId.padStart(7, "0");
  const day = date.toISOString().slice(0, 10).replace(/-/g, "");
  // The "today" tree contains only the current UTC day. Older reports live in
  // dated archive roots, including the previous day's reports just after midnight.
  const currentDay = now.toISOString().slice(0, 10).replace(/-/g, "");
  const root = day === currentDay ? "today" : `${day}/WXO-DD`;
  return `https://dd.weather.gc.ca/${root}/observations/swob-ml/marine/moored-buoys/${day}/${extendedId}/`;
}

/**
 * Import up to twelve hours of reports, including waves omitted by wind-only reports.
 * Keep each report's observation time; never carry an old reading into a newer row.
 */
export async function fetchRecentBuoyData(stationId: string): Promise<ObservationData[] | null> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - 12 * 60 * 60 * 1000);
  const directories = [
    ...new Set([buoyDirectory(stationId, now, now), buoyDirectory(stationId, cutoff, now)]),
  ];
  const listings = await Promise.all(
    directories.map(async (directory) => {
      try {
        const response = await fetch(directory);
        if (!response.ok) return [];
        const html = await response.text();
        return [...html.matchAll(/href="(\d{4}-\d{2}-\d{2}-\d{4}-[^"/]+swob\.xml)"/g)].flatMap(
          (match) => {
            const filename = match[1];
            const time = parseTimestamp(
              `${filename.slice(0, 10)}T${filename.slice(11, 13)}:${filename.slice(13, 15)}:00Z`
            );
            return time && time >= cutoff && time <= now ? [directory + filename] : [];
          }
        );
      } catch (error) {
        console.warn(`[EC:${stationId}] Recent report listing failed:`, error);
        return [];
      }
    })
  );
  // Bound requests even if a station starts publishing more frequently.
  const urls = [...new Set(listings.flat())].sort().reverse().slice(0, 80);
  const results: ObservationData[] = [];
  for (let i = 0; i < urls.length; i += 4) {
    const batch = await Promise.all(
      urls.slice(i, i + 4).map(async (url) => {
        try {
          const response = await fetch(url);
          if (!response.ok) return null;
          const observation = parseBuoyObservation(stationId, await response.text());
          return observation.timestamp &&
            observation.timestamp >= cutoff &&
            observation.timestamp <= now
            ? observation
            : null;
        } catch (error) {
          console.warn(`[EC:${stationId}] Recent report fetch failed:`, error);
          return null;
        }
      })
    );
    results.push(...batch.filter((observation) => observation !== null));
  }
  console.log(`[EC:${stationId}] Imported ${results.length} recent reports`);
  return results.length > 0 ? results : null;
}

/**
 * GeoJSON Feature structure from GeoMet API.
 */
interface GeoMetFeature {
  properties?: {
    iata_id?: string; // Land station ID (e.g., "CAOS")
    wmo_id?: number; // WMO station ID (numeric)
    msc_id?: string; // MSC internal ID
    name?: string; // Station name (land stations)
    name_en?: string; // English name (marine stations)
  };
  geometry?: {
    coordinates?: [number, number] | [number, number, number];
  };
}

/**
 * GeoJSON FeatureCollection from GeoMet API.
 */
interface GeoMetFeatureCollection {
  features?: GeoMetFeature[];
}

/**
 * Fetch stations from a GeoMet API collection.
 */
async function fetchStationCollection(
  collection: string,
  stationType: "buoy" | "land",
  limit: number
): Promise<StationInfo[]> {
  const url = `https://api.weather.gc.ca/collections/${collection}/items?f=json&limit=${limit}`;

  try {
    const response = await fetch(url);
    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as GeoMetFeatureCollection;
    const stations: StationInfo[] = [];

    for (const feature of data.features ?? []) {
      const props = feature.properties ?? {};
      const coords = feature.geometry?.coordinates;

      // Use WMO ID for buoys, IATA ID for land stations
      const stationId = stationType === "buoy" ? props.wmo_id?.toString() : props.iata_id;
      if (!stationId) continue;

      // Name field differs between collections
      const stationName = props.name_en ?? props.name;

      stations.push({
        stationId,
        source: SOURCE,
        stationName,
        latitude: coords?.[1],
        longitude: coords?.[0],
        stationType,
        isActive: true, // GeoMet only returns active stations
      });
    }

    return stations;
  } catch {
    return [];
  }
}

/**
 * List all available marine buoy stations.
 *
 * Uses the Environment Canada GeoMet API (OGC API Features).
 *
 * @returns A list of StationInfo objects for each marine buoy.
 */
export async function listBuoys(): Promise<StationInfo[]> {
  return fetchStationCollection("swob-marine-stations", "buoy", 1000);
}

/**
 * List all available land-based weather stations.
 *
 * Uses the Environment Canada GeoMet API (OGC API Features).
 *
 * @returns A list of StationInfo objects for each land station.
 */
export async function listLandStations(): Promise<StationInfo[]> {
  return fetchStationCollection("swob-stations", "land", 10000);
}

/**
 * Fetch the latest real-time data for a marine buoy.
 *
 * Uses the Environment Canada MSC Datamart (SWOB-ML format).
 *
 * @param stationId - The WMO station ID (e.g., "44258" for Halifax Harbour).
 *                    Will be converted to 7-digit extended format as required by the API.
 * @returns ObservationData with observation data, or null if fetch failed.
 */
export async function fetchBuoyData(stationId: string): Promise<ObservationData | null> {
  // Convert 5-digit WMO ID to 7-digit extended format
  // e.g., "44258" -> "4400258" (first 2 digits + "00" + remaining 3 digits)
  let stationId7digit: string;
  if (stationId.length === 5) {
    stationId7digit = stationId.slice(0, 2) + "00" + stationId.slice(2);
  } else {
    stationId7digit = stationId.padStart(7, "0");
  }

  // Get today's date in UTC
  const now = new Date();
  const today = now.toISOString().slice(0, 10).replace(/-/g, "");

  // Base URL for marine buoy observations
  const baseUrl = `https://dd.weather.gc.ca/today/observations/swob-ml/marine/moored-buoys/${today}/${stationId7digit}/`;

  console.log(
    `[EC:${stationId}] Fetching buoy data, UTC date: ${today}, now: ${now.toISOString()}`
  );

  try {
    // First, list the directory to find the latest observation file
    const response = await fetch(baseUrl);
    if (!response.ok) {
      console.warn(
        `[EC:${stationId}] Directory listing failed: ${response.status} ${response.statusText}, url: ${baseUrl}`
      );
      return null;
    }

    const html = await response.text();

    // Parse the directory listing to find XML files
    const xmlFiles = [...html.matchAll(/href="([^"]+swob\.xml)"/g)].map((m) => m[1]);

    if (xmlFiles.length === 0) {
      console.warn(`[EC:${stationId}] No XML files found in directory listing`);
      return null;
    }

    // Get the latest file (last in the sorted list)
    const sortedFiles = xmlFiles.sort();
    const latestFile = sortedFiles.at(-1)!;
    const xmlUrl = baseUrl + latestFile;

    // Log all files for debugging missing observations - extract just the time portion
    const fileTimes = sortedFiles.map((f) => f.match(/-(\d{4})-/)?.[1] ?? f).join(",");
    console.log(
      `[EC:${stationId}] Found ${xmlFiles.length} files, latest: ${latestFile}, all: [${fileTimes}]`
    );

    // Fetch the XML data
    const xmlResponse = await fetch(xmlUrl);
    if (!xmlResponse.ok) {
      console.warn(
        `[EC:${stationId}] XML fetch failed: ${xmlResponse.status} ${xmlResponse.statusText}, url: ${xmlUrl}`
      );
      return null;
    }

    const xmlText = await xmlResponse.text();

    // Helper to get values from XML
    const get = (name: string) => parseSwobXml(xmlText, name);

    const observationTimestamp = parseTimestamp(get("date_tm"));
    const observationAge = observationTimestamp
      ? Math.round((now.getTime() - observationTimestamp.getTime()) / 1000 / 60)
      : null;

    console.log(
      `[EC:${stationId}] Observation timestamp: ${observationTimestamp?.toISOString() ?? "null"}, ` +
        `age: ${observationAge !== null ? `${observationAge} minutes` : "unknown"}`
    );

    // Warn if observation is stale (> 90 minutes old, since buoys report hourly)
    // TODO: Remove NDBC cross-reference logging once SWOB gap issues are resolved
    if (observationAge !== null && observationAge > 90) {
      console.warn(
        `[EC:${stationId}] STALE OBSERVATION: ${observationAge} minutes old. ` +
          `File: ${latestFile}, all files: [${sortedFiles.join(", ")}]`
      );

      // Cross-reference with NDBC to help diagnose if this is a SWOB API issue
      // or if the data is truly missing from the source
      try {
        const ndbcResults = await fetchNdbcBuoyData(stationId);
        const ndbcObs = ndbcResults?.[0] ?? null;
        if (ndbcObs === null) {
          console.log(
            `[EC:${stationId}] NDBC cross-check: fetch failed (station may not be mirrored)`
          );
        } else if (!ndbcObs.timestamp) {
          console.log(`[EC:${stationId}] NDBC cross-check: no timestamp in response`);
        } else {
          const ndbcAge = Math.round((now.getTime() - ndbcObs.timestamp.getTime()) / 1000 / 60);
          const windKts = kmhToKnots(ndbcObs.windSpeedKmh ?? null);
          const gustKts = kmhToKnots(ndbcObs.windGustKmh ?? null);
          const waveFt = mToFeet(ndbcObs.sigWaveHeightM ?? null);
          const ndbcValues = [
            windKts != null ? `wind=${windKts.toFixed(0)}kts` : null,
            gustKts != null ? `gust=${gustKts.toFixed(0)}kts` : null,
            waveFt != null ? `wave=${waveFt.toFixed(1)}ft` : null,
          ]
            .filter(Boolean)
            .join(", ");

          if (ndbcAge < observationAge) {
            console.log(
              `[EC:${stationId}] NDBC cross-check: NDBC has newer data (${ndbcObs.timestamp.toISOString()}, ${ndbcAge}m old, ${ndbcValues}) - SWOB API may be lagging`
            );
          } else {
            console.log(
              `[EC:${stationId}] NDBC cross-check: NDBC also stale (${ndbcObs.timestamp.toISOString()}, ${ndbcAge}m old, ${ndbcValues}) - data missing from source`
            );
          }
        }
      } catch (e) {
        console.log(`[EC:${stationId}] NDBC cross-check failed:`, e);
      }
    }

    return parseBuoyObservation(stationId, xmlText);
  } catch (error) {
    console.error(`[EC:${stationId}] Fetch error:`, error);
    return null;
  }
}

/**
 * Fetch the latest real-time data for a land-based weather station.
 *
 * Uses the Environment Canada MSC Datamart (SWOB-ML format).
 *
 * @param stationId - The Transport Canada station ID (e.g., "AOS" for Osborne Head).
 *                    The "C" prefix will be added automatically if not present.
 * @returns ObservationData with observation data, or null if fetch failed.
 */
export async function fetchLandStationData(stationId: string): Promise<ObservationData | null> {
  // Ensure TC ID has the "C" prefix for Canadian stations
  const tcId = stationId.toUpperCase().startsWith("C")
    ? stationId.toUpperCase()
    : "C" + stationId.toUpperCase();

  // URL for latest observation (simplest approach - no date directory needed)
  const latestUrl = `https://dd.weather.gc.ca/today/observations/swob-ml/latest/${tcId}-AUTO-swob.xml`;

  try {
    const response = await fetch(latestUrl);
    if (!response.ok) {
      return null;
    }

    const xmlText = await response.text();

    // Helper to get values from XML
    const get = (name: string) => parseSwobXml(xmlText, name);

    return {
      stationId: tcId,
      source: SOURCE,
      timestamp: parseTimestamp(get("date_tm")),
      airTempC: parseFloat(get("air_temp")),
      maxTemp1hrC: parseFloat(get("max_air_temp_pst1hr")),
      minTemp1hrC: parseFloat(get("min_air_temp_pst1hr")),
      dewPointC: parseFloat(get("dwpt_temp")),
      humidityPct: parseFloat(parseInt(get("rel_hum"))),
      windSpeedKmh: parseFloat(get("avg_wnd_spd_10m_pst10mts")),
      windGustKmh: parseFloat(get("max_wnd_spd_10m_pst1hr")),
      windDirDeg: parseInt(get("avg_wnd_dir_10m_pst10mts")),
      pressureHpa: parseFloat(get("mslp")),
      precip1hrMm: parseFloat(get("pcpn_amt_pst1hr")),
      precip24hrMm: parseFloat(get("pcpn_amt_pst24hrs")),
      snowDepthCm: parseFloat(get("avg_snw_dpth_pst5mts")),
    };
  } catch {
    return null;
  }
}
