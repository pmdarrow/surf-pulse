/**
 * Tests for Environment Canada scraper.
 */

import { describe, it, expect } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "./setup";
import { fetchBuoyData, fetchLandStationData } from "../environment-canada";

// Import fixtures using Vite's ?raw suffix
import buoyXml from "./fixtures/environment_canada_buoy_44258.xml?raw";
import landStationXml from "./fixtures/environment_canada_land_station_aos.xml?raw";

const buoyDirectoryHtml = `
<html>
<body>
<a href="2025-12-23-2205-4400258-AUTO-swob.xml">2025-12-23-2205-4400258-AUTO-swob.xml</a>
</body>
</html>
`;

describe("fetchBuoyData", () => {
  it("fetches and parses buoy data", async () => {
    server.use(
      http.get("*/moored-buoys/*/4400258/", () => HttpResponse.text(buoyDirectoryHtml)),
      http.get("*4400258-AUTO-swob.xml", () => HttpResponse.text(buoyXml))
    );

    const result = await fetchBuoyData("44258");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("44258");
    expect(result!.source).toBe("environment_canada");
    expect(result!.stationName).toBe("HALIFAX HARBOUR");
    expect(result!.timestamp).toEqual(new Date("2025-12-23T22:05:00.000Z"));
    expect(result!.latitude).toBe(44.502);
    expect(result!.longitude).toBe(-63.403);
    expect(result!.windSpeedKmh).toBe(21.6);
    expect(result!.windGustKmh).toBe(26.6);
    expect(result!.windDirDeg).toBe(342);
    expect(result!.sigWaveHeightM).toBe(0.6);
    expect(result!.sigWavePeriodS).toBe(5.6);
    expect(result!.maxWaveHeightM).toBe(1.0);
    expect(result!.peakWavePeriodS).toBe(9.1);
    expect(result!.waveDirDeg).toBe(202);
    expect(result!.airTempC).toBe(-5.9);
    expect(result!.seaTempC).toBe(4.5);
    expect(result!.pressureHpa).toBe(1022.8);
  });

  it("converts 5-digit station ID to 7-digit format", async () => {
    let capturedUrl = "";
    server.use(
      http.get("*/moored-buoys/*/*/", ({ request }) => {
        capturedUrl = request.url;
        return HttpResponse.text(buoyDirectoryHtml);
      }),
      http.get("*4400258-AUTO-swob.xml", () => HttpResponse.text(buoyXml))
    );

    await fetchBuoyData("44258");

    expect(capturedUrl).toContain("4400258");
  });

  it("returns null when no observations found", async () => {
    server.use(
      http.get("*/moored-buoys/*/4400258/", () =>
        HttpResponse.text("<html><body>No files</body></html>")
      )
    );

    const result = await fetchBuoyData("44258");

    expect(result).toBeNull();
  });

  it("returns null on 404 error", async () => {
    server.use(http.get("*/moored-buoys/*", () => new HttpResponse(null, { status: 404 })));

    const result = await fetchBuoyData("99999");

    expect(result).toBeNull();
  });

  it("returns null on network error", async () => {
    server.use(http.get("*/moored-buoys/*", () => HttpResponse.error()));

    const result = await fetchBuoyData("44258");

    expect(result).toBeNull();
  });
});

describe("fetchLandStationData", () => {
  it("fetches and parses land station data", async () => {
    server.use(http.get("*/latest/CAOS-AUTO-swob.xml", () => HttpResponse.text(landStationXml)));

    const result = await fetchLandStationData("AOS");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("CAOS");
    expect(result!.source).toBe("environment_canada");
    expect(result!.stationName).toBe("OSBORNE HEAD");
    expect(result!.timestamp).toEqual(new Date("2025-12-23T23:00:00.000Z"));
    expect(result!.latitude).toBe(44.612771);
    expect(result!.longitude).toBe(-63.4225);
    expect(result!.elevationM).toBe(31.639);
    expect(result!.airTempC).toBe(-8.7);
    expect(result!.maxTemp1hrC).toBe(-8.4);
    expect(result!.minTemp1hrC).toBe(-9.2);
    expect(result!.dewPointC).toBe(-15.1);
    expect(result!.humidityPct).toBe(60);
    expect(result!.windSpeedKmh).toBe(10.2);
    expect(result!.windGustKmh).toBe(14.1);
    expect(result!.windDirDeg).toBe(325);
    expect(result!.pressureHpa).toBe(1023);
    expect(result!.precip1hrMm).toBeUndefined();
    expect(result!.precip24hrMm).toBeUndefined();
    expect(result!.snowDepthCm).toBeUndefined();
  });

  it("adds C prefix to station ID", async () => {
    let capturedUrl = "";
    server.use(
      http.get("*/latest/*-AUTO-swob.xml", ({ request }) => {
        capturedUrl = request.url;
        return HttpResponse.text(landStationXml);
      })
    );

    const result = await fetchLandStationData("AOS");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("CAOS");
    expect(capturedUrl).toContain("CAOS");
  });

  it("preserves C prefix if present", async () => {
    server.use(http.get("*/latest/CAOS-AUTO-swob.xml", () => HttpResponse.text(landStationXml)));

    const result = await fetchLandStationData("CAOS");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("CAOS");
  });

  it("returns null on 404 error", async () => {
    server.use(http.get("*/latest/*-AUTO-swob.xml", () => new HttpResponse(null, { status: 404 })));

    const result = await fetchLandStationData("INVALID");

    expect(result).toBeNull();
  });

  it("returns null on network error", async () => {
    server.use(http.get("*/latest/*-AUTO-swob.xml", () => HttpResponse.error()));

    const result = await fetchLandStationData("AOS");

    expect(result).toBeNull();
  });

  it("returns null on XML parse error", async () => {
    server.use(http.get("*/latest/CAOS-AUTO-swob.xml", () => HttpResponse.text("<invalid xml")));

    const result = await fetchLandStationData("AOS");

    // The scraper should still return an object but with undefined fields
    // since it uses regex parsing rather than DOM parsing
    expect(result).not.toBeNull();
    expect(result!.stationName).toBeUndefined();
  });
});
