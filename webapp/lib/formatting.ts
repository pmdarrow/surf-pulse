/**
 * Unit conversion and formatting utilities.
 */

const CARDINAL_DIRECTIONS = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];

export function kmhToKnots(val: number | null): number | null {
  return val !== null ? Math.round((val / 1.852) * 10) / 10 : null;
}

export function mToFeet(val: number | null): number | null {
  return val !== null ? Math.round((val / 0.3048) * 10) / 10 : null;
}

export function degToCardinal(degrees: number | null): string | null {
  if (degrees === null) return null;
  degrees = degrees % 360;
  const index = Math.floor((degrees + 11.25) / 22.5) % 16;
  return CARDINAL_DIRECTIONS[index];
}

export function formatTime(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatDir(degrees: number | null): string {
  if (degrees === null) return "—";
  return `${degToCardinal(degrees)} (${Math.round(degrees)}°)`;
}

export function toTitleCase(str: string): string {
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

export function formatSource(source: string): string {
  const sourceNames: Record<string, string> = {
    environment_canada: "Environment Canada",
    smart_atlantic: "Smart Atlantic",
    luna_ocean: "Luna Ocean",
  };
  return sourceNames[source] ?? source.replace(/_/g, " ");
}

