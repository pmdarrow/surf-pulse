import { describe, it, expect } from "vitest";
import {
  kmhToKnots,
  kmhToMph,
  convertWindSpeed,
  mToFeet,
  convertWaveHeight,
  celsiusToFahrenheit,
  convertTemperature,
  degToCardinal,
  formatDir,
  formatDegrees,
  formatUpdatedAt,
  formatTime,
  formatAxisHour,
  toTitleCase,
  formatSource,
  getStationUrl,
} from "../formatting";

describe("kmhToKnots", () => {
  it("converts km/h to knots", () => {
    expect(kmhToKnots(18.52)).toBe(10);
    expect(kmhToKnots(37.04)).toBe(20);
  });

  it("returns null for null input", () => {
    expect(kmhToKnots(null)).toBeNull();
  });

  it("rounds to one decimal place", () => {
    expect(kmhToKnots(10)).toBe(5.4);
  });
});

describe("kmhToMph", () => {
  it("converts km/h to mph", () => {
    expect(kmhToMph(16.0934)).toBe(10);
    expect(kmhToMph(32.1868)).toBe(20);
  });

  it("returns null for null input", () => {
    expect(kmhToMph(null)).toBeNull();
  });

  it("rounds to one decimal place", () => {
    expect(kmhToMph(10)).toBe(6.2);
  });
});

describe("convertWindSpeed", () => {
  it("converts to knots", () => {
    expect(convertWindSpeed(18.52, "knots")).toBe(10);
  });

  it("converts to mph", () => {
    expect(convertWindSpeed(16.0934, "mph")).toBe(10);
  });

  it("keeps kmh with rounding", () => {
    expect(convertWindSpeed(10.555, "kmh")).toBe(10.6);
  });

  it("returns null for null input", () => {
    expect(convertWindSpeed(null, "knots")).toBeNull();
    expect(convertWindSpeed(null, "mph")).toBeNull();
    expect(convertWindSpeed(null, "kmh")).toBeNull();
  });
});

describe("mToFeet", () => {
  it("converts meters to feet", () => {
    expect(mToFeet(0.3048)).toBe(1);
    expect(mToFeet(1)).toBe(3.3);
    expect(mToFeet(3.048)).toBe(10);
  });

  it("returns null for null input", () => {
    expect(mToFeet(null)).toBeNull();
  });
});

describe("convertWaveHeight", () => {
  it("converts to feet", () => {
    expect(convertWaveHeight(1, "feet")).toBe(3.3);
  });

  it("keeps meters with rounding", () => {
    expect(convertWaveHeight(1.555, "meters")).toBe(1.6);
  });

  it("returns null for null input", () => {
    expect(convertWaveHeight(null, "feet")).toBeNull();
    expect(convertWaveHeight(null, "meters")).toBeNull();
  });
});

describe("celsiusToFahrenheit", () => {
  it("converts celsius to fahrenheit", () => {
    expect(celsiusToFahrenheit(0)).toBe(32);
    expect(celsiusToFahrenheit(100)).toBe(212);
    expect(celsiusToFahrenheit(-40)).toBe(-40); // Same in both scales
  });

  it("returns null for null input", () => {
    expect(celsiusToFahrenheit(null)).toBeNull();
  });

  it("rounds to one decimal place", () => {
    expect(celsiusToFahrenheit(20)).toBe(68);
    expect(celsiusToFahrenheit(21)).toBe(69.8);
  });
});

describe("convertTemperature", () => {
  it("converts to fahrenheit", () => {
    expect(convertTemperature(0, "fahrenheit")).toBe(32);
  });

  it("keeps celsius with rounding", () => {
    expect(convertTemperature(20.555, "celsius")).toBe(20.6);
  });

  it("returns null for null input", () => {
    expect(convertTemperature(null, "celsius")).toBeNull();
    expect(convertTemperature(null, "fahrenheit")).toBeNull();
  });
});

describe("degToCardinal", () => {
  it("returns null for null input", () => {
    expect(degToCardinal(null)).toBeNull();
  });

  it("converts cardinal directions", () => {
    expect(degToCardinal(0)).toBe("N");
    expect(degToCardinal(90)).toBe("E");
    expect(degToCardinal(180)).toBe("S");
    expect(degToCardinal(270)).toBe("W");
  });

  it("converts intercardinal directions", () => {
    expect(degToCardinal(45)).toBe("NE");
    expect(degToCardinal(135)).toBe("SE");
    expect(degToCardinal(225)).toBe("SW");
    expect(degToCardinal(315)).toBe("NW");
  });

  it("handles values at boundaries", () => {
    expect(degToCardinal(11)).toBe("N");
    expect(degToCardinal(12)).toBe("NNE");
    expect(degToCardinal(22)).toBe("NNE");
    expect(degToCardinal(34)).toBe("NE");
  });

  it("handles values >= 360", () => {
    expect(degToCardinal(360)).toBe("N");
    expect(degToCardinal(450)).toBe("E");
    expect(degToCardinal(720)).toBe("N");
  });
});

describe("formatDir", () => {
  it("returns em dash for null", () => {
    expect(formatDir(null)).toBe("—");
  });

  it("formats direction as cardinal only", () => {
    expect(formatDir(0)).toBe("N");
    expect(formatDir(90)).toBe("E");
    expect(formatDir(45)).toBe("NE");
  });
});

describe("formatDegrees", () => {
  it("returns em dash for null", () => {
    expect(formatDegrees(null)).toBe("—");
  });

  it("formats degrees with degree symbol", () => {
    expect(formatDegrees(0)).toBe("0°");
    expect(formatDegrees(90)).toBe("90°");
    expect(formatDegrees(45)).toBe("45°");
  });

  it("rounds degrees", () => {
    expect(formatDegrees(45.7)).toBe("46°");
  });
});

