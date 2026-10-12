/**
 * Tests for NDBC (National Data Buoy Center) scraper.
 */

import { describe, it, expect } from "vitest";
import { http, HttpResponse } from "msw/http";
import { server } from "./setup";
import { fetchBuoyData, listStations } from "../ndbc";

// Import fixtures using Vite's ?raw suffix
import txtDataRaw from "./fixtures/ndbc_44011_txt.txt?raw";
import emptyDataRaw from "./fixtures/ndbc_empty.txt?raw";
import activeStationsRaw from "./fixtures/ndbc_activestations.xml?raw";

describe("fetchBuoyData", () => {
  it("fetches and parses all recent observations", async () => {
    server.use(http.get("*/data/realtime2/44011.txt", () => new HttpResponse(txtDataRaw)));

    const result = await fetchBuoyData("44011");

    expect(result).not.toBeNull();
    // Fixture has 6 data rows, all should be returned
    expect(result).toHaveLength(6);

    // First observation should be the most recent (04:10)
    expect(result![0].stationId).toBe("44011");
    expect(result![0].source).toBe("ndbc");
    expect(result![0].timestamp).toEqual(new Date("2026-01-17T04:10:00Z"));
    expect(result![0].windDirDeg).toBe(260);
    expect(result![0].windSpeedKmh).toBe(36);
    expect(result![0].windGustKmh).toBe(46.8);
    expect(result![0].sigWaveHeightM).toBe(4.8);
    expect(result![0].peakWavePeriodS).toBeUndefined(); // MM at 04:10
    expect(result![0].pressureHpa).toBe(1021.9);

    // Third observation (03:50) should have DPD
    expect(result![2].timestamp).toEqual(new Date("2026-01-17T03:50:00Z"));
    expect(result![2].sigWaveHeightM).toBe(4.0);
    expect(result![2].peakWavePeriodS).toBe(11);
    expect(result![2].meanWavePeriodS).toBe(7.3);
    expect(result![2].waveDirDeg).toBe(222);
    expect(result![2].airTempC).toBe(3.3);
    expect(result![2].seaTempC).toBe(6.7);
    expect(result![2].dewPointC).toBe(-1.3);

    // Last observation should be the oldest (03:20)
    expect(result![5].timestamp).toEqual(new Date("2026-01-17T03:20:00Z"));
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

  it("handles missing values (MM) gracefully", async () => {
    const metWithMM = `#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE
#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft
2026 01 17 02 40 260 11.0 14.0    MM    MM    MM  MM 1020.1   3.4   6.7  -0.8   MM   MM    MM`;

    server.use(http.get("*/data/realtime2/44011.txt", () => new HttpResponse(metWithMM)));

    const result = await fetchBuoyData("44011");

    expect(result).not.toBeNull();
    expect(result).toHaveLength(1);
    // Wave data should be undefined since they were MM
    expect(result![0].sigWaveHeightM).toBeUndefined();
    expect(result![0].peakWavePeriodS).toBeUndefined();
    expect(result![0].meanWavePeriodS).toBeUndefined();
    expect(result![0].waveDirDeg).toBeUndefined();
    // Non-missing values should still be present
    expect(result![0].windDirDeg).toBe(260);
    expect(result![0].pressureHpa).toBe(1020.1);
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
