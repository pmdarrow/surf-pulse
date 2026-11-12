/**
 * Unit conversion and formatting utilities.
 */

import { CANDHIS_STATION } from "@scrapers/candhis";
import type { WindSpeedUnit, WaveHeightUnit, TemperatureUnit } from "./preferences";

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

// Wind speed conversions (from km/h)
export function kmhToKnots(val: number | null): number | null {
  return val !== null ? Math.round(val * 0.539957 * 10) / 10 : null;
}

export function kmhToMph(val: number | null): number | null {
  return val !== null ? Math.round(val * 0.621371 * 10) / 10 : null;
}

export function convertWindSpeed(val: number | null, unit: WindSpeedUnit): number | null {
  if (val === null) return null;
  switch (unit) {
    case "knots":
      return kmhToKnots(val);
    case "mph":
      return kmhToMph(val);
    case "kmh":
      return Math.round(val * 10) / 10;
  }
}

// Wave height conversions (from meters)
export function mToFeet(val: number | null): number | null {
  return val !== null ? Math.round(val * 3.28084 * 10) / 10 : null;
}

export function convertWaveHeight(val: number | null, unit: WaveHeightUnit): number | null {
  if (val === null) return null;
  switch (unit) {
    case "feet":
      return mToFeet(val);
    case "meters":
      return Math.round(val * 10) / 10;
  }
}

// Temperature conversions (from Celsius)
export function celsiusToFahrenheit(val: number | null): number | null {
  return val !== null ? Math.round((val * 1.8 + 32) * 10) / 10 : null;
}

export function convertTemperature(val: number | null, unit: TemperatureUnit): number | null {
  if (val === null) return null;
  switch (unit) {
    case "celsius":
      return Math.round(val * 10) / 10;
    case "fahrenheit":
      return celsiusToFahrenheit(val);
  }
}

export function degToCardinal(degrees: number | null): string | null {
  if (degrees === null) return null;
  degrees = degrees % 360;
  const index = Math.floor((degrees + 11.25) / 22.5) % 16;
  return CARDINAL_DIRECTIONS[index];
}

export function formatTime(timestamp: string, timeZone?: string): string {
  return new Date(timestamp).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone,
  });
}

export function formatCompactElapsedTime(
  fromTimestamp: string,
  toTimestamp: string,
  { includeMinutes = false }: { includeMinutes?: boolean } = {}
): string | null {
  const fromTime = new Date(fromTimestamp).getTime();
  const toTime = new Date(toTimestamp).getTime();

  if (Number.isNaN(fromTime) || Number.isNaN(toTime)) {
    return null;
  }

  const totalMinutes = Math.max(0, Math.floor((toTime - fromTime) / 1000 / 60));

  if (totalMinutes < 60) {
    return `${totalMinutes}min`;
  }

  const totalHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const minuteSuffix = includeMinutes && minutes > 0 ? ` ${minutes}min` : "";

  if (totalHours < 24) {
    return `${totalHours}hr${minuteSuffix}`;
  }

  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;

  const hourSuffix = hours > 0 ? ` ${hours}hr` : "";
  return `${days}d${hourSuffix}${minuteSuffix}`;
}

export function formatDir(degrees: number | null): string {
  if (degrees === null) return "—";
  return degToCardinal(degrees) ?? "—";
}

export function formatDegrees(degrees: number | null): string {
  if (degrees === null) return "—";
  return `${Math.round(degrees)}°`;
}

export function toTitleCase(str: string): string {
  return str.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

export function formatSource(source: string): string {
  const sourceNames: Record<string, string> = {
    environment_canada: "Environment Canada",
    smart_atlantic: "Smart Atlantic",
    luna_ocean: "Luna Ocean",
    ndbc: "NDBC",
    candhis: "Candhis (Cerema)",
  };
  return sourceNames[source] ?? source.replace(/_/g, " ");
}

export function getStationUrl(source: string, stationId: string): string | null {
  switch (source) {
    case "environment_canada": {
      const isLand = !/^\d+$/.test(stationId);
      if (isLand) {
        const code = stationId.replace(/^C/i, "").toLowerCase();
        return `https://weather.gc.ca/past_conditions/index_e.html?station=${code}`;
      }
      // Public buoy pages use the five-digit WMO ID. The feed inserts two zeros after the prefix.
      const publicId = stationId.replace(/^(\d{2})00(\d{3})$/, "$1$2");
      return `https://www.weather.gc.ca/marine/weatherConditions-24hrObsHistory_e.html?mapID=15&siteID=06000&stationID=${publicId}`;
    }
    case "smart_atlantic":
      // URLs come from the station's webUrl field (populated from ERDDAP infoUrl metadata)
      return null;
    case "ndbc":
      return `https://www.ndbc.noaa.gov/station_page.php?station=${stationId}`;
    case "candhis":
      return stationId === CANDHIS_STATION.stationId ? CANDHIS_STATION.webUrl : null;
    default:
      return null;
  }
}
