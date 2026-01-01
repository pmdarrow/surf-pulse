/**
 * User preferences stored in cookies.
 */

export type WindSpeedUnit = "knots" | "mph" | "kmh";
export type WaveHeightUnit = "feet" | "meters";
export type TemperatureUnit = "celsius" | "fahrenheit";
export type Theme = "light" | "dark";

export interface UserPreferences {
  windSpeed: WindSpeedUnit;
  waveHeight: WaveHeightUnit;
  temperature: TemperatureUnit;
  theme: Theme;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  windSpeed: "knots",
  waveHeight: "feet",
  temperature: "celsius",
  theme: "dark",
};

const COOKIE_NAME = "prefs";

/**
 * Parse preferences from a cookie header string.
 */
export function parsePreferences(cookieHeader: string | null): UserPreferences {
  if (!cookieHeader) return DEFAULT_PREFERENCES;

  // Find the prefs cookie
  const match = cookieHeader.match(new RegExp(`${COOKIE_NAME}=([^;]+)`));
  if (!match) return DEFAULT_PREFERENCES;

  try {
    const decoded = decodeURIComponent(match[1]);
    const parsed = JSON.parse(decoded);

    // Validate and merge with defaults
    return {
      windSpeed: isValidWindSpeed(parsed.windSpeed)
        ? parsed.windSpeed
        : DEFAULT_PREFERENCES.windSpeed,
      waveHeight: isValidWaveHeight(parsed.waveHeight)
        ? parsed.waveHeight
        : DEFAULT_PREFERENCES.waveHeight,
      temperature: isValidTemperature(parsed.temperature)
        ? parsed.temperature
        : DEFAULT_PREFERENCES.temperature,
      theme: isValidTheme(parsed.theme) ? parsed.theme : DEFAULT_PREFERENCES.theme,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/**
 * Serialize preferences to a Set-Cookie header value.
 * Uses max-age of ~100 years (effectively never expires).
 */
export function serializePreferences(prefs: UserPreferences): string {
  const value = encodeURIComponent(JSON.stringify(prefs));
  const maxAge = 100 * 365 * 24 * 60 * 60; // ~100 years in seconds
  return `${COOKIE_NAME}=${value}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

/**
 * Set preferences cookie (client-side).
 */
export function setPreferences(prefs: UserPreferences): void {
  document.cookie = serializePreferences(prefs);
}

/**
 * Update a single preference (client-side).
 */
export function updatePreference<K extends keyof UserPreferences>(
  key: K,
  value: UserPreferences[K]
): void {
  const current = parsePreferences(document.cookie);
  setPreferences({ ...current, [key]: value });
}

// Validation helpers
function isValidWindSpeed(value: unknown): value is WindSpeedUnit {
  return value === "knots" || value === "mph" || value === "kmh";
}

function isValidWaveHeight(value: unknown): value is WaveHeightUnit {
  return value === "feet" || value === "meters";
}

function isValidTemperature(value: unknown): value is TemperatureUnit {
  return value === "celsius" || value === "fahrenheit";
}

function isValidTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

/**
 * Apply theme to document (client-side).
 */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(theme);
}

// Unit labels for display
export const WIND_SPEED_LABELS: Record<WindSpeedUnit, string> = {
  knots: "kts",
  mph: "mph",
  kmh: "km/h",
};

export const WAVE_HEIGHT_LABELS: Record<WaveHeightUnit, string> = {
  feet: "ft",
  meters: "m",
};

export const TEMPERATURE_LABELS: Record<TemperatureUnit, string> = {
  celsius: "°C",
  fahrenheit: "°F",
};
