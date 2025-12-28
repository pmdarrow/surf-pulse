/**
 * Scrapers for ocean wave and wind observation data sources.
 */

// Base types
export type { ObservationData } from "./base";

// Environment Canada
export {
  fetchBuoyData as fetchEnvironmentCanadaBuoyData,
  fetchLandStationData as fetchEnvironmentCanadaLandStationData,
} from "./environment-canada";

// Luna Ocean
export {
  fetchBuoyData as fetchLunaOceanBuoyData,
  listBuoys as listLunaOceanBuoys,
} from "./luna-ocean";
export type { BuoyInfo as LunaOceanBuoyInfo } from "./luna-ocean";

// Smart Atlantic
export {
  fetchStationData as fetchSmartAtlanticStationData,
  listDatasets as listSmartAtlanticDatasets,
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
