export {
  StationChip,
  STATION_CHIP_ANCHOR,
  STATION_CHIP_OFFSET,
  type StationChipProps,
  type StationChipMeasurements,
} from "./StationChip";
export {
  PERIOD_STOPS,
  WAVE_HEIGHT_STOPS,
  WIND_STOPS,
  periodColor,
  waveHeightColor,
  windColor,
} from "./scales";
export type { ChipUnits, StationChipData, SwellReading, WindReading } from "./types";

/** Basemap the markers were designed against (OpenFreeMap "Bright", no token needed). */
export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/bright";
