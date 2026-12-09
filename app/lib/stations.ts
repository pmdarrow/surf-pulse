import type { DataSource } from "@scrapers/base";
import { CANDHIS_STATION } from "@scrapers/candhis";

export type Source = DataSource;

export interface TrackedStation {
  source: Source;
  stationId: string;
  displayName?: string;
  waveOnly?: boolean;
  fallback?: { name?: string; latitude: number; longitude: number; stationType: "buoy" | "land" };
}

export const TRACKED_STATIONS: TrackedStation[] = [
  { source: "environment_canada", stationId: "44258" }, // Halifax Harbour
  { source: "environment_canada", stationId: "CAOS" }, // Osborne Head
  { source: "environment_canada", stationId: "CXLB" }, // Lunenburg
  { source: "environment_canada", stationId: "CWWE" }, // Western Head
  { source: "environment_canada", stationId: "CESB" }, // Shelburne Sandy Point
  { source: "environment_canada", stationId: "CACP" }, // Baccaro Point
  { source: "environment_canada", stationId: "CYQI" }, // Yarmouth
  { source: "environment_canada", stationId: "CWVU" }, // Brier Island
  { source: "environment_canada", stationId: "CWBV" }, // Beaver Island
  { source: "environment_canada", stationId: "CWRN" }, // Hart Island
  { source: "environment_canada", stationId: "CAUU" }, // Louisbourg
  { source: "environment_canada", stationId: "CYQY" }, // Sydney Airport
  { source: "environment_canada", stationId: "CXIB" }, // Ingonish Beach
  { source: "environment_canada", stationId: "CWEF" }, // St. Paul Island
  { source: "environment_canada", stationId: "CAHK" }, // Halifax Kootenay
  { source: "ndbc", stationId: "44011" }, // Georges Bank
  { source: "ndbc", stationId: "44027" }, // Jonesport
  // NERACOOS owns these two (NDBC 44037 and 44034) and has more of their readings, sooner.
  {
    source: "neracoos",
    stationId: "M01",
    displayName: "Jordan Basin",
    fallback: { latitude: 43.491, longitude: -67.88, stationType: "buoy" },
  },
  {
    source: "neracoos",
    stationId: "I01",
    displayName: "Eastern Maine Shelf",
    fallback: { latitude: 44.106, longitude: -68.109, stationType: "buoy" },
  },
  { source: "environment_canada", stationId: "44150" },
  { source: "environment_canada", stationId: "44137" },
  { source: "environment_canada", stationId: "44139" },
  { source: "environment_canada", stationId: "4400488" }, // East Chedabucto Bay
  { source: "environment_canada", stationId: "4400489" }, // West Chedabucto Bay
  {
    source: "smart_atlantic",
    stationId: "SmartAtlantic_XEOS_hkb_buoy",
    displayName: "Meagher's Beach",
    waveOnly: true,
    fallback: { latitude: 44.5973, longitude: -63.5427, stationType: "buoy" },
  },
  {
    source: "smart_atlantic",
    stationId: "SMA_saint_john",
    displayName: "Saint John",
    fallback: { latitude: 45.197, longitude: -66.0785, stationType: "buoy" },
  },
  {
    source: "smart_atlantic",
    stationId: "SMA_st_johns",
    displayName: "St. John's",
    fallback: { latitude: 47.56716, longitude: -52.63058, stationType: "buoy" },
  },
  {
    source: "smart_atlantic",
    stationId: "SMA_Holyrood_Buoy2",
    displayName: "Holyrood Bay",
    fallback: { latitude: 47.461835, longitude: -53.108107, stationType: "buoy" },
  },
  {
    source: "smart_atlantic",
    stationId: "SMA_MAMKA_Buoy",
    displayName: "Hermitage Bay",
    fallback: { latitude: 47.5944, longitude: -56.1117, stationType: "buoy" },
  },
  {
    source: CANDHIS_STATION.source,
    stationId: CANDHIS_STATION.stationId,
    displayName: CANDHIS_STATION.stationName,
    waveOnly: true,
    fallback: CANDHIS_STATION,
  },
];

export const stationKey = (s: { source: string; stationId: string }) =>
  `${s.source}:${s.stationId}`;

/** Stations that moved to another source, by their old key. */
export const MOVED_STATIONS: Record<string, { source: Source; stationId: string }> = {
  "ndbc:44037": { source: "neracoos", stationId: "M01" },
  "ndbc:44034": { source: "neracoos", stationId: "I01" },
};

/** A station's current key, following a move to another source. */
export function currentStationKey(key: string): string {
  const moved = MOVED_STATIONS[key];
  return moved ? stationKey(moved) : key;
}

/**
 * Where an old address for a moved station now lives, or null. Covers station
 * pages, the map and the history API, which all name the station as /source/id.
 */
export function movedStationPath(pathname: string): string | null {
  const match = pathname.match(/^\/(stations|map|api\/history)\/([^/]+)\/([^/]+)\/?$/);
  if (!match) return null;
  const [, prefix, source, stationId] = match;
  const moved = MOVED_STATIONS[`${decodeURIComponent(source)}:${decodeURIComponent(stationId)}`];
  return moved ? `/${prefix}/${moved.source}/${encodeURIComponent(moved.stationId)}` : null;
}

export function findTrackedStation(source: string | undefined, stationId: string | undefined) {
  return TRACKED_STATIONS.find(
    (station) => station.source === source && station.stationId === stationId
  );
}

// Keep historical data for paused stations and exclude them from displays and imports.
// Cross Island and Wine Harbour may return; re-enable them explicitly when that happens.
export const PAUSED_STATIONS: TrackedStation[] = [
  { source: "smart_atlantic", stationId: "SMA_halifax" }, // Herring Cove
  // The regular Red Island Shoal feed is stale. The burn-in feed is unsuitable for live display.
  { source: "smart_atlantic", stationId: "SMA_red_island_shoal" },
  { source: "smart_atlantic", stationId: "SMA_red_island_shoal_burnin" },
  { source: "luna_ocean", stationId: "SPOT-31011C" }, // Wine Harbour
  { source: "luna_ocean", stationId: "SPOT-1285" }, // Cross Island
];

const pausedKeys = new Set(PAUSED_STATIONS.map(stationKey));

export const isPausedStation = (station: { source: string; stationId: string }) =>
  pausedKeys.has(stationKey(station));
