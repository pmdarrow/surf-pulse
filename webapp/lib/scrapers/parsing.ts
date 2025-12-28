/**
 * Shared parsing utilities for all scrapers.
 */

/** String sentinel values that APIs use to indicate missing data */
const MISSING_VALUES = new Set(["MSNG", ""]);

/**
 * Convert value to number, returning undefined for missing values.
 */
export function parseFloat(val: number | string | null | undefined): number | undefined {
  if (val === null || val === undefined || (typeof val === "string" && MISSING_VALUES.has(val))) {
    return undefined;
  }
  const num = Number(val);
  return isNaN(num) ? undefined : num;
}

/**
 * Convert value to integer, returning undefined for missing values.
 */
export function parseInt(val: number | string | null | undefined): number | undefined {
  if (val === null || val === undefined || (typeof val === "string" && MISSING_VALUES.has(val))) {
    return undefined;
  }
  const num = Math.floor(Number(val)); // Handle "330.0" -> 330
  return isNaN(num) ? undefined : num;
}

/**
 * Return string or undefined for missing values.
 */
export function parseStr(val: number | string | null | undefined): string | undefined {
  if (val === null || val === undefined || (typeof val === "string" && MISSING_VALUES.has(val))) {
    return undefined;
  }
  return String(val);
}

/**
 * Parse timestamp to Date in UTC.
 *
 * Handles:
 * - ISO 8601 strings (e.g., "2025-12-23T23:53:01Z")
 * - Unix timestamps in milliseconds (number)
 */
export function parseTimestamp(val: number | string | null | undefined): Date | undefined {
  if (val === null || val === undefined || (typeof val === "string" && MISSING_VALUES.has(val))) {
    return undefined;
  }
  try {
    if (typeof val === "number") {
      return new Date(val);
    }
    const date = new Date(val);
    return isNaN(date.getTime()) ? undefined : date;
  } catch {
    return undefined;
  }
}

// Unit conversions (rounded to 2 decimal places to match source data precision)

/**
 * Convert knots to km/h.
 */
export function knotsToKmh(val: number | undefined): number | undefined {
  return val !== undefined ? Math.round(val * 1.852 * 100) / 100 : undefined;
}

/**
 * Convert m/s to km/h.
 */
export function msToKmh(val: number | undefined): number | undefined {
  return val !== undefined ? Math.round(val * 3.6 * 100) / 100 : undefined;
}

/**
 * Convert feet to meters.
 */
export function feetToM(val: number | undefined): number | undefined {
  return val !== undefined ? Math.round(val * 0.3048 * 100) / 100 : undefined;
}

/**
 * Convert mm/s to m/s.
 */
export function mmsToMs(val: number | undefined): number | undefined {
  return val !== undefined ? Math.round((val / 1000) * 100) / 100 : undefined;
}
