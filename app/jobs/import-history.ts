/**
 * Job: Import a station's past observations from its source's archive.
 */

import { getTableColumns } from "drizzle-orm";
import { observations } from "@db/schema";
import { fetchBuoyHistory, fetchLandStationHistory } from "@scrapers/environment-canada";
import { fetchBuoyHistory as fetchNdbcHistory } from "@scrapers/ndbc";
import { fetchStationHistory } from "@scrapers/smart-atlantic";
import { fetchCandhisHistory } from "@scrapers/candhis";
import { fetchNeracoosHistory } from "@scrapers/neracoos";
import type { ObservationData } from "@scrapers/base";
import type { TrackedStation } from "@/lib/stations";
import { hasAnyData } from "./scrape-observations";

type HistoryFetcher = (from: Date, to: Date) => Promise<ObservationData[]>;

/**
 * How to read a station's past observations, or null when its source keeps
 * none. Luna Ocean only serves the last few days of each buoy's readings.
 */
export function historyFetcher(station: Pick<TrackedStation, "source" | "stationId">) {
  const { stationId } = station;
  const fetchers: Record<TrackedStation["source"], HistoryFetcher | null> = {
    environment_canada: /^\d+$/.test(stationId)
      ? (from, to) => fetchBuoyHistory(stationId, from, to)
      : (from, to) => fetchLandStationHistory(stationId, from, to),
    ndbc: (from, to) => fetchNdbcHistory(stationId, from, to),
    neracoos: (from, to) => fetchNeracoosHistory(stationId, from, to),
    smart_atlantic: (from, to) => fetchStationHistory(stationId, from, to),
    candhis: (from, to) => fetchCandhisHistory(stationId, from, to),
    luna_ocean: null,
  };
  return fetchers[station.source];
}

const COLUMNS = Object.entries(getTableColumns(observations)).map(([key, column]) => ({
  key,
  name: column.name,
}));

const ROWS_PER_STATEMENT = 100;

function sqlValue(value: unknown): string {
  if (value === undefined || value === null) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  return `'${String(value).replace(/'/g, "''")}'`;
}

/** Readings a later import may add to a row already stored. */
const MEASUREMENTS = COLUMNS.filter(
  ({ key }) => !["stationId", "source", "timestamp", "scrapedAt"].includes(key)
).map(({ name }) => name);

/**
 * Only fill a stored row's empty readings, and only touch rows that gain one,
 * so readings already stored are never replaced and re-runs write nothing new.
 */
const FILL_EMPTY_READINGS =
  "\nON CONFLICT (station_id, source, timestamp) DO UPDATE SET\n" +
  MEASUREMENTS.map((name) => `${name} = COALESCE(observations.${name}, excluded.${name})`).join(
    ",\n"
  ) +
  "\nWHERE " +
  MEASUREMENTS.map(
    (name) => `(observations.${name} IS NULL AND excluded.${name} IS NOT NULL)`
  ).join(" OR ") +
  ";";

/**
 * Build SQL that adds observations. Where a row is already stored (from the
 * live import or an earlier run) it only fills that row's empty readings, so
 * nothing stored is replaced and running a range again fills gaps that other
 * archives can now cover. Observations without a time or any measurement are
 * left out.
 */
export function historyInsertSql(
  list: ObservationData[],
  scrapedAt = new Date().toISOString()
): { sql: string; rows: number } {
  const rows = list
    .filter((observation) => observation.timestamp && hasAnyData(observation))
    .map((observation) => {
      const record: Record<string, unknown> = {
        ...observation,
        timestamp: observation.timestamp!.toISOString(),
        scrapedAt,
      };
      return `(${COLUMNS.map(({ key }) => sqlValue(record[key])).join(",")})`;
    });

  const statements: string[] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
    statements.push(
      `INSERT INTO observations (${COLUMNS.map(({ name }) => name).join(",")}) VALUES\n` +
        rows.slice(i, i + ROWS_PER_STATEMENT).join(",\n") +
        FILL_EMPTY_READINGS
    );
  }
  return { sql: statements.join("\n"), rows: rows.length };
}
