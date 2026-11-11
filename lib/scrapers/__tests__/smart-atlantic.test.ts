/**
 * Tests for Smart Atlantic scraper.
 */

import { describe, it, expect } from "vitest";
import { http, HttpResponse } from "msw/http";
import { server } from "./setup";
import { fetchStationData, listStations } from "../smart-atlantic";
import { hasAnyData } from "@/jobs/scrape-observations";

// Import fixtures using Vite's ?raw suffix
import halifaxJsonRaw from "./fixtures/smart_atlantic_halifax.json?raw";
import emptyJsonRaw from "./fixtures/smart_atlantic_empty.json?raw";
import infoJsonRaw from "./fixtures/smart_atlantic_info.json?raw";

const halifaxJson = JSON.parse(halifaxJsonRaw) as object;
const emptyJson = JSON.parse(emptyJsonRaw) as object;
const infoJson = JSON.parse(infoJsonRaw) as object;

/** Column names shared by the halifax fixture, used to build multi-row responses. */
const COLUMN_NAMES = [
  "station_name",
  "time",
  "longitude",
  "latitude",
  "wind_spd_avg",
  "wind_spd_max",
  "wind_dir_avg",
  "air_temp_avg",
  "air_pressure_avg",
  "surface_temp_avg",
  "wave_ht_max",
  "wave_ht_sig",
  "wave_dir_avg",
  "wave_spread_avg",
  "wave_period_max",
  "curr_spd_avg",
  "curr_dir_avg",
  "wind_chill",
];

/** A normal row with valid data (matches the halifax fixture). */
const GOOD_ROW = [
  "smb_halifax",
  "2025-12-23T23:53:01Z",
  -63.544,
  44.556,
  8.5,
  12.3,
  315,
  2.1,
  1015.2,
  6.8,
  1.8,
  1.2,
  135,
  45,
  8.5,
  250,
  180,
  -2.5,
];

/** A row with a valid timestamp but all measurement fields null (the 7:53 scenario). */
const ALL_NULL_ROW = [
  "smb_halifax",
  "2025-12-23T23:23:11Z",
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
];

function buildResponse(rows: unknown[][]) {
  return { table: { columnNames: COLUMN_NAMES, rows } };
}

// Fixture for allDatasets with extended metadata
const datasetsWithMetadataJson = {
  table: {
    columnNames: [
      "datasetID",
      "title",
      "infoUrl",
      "minLongitude",
      "maxLongitude",
      "minLatitude",
      "maxLatitude",
    ],
    rows: [
      ["allDatasets", "All Datasets", null, null, null, null, null],
      [
        "SMA_halifax",
        "Halifax (Herring Cove) Buoy",
        "https://www.smartatlantic.ca/station_alt.html?id=halifax",
        -63.6,
        -63.5,
        44.5,
        44.6,
      ],
      [
        "SMA_st_johns",
        "St. John's Harbour Buoy",
        "https://www.smartatlantic.ca/station_alt.html?id=stjohns",
        -52.8,
        -52.7,
        47.5,
        47.6,
      ],
      [
        "SMA_pier_wharf",
        "Halifax Pier 21 Wharf",
        "https://www.smartatlantic.ca/station_alt.html?id=halifax_pier21",
        -63.55,
        -63.55,
        44.64,
        44.64,
      ],
      [
        "SmartAtlantic_XEOS_hkb_buoy",
        "XEOS HKB Buoy Wave Sensor",
        "https://www.smartatlantic.ca/station_alt.html?id=halifax_hk4",
        -63.5427,
        -63.5427,
        44.5973,
        44.5973,
      ],
      ["other_dataset", "Other Dataset", null, -70, -60, 40, 50],
    ],
  },
};

