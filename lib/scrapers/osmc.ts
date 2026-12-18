/**
 * NOAA OSMC (Observing System Monitoring Center) archive.
 *
 * OSMC keeps a copy of the reports buoys send over the WMO's Global
 * Telecommunication System, from about 2019 on. It is not a station's own
 * source, but it fills gaps in other archives: Environment Canada's report
 * archive lacks significant wave height for most hours before 2024, and OSMC
 * has it. It only keeps one wave field, and wind in whole metres per second.
 *
 * - ERDDAP dataset: https://osmc.noaa.gov/erddap/tabledap/OSMC_flattened.html
 * - Buoys are keyed by their 5-digit WMO ID in platform_code.
 */

import type { DataSource, ObservationData } from "./base";
import { msToKmh, parseFloat, parseTimestamp } from "./parsing";
import { erddapRecords, fetchErddapTable } from "./history";

const OSMC_URL = "https://osmc.noaa.gov/erddap/tabledap/OSMC_flattened.json";

const FIELDS = ["time", "wvht", "windspd", "winddir", "sst", "atmp", "slp"];

/** Keep a reading only when it falls inside a plausible range. */
const within = (value: number | undefined, min: number, max: number) =>
  value !== undefined && value >= min && value <= max ? value : undefined;

/**
 * Fetch a buoy's relayed reports in [from, to), recorded under the given
 * station and source so they can fill gaps in that source's readings. OSMC's
 * server refuses unencoded quotes and comparison signs in the query.
 */
export async function fetchOsmcHistory(
  wmoId: string,
  station: { stationId: string; source: DataSource },
  range: { from: Date; to: Date }
): Promise<ObservationData[]> {
  const query =
    `?${FIELDS.join(",")}` +
    `&platform_code=${encodeURIComponent(`"${wmoId}"`)}` +
    `&time${encodeURIComponent(">=")}${range.from.toISOString()}` +
    `&time${encodeURIComponent("<")}${range.to.toISOString()}` +
    `&orderBy(${encodeURIComponent('"time"')})`;
  const records = erddapRecords(await fetchErddapTable(OSMC_URL + query));

  return records.map((record) => ({
    stationId: station.stationId,
    source: station.source,
    timestamp: parseTimestamp(record.time),
    sigWaveHeightM: within(parseFloat(record.wvht), 0, 30),
    windSpeedKmh: msToKmh(within(parseFloat(record.windspd), 0, 100)),
    windDirDeg: within(parseFloat(record.winddir), 0, 360),
    seaTempC: within(parseFloat(record.sst), -3, 40),
    airTempC: within(parseFloat(record.atmp), -50, 50),
    pressureHpa: within(parseFloat(record.slp), 850, 1100),
  }));
}
