import { convertWaveHeight, convertWindSpeed, kmhToKnots } from "@/lib/formatting";
import { WAVE_HEIGHT_LABELS, WIND_SPEED_LABELS } from "@/lib/preferences";
import type { ChipUnits, StationPalette, SwellReading } from "./types";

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

// Compare the unrounded height in metres against each 3 ft boundary.
const PERIWINKLE_WAVE_HEIGHT_STOPS: [number, string][] = [
  [0, "#94a3b8"],
  [0.9144, "#38bdf8"], // 3 ft
  [1.8288, "#10b981"], // 6 ft
  [2.7432, "#eab308"], // 9 ft
  [3.6576, "#f97316"], // 12 ft
  [4.572, "#a21caf"], // 15 ft
];

const REFERENCE_WAVE_PERIOD_S = 8;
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

export function waveHeightColor(heightM: number | null, palette?: StationPalette): string {
  if (heightM === null || !Number.isFinite(heightM)) return MISSING;
  const stops = palette === "periwinkle" ? PERIWINKLE_WAVE_HEIGHT_STOPS : WAVE_HEIGHT_STOPS;
  return pick(stops, heightM);
}

/** Chip background strength: enough to read the colour at a glance; much higher and yellow/orange get heavy. */
const READING_TINT_SHARE = 0.3;

const PALETTE_FILLS: Record<StationPalette, Readonly<Record<string, string | undefined>>> = {
  classic: {
    "#94a3b8": "#ffffff",
    "#38bdf8": "#6cb8f0",
    "#10b981": "#5fcf8f",
    "#eab308": "#f5d547",
    "#f97316": "#fb9a4b",
    "#ef4444": "#ef5b5b",
    "#a21caf": "#9b3fb0",
  },
  periwinkle: {
    "#94a3b8": "#a3f2c0",
    "#38bdf8": "#a8e0ff",
    "#10b981": "#ffee8f",
    "#eab308": "#ffc894",
    "#f97316": "#ffa3a3",
    "#ef4444": "#ffa3a3",
    "#a21caf": "#dba6f2",
  },
  original: {
    "#94a3b8": "#fff3b0",
    "#38bdf8": "#fdd05a",
    "#10b981": "#fb9a3c",
    "#eab308": "#ef5a3a",
    "#f97316": "#c2283c",
    "#ef4444": "#c2283c", // Share red across the two bands before Extreme.
    "#a21caf": "#7a1239",
  },
};

function readingTint(color: string, palette?: StationPalette): string {
  const fill = palette ? PALETTE_FILLS[palette][color] : undefined;
  if (fill) return fill;
  return `color-mix(in srgb, ${color} ${READING_TINT_SHARE * 100}%, var(--card))`;
}

/* ------------------------------------------------------------------ */
/* Ink: readable versions of the reading colours                        */
/* ------------------------------------------------------------------ */

/**
 * Arrows and coloured numbers sit on their own tint, where bright colours like
 * yellow or sky only reach ~1.5–2:1. "Ink" keeps the hue but darkens it just
 * enough to meet WCAG AA for text (4.5:1) on that tint. Assumes the light
 * theme's white card, which is what the tint mixes with.
 */
const MIN_INK_CONTRAST = 4.5;
const FALLBACK_INK = "#0f172a"; // slate-900

type Rgb = [number, number, number];

const WHITE: Rgb = [1, 1, 1];

function hexToRgb(hex: string): Rgb {
  const digits = hex.replace("#", "");
  const full = digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as Rgb;
}

function rgbToHex(rgb: Rgb): string {
  return `#${rgb
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two sRGB colours. */
export function contrastRatio(a: string | Rgb, b: string | Rgb): number {
  const [la, lb] = [a, b].map((c) => luminance(typeof c === "string" ? hexToRgb(c) : c));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function rgbToOklch(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

/** OKLCH (hue in radians) to sRGB, or null when the colour is outside sRGB. */
function oklchToRgb(L: number, C: number, h: number): Rgb | null {
  const A = C * Math.cos(h);
  const B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  if (linear.some((v) => v < -1e-4 || v > 1 + 1e-4)) return null;
  return linear.map((v) => toGamma(Math.min(1, Math.max(0, v)))) as Rgb;
}

const inkCache = new Map<string, string>();

/** Same hue as `color`, darkened (and desaturated only to stay in sRGB) until it reads on `background`. */
function inkOn(color: string, background: Rgb): string {
  const key = `${color}|${background.join(",")}`;
  const cached = inkCache.get(key);
  if (cached) return cached;
  let ink = FALLBACK_INK;
  const [l0, c0, h] = rgbToOklch(hexToRgb(color));
  for (let L = l0; L > 0; L -= 0.005) {
    let C = c0;
    let rgb = oklchToRgb(L, C, h);
    while (!rgb && C > 0) {
      C = Math.max(0, C - 0.002);
      rgb = oklchToRgb(L, C, h);
    }
    if (rgb && contrastRatio(rgb, background) >= MIN_INK_CONTRAST) {
      ink = rgbToHex(rgb);
      break;
    }
  }
  inkCache.set(key, ink);
  return ink;
}

/** Ink for a reading colour drawn on its own chip tint. */
export function readingInk(color: string, palette?: StationPalette): string {
  const fill = palette ? PALETTE_FILLS[palette][color] : undefined;
  if (fill) return contrastRatio(FALLBACK_INK, fill) >= MIN_INK_CONTRAST ? FALLBACK_INK : "#ffffff";
  const tint = hexToRgb(color).map((v) => v * READING_TINT_SHARE + (1 - READING_TINT_SHARE)) as Rgb;
  return inkOn(color, tint);
}

export function windInk(speedKmh: number | null, palette?: StationPalette): string {
  if (speedKmh === null || !Number.isFinite(speedKmh)) return inkOn(MISSING, WHITE);
  return readingInk(windColor(speedKmh), palette);
}

export function windTint(speedKmh: number | null, palette?: StationPalette): string {
  if (speedKmh === null || !Number.isFinite(speedKmh)) return "var(--card)";
  return readingTint(windColor(speedKmh), palette);
}

export function waveHeightTint(heightM: number | null, palette?: StationPalette): string {
  if (heightM === null || !Number.isFinite(heightM)) return "var(--card)";
  return readingTint(waveHeightColor(heightM, palette), palette);
}

export function waveAppearance(swell: SwellReading | null, palette?: StationPalette) {
  const heightM = swell?.heightM ?? null;
  const periodS = swell?.periodS ?? null;
  if (heightM === null || !Number.isFinite(heightM) || heightM < 0) {
    return { ink: inkOn(MISSING, WHITE), tint: "var(--card)" };
  }

  // Wave power scales with height² × period. Convert to the height with the same
  // power at 8 seconds so the existing bands stay calibrated at that period.
  const equivalentHeightM =
    periodS !== null && Number.isFinite(periodS) && periodS > 0
      ? heightM * Math.sqrt(periodS / REFERENCE_WAVE_PERIOD_S)
      : heightM;
  const color = waveHeightColor(equivalentHeightM, palette);
  return { ink: readingInk(color, palette), tint: readingTint(color, palette) };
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
