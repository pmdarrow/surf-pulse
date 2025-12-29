/**
 * Tests for Environment Canada scraper.
 */

import { describe, it, expect } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "./setup";
import {
  fetchBuoyData,
  fetchLandStationData,
  listBuoys,
  listLandStations,
} from "../environment-canada";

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

// GeoJSON fixture for marine buoys
const marineBuoysGeoJson = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        wmo_id: 44258,
        name_en: "HALIFAX HARBOUR",
        msc_id: "9300400",
      },
      geometry: {
        type: "Point",
        coordinates: [-63.403, 44.502, 0],
      },
    },
    {
      type: "Feature",
      properties: {
        wmo_id: 44251,
        name_en: "EAST SCOTIAN SLOPE",
        msc_id: "9300410",
      },
      geometry: {
        type: "Point",
        coordinates: [-62.0, 42.5, 0],
      },
    },
    {
      // Feature without WMO ID should be skipped
      type: "Feature",
      properties: {
        name_en: "INVALID BUOY",
        msc_id: "9999999",
      },
      geometry: {
        type: "Point",
        coordinates: [-60.0, 45.0],
      },
    },
  ],
  numberMatched: 3,
};

// GeoJSON fixture for land stations
const landStationsGeoJson = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        iata_id: "CAOS",
        name: "OSBORNE HEAD",
        wmo_id: 71324,
        msc_id: "8204190",
        province_territory: "Nova Scotia",
      },
      geometry: {
        type: "Point",
        coordinates: [-63.4225, 44.612771, 31.639],
      },
    },
    {
      type: "Feature",
      properties: {
        iata_id: "CAAW",
        name: "SHEARWATER RCS",
        wmo_id: 71264,
        msc_id: "8205092",
        province_territory: "Nova Scotia",
      },
      geometry: {
        type: "Point",
        coordinates: [-63.515, 44.636, 46.655],
      },
    },
    {
      // Feature without IATA ID should be skipped
      type: "Feature",
      properties: {
        name: "NO ID STATION",
        wmo_id: 99999,
      },
      geometry: {
        type: "Point",
        coordinates: [-60.0, 45.0],
      },
    },
  ],
  numberMatched: 3,
};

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
    expect(result!.timestamp).toEqual(new Date("2025-12-23T22:05:00.000Z"));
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
    expect(result!.timestamp).toEqual(new Date("2025-12-23T23:00:00.000Z"));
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

  it("returns object with undefined fields on XML parse error", async () => {
    server.use(http.get("*/latest/CAOS-AUTO-swob.xml", () => HttpResponse.text("<invalid xml")));

    const result = await fetchLandStationData("AOS");

    // The scraper should still return an object but with undefined fields
    // since it uses regex parsing rather than DOM parsing
    expect(result).not.toBeNull();
    expect(result!.timestamp).toBeUndefined();
  });
});

describe("listBuoys", () => {
  it("lists marine buoys from GeoMet API", async () => {
    server.use(
      http.get("*/collections/swob-marine-stations/items*", () =>
        HttpResponse.json(marineBuoysGeoJson)
      )
    );

    const result = await listBuoys();

    expect(result).toHaveLength(2);

    // Check Halifax Harbour buoy
    const halifax = result.find((s) => s.stationId === "44258");
    expect(halifax).toBeDefined();
    expect(halifax!.source).toBe("environment_canada");
    expect(halifax!.stationName).toBe("HALIFAX HARBOUR");
    expect(halifax!.latitude).toBe(44.502);
    expect(halifax!.longitude).toBe(-63.403);
    expect(halifax!.stationType).toBe("buoy");
    expect(halifax!.isActive).toBe(true);

    // Check East Scotian Slope buoy
    const eastScotian = result.find((s) => s.stationId === "44251");
    expect(eastScotian).toBeDefined();
    expect(eastScotian!.stationName).toBe("EAST SCOTIAN SLOPE");
    expect(eastScotian!.stationType).toBe("buoy");

    // Should skip entry without WMO ID
    expect(result.find((s) => s.stationName === "INVALID BUOY")).toBeUndefined();
  });

  it("returns empty list on network error", async () => {
    server.use(
      http.get("*/collections/swob-marine-stations/items*", () => HttpResponse.error())
    );

    const result = await listBuoys();

    expect(result).toEqual([]);
  });

  it("returns empty list on 404", async () => {
    server.use(
      http.get("*/collections/swob-marine-stations/items*", () =>
        new HttpResponse(null, { status: 404 })
      )
    );

    const result = await listBuoys();

    expect(result).toEqual([]);
  });

  it("handles empty feature collection", async () => {
    server.use(
      http.get("*/collections/swob-marine-stations/items*", () =>
        HttpResponse.json({ type: "FeatureCollection", features: [] })
      )
    );

    const result = await listBuoys();

    expect(result).toEqual([]);
  });
});

describe("listLandStations", () => {
  it("lists land stations from GeoMet API", async () => {
    server.use(
      http.get("*/collections/swob-stations/items*", () => HttpResponse.json(landStationsGeoJson))
    );

    const result = await listLandStations();

    expect(result).toHaveLength(2);

    // Check Osborne Head
    const osborne = result.find((s) => s.stationId === "CAOS");
    expect(osborne).toBeDefined();
    expect(osborne!.source).toBe("environment_canada");
    expect(osborne!.stationName).toBe("OSBORNE HEAD");
    expect(osborne!.latitude).toBe(44.612771);
    expect(osborne!.longitude).toBe(-63.4225);
    expect(osborne!.stationType).toBe("land");
    expect(osborne!.isActive).toBe(true);

    // Check Shearwater
    const shearwater = result.find((s) => s.stationId === "CAAW");
    expect(shearwater).toBeDefined();
    expect(shearwater!.stationName).toBe("SHEARWATER RCS");
    expect(shearwater!.stationType).toBe("land");

    // Should skip entry without IATA ID
    expect(result.find((s) => s.stationName === "NO ID STATION")).toBeUndefined();
  });

  it("returns empty list on network error", async () => {
    server.use(http.get("*/collections/swob-stations/items*", () => HttpResponse.error()));

    const result = await listLandStations();

    expect(result).toEqual([]);
  });

  it("returns empty list on 404", async () => {
    server.use(
      http.get("*/collections/swob-stations/items*", () =>
        new HttpResponse(null, { status: 404 })
      )
    );

    const result = await listLandStations();

    expect(result).toEqual([]);
  });

  it("handles empty feature collection", async () => {
    server.use(
      http.get("*/collections/swob-stations/items*", () =>
        HttpResponse.json({ type: "FeatureCollection", features: [] })
      )
    );

    const result = await listLandStations();

    expect(result).toEqual([]);
  });
});
