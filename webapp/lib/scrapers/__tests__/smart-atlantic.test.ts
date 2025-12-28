/**
 * Tests for Smart Atlantic scraper.
 */

import { describe, it, expect } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "./setup";
import { fetchStationData, listDatasets } from "../smart-atlantic";

// Import fixtures using Vite's ?raw suffix
import halifaxJsonRaw from "./fixtures/smart_atlantic_halifax.json?raw";
import emptyJsonRaw from "./fixtures/smart_atlantic_empty.json?raw";
import datasetsJsonRaw from "./fixtures/smart_atlantic_datasets.json?raw";
import infoJsonRaw from "./fixtures/smart_atlantic_info.json?raw";

const halifaxJson = JSON.parse(halifaxJsonRaw) as object;
const emptyJson = JSON.parse(emptyJsonRaw) as object;
const datasetsJson = JSON.parse(datasetsJsonRaw) as object;
const infoJson = JSON.parse(infoJsonRaw) as object;

describe("fetchStationData", () => {
  it("fetches and parses data", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () => HttpResponse.json(halifaxJson))
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("smb_halifax");
    expect(result!.source).toBe("smart_atlantic");
    expect(result!.stationName).toBe("Halifax Harbour Smart Buoy");
    expect(result!.timestamp).toEqual(new Date("2025-12-23T23:53:01Z"));
    expect(result!.latitude).toBe(44.556);
    expect(result!.longitude).toBe(-63.544);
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
    expect(result!.stationId).toBe("smb_halifax");
    expect(capturedUrl).toContain("SMA_halifax");
  });

  it("preserves SMA_ prefix if present", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () => HttpResponse.json(halifaxJson))
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("smb_halifax");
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

describe("listDatasets", () => {
  it("lists SMA datasets", async () => {
    server.use(
      http.get("*/erddap/tabledap/allDatasets.json*", () => HttpResponse.json(datasetsJson))
    );

    const result = await listDatasets();

    expect(result).toEqual(["SMA_halifax", "SMA_st_johns", "SMA_saint_john"]);
    expect(result).not.toContain("allDatasets");
    expect(result).not.toContain("other_dataset");
  });

  it("returns empty list on network error", async () => {
    server.use(http.get("*/erddap/tabledap/allDatasets.json*", () => HttpResponse.error()));

    const result = await listDatasets();

    expect(result).toEqual([]);
  });

  it("returns empty list on 404", async () => {
    server.use(
      http.get("*/erddap/tabledap/allDatasets.json*", () => new HttpResponse(null, { status: 404 }))
    );

    const result = await listDatasets();

    expect(result).toEqual([]);
  });
});
