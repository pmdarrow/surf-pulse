import { convertWaveHeight, convertWindSpeed, kmhToKnots } from "@/lib/formatting";
import { WAVE_HEIGHT_LABELS, WIND_SPEED_LABELS } from "@/lib/preferences";
import type { ChipUnits } from "./types";

/** Wind colour stops, keyed off knots regardless of display unit. */
export const WIND_STOPS: [number, string][] = [
  [0, "#94a3b8"], // calm — slate-400
  [5, "#38bdf8"], // light — sky-400
  [10, "#10b981"], // moderate — emerald-500
  [15, "#eab308"], // fresh — yellow-500
  [20, "#f97316"], // strong — orange-500
  [27, "#ef4444"], // near gale — red-500
  [34, "#a21caf"], // gale+ — fuchsia-700
];

/** Swell period stops (seconds) — longer period reads "deeper". */
export const PERIOD_STOPS: [number, string][] = [
  [0, "#94a3b8"], // wind chop
  [6, "#5eead4"], // teal-300
  [8, "#14b8a6"], // teal-500
  [10, "#0ea5e9"], // sky-500
  [12, "#4f46e5"], // indigo-600
  [14, "#7e22ce"], // purple-700
];

const MISSING = "#cbd5e1";

function pick(stops: [number, string][], value: number): string {
  let color = stops[0][1];
  for (const [min, c] of stops) if (value >= min) color = c;
  return color;
}

export function windColor(speedKmh: number | null): string {
  return speedKmh === null ? MISSING : pick(WIND_STOPS, kmhToKnots(speedKmh) ?? 0);
}

export function periodColor(periodS: number | null): string {
  return periodS === null ? MISSING : pick(PERIOD_STOPS, periodS);
}

export function fmtWind(kmh: number | null, units: ChipUnits): string {
  const v = convertWindSpeed(kmh, units.windSpeed);
  return v === null ? "—" : String(Math.round(v));
}

export function fmtHeight(m: number | null, units: ChipUnits): string {
  const v = convertWaveHeight(m, units.waveHeight);
  if (v === null) return "—";
  return units.waveHeight === "feet" && v >= 10 ? String(Math.round(v)) : v.toFixed(1);
}

export function fmtPeriod(s: number | null): string {
  return s === null ? "—" : `${Math.round(s)}s`;
}

export const windUnit = (units: ChipUnits) => WIND_SPEED_LABELS[units.windSpeed];
export const heightUnit = (units: ChipUnits) => WAVE_HEIGHT_LABELS[units.waveHeight];

/**
 * Screen bearing something is travelling TOWARDS, given its "from" bearing and
 * the current map bearing (so arrows stay true when the map is rotated).
 */
export function screenTo(fromDeg: number, mapBearing = 0): number {
  return (((fromDeg + 180 - mapBearing) % 360) + 360) % 360;
}
