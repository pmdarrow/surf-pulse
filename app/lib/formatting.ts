/**
 * Unit conversion and formatting utilities.
 */

import { CANDHIS_STATION } from "@scrapers/candhis";
import { neracoosStationUrl } from "@scrapers/neracoos";
import type { WindSpeedUnit, WaveHeightUnit, TemperatureUnit, TimeFormat } from "./preferences";
import { localDate } from "./view-date";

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

/** The clock options for a time format: "5:05 PM" for 12-hour, "17:05" for 24-hour. */
export function clockOptions(timeFormat: TimeFormat): Intl.DateTimeFormatOptions {
  return { hour: "numeric", minute: "2-digit", hourCycle: timeFormat === "24h" ? "h23" : "h12" };
}

export function formatTime(
  timestamp: string,
  timeZone?: string,
  timeFormat: TimeFormat = "12h"
): string {
  return new Date(timestamp).toLocaleTimeString("en-US", { ...clockOptions(timeFormat), timeZone });
}

/** An hour on a chart's time axis: "5p" and "12a", or "17" and "00". */
export function formatAxisHour(hour: number, timeFormat: TimeFormat = "12h"): string {
  if (timeFormat === "24h") return String(hour).padStart(2, "0");
  return `${hour % 12 || 12}${hour < 12 ? "a" : "p"}`;
}

/**
 * When a station last reported: "Updated at 5:05 PM", or "Updated Mon 5:05 PM" when the
 * reading is from another day than `today` (YYYY-MM-DD in `timeZone`).
 */
export function formatUpdatedAt(
  timestamp: string,
  timeZone: string,
  today: string,
  timeFormat: TimeFormat = "12h"
): string {
  const time = formatTime(timestamp, timeZone, timeFormat);
  if (localDate(new Date(timestamp), timeZone) === today) return `Updated at ${time}`;
  const weekday = new Date(timestamp).toLocaleDateString("en-US", { weekday: "short", timeZone });
  return `Updated ${weekday} ${time}`;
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

/** Credit the originator as well as the service that distributes its readings. */
export function formatSource(source: string, stationId: string): string {
  switch (source) {
    case "environment_canada":
      if (stationId === "CAOS" || stationId === "CAHK") return "DND via ECCC";
      if (stationId === "CYQI" || stationId === "CYQY") return "NAV CANADA via ECCC";
      return "ECCC";
    case "smart_atlantic":
      return stationId === "SmartAtlantic_XEOS_hkb_buoy"
        ? "Xeos Technologies via SmartAtlantic"
        : "Marine Institute via SmartAtlantic";
    case "candhis":
      return "Candhis · DTAM 975 / Cerema";
    case "neracoos":
      return "University of Maine via NERACOOS";
    case "ndbc":
      return "NOAA NDBC";
    case "luna_ocean":
      return "Luna Ocean";
    default:
      return source.replace(/_/g, " ");
  }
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
    case "neracoos":
      return neracoosStationUrl(stationId);
    default:
      return null;
  }
}
