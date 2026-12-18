/**
 * Shared helpers for importing past observations.
 */

import type { ObservationData } from "./base";

/** Split [from, to) into calendar months (UTC) so each archive request stays small. */
export function monthRanges(from: Date, to: Date): Array<{ from: Date; to: Date }> {
  const ranges: Array<{ from: Date; to: Date }> = [];
  let start = from;
  while (start < to) {
    const nextMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const end = nextMonth < to ? nextMonth : to;
    ranges.push({ from: start, to: end });
    start = end;
  }
  return ranges;
}

/** Keep observations that fall in [from, to). */
export function withinRange(observations: ObservationData[], from: Date, to: Date) {
  return observations.filter(
    (observation) =>
      observation.timestamp !== undefined &&
      observation.timestamp >= from &&
      observation.timestamp < to
  );
}

export interface ErddapTable {
  table?: { columnNames?: string[]; rows?: Array<Array<string | number | null>> };
}

/** Turn an ERDDAP JSON table into one record per row, keyed by column name. */
export function erddapRecords(data: ErddapTable): Array<Record<string, string | number | null>> {
  const columns = data.table?.columnNames ?? [];
  return (data.table?.rows ?? []).map((row) =>
    Object.fromEntries(columns.map((column, index) => [column, row[index]]))
  );
}

/**
 * Fetch an ERDDAP JSON table. ERDDAP answers 404 when a query matches no rows,
 * which for an archive just means there is nothing in that period.
 */
export async function fetchErddapTable(url: string): Promise<ErddapTable> {
  const response = await fetch(url);
  if (response.status === 404) return {};
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return (await response.json()) as ErddapTable;
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * Fill gaps in one archive's readings from another. Archives time the same
 * hourly report a few minutes apart, so readings are matched by UTC hour: each
 * of the main readings takes the other's values only for fields it lacks, and
 * the other's readings for hours the main archive has nothing become their own.
 */
export function fillByHour(main: ObservationData[], other: ObservationData[]): ObservationData[] {
  const hourOf = (observation: ObservationData) =>
    observation.timestamp ? Math.floor(observation.timestamp.getTime() / HOUR_MS) : undefined;

  const result = main.map((observation) => ({ ...observation }));
  const byHour = new Map<number, ObservationData>();
  for (const observation of result) {
    const hour = hourOf(observation);
    if (hour !== undefined && !byHour.has(hour)) byHour.set(hour, observation);
  }

  for (const extra of other) {
    const hour = hourOf(extra);
    if (hour === undefined) continue;
    const match = byHour.get(hour);
    if (!match) {
      const copy = { ...extra };
      byHour.set(hour, copy);
      result.push(copy);
      continue;
    }
    const target = match as unknown as Record<string, unknown>;
    for (const [field, value] of Object.entries(extra)) {
      if (value !== undefined && target[field] === undefined) target[field] = value;
    }
  }

  return result.sort((a, b) => (a.timestamp?.getTime() ?? 0) - (b.timestamp?.getTime() ?? 0));
}
