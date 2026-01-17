/**
 * Tests for NDBC (National Data Buoy Center) scraper.
 */

import { describe, it, expect } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "./setup";
import { fetchBuoyData, listStations } from "../ndbc";

// Import fixtures using Vite's ?raw suffix
import txtDataRaw from "./fixtures/ndbc_44011_txt.txt?raw";
import emptyDataRaw from "./fixtures/ndbc_empty.txt?raw";
import activeStationsRaw from "./fixtures/ndbc_activestations.xml?raw";

describe("fetchBuoyData", () => {
  it("fetches and parses met data, preferring rows with DPD present", async () => {
    server.use(http.get("*/data/realtime2/44011.txt", () => new HttpResponse(txtDataRaw)));

    const result = await fetchBuoyData("44011");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("44011");
    expect(result!.source).toBe("ndbc");
    // Should pick row at 03:50 (first row with DPD present), not 04:10
    expect(result!.timestamp).toEqual(new Date("2026-01-17T03:50:00Z"));

    // Wind data from met file
    expect(result!.windDirDeg).toBe(260);
    // Wind speed converted from m/s to km/h (10.0 * 3.6 = 36.0)
    expect(result!.windSpeedKmh).toBe(36);
    // Wind gust converted from m/s to km/h (13.0 * 3.6 = 46.8)
    expect(result!.windGustKmh).toBe(46.8);

    // Wave data - should have DPD since we picked the 03:50 row
    expect(result!.sigWaveHeightM).toBe(4.0);
    expect(result!.peakWavePeriodS).toBe(11);
    expect(result!.meanWavePeriodS).toBe(7.3);
    expect(result!.waveDirDeg).toBe(222);

    // Atmospheric data from met file
    expect(result!.pressureHpa).toBe(1021.7);
    expect(result!.airTempC).toBe(3.3);
    expect(result!.seaTempC).toBe(6.7);
    expect(result!.dewPointC).toBe(-1.3);
  });

  it("returns null when no data rows in met file", async () => {
    server.use(http.get("*/data/realtime2/44011.txt", () => new HttpResponse(emptyDataRaw)));

    const result = await fetchBuoyData("44011");

    expect(result).toBeNull();
  });

  it("returns null on 404 error", async () => {
    server.use(
      http.get("*/data/realtime2/invalid.txt", () => new HttpResponse(null, { status: 404 }))
    );

    const result = await fetchBuoyData("invalid");

    expect(result).toBeNull();
  });

  it("returns null on network error", async () => {
    server.use(http.get("*/data/realtime2/*", () => HttpResponse.error()));

    const result = await fetchBuoyData("44011");

    expect(result).toBeNull();
  });

  it("falls back to most recent row if no DPD found within limit", async () => {
    // All rows have DPD = MM
    const allMissingDpd = `#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft
2026 01 17 04 10 260 10.0 13.0   4.8    MM   7.9 240 1021.9   3.4   6.7  -1.4   MM   MM    MM
2026 01 17 04 00 260 10.0 13.0    MM    MM    MM  MM 1021.8   3.4   6.7  -1.5   MM   MM    MM
2026 01 17 03 40 260 10.0 13.0   4.0    MM   7.3 222 1021.4   3.3   6.7  -1.4   MM   MM    MM`;

    server.use(http.get("*/data/realtime2/44011.txt", () => new HttpResponse(allMissingDpd)));

    const result = await fetchBuoyData("44011");

    expect(result).not.toBeNull();
    // Should fall back to first row (04:10) since no DPD found
    expect(result!.timestamp).toEqual(new Date("2026-01-17T04:10:00Z"));
    expect(result!.sigWaveHeightM).toBe(4.8);
    expect(result!.peakWavePeriodS).toBeUndefined(); // Still MM
    expect(result!.meanWavePeriodS).toBe(7.9);
  });

  it("handles missing values (MM) gracefully", async () => {
    const metWithMM = `#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft
2026 01 17 02 40 260 11.0 14.0    MM    MM    MM  MM 1020.1   3.4   6.7  -0.8   MM   MM    MM`;

    server.use(http.get("*/data/realtime2/44011.txt", () => new HttpResponse(metWithMM)));

    const result = await fetchBuoyData("44011");

    expect(result).not.toBeNull();
    // Wave data should be undefined since they were MM
    expect(result!.sigWaveHeightM).toBeUndefined();
    expect(result!.peakWavePeriodS).toBeUndefined();
    expect(result!.meanWavePeriodS).toBeUndefined();
    expect(result!.waveDirDeg).toBeUndefined();
    // Non-missing values should still be present
    expect(result!.windDirDeg).toBe(260);
    expect(result!.pressureHpa).toBe(1020.1);
  });
});

describe("listStations", () => {
  it("lists all stations from activestations.xml", async () => {
    server.use(http.get("*/activestations.xml", () => new HttpResponse(activeStationsRaw)));

    const result = await listStations();

    expect(result).toHaveLength(5);

    // Check Georges Bank buoy
    const georges = result.find((s) => s.stationId === "44011");
    expect(georges).toBeDefined();
    expect(georges!.source).toBe("ndbc");
    expect(georges!.stationName).toBe("GEORGES BANK - 170 NM East of Hyannis, MA");
    expect(georges!.latitude).toBe(41.111);
    expect(georges!.longitude).toBe(-66.618);
    expect(georges!.stationType).toBe("buoy");
    expect(georges!.isActive).toBe(true);

    // Check land station
    const buzzards = result.find((s) => s.stationId === "BZBM3");
    expect(buzzards).toBeDefined();
    expect(buzzards!.stationType).toBe("land");

    // Check DART buoy
    const dart = result.find((s) => s.stationId === "21413");
    expect(dart).toBeDefined();
    expect(dart!.stationType).toBe("buoy");
  });

  it("filters buoys only", async () => {
    server.use(http.get("*/activestations.xml", () => new HttpResponse(activeStationsRaw)));

    const result = await listStations({ buoysOnly: true });

    // Should only include buoy types (buoy, dart), not fixed
    expect(result).toHaveLength(4);
    expect(result.find((s) => s.stationId === "BZBM3")).toBeUndefined();
    expect(result.every((s) => s.stationType === "buoy")).toBe(true);
  });

  it("filters stations with met data", async () => {
    server.use(http.get("*/activestations.xml", () => new HttpResponse(activeStationsRaw)));

    const result = await listStations({ withMetData: true });

    // Should only include stations with met="y"
    expect(result).toHaveLength(4);
    // DART buoy 21413 has met="n"
    expect(result.find((s) => s.stationId === "21413")).toBeUndefined();
  });

  it("combines filters", async () => {
    server.use(http.get("*/activestations.xml", () => new HttpResponse(activeStationsRaw)));

    const result = await listStations({ buoysOnly: true, withMetData: true });

    // Should only include buoys with met data
    expect(result).toHaveLength(3);
    expect(result.find((s) => s.stationId === "BZBM3")).toBeUndefined(); // land station
    expect(result.find((s) => s.stationId === "21413")).toBeUndefined(); // no met data
  });

  it("returns empty list on network error", async () => {
    server.use(http.get("*/activestations.xml", () => HttpResponse.error()));

    const result = await listStations();

    expect(result).toEqual([]);
  });

  it("returns empty list on 404", async () => {
    server.use(http.get("*/activestations.xml", () => new HttpResponse(null, { status: 404 })));

    const result = await listStations();

    expect(result).toEqual([]);
  });
});
