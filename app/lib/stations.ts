export type Source = "environment_canada" | "smart_atlantic" | "luna_ocean" | "ndbc";

export interface TrackedStation {
  source: Source;
  stationId: string;
  fallback?: { name: string; latitude: number; longitude: number; stationType: "buoy" | "land" };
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
  {
    source: "ndbc",
    stationId: "44037",
    // NOAA location, used until the scraper stores this station's metadata.
    // https://www.ndbc.noaa.gov/station_page.php?station=44037
    fallback: { name: "Jordan Basin", latitude: 43.497, longitude: -67.876, stationType: "buoy" },
  },
  { source: "ndbc", stationId: "44034" }, // Eastern Maine Shelf
  { source: "environment_canada", stationId: "44150" },
  { source: "environment_canada", stationId: "44137" },
  { source: "environment_canada", stationId: "44139" },
  { source: "environment_canada", stationId: "4400488" }, // East Chedabucto Bay
  { source: "environment_canada", stationId: "4400489" }, // West Chedabucto Bay
];

export const stationKey = (s: { source: string; stationId: string }) =>
  `${s.source}:${s.stationId}`;

// Shut down: keep historical data, but exclude these stations from displays and imports.
// Cross Island and Wine Harbour may return; re-enable them explicitly when that happens.
export const PAUSED_STATIONS: TrackedStation[] = [
  { source: "smart_atlantic", stationId: "SMA_halifax" }, // Herring Cove
  { source: "luna_ocean", stationId: "SPOT-31011C" }, // Wine Harbour
  { source: "luna_ocean", stationId: "SPOT-1285" }, // Cross Island
];

const pausedKeys = new Set(PAUSED_STATIONS.map(stationKey));

export const isPausedStation = (station: { source: string; stationId: string }) =>
  pausedKeys.has(stationKey(station));
