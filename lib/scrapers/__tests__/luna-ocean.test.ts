/**
 * Tests for Luna Ocean scraper.
 */

import { describe, it, expect } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "./setup";
import { fetchBuoyData, listStations } from "../luna-ocean";

// Import fixtures using Vite's ?raw suffix
import poiJsonRaw from "./fixtures/luna_ocean_poi.json?raw";
import timeseriesJsonRaw from "./fixtures/luna_ocean_timeseries.json?raw";
import emptyJsonRaw from "./fixtures/luna_ocean_empty.json?raw";

const poiJson = JSON.parse(poiJsonRaw) as object;
const timeseriesJson = JSON.parse(timeseriesJsonRaw) as unknown[];
const emptyJson = JSON.parse(emptyJsonRaw) as unknown[];

describe("fetchBuoyData", () => {
  it("fetches and parses data", async () => {
    server.use(
      http.get("*/api/poi/*", () => HttpResponse.json(poiJson)),
      http.post("*/api/timeseries/waveBuoy", () => HttpResponse.json(timeseriesJson))
    );

    const result = await fetchBuoyData("SPOT-31011C");

    expect(result).not.toBeNull();
    expect(result!.stationId).toBe("SPOT-31011C");
    expect(result!.source).toBe("luna_ocean");
    // Timestamp: 1766540484000 ms -> 2025-12-24T01:41:24 UTC
    expect(result!.timestamp).toEqual(new Date("2025-12-24T01:41:24.000Z"));
    // Wave height converted from feet to meters (1.936 * 0.3048)
    expect(result!.sigWaveHeightM).toBe(0.59);
    expect(result!.peakWavePeriodS).toBe(9.3);
    expect(result!.meanWavePeriodS).toBe(4.8);
    expect(result!.waveDirDeg).toBe(219); // Truncated from 219.531
    // Wind speed converted from knots to km/h (7.76 * 1.852)
    expect(result!.windSpeedKmh).toBe(14.37);
    expect(result!.windDirDeg).toBe(302);
    expect(result!.seaTempC).toBe(4.48);
  });

  it("returns null when buoy not found", async () => {
    server.use(http.get("*/api/poi/*", () => HttpResponse.json(poiJson)));

    const result = await fetchBuoyData("SPOT-INVALID");

    expect(result).toBeNull();
  });

  it("returns null when no timeseries data", async () => {
    server.use(
      http.get("*/api/poi/*", () => HttpResponse.json(poiJson)),
      http.post("*/api/timeseries/waveBuoy", () => HttpResponse.json(emptyJson))
    );

    const result = await fetchBuoyData("SPOT-31011C");

    expect(result).toBeNull();
  });

  it("returns null on POI error", async () => {
    server.use(http.get("*/api/poi/*", () => new HttpResponse(null, { status: 500 })));

    const result = await fetchBuoyData("SPOT-31011C");

    expect(result).toBeNull();
  });

  it("returns null on timeseries error", async () => {
    server.use(
      http.get("*/api/poi/*", () => HttpResponse.json(poiJson)),
      http.post("*/api/timeseries/waveBuoy", () => new HttpResponse(null, { status: 500 }))
    );

    const result = await fetchBuoyData("SPOT-31011C");

    expect(result).toBeNull();
  });

  it("returns null on network error", async () => {
    server.use(http.get("*/api/poi/*", () => HttpResponse.error()));

    const result = await fetchBuoyData("SPOT-31011C");

    expect(result).toBeNull();
  });

  it("uses most recent timestamp when SST reports less frequently", async () => {
    // SST only reports hourly at :24, while waves report at :24 and :54
    // This simulates a :54 reading where SST still has older :24 data
    const timeseriesWithOlderSST = [
      {
        title: "Wave Height",
        series: [
          {
            name: "Significant Wave Height",
            data: [
              [1766538684000, 2.0], // :24 reading
              [1766540484000, 1.9], // :54 reading (30 min later)
            ],
          },
        ],
      },
      {
        title: "Wave Period and Direction",
        series: [
          {
            name: "Peak Period",
            data: [
              [1766538684000, 10.24, 187],
              [1766540484000, 9.3, 219], // :54 reading
            ],
          },
        ],
      },
      {
        title: "Wind Speed and Direction",
        series: [
          { name: "Wind Speed", data: [[1766540484000, 7.76]] },
          { name: "Wind Direction", data: [[1766540484000, 7.76, 302]] },
        ],
      },
      {
        title: "Sea Surface Temperature",
        series: [
          {
            name: "Sea Surface Temperature",
            data: [
              [1766536884000, 4.46], // older :24 reading (1 hour behind)
              [1766538684000, 4.48], // :24 reading (30 min behind wave data)
            ],
          },
        ],
      },
    ];

    server.use(
      http.get("*/api/poi/*", () => HttpResponse.json(poiJson)),
      http.post("*/api/timeseries/waveBuoy", () => HttpResponse.json(timeseriesWithOlderSST))
    );

    const result = await fetchBuoyData("SPOT-31011C");

    expect(result).not.toBeNull();
    // Should use :54 timestamp from wave data (1766540484000), not :24 from SST
    expect(result!.timestamp).toEqual(new Date("2025-12-24T01:41:24.000Z"));
    // SST value should still be captured (from its latest reading)
    expect(result!.seaTempC).toBe(4.48);
  });
});

describe("listStations", () => {
  it("lists spotter buoys", async () => {
    server.use(http.get("*/api/poi/*", () => HttpResponse.json(poiJson)));

    const result = await listStations();

    expect(result).toHaveLength(2);

    // Check Cross Island Buoy
    const crossIsland = result.find((s) => s.stationId === "SPOT-1285");
    expect(crossIsland).toBeDefined();
    expect(crossIsland!.source).toBe("luna_ocean");
    expect(crossIsland!.stationName).toBe("Cross Island Buoy");
    expect(crossIsland!.latitude).toBe(44.2986);
    expect(crossIsland!.longitude).toBe(-64.1264);
    expect(crossIsland!.stationType).toBe("buoy");
    expect(crossIsland!.isActive).toBe(true);

    // Check Wine Harbour Buoy
    const wineHarbour = result.find((s) => s.stationId === "SPOT-31011C");
    expect(wineHarbour).toBeDefined();
    expect(wineHarbour!.stationName).toBe("Wine Harbour Buoy");
    expect(wineHarbour!.latitude).toBe(44.9891983);
    expect(wineHarbour!.longitude).toBe(-61.7655133);
    expect(wineHarbour!.stationType).toBe("buoy");
  });

  it("returns empty list on network error", async () => {
    server.use(http.get("*/api/poi/*", () => HttpResponse.error()));

    const result = await listStations();

    expect(result).toEqual([]);
  });

  it("returns empty list on 404", async () => {
    server.use(http.get("*/api/poi/*", () => new HttpResponse(null, { status: 404 })));

    const result = await listStations();

    expect(result).toEqual([]);
  });
});
