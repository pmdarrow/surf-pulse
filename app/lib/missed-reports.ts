/**
 * Works out when a station was due to report but didn't, from the schedule detected
 * from its past readings (see app/jobs/detect-reporting-interval.ts).
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Readings reach us a while after they're taken, so a report isn't missed until this late. */
export const REPORT_GRACE_MS = 30 * MINUTE;

export interface ReportingSchedule {
  /** Minutes between reports. Without it nothing counts as missed. */
  intervalMinutes: number | null;
  /** Minutes past the hour (UTC) the station reports at, when it keeps to a fixed schedule. */
  minutes: number[] | null;
}

/** The stored JSON list of minutes past the hour, or null when it is missing or damaged. */
export function parseReportingMinutes(text: string | null | undefined): number[] | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every((minute) => Number.isInteger(minute) && minute >= 0 && minute < 60)
    ) {
      return value as number[];
    }
  } catch {
    // Treated like a drifting schedule.
  }
  return null;
}

/** Index of the first time at or after `time` in sorted `times`. */
function firstAtOrAfter(times: number[], time: number) {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle] < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * The times between `start` and `end` (ms) a report was due and none came, oldest first.
 * `readingTimes` must be sorted, oldest first. A report counts as received when any reading
 * lands within half an interval of when it was due, so a late or early report isn't also
 * shown as missed. Reports due within the last {@link REPORT_GRACE_MS} before `end` may
 * still be on their way, so they aren't missed yet.
 */
export function missedReportTimes(
  readingTimes: number[],
  schedule: ReportingSchedule | null | undefined,
  start: number,
  end: number
): number[] {
  const intervalMinutes = schedule?.intervalMinutes;
  if (!intervalMinutes || intervalMinutes <= 0 || readingTimes.length === 0) return [];
  const interval = intervalMinutes * MINUTE;
  const half = interval / 2;
  const dueBy = end - REPORT_GRACE_MS;
  if (!(start <= dueBy)) return [];

  const due: number[] = [];
  const minutes = schedule.minutes ? [...schedule.minutes].sort((a, b) => a - b) : null;
  if (minutes) {
    // Hours line up in UTC everywhere but Newfoundland's half-hour zone, so step in UTC.
    for (let hour = start - (start % HOUR); hour <= dueBy; hour += HOUR) {
      for (const minute of minutes) {
        const time = hour + minute * MINUTE;
        if (time >= start && time <= dueBy) due.push(time);
      }
    }
  } else {
    // A drifting station keeps no fixed minutes, so step on from each reading instead.
    for (let index = 0; index < readingTimes.length; index++) {
      const from = readingTimes[index];
      const until = Math.min(readingTimes[index + 1] ?? Infinity, dueBy + half);
      for (let time = from + interval; time < until - half; time += interval) {
        if (time >= start && time <= dueBy) due.push(time);
      }
    }
  }

  return due.filter((time) => {
    const next = firstAtOrAfter(readingTimes, time - half);
    return next >= readingTimes.length || readingTimes[next] > time + half;
  });
}
