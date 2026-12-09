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

/**
 * Build SQL that adds observations without touching rows already stored, so
 * readings the live import collected are never replaced by archive copies.
 * Observations without a time or any measurement are left out.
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
        "\nON CONFLICT DO NOTHING;"
    );
  }
  return { sql: statements.join("\n"), rows: rows.length };
}
