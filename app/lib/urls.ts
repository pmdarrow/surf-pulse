/**
 * Every screen has an address that can be bookmarked or shared: which station,
 * chart or table, and which day.
 */

export type HistoryView = "chart" | "table";

interface StationTarget {
  source: string;
  stationId: string;
}

interface ViewOptions {
  view?: HistoryView | null;
  /** A past day as YYYY-MM-DD. Leave empty for live readings. */
  date?: string | null;
}

export function parseView(value: string | null | undefined): HistoryView {
  return value === "table" ? "table" : "chart";
}

const VIEW_COOKIE = "view";

/** Chart or table, whichever the visitor last chose on a station's page. */
export function parseSavedView(cookieHeader: string | null): HistoryView {
  return parseView(cookieHeader?.match(new RegExp(`(?:^|;\\s*)${VIEW_COOKIE}=([^;]*)`))?.[1]);
}

export function serializeSavedView(view: HistoryView): string {
  const maxAge = 100 * 365 * 24 * 60 * 60; // ~100 years in seconds
  return `${VIEW_COOKIE}=${view}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

function withQuery(path: string, entries: [string, string | null | undefined | false][]) {
  const query = new URLSearchParams();
  for (const [key, value] of entries) if (value) query.set(key, value);
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}

const stationSegments = ({ source, stationId }: StationTarget) =>
  `${encodeURIComponent(source)}/${encodeURIComponent(stationId)}`;

export function favouritesPath({ date, edit }: { date?: string | null; edit?: boolean } = {}) {
  return withQuery("/", [
    ["edit", edit && "1"],
    ["date", date],
  ]);
}

export function stationPath(station: StationTarget, { view, date }: ViewOptions = {}) {
  return withQuery(`/stations/${stationSegments(station)}`, [
    ["view", view === "table" && "table"],
    ["date", date],
  ]);
}

export function mapPath(station: StationTarget | null, { view, date }: ViewOptions = {}) {
  return withQuery(station ? `/map/${stationSegments(station)}` : "/map", [
    ["view", station && view === "table" && "table"],
    ["date", date],
  ]);
}

export function historyApiPath(station: StationTarget) {
  return `/api/history/${stationSegments(station)}`;
}

export function dataSourcesPath(source?: string) {
  return source ? `/data-sources#${encodeURIComponent(source)}` : "/data-sources";
}

/** The same address with a different day, keeping the station and view. */
export function pathForDate(pathname: string, search: string, date: string | null) {
  const query = new URLSearchParams(search);
  if (date) query.set("date", date);
  else query.delete("date");
  const next = query.toString();
  return next ? `${pathname}?${next}` : pathname;
}
