/**
 * The day a page is showing. Today is the default and has no URL parameter;
 * a past day is `?date=YYYY-MM-DD` in the visitor's time zone.
 */

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const HOUR = 60 * 60 * 1000;

/** Used until the browser has stored its own zone in the `tz` cookie. */
export const DEFAULT_TIME_ZONE = "America/Halifax";

/** How far either side of noon a past day's reading may be. */
const NOON_LOOKBACK_MS = 3 * HOUR;
const NOON_LOOKAHEAD_MS = HOUR / 2;

export interface ViewDate {
  /** Today's date in the visitor's time zone. */
  today: string;
  /** The past day being shown, or null for live readings. */
  date: string | null;
  timeZone: string;
}

export function timeZoneFromCookie(cookieHeader: string | null): string {
  const value = cookieHeader?.match(/(?:^|;\s*)tz=([^;]+)/)?.[1];
  if (!value) return DEFAULT_TIME_ZONE;
  try {
    const timeZone = decodeURIComponent(value);
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

function zonedParts(time: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(time);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((entry) => entry.type === type)?.value);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
}

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** The calendar date of an instant in a time zone, as YYYY-MM-DD. */
export function localDate(time: number | Date, timeZone: string): string {
  const { year, month, day } = zonedParts(new Date(time).getTime(), timeZone);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

function splitDate(date: string): [number, number, number] {
  const [year, month, day] = date.split("-").map(Number);
  return [year, month, day];
}

/** The instant of a local hour on a calendar date in a time zone. */
export function zonedTime(date: string, hour: number, timeZone: string): number {
  const [year, month, day] = splitDate(date);
  const wall = Date.UTC(year, month - 1, day, hour);
  const offsetAt = (time: number) => {
    const p = zonedParts(time, timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - time;
  };
  // The second pass corrects the offset when the first guess lands across a clock change.
  const guess = wall - offsetAt(wall);
  return wall - offsetAt(guess);
}

export function shiftDate(date: string, days: number): string {
  const [year, month, day] = splitDate(date);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** A valid day before today, or null when the value means "today". */
export function parseViewDate(value: string | null | undefined, today: string): string | null {
  if (!value || !DAY_PATTERN.test(value)) return null;
  if (shiftDate(value, 0) !== value) return null;
  return value < today ? value : null;
}

export function resolveViewDate(request: Request, now: Date): ViewDate {
  const timeZone = timeZoneFromCookie(request.headers.get("Cookie"));
  const today = localDate(now, timeZone);
  const date = parseViewDate(new URL(request.url).searchParams.get("date"), today);
  return { today, date, timeZone };
}

/** The readings that stand for a past day: the latest ones around local noon. */
export function noonWindow(date: string, timeZone: string) {
  const noon = zonedTime(date, 12, timeZone);
  return {
    noon,
    start: new Date(noon - NOON_LOOKBACK_MS).toISOString(),
    end: new Date(noon + NOON_LOOKAHEAD_MS).toISOString(),
  };
}

/** The last instant of history to load for a past day: the following local midnight. */
export function dayEnd(date: string, timeZone: string): number {
  return zonedTime(shiftDate(date, 1), 0, timeZone);
}

const dayLabelFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const longDayLabelFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});
const monthLabelFormat = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function calendarDay(date: string) {
  const [year, month, day] = splitDate(date);
  return Date.UTC(year, month - 1, day, 12);
}

/** "Fri, Dec 4". Uses a fixed locale so the server and browser render the same text. */
export const formatDay = (date: string) => dayLabelFormat.format(calendarDay(date));
/** "Friday, December 4". */
export const formatLongDay = (date: string) => longDayLabelFormat.format(calendarDay(date));
/** "December 2026" for the month containing the date. */
export const formatMonth = (date: string) => monthLabelFormat.format(calendarDay(date));

/** Weeks of a month for a calendar grid; null pads the days outside the month. */
export function monthGrid(month: string): (string | null)[][] {
  const [year, monthNumber] = splitDate(`${month.slice(0, 7)}-01`);
  const first = new Date(Date.UTC(year, monthNumber - 1, 1));
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: first.getUTCDay() }, () => null);
  for (let day = 1; day <= days; day++)
    cells.push(`${pad(year, 4)}-${pad(monthNumber)}-${pad(day)}`);
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

export function shiftMonth(month: string, months: number): string {
  const [year, monthNumber] = splitDate(`${month.slice(0, 7)}-01`);
  return new Date(Date.UTC(year, monthNumber - 1 + months, 1)).toISOString().slice(0, 10);
}
