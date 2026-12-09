/**
 * NERACOOS runs some of the Gulf of Maine buoys NDBC relays, and keeps their
 * full record on its ERDDAP server: weather every 10 minutes, waves hourly and
 * sea temperature every 30 minutes, back to 2001-2003. NDBC only keeps a few
 * months of these buoys, so this fills in their history.
 */

import type { ObservationData } from "./base";
import { erddapRecords, fetchErddapTable, monthRanges, withinRange } from "./history";
import { msToKmh, parseFloat, parseTimestamp } from "./parsing";

const ERDDAP = "https://data.neracoos.org/erddap/tabledap";

/** NERACOOS platform names for the NDBC stations it runs. */
export const NERACOOS_PLATFORMS: Record<string, string> = {
  "44037": "M01", // Jordan Basin
  "44034": "E01", // Eastern Maine Shelf
};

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
      "mean_wave_direction_spread",
    ],
    read: (r) => ({
      sigWaveHeightM: checked(r, "significant_wave_height"),
      peakWavePeriodS: checked(r, "dominant_wave_period"),
      maxWaveHeightM: checked(r, "max_wave_height"),
      waveDirDeg: checked(r, "mean_wave_direction"),
      waveSpreadDeg: checked(r, "mean_wave_direction_spread"),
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
 * Fetch a NERACOOS buoy's readings in [from, to), recorded under its NDBC
 * station. Weather, waves and sea temperature taken at the same time share a row.
 */
export async function fetchNeracoosHistory(
  stationId: string,
  from: Date,
  to: Date
): Promise<ObservationData[]> {
  const platform = NERACOOS_PLATFORMS[stationId];
  if (!platform) return [];

  const byTime = new Map<number, ObservationData>();
  for (const range of monthRanges(from, to)) {
    for (const dataset of DATASETS) {
      const records = erddapRecords(await fetchErddapTable(datasetUrl(platform, dataset, range)));
      for (const record of records) {
        const timestamp = parseTimestamp(record.time);
        if (!timestamp) continue;
        const key = timestamp.getTime();
        const fields = Object.fromEntries(
          Object.entries(dataset.read(record)).filter(([, value]) => value !== undefined)
        );
        const row = byTime.get(key) ?? { stationId, source: "ndbc", timestamp };
        byTime.set(key, { ...row, ...fields });
      }
    }
  }
  return withinRange([...byTime.values()], from, to).sort(
    (a, b) => a.timestamp!.getTime() - b.timestamp!.getTime()
  );
}