describe("fetchStationData", () => {
  it("imports HKB's wave data under its full ID and converts its true toward bearing", async () => {
    const dataset = "SmartAtlantic_XEOS_hkb_buoy";
    const fields = [
      "time",
      "latitude",
      "longitude",
      "wave_ht_sig",
      "wave_period_max",
      "sea_surface_wave_mean_period",
      "wave_dir_avg",
    ];
    server.use(
      http.get(`*/erddap/info/${dataset}/index.json`, () =>
        HttpResponse.json({
          table: {
            rows: [
              ...fields.map((field) => ["variable", field]),
              ["attribute", "wave_dir_avg", "bearing", "String", "true"],
              [
                "attribute",
                "wave_dir_avg",
                "standard_name",
                "String",
                "sea_surface_wave_to_direction",
              ],
            ],
          },
        })
      ),
      http.get(`*/erddap/tabledap/${dataset}.json*`, () =>
        HttpResponse.json({
          table: {
            columnNames: fields,
            rows: [["2026-11-11T21:23:00Z", 44.5973, -63.5427, 0.2, 5.11, 3.55, 163]],
          },
        })
      )
    );

    const result = await fetchStationData(dataset);

    expect(result).toHaveLength(1);
    expect(result?.[0]).toMatchObject({
      source: "smart_atlantic",
      stationId: dataset,
      sigWaveHeightM: 0.2,
      peakWavePeriodS: 5.11,
      meanWavePeriodS: 3.55,
      waveDirDeg: 343,
    });
    expect(result?.[0].windSpeedKmh).toBeUndefined();
    expect(result?.[0].maxWavePeriodS).toBeUndefined();
  });

  it("fetches and parses data", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () => HttpResponse.json(halifaxJson))
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result).toHaveLength(1);
    const obs = result![0];
    expect(obs.stationId).toBe("SMA_halifax");
    expect(obs.source).toBe("smart_atlantic");
    expect(obs.timestamp).toEqual(new Date("2025-12-23T23:53:01Z"));
    // Wind speed converted from m/s to km/h (8.5 * 3.6 = 30.6)
    expect(obs.windSpeedKmh).toBe(30.6);
    // Wind gust converted from m/s to km/h (12.3 * 3.6 = 44.28)
    expect(obs.windGustKmh).toBe(44.28);
    // Wind direction is magnetic converted to true (315 - ~17 declination)
    expect(obs.windDirDeg).toBe(298);
    expect(obs.airTempC).toBe(2.1);
    expect(obs.pressureHpa).toBe(1015.2);
    expect(obs.seaTempC).toBe(6.8);
    expect(obs.sigWaveHeightM).toBe(1.2);
    expect(obs.maxWaveHeightM).toBe(1.8);
    expect(obs.maxWavePeriodS).toBe(8.5);
    // Wave direction is magnetic converted to true (135 - ~17 declination)
    expect(obs.waveDirDeg).toBe(118);
    expect(obs.waveSpreadDeg).toBe(45);
    // Current speed converted from mm/s to m/s (250 / 1000 = 0.25)
    expect(obs.currentSpeedMs).toBe(0.25);
    // Current direction is magnetic converted to true (180 - ~17 declination)
    expect(obs.currentDirDeg).toBe(163);
    expect(obs.windChillC).toBe(-2.5);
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
    expect(result![0].stationId).toBe("SMA_halifax");
    expect(capturedUrl).toContain("SMA_halifax");
  });

  it("preserves SMA_ prefix if present", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () => HttpResponse.json(halifaxJson))
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result![0].stationId).toBe("SMA_halifax");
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

  it("returns multiple observations from a multi-row response", async () => {
    const secondRow = [...GOOD_ROW];
    secondRow[1] = "2025-12-23T23:23:01Z";
    secondRow[4] = 6.2; // different wind speed

    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () =>
        HttpResponse.json(buildResponse([secondRow, GOOD_ROW]))
      )
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result).toHaveLength(2);
    expect(result![0].timestamp).toEqual(new Date("2025-12-23T23:23:01Z"));
    expect(result![0].windSpeedKmh).toBe(22.32); // 6.2 * 3.6
    expect(result![1].timestamp).toEqual(new Date("2025-12-23T23:53:01Z"));
    expect(result![1].windSpeedKmh).toBe(30.6); // 8.5 * 3.6
  });

  it("returns observation with all-null data fields when buoy sends empty readings", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () =>
        HttpResponse.json(buildResponse([ALL_NULL_ROW]))
      )
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result).toHaveLength(1);
    const obs = result![0];
    expect(obs.stationId).toBe("SMA_halifax");
    expect(obs.timestamp).toEqual(new Date("2025-12-23T23:23:11Z"));
    // All measurement fields should be undefined
    expect(obs.windSpeedKmh).toBeUndefined();
    expect(obs.windGustKmh).toBeUndefined();
    expect(obs.windDirDeg).toBeUndefined();
    expect(obs.sigWaveHeightM).toBeUndefined();
    expect(obs.seaTempC).toBeUndefined();
    expect(obs.airTempC).toBeUndefined();
    expect(obs.pressureHpa).toBeUndefined();
  });

  it("returns mix of good and all-null observations in multi-row response", async () => {
    server.use(
      http.get("*/erddap/info/SMA_halifax/index.json", () => HttpResponse.json(infoJson)),
      http.get("*/erddap/tabledap/SMA_halifax.json*", () =>
        HttpResponse.json(buildResponse([ALL_NULL_ROW, GOOD_ROW]))
      )
    );

    const result = await fetchStationData("SMA_halifax");

    expect(result).not.toBeNull();
    expect(result).toHaveLength(2);

    // First observation: timestamp-only, no data
    expect(result![0].timestamp).toEqual(new Date("2025-12-23T23:23:11Z"));
    expect(result![0].windSpeedKmh).toBeUndefined();
    expect(result![0].sigWaveHeightM).toBeUndefined();

    // Second observation: full data
    expect(result![1].timestamp).toEqual(new Date("2025-12-23T23:53:01Z"));
    expect(result![1].windSpeedKmh).toBe(30.6);
    expect(result![1].sigWaveHeightM).toBe(1.2);
  });
});

