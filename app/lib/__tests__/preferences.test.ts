import { describe, it, expect } from "vitest";
import {
  parsePreferences,
  serializePreferences,
  DEFAULT_PREFERENCES,
  WIND_SPEED_LABELS,
  WAVE_HEIGHT_LABELS,
  TEMPERATURE_LABELS,
} from "../preferences";

describe("parsePreferences", () => {
  it("returns defaults for null cookie header", () => {
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });

  it("returns defaults for empty cookie header", () => {
    expect(parsePreferences("")).toEqual(DEFAULT_PREFERENCES);
  });

  it("returns defaults when prefs cookie is missing", () => {
    expect(parsePreferences("other=value; another=thing")).toEqual(DEFAULT_PREFERENCES);
  });

  it("parses valid preferences", () => {
    const prefs = {
      windSpeed: "mph",
      waveHeight: "meters",
      temperature: "fahrenheit",
      timeFormat: "24h",
    };
    const cookie = `prefs=${encodeURIComponent(JSON.stringify(prefs))}`;

    expect(parsePreferences(cookie)).toEqual(prefs);
  });

  it("parses preferences with other cookies present", () => {
    const prefs = {
      windSpeed: "kmh",
      waveHeight: "feet",
      temperature: "celsius",
      timeFormat: "12h",
    };
    const cookie = `session=abc123; prefs=${encodeURIComponent(JSON.stringify(prefs))}; other=value`;

    expect(parsePreferences(cookie)).toEqual(prefs);
  });

  it("uses defaults for missing preference fields", () => {
    const partial = { windSpeed: "mph" };
    const cookie = `prefs=${encodeURIComponent(JSON.stringify(partial))}`;

    expect(parsePreferences(cookie)).toEqual({
      windSpeed: "mph",
      waveHeight: DEFAULT_PREFERENCES.waveHeight,
      temperature: DEFAULT_PREFERENCES.temperature,
      timeFormat: DEFAULT_PREFERENCES.timeFormat,
    });
  });

  it("uses defaults for invalid windSpeed value", () => {
    const invalid = {
      windSpeed: "invalid",
      waveHeight: "meters",
      temperature: "celsius",
    };
    const cookie = `prefs=${encodeURIComponent(JSON.stringify(invalid))}`;

    expect(parsePreferences(cookie)).toEqual({
      windSpeed: DEFAULT_PREFERENCES.windSpeed,
      waveHeight: "meters",
      temperature: "celsius",
      timeFormat: DEFAULT_PREFERENCES.timeFormat,
    });
  });

  it("uses defaults for invalid waveHeight value", () => {
    const invalid = {
      windSpeed: "knots",
      waveHeight: "cubits",
      temperature: "celsius",
    };
    const cookie = `prefs=${encodeURIComponent(JSON.stringify(invalid))}`;

    expect(parsePreferences(cookie)).toEqual({
      windSpeed: "knots",
      waveHeight: DEFAULT_PREFERENCES.waveHeight,
      temperature: "celsius",
      timeFormat: DEFAULT_PREFERENCES.timeFormat,
    });
  });

  it("uses defaults for invalid temperature value", () => {
    const invalid = {
      windSpeed: "knots",
      waveHeight: "feet",
      temperature: "kelvin",
    };
    const cookie = `prefs=${encodeURIComponent(JSON.stringify(invalid))}`;

    expect(parsePreferences(cookie)).toEqual({
      windSpeed: "knots",
      waveHeight: "feet",
      temperature: DEFAULT_PREFERENCES.temperature,
      timeFormat: DEFAULT_PREFERENCES.timeFormat,
    });
  });

  it("uses the default for an invalid time format", () => {
    const invalid = {
      windSpeed: "knots",
      waveHeight: "feet",
      temperature: "celsius",
      timeFormat: "36h",
    };
    const cookie = `prefs=${encodeURIComponent(JSON.stringify(invalid))}`;

    expect(parsePreferences(cookie).timeFormat).toBe("12h");
  });

  it("keeps a saved 24-hour time format", () => {
    const cookie = `prefs=${encodeURIComponent(JSON.stringify({ timeFormat: "24h" }))}`;
    expect(parsePreferences(cookie).timeFormat).toBe("24h");
  });

  it("returns defaults for malformed JSON", () => {
    const cookie = "prefs=not-valid-json";
    expect(parsePreferences(cookie)).toEqual(DEFAULT_PREFERENCES);
  });

  it("returns defaults for non-object JSON", () => {
    const cookie = `prefs=${encodeURIComponent('"just a string"')}`;
    expect(parsePreferences(cookie)).toEqual(DEFAULT_PREFERENCES);
  });
});

describe("serializePreferences", () => {
  it("serializes preferences to cookie string", () => {
    const prefs = {
      windSpeed: "mph" as const,
      waveHeight: "meters" as const,
      temperature: "fahrenheit" as const,
      timeFormat: "12h" as const,
    };
    const result = serializePreferences(prefs);

    expect(result).toContain("prefs=");
    expect(result).toContain("path=/");
    expect(result).toContain("max-age=");
    expect(result).toContain("SameSite=Lax");
  });

  it("produces URL-encoded JSON value", () => {
    const prefs = {
      windSpeed: "knots" as const,
      waveHeight: "feet" as const,
      temperature: "celsius" as const,
      timeFormat: "24h" as const,
    };
    const result = serializePreferences(prefs);

    // Extract the value between "prefs=" and ";"
    const match = result.match(/prefs=([^;]+)/);
    expect(match).toBeTruthy();

    const decoded = decodeURIComponent(match![1]);
    expect(JSON.parse(decoded)).toEqual(prefs);
  });

  it("roundtrips through parse", () => {
    const prefs = {
      windSpeed: "kmh" as const,
      waveHeight: "meters" as const,
      temperature: "fahrenheit" as const,
      timeFormat: "24h" as const,
    };
    const serialized = serializePreferences(prefs);

    // Extract just the cookie key=value part for parsing
    const cookiePart = serialized.split(";")[0];
    expect(parsePreferences(cookiePart)).toEqual(prefs);
  });
});

describe("DEFAULT_PREFERENCES", () => {
  it("has expected default values", () => {
    expect(DEFAULT_PREFERENCES).toEqual({
      windSpeed: "knots",
      waveHeight: "feet",
      temperature: "celsius",
      timeFormat: "12h",
    });
  });
});

describe("unit labels", () => {
  it("has labels for all wind speed units", () => {
    expect(WIND_SPEED_LABELS.knots).toBe("kts");
    expect(WIND_SPEED_LABELS.mph).toBe("mph");
    expect(WIND_SPEED_LABELS.kmh).toBe("km/h");
  });

  it("has labels for all wave height units", () => {
    expect(WAVE_HEIGHT_LABELS.feet).toBe("ft");
    expect(WAVE_HEIGHT_LABELS.meters).toBe("m");
  });

  it("has labels for all temperature units", () => {
    expect(TEMPERATURE_LABELS.celsius).toBe("°C");
    expect(TEMPERATURE_LABELS.fahrenheit).toBe("°F");
  });
});
