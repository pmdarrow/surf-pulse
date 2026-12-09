/**
 * NERACOOS owns and runs several Gulf of Maine buoys (NDBC only relays them,
 * with fewer readings and a delay). Its ERDDAP server has each buoy's full
 * record: weather every 10 minutes, waves hourly with direction, and sea
 * temperature every 30 minutes, back to 2001-2003.
 */

import type { ObservationData, StationInfo } from "./base";
import { erddapRecords, fetchErddapTable, monthRanges, withinRange } from "./history";
import { msToKmh, parseFloat, parseTimestamp } from "./parsing";

const ERDDAP = "https://data.neracoos.org/erddap/tabledap";

const SOURCE = "neracoos" as const;

/** The buoys we track, by NERACOOS platform name, with their NDBC numbers. */
export const NERACOOS_BUOYS: Record<string, { name: string; ndbcId: string }> = {
  M01: { name: "Jordan Basin", ndbcId: "44037" },
  I01: { name: "Eastern Maine Shelf", ndbcId: "44034" },
};

/** The buoy's page on NERACOOS's Mariners' Dashboard. */
export const neracoosStationUrl = (platform: string) =>
  `https://mariners.neracoos.org/platform/${platform}`;

type ArchiveRecord = Record<string, string | number | null>;
type Fields = Partial<ObservationData>;

/** QARTOD aggregate flags: 3 is suspect, 4 failed, 9 missing. */
const REJECTED = new Set([3, 4, 9]);

/** A reading, unless its quality flag rejects it. */
function checked(record: ArchiveRecord, name: string): number | undefined {
  const flag = record[`${name}_qc_agg`];
  if (flag !== undefined && flag !== null && REJECTED.has(Number(flag))) return undefined;
  return parseFloat(record[name]);
}

const DATASETS: Array<{ suffix: string; fields: string[]; read: (r: ArchiveRecord) => Fields }> = [
  {
    suffix: "met",
    fields: ["wind_speed", "wind_gust", "wind_direction", "air_temperature", "barometric_pressure"],
    read: (r) => ({
      windSpeedKmh: msToKmh(checked(r, "wind_speed")),
      windGustKmh: msToKmh(checked(r, "wind_gust")),
      windDirDeg: checked(r, "wind_direction"),
      airTempC: checked(r, "air_temperature"),
      pressureHpa: checked(r, "barometric_pressure"),
    }),
  },
  {
    suffix: "waves",
    fields: [
      "significant_wave_height",
      "dominant_wave_period",
      "max_wave_height",
      "mean_wave_direction",
    ],
    read: (r) => ({
      sigWaveHeightM: checked(r, "significant_wave_height"),
      peakWavePeriodS: checked(r, "dominant_wave_period"),
      maxWaveHeightM: checked(r, "max_wave_height"),
      waveDirDeg: checked(r, "mean_wave_direction"),
    }),
  },
  {
    suffix: "ocean_001m",
    fields: ["temperature"],
    read: (r) => ({ seaTempC: checked(r, "temperature") }),
  },
];

function datasetUrl(
  platform: string,
  dataset: (typeof DATASETS)[number],
  range: { from: Date; to: Date }
) {
  const fields = ["time", ...dataset.fields.flatMap((f) => [f, `${f}_qc_agg`])];
  return (
    `${ERDDAP}/${platform}_${dataset.suffix}.json?${fields.join(",")}` +
    `&time>=${range.from.toISOString()}&time<${range.to.toISOString()}`
  );
}

/**
 * Fetch a NERACOOS buoy's readings in [from, to). Weather, waves and sea
 * temperature taken at the same time share a row.
 */
export async function fetchNeracoosHistory(
  stationId: string,
  from: Date,
  to: Date
): Promise<ObservationData[]> {
  const byTime = new Map<number, ObservationData>();
  for (const range of monthRanges(from, to)) {
    for (const dataset of DATASETS) {
      const records = erddapRecords(await fetchErddapTable(datasetUrl(stationId, dataset, range)));
      for (const record of records) {
        const timestamp = parseTimestamp(record.time);
        if (!timestamp) continue;
        const key = timestamp.getTime();
        const fields = Object.fromEntries(
          Object.entries(dataset.read(record)).filter(([, value]) => value !== undefined)
        );
        const row = byTime.get(key) ?? { stationId, source: SOURCE, timestamp };
        byTime.set(key, { ...row, ...fields });
      }
    }
  }
  return withinRange([...byTime.values()], from, to).sort(
    (a, b) => a.timestamp!.getTime() - b.timestamp!.getTime()
  );
}

/** Hours of readings each live import asks for, so a missed run leaves no gap. */
const RECENT_HOURS = 12;

/** A buoy's readings from the last few hours, or null if NERACOOS can't be reached. */
export async function fetchBuoyData(stationId: string): Promise<ObservationData[] | null> {
  const now = new Date();
  try {
    return await fetchNeracoosHistory(
      stationId,
      new Date(now.getTime() - RECENT_HOURS * 3_600_000),
      now
    );
  } catch (error) {
    console.error(`[neracoos] ${stationId}:`, error);
    return null;
  }
}

/** The tracked buoys, placed where their latest weather reading was taken. */
export async function listStations(): Promise<StationInfo[]> {
  const stations: StationInfo[] = [];
  for (const [platform, { name }] of Object.entries(NERACOOS_BUOYS)) {
    const [latest] = erddapRecords(
      await fetchErddapTable(
        `${ERDDAP}/${platform}_met.json?time,latitude,longitude` +
          `&orderByMax(${encodeURIComponent('"time"')})`
      )
    );
    stations.push({
      stationId: platform,
      source: SOURCE,
      stationName: name,
      stationType: "buoy",
      latitude: parseFloat(latest?.latitude),
      longitude: parseFloat(latest?.longitude),
      isActive: latest !== undefined,
      webUrl: neracoosStationUrl(platform),
    });
  }
  return stations;
}