describe("hasAnyData", () => {
  it("returns true when observation has at least one data field", () => {
    expect(
      hasAnyData({
        stationId: "SMA_halifax",
        source: "smart_atlantic",
        timestamp: new Date(),
        sigWaveHeightM: 1.2,
      })
    ).toBe(true);
  });

  it("returns false when all data fields are undefined", () => {
    expect(
      hasAnyData({
        stationId: "SMA_halifax",
        source: "smart_atlantic",
        timestamp: new Date(),
      })
    ).toBe(false);
  });

  it("returns false when all data fields are explicitly undefined", () => {
    expect(
      hasAnyData({
        stationId: "SMA_halifax",
        source: "smart_atlantic",
        timestamp: new Date(),
        windSpeedKmh: undefined,
        sigWaveHeightM: undefined,
        seaTempC: undefined,
      })
    ).toBe(false);
  });

  it("returns true when only wind data is present", () => {
    expect(
      hasAnyData({
        stationId: "SMA_halifax",
        source: "smart_atlantic",
        timestamp: new Date(),
        windSpeedKmh: 15.0,
      })
    ).toBe(true);
  });

  it("returns true when a value is zero (not null)", () => {
    expect(
      hasAnyData({
        stationId: "SMA_halifax",
        source: "smart_atlantic",
        timestamp: new Date(),
        sigWaveHeightM: 0,
      })
    ).toBe(true);
  });
});

describe("listStations", () => {
  it("lists SMA stations and HKB with metadata", async () => {
    server.use(
      http.get("*/erddap/tabledap/allDatasets.json*", () =>
        HttpResponse.json(datasetsWithMetadataJson)
      )
    );

    const result = await listStations();

    expect(result).toHaveLength(4);

    // Check Halifax buoy
    const halifax = result.find((s) => s.stationId === "SMA_halifax");
    expect(halifax).toBeDefined();
    expect(halifax!.source).toBe("smart_atlantic");
    expect(halifax!.stationName).toBe("Halifax (Herring Cove) Buoy");
    expect(halifax!.latitude).toBe(44.55);
    expect(halifax!.longitude).toBe(-63.55);
    expect(halifax!.stationType).toBe("buoy");
    expect(halifax!.isActive).toBe(true);
    expect(halifax!.webUrl).toBe("https://www.smartatlantic.ca/station.php?id=halifax");

    // Check St. John's buoy
    const stJohns = result.find((s) => s.stationId === "SMA_st_johns");
    expect(stJohns).toBeDefined();
    expect(stJohns!.stationName).toBe("St. John's Harbour Buoy");
    expect(stJohns!.stationType).toBe("buoy");
    expect(stJohns!.webUrl).toBe("https://www.smartatlantic.ca/station.php?id=stjohns");

    // Check wharf station (should be "land" type)
    const wharf = result.find((s) => s.stationId === "SMA_pier_wharf");
    expect(wharf).toBeDefined();
    expect(wharf!.stationName).toBe("Halifax Pier 21 Wharf");
    expect(wharf!.stationType).toBe("land");
    expect(wharf!.webUrl).toBe("https://www.smartatlantic.ca/station.php?id=halifax_pier21");

    expect(result.find((s) => s.stationId === "SmartAtlantic_XEOS_hkb_buoy")).toMatchObject({
      stationType: "buoy",
      latitude: 44.5973,
      longitude: -63.5427,
      webUrl: "https://www.smartatlantic.ca/station.php?id=halifax_hk4",
    });

    // Unrelated datasets stay excluded.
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
