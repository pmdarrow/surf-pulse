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

/**
 * Fetch [from, to) from a primary archive, then ask a fallback for each month
 * the primary had nothing for.
 */
export async function withFallbackMonths(
  primary: (from: Date, to: Date) => Promise<ObservationData[]>,
  fallback: (from: Date, to: Date) => Promise<ObservationData[]>,
  from: Date,
  to: Date
): Promise<ObservationData[]> {
  const results = await primary(from, to);
  for (const range of monthRanges(from, to)) {
    if (withinRange(results, range.from, range.to).length) continue;
    results.push(...(await fallback(range.from, range.to)));
  }
  return results.sort((a, b) => a.timestamp!.getTime() - b.timestamp!.getTime());
}
