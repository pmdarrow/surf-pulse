/**
 * Scrapers for ocean wave and wind observation data sources.
 */

// Base types
export type { DataSource, ObservationData, StationInfo, StationType } from "./base";

// Environment Canada
export {
  fetchBuoyData as fetchEnvironmentCanadaBuoyData,
  fetchRecentBuoyData as fetchRecentEnvironmentCanadaBuoyData,
  fetchLandStationData as fetchEnvironmentCanadaLandStationData,
  listBuoys as listEnvironmentCanadaBuoys,
  listLandStations as listEnvironmentCanadaLandStations,
} from "./environment-canada";

// Luna Ocean
export {
  fetchBuoyData as fetchLunaOceanBuoyData,
  listStations as listLunaOceanStations,
} from "./luna-ocean";

// NDBC (National Data Buoy Center)
export { fetchBuoyData as fetchNdbcBuoyData, listStations as listNdbcStations } from "./ndbc";

// Smart Atlantic
export {
  fetchStationData as fetchSmartAtlanticStationData,
  listStations as listSmartAtlanticStations,
} from "./smart-atlantic";

// Parsing utilities (for consumers who need to do custom parsing)
export {
  parseFloat,
  parseInt,
  parseStr,
  parseTimestamp,
  knotsToKmh,
  msToKmh,
  feetToM,
  mmsToMs,
} from "./parsing";
