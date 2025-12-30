/**
 * Tests for Smart Atlantic scraper.
 */

import { describe, it, expect } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "./setup";
import { fetchStationData, listStations } from "../smart-atlantic";

// Import fixtures using Vite's ?raw suffix
import halifaxJsonRaw from "./fixtures/smart_atlantic_halifax.json?raw";
import emptyJsonRaw from "./fixtures/smart_atlantic_empty.json?raw";
import infoJsonRaw from "./fixtures/smart_atlantic_info.json?raw";

const halifaxJson = JSON.parse(halifaxJsonRaw) as object;
const emptyJson = JSON.parse(emptyJsonRaw) as object;
const infoJson = JSON.parse(infoJsonRaw) as object;

// Fixture for allDatasets with extended metadata
const datasetsWithMetadataJson = {
  table: {
    columnNames: [
      "datasetID",
      "title",
      "minLongitude",
      "maxLongitude",
      "minLatitude",
      "maxLatitude",
    ],
    rows: [
      ["allDatasets", "All Datasets", null, null, null, null],
      ["SMA_halifax", "Halifax (Herring Cove) Buoy", -63.6, -63.5, 44.5, 44.6],
      ["SMA_st_johns", "St. John's Harbour Buoy", -52.8, -52.7, 47.5, 47.6],
      ["SMA_pier_wharf", "Halifax Pier 21 Wharf", -63.55, -63.55, 44.64, 44.64],
      ["other_dataset", "Other Dataset", -70, -60, 40, 50],
    ],
  },
};

describe("fetchStationData", () => {
  it("fetches and parses data", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () => HttpResponse.json(halifaxJson))
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("SMA_halifax");
    expect(result!.source).toBe("smart_atlantic");
    expect(result!.timestamp).toEqual(new Date("2025-12-23T23:53:01Z"));
    // Wind speed converted from m/s to km/h (8.5 * 3.6 = 30.6)
    expect(result!.windSpeedKmh).toBe(30.6);
    // Wind gust converted from m/s to km/h (12.3 * 3.6 = 44.28)
    expect(result!.windGustKmh).toBe(44.28);
    // Wind direction is magnetic converted to true (315 - ~17 declination)
    expect(result!.windDirDeg).toBe(298);
    expect(result!.airTempC).toBe(2.1);
    expect(result!.pressureHpa).toBe(1015.2);
    expect(result!.seaTempC).toBe(6.8);
    expect(result!.sigWaveHeightM).toBe(1.2);
    expect(result!.maxWaveHeightM).toBe(1.8);
    expect(result!.maxWavePeriodS).toBe(8.5);
    // Wave direction is magnetic converted to true (135 - ~17 declination)
    expect(result!.waveDirDeg).toBe(118);
    expect(result!.waveSpreadDeg).toBe(45);
    // Current speed converted from mm/s to m/s (250 / 1000 = 0.25)
    expect(result!.currentSpeedMs).toBe(0.25);
    // Current direction is magnetic converted to true (180 - ~17 declination)
    expect(result!.currentDirDeg).toBe(163);
    expect(result!.windChillC).toBe(-2.5);
  });

  it("adds SMA_ prefix if missing", async () => {
    let capturedUrl = "";
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", ({ request }) => {
        capturedUrl = request.url;
        return HttpResponse.json(halifaxJson);
      })
    );

    const result = await fetchStationData("halifax");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("SMA_halifax");
    expect(capturedUrl).toContain("SMA_halifax");
  });

  it("preserves SMA_ prefix if present", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () => HttpResponse.json(halifaxJson))
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("SMA_halifax");
  });

  it("returns null when no data", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () => HttpResponse.json(emptyJson))
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).toBeNull();
  });

  it("returns null on 404 error", async () => {
    server.use(
      http.get(
        "*/erddap/info/SMA_invalid/index.json",
        () => new HttpResponse(null, { status: 404 })
      )
    );

    const result = await fetchStationData("SMA_invalid");

    expect(result).toBeNull();
  });

  it("returns null on network error", async () => {
    server.use(http.get("*/erddap/info/*", () => HttpResponse.error()));

    const result = await fetchStationData("SMA_halifax");

    expect(result).toBeNull();
  });
});

describe("listStations", () => {
  it("lists SMA stations with metadata", async () => {
    server.use(
      http.get("*/erddap/tabledap/allDatasets.json*", () =>
        HttpResponse.json(datasetsWithMetadataJson)
      )
    );

    const result = await listStations();

    expect(result).toHaveLength(3);

    // Check Halifax buoy
    const halifax = result.find((s) => s.stationId === "SMA_halifax");
    expect(halifax).toBeDefined();
    expect(halifax!.source).toBe("smart_atlantic");
    expect(halifax!.stationName).toBe("Halifax (Herring Cove) Buoy");
    expect(halifax!.latitude).toBe(44.55);
    expect(halifax!.longitude).toBe(-63.55);
    expect(halifax!.stationType).toBe("buoy");
    expect(halifax!.isActive).toBe(true);

    // Check St. John's buoy
    const stJohns = result.find((s) => s.stationId === "SMA_st_johns");
    expect(stJohns).toBeDefined();
    expect(stJohns!.stationName).toBe("St. John's Harbour Buoy");
    expect(stJohns!.stationType).toBe("buoy");

    // Check wharf station (should be "land" type)
    const wharf = result.find((s) => s.stationId === "SMA_pier_wharf");
    expect(wharf).toBeDefined();
    expect(wharf!.stationName).toBe("Halifax Pier 21 Wharf");
    expect(wharf!.stationType).toBe("land");

    // Should not include non-SMA datasets
    expect(result.find((s) => s.stationId === "other_dataset")).toBeUndefined();
    expect(result.find((s) => s.stationId === "allDatasets")).toBeUndefined();
  });

  it("returns empty list on network error", async () => {
    server.use(http.get("*/erddap/tabledap/allDatasets.json*", () => HttpResponse.error()));

    const result = await listStations();

    expect(result).toEqual([]);
  });

  it("returns empty list on 404", async () => {
    server.use(
      http.get("*/erddap/tabledap/allDatasets.json*", () => new HttpResponse(null, { status: 404 }))
    );

    const result = await listStations();

    expect(result).toEqual([]);
  });
});
