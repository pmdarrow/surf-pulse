#!/usr/bin/env npx tsx

/**
 * Import past observations for tracked stations from each source's archive.
 *
 * Usage:
 *   npm run import-history -- [--from 2025-01-01] [--to 2026-01-01]
 *                             [--station ndbc:44011 ...] [--remote] [--dry-run]
 *
 * Defaults to every tracked station, the past year, and the local database.
 * Readings already stored are kept as they are, so ranges can overlap and the
 * import can be run again after a failure.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { historyFetcher, historyInsertSql } from "@/jobs/import-history";
import { PAUSED_STATIONS, TRACKED_STATIONS, stationKey, type TrackedStation } from "@/lib/stations";

const DB_NAME = "surf-pulse-db";

const { values: args } = parseArgs({
  options: {
    from: { type: "string" },
    to: { type: "string" },
    station: { type: "string", multiple: true },
    remote: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
  },
});

function parseDate(value: string, name: string): Date {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (isNaN(date.getTime())) throw new Error(`--${name} is not a date: ${value}`);
  return date;
}

function selectStations(keys: string[] | undefined): TrackedStation[] {
  if (!keys) return TRACKED_STATIONS;
  const known = [...TRACKED_STATIONS, ...PAUSED_STATIONS];
  return keys.map((key) => {
    const station = known.find((s) => stationKey(s) === key);
    if (!station) throw new Error(`Unknown station ${key}. Use source:stationId, e.g. ndbc:44011`);
    return station;
  });
}

/** Calendar years (UTC) covering [from, to), so each step stays a manageable size. */
function yearRanges(from: Date, to: Date) {
  const ranges: Array<{ from: Date; to: Date }> = [];
  for (let start = from; start < to;) {
    const nextYear = new Date(Date.UTC(start.getUTCFullYear() + 1, 0, 1));
    const end = nextYear < to ? nextYear : to;
    ranges.push({ from: start, to: end });
    start = end;
  }
  return ranges;
}

const day = (date: Date) => date.toISOString().slice(0, 10);

async function main() {
  const to = args.to ? parseDate(args.to, "to") : new Date();
  const from = args.from
    ? parseDate(args.from, "from")
    : new Date(Date.UTC(to.getUTCFullYear() - 1, to.getUTCMonth(), to.getUTCDate()));
  if (from >= to) throw new Error("--from must be before --to");

  const stations = selectStations(args.station);
  const target = args["dry-run"] ? "nowhere (dry run)" : args.remote ? "production" : "local";
  console.log(
    `Importing ${day(from)} to ${day(to)} for ${stations.length} stations into ${target}`
  );

  const dir = mkdtempSync(join(tmpdir(), "surf-pulse-history-"));
  const unsupported: string[] = [];
  const failed: string[] = [];
  let total = 0;

  try {
    for (const station of stations) {
      const key = stationKey(station);
      const fetchHistory = historyFetcher(station);
      if (!fetchHistory) {
        console.log(`${key}: its source keeps no past readings, skipped`);
        unsupported.push(key);
        continue;
      }

      for (const range of yearRanges(from, to)) {
        const label = `${key} ${day(range.from)}..${day(range.to)}`;
        try {
          const { sql, rows } = historyInsertSql(await fetchHistory(range.from, range.to));
          total += rows;
          console.log(`${label}: ${rows} readings`);
          if (rows === 0 || args["dry-run"]) continue;

          const file = join(dir, "import.sql");
          writeFileSync(file, sql);
          execFileSync(
            "npx",
            [
              "wrangler",
              "d1",
              "execute",
              DB_NAME,
              args.remote ? "--remote" : "--local",
              `--file=${file}`,
              "--yes",
            ],
            { stdio: ["ignore", "ignore", "inherit"] }
          );
        } catch (error) {
          console.error(`${label}: failed -`, error instanceof Error ? error.message : error);
          failed.push(label);
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  console.log(
    `\nDone: ${total} readings ${args["dry-run"] ? "found" : "imported (existing ones kept)"}`
  );
  if (unsupported.length) console.log(`No past readings available: ${unsupported.join(", ")}`);
  if (failed.length) {
    console.log(`Failed, run again for these: ${failed.join(", ")}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("Error:", error instanceof Error ? error.message : error);
  process.exit(1);
});
