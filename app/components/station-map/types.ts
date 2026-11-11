import type { UserPreferences } from "@/lib/preferences";

/**
 * Directions are meteorological "from" bearings (degrees clockwise from true
 * north), matching what the scrapers store.
 */
export interface WindReading {
  speedKmh: number | null;
  gustKmh: number | null;
  dirDeg: number | null;
}

export interface SwellReading {
  heightM: number | null;
  periodS: number | null;
  dirDeg: number | null;
}

export interface StationChipData {
  id: string;
  name: string;
  kind: "wind" | "buoy";
  /** True when the latest observation is older than expected. */
  stale?: boolean;
  wind: WindReading | null;
  swell: SwellReading | null;
}

export type ChipUnits = Pick<UserPreferences, "windSpeed" | "waveHeight">;
export type StationPalette = "classic" | "original" | "periwinkle";
