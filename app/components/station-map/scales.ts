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

/** Wind's palette mapped to wave height in metres, regardless of display unit. */
export const WAVE_HEIGHT_STOPS: [number, string][] = [
  [0, "#94a3b8"], // slate-400
  [0.5, "#38bdf8"], // sky-400
  [1, "#10b981"], // emerald-500
  [1.5, "#eab308"], // yellow-500
  [2, "#f97316"], // orange-500
  [3, "#ef4444"], // red-500
  [4, "#a21caf"], // fuchsia-700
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

export function waveHeightColor(heightM: number | null): string {
  return heightM === null || !Number.isFinite(heightM) ? MISSING : pick(WAVE_HEIGHT_STOPS, heightM);
}

function readingTint(color: string): string {
  return `color-mix(in srgb, ${color} 16%, var(--card))`;
}

export function windTint(speedKmh: number | null): string {
  if (speedKmh === null || !Number.isFinite(speedKmh)) return "var(--card)";
  return readingTint(windColor(speedKmh));
}

export function waveHeightTint(heightM: number | null): string {
  if (heightM === null || !Number.isFinite(heightM)) return "var(--card)";
  return readingTint(waveHeightColor(heightM));
}

export function periodTint(periodS: number | null): string {
  if (periodS === null || !Number.isFinite(periodS)) return "var(--card)";
  return readingTint(periodColor(periodS));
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
