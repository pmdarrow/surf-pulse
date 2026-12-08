import type { ObservationData, StationInfo } from "./base";
import { parseFloat, parseTimestamp } from "./parsing";
import { monthRanges } from "./history";

export const CANDHIS_STATION = {
  source: "candhis",
  stationId: "97501",
  stationName: "Saint-Pierre and Miquelon",
  latitude: 46.7,
  longitude: -56.1833,
  stationType: "buoy",
  isActive: true,
  webUrl: "https://candhis.cerema.fr/_public_/campagne.php?Y2FtcD05NzUwMQ==",
} satisfies StationInfo;

const OBSERVATION_WINDOW_MS = 12 * 60 * 60 * 1000;
const USER_AGENT = "Surf Pulse wave observations (https://surfpulse.app/)";
const FORM_URL = "https://candhis.cerema.fr/_public_/campagne.php";
const FIELDS = {
  "h1/3 (m)": "sigWaveHeightM",
  "hmax (m)": "maxWaveHeightM",
  "th1/3 (s)": "sigWavePeriodS",
  "dir. au pic (°)": "waveDirDeg",
  "etal. au pic (°)": "waveSpreadDeg",
  "temp. mer (°c)": "seaTempC",
} as const;

function parseObservations(html: string, now: Date, from?: Date): ObservationData[] {
  const cutoff = from ? from.getTime() : now.getTime() - OBSERVATION_WINDOW_MS;
  const observations = new Map<number, ObservationData>();

  // The public charts embed JSON arrays in quoted JavaScript strings. Read the
  // data directly and use the tooltip labels to identify each measurement.
  for (const [, chart] of html.matchAll(/arrDataPHP\[\d+\]\s*=\s*eval\('((?:\\.|[^'\\])*)'\);/g)) {
    const rows: unknown = JSON.parse(chart.replace(/\\'/g, "'"));
    if (!Array.isArray(rows)) continue;

    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const [date] = row;
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(date)) continue;

      const timestamp = parseTimestamp(date.replace(" ", "T") + ":00Z");
      if (!timestamp || timestamp.getTime() < cutoff || (from ? timestamp >= now : timestamp > now))
        continue;

      const key = timestamp.getTime();
      const observation: ObservationData = observations.get(key) ?? {
        source: CANDHIS_STATION.source,
        stationId: CANDHIS_STATION.stationId,
        timestamp,
      };
      for (let column = 1; column + 1 < row.length; column += 2) {
        const tooltip = row[column + 1];
        if (typeof tooltip !== "string") continue;
        const label = tooltip
          .match(/<b>([^<]+)<\/b>/i)?.[1]
          .trim()
          .toLowerCase();
        if (!label || !Object.hasOwn(FIELDS, label)) continue;

        const field = FIELDS[label as keyof typeof FIELDS];
        const raw = row[column];
        if (typeof raw !== "string" && typeof raw !== "number") continue;
        const value = parseFloat(typeof raw === "string" ? raw.trim() : raw);
        if (value === undefined || !Number.isFinite(value) || value === 999.9999) continue;

        // The station reports wave provenance relative to true north.
        if (field === "waveDirDeg" && (value < 0 || value > 360)) continue;
        observation[field] = field === "waveDirDeg" ? value % 360 : value;
        observations.set(key, observation);
      }
    }
  }

  return [...observations.values()];
}

/** Read the last 12 hours of measurements from the public station page. */
export async function fetchCandhisBuoyData(
  stationId: string,
  now = new Date()
): Promise<ObservationData[] | null> {
  if (stationId !== CANDHIS_STATION.stationId) return null;

  try {
    const response = await fetch(CANDHIS_STATION.webUrl, {
      headers: { "User-Agent": USER_AGENT },
    });
    if (!response.ok) {
      console.warn(`[Candhis:${stationId}] Station page returned HTTP ${response.status}`);
      return null;
    }

    const html = await response.text();
    if (!/\bCampagne\s+97501\b/.test(html)) return null;
    const observations = parseObservations(html, now);
    return observations.length > 0 ? observations : null;
  } catch (error) {
    console.warn(`[Candhis:${stationId}] Could not read the station page:`, error);
    return null;
  }
}

const formatDay = (date: Date) =>
  `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;

/**
 * Fetch past measurements in [from, to) from the station page's archive view,
 * a month per request. The archive starts in November 2011 and is published
 * up to the end of a recent month; the live page covers the days after that.
 */
export async function fetchCandhisHistory(
  stationId: string,
  from: Date,
  to: Date
): Promise<ObservationData[]> {
  if (stationId !== CANDHIS_STATION.stationId) return [];

  // Opening the station page picks the station for this session's archive requests.
  const page = await fetch(CANDHIS_STATION.webUrl, { headers: { "User-Agent": USER_AGENT } });
  if (!page.ok) throw new Error(`Station page returned HTTP ${page.status}`);
  const cookie = page.headers
    .getSetCookie()
    .map((header) => header.split(";")[0])
    .join("; ");
  await page.body?.cancel();

  const results: ObservationData[] = [];
  for (const range of monthRanges(from, to)) {
    const lastDay = new Date(range.to.getTime() - 1);
    const response = await fetch(FORM_URL, {
      method: "POST",
      headers: { "User-Agent": USER_AGENT, Cookie: cookie },
      body: new URLSearchParams({
        BtnArch: "1",
        inputDate: `${formatDay(range.from)} - ${formatDay(lastDay)}`,
      }),
    });
    if (!response.ok) throw new Error(`Archive returned HTTP ${response.status}`);
    const html = await response.text();
    if (!/\bCampagne\s+97501\b/.test(html)) throw new Error("Archive did not show station 97501");
    results.push(...parseObservations(html, range.to, range.from));
  }
  return results.sort((a, b) => a.timestamp!.getTime() - b.timestamp!.getTime());
}