describe("formatUpdatedAt", () => {
  const zone = "America/Halifax";

  it("gives the time for a reading from today", () => {
    expect(formatUpdatedAt("2026-04-25T15:16:00.000Z", zone, "2026-04-25")).toBe(
      "Updated at 12:16 PM"
    );
  });

  it("adds the weekday for a reading from another day", () => {
    expect(formatUpdatedAt("2026-04-24T23:05:00.000Z", zone, "2026-04-25")).toBe(
      "Updated Fri 8:05 PM"
    );
  });

  it("uses the visitor's day, not UTC's", () => {
    // 1:30 AM UTC on the 25th is still the evening of the 24th in Halifax.
    expect(formatUpdatedAt("2026-04-25T01:30:00.000Z", zone, "2026-04-24")).toBe(
      "Updated at 10:30 PM"
    );
  });

  it("can give the time on a 24-hour clock", () => {
    expect(formatUpdatedAt("2026-04-24T23:05:00.000Z", zone, "2026-04-25", "24h")).toBe(
      "Updated Fri 20:05"
    );
  });
});

describe("formatTime", () => {
  const zone = "America/Halifax";

  it("uses a 12-hour clock by default", () => {
    expect(formatTime("2026-04-25T15:16:00.000Z", zone)).toBe("12:16 PM");
  });

  it("uses a 24-hour clock when asked, with midnight as 00", () => {
    expect(formatTime("2026-04-25T20:05:00.000Z", zone, "24h")).toBe("17:05");
    expect(formatTime("2026-04-25T03:05:00.000Z", zone, "24h")).toBe("00:05");
  });
});

describe("formatAxisHour", () => {
  it("gives short 12-hour labels by default", () => {
    expect(formatAxisHour(0)).toBe("12a");
    expect(formatAxisHour(9)).toBe("9a");
    expect(formatAxisHour(12)).toBe("12p");
    expect(formatAxisHour(17)).toBe("5p");
  });

  it("gives two-digit hours on a 24-hour clock", () => {
    expect(formatAxisHour(0, "24h")).toBe("00");
    expect(formatAxisHour(9, "24h")).toBe("09");
    expect(formatAxisHour(17, "24h")).toBe("17");
  });
});

describe("toTitleCase", () => {
  it("converts to title case", () => {
    expect(toTitleCase("hello world")).toBe("Hello World");
    expect(toTitleCase("HELLO WORLD")).toBe("Hello World");
    expect(toTitleCase("hElLo WoRlD")).toBe("Hello World");
  });

  it("handles single words", () => {
    expect(toTitleCase("hello")).toBe("Hello");
    expect(toTitleCase("HELLO")).toBe("Hello");
  });

  it("handles empty string", () => {
    expect(toTitleCase("")).toBe("");
  });
});

describe("formatSource", () => {
  it.each([
    ["environment_canada", "44258", "ECCC"],
    ["environment_canada", "CWWE", "ECCC"],
    ["environment_canada", "CAOS", "DND via ECCC"],
    ["environment_canada", "CAHK", "DND via ECCC"],
    ["environment_canada", "CYQI", "NAV CANADA via ECCC"],
    ["environment_canada", "CYQY", "NAV CANADA via ECCC"],
    ["smart_atlantic", "SmartAtlantic_XEOS_hkb_buoy", "Xeos Technologies via SmartAtlantic"],
    ["smart_atlantic", "SMA_st_johns", "Marine Institute via SmartAtlantic"],
    ["smart_atlantic", "SMA_Holyrood_Buoy2", "Marine Institute via SmartAtlantic"],
    ["smart_atlantic", "SMA_MAMKA_Buoy", "Marine Institute via SmartAtlantic"],
    ["neracoos", "I01", "University of Maine via NERACOOS"],
    ["candhis", "97501", "Candhis · DTAM 975 / Cerema"],
    ["ndbc", "44011", "NOAA NDBC"],
    ["luna_ocean", "SPOT-1285", "Luna Ocean"],
  ])("credits the provider of %s station %s", (source, stationId, credit) => {
    expect(formatSource(source, stationId)).toBe(credit);
  });

  it("falls back to replacing underscores for unknown sources", () => {
    expect(formatSource("some_other_source", "test")).toBe("some other source");
  });
});

describe("getStationUrl", () => {
  it.each([
    ["44258", "44258"],
    ["4400488", "44488"],
    ["4400489", "44489"],
  ])("uses the public buoy ID for Environment Canada station %s", (stationId, publicId) => {
    expect(getStationUrl("environment_canada", stationId)).toBe(
      `https://www.weather.gc.ca/marine/weatherConditions-24hrObsHistory_e.html?mapID=15&siteID=06000&stationID=${publicId}`
    );
  });

  it("returns Environment Canada land station URL", () => {
    expect(getStationUrl("environment_canada", "CAOS")).toBe(
      "https://weather.gc.ca/past_conditions/index_e.html?station=aos"
    );
  });

  it("returns null for Smart Atlantic (URLs come from station webUrl field)", () => {
    expect(getStationUrl("smart_atlantic", "SMA_halifax")).toBeNull();
  });

  it("returns NDBC URL", () => {
    expect(getStationUrl("ndbc", "44011")).toBe(
      "https://www.ndbc.noaa.gov/station_page.php?station=44011"
    );
  });

  it("returns null for unknown sources", () => {
    expect(getStationUrl("luna_ocean", "test")).toBeNull();
    expect(getStationUrl("unknown", "test")).toBeNull();
  });
});
