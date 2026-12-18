/**
 * Tests for importing past observations from each source's archive.
 */

import { describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw/http";
import { server } from "./setup";
import { fetchBuoyHistory as fetchEcBuoyHistory, parseClimateHour } from "../environment-canada";
import { fetchBuoyHistory as fetchNdbcHistory } from "../ndbc";
import { CANDHIS_STATION, fetchCandhisHistory } from "../candhis";
import { fillByHour, monthRanges } from "../history";
import { fetchNeracoosHistory, listStations as listNeracoosStations } from "../neracoos";

const OSMC_URL = "https://osmc.noaa.gov/erddap/tabledap/OSMC_flattened.json";

const gzip = (text: string) =>
  new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();

describe("monthRanges", () => {
  it("splits a range at UTC month boundaries", () => {
    expect(
      monthRanges(new Date("2025-01-15T00:00:00Z"), new Date("2025-03-02T00:00:00Z")).map((r) => [
        r.from.toISOString(),
        r.to.toISOString(),
      ])
    ).toEqual([
      ["2025-01-15T00:00:00.000Z", "2025-02-01T00:00:00.000Z"],
      ["2025-02-01T00:00:00.000Z", "2025-03-01T00:00:00.000Z"],
      ["2025-03-01T00:00:00.000Z", "2025-03-02T00:00:00.000Z"],
    ]);
  });
});

describe("fillByHour", () => {
  it("fills only missing readings in the same hour and keeps other hours", () => {
    const at = (time: string) => new Date(`2023-10-01T${time}:00Z`);
    const main = [
      { stationId: "1", source: "ndbc" as const, timestamp: at("00:05"), sigWaveHeightM: 1 },
    ];
    const other = [
      {
        stationId: "1",
        source: "ndbc" as const,
        timestamp: at("00:20"),
        sigWaveHeightM: 2,
        seaTempC: 9,
      },
      { stationId: "1", source: "ndbc" as const, timestamp: at("01:20"), sigWaveHeightM: 3 },
    ];

    expect(fillByHour(main, other)).toEqual([
      { stationId: "1", source: "ndbc", timestamp: at("00:05"), sigWaveHeightM: 1, seaTempC: 9 },
      { stationId: "1", source: "ndbc", timestamp: at("01:20"), sigWaveHeightM: 3 },
    ]);
    expect(main[0]).not.toHaveProperty("seaTempC");
  });
});

describe("NDBC history", () => {
  it("reads yearly archives, clearing missing-value markers and old column names", async () => {
    const yearly = [
      "YYYY MM DD hh  WD WSPD GST  WVHT  DPD  APD MWD  BAR  ATMP  WTMP  DEWP  VIS",
      "1995 03 01 00 191  7.5  8.9  2.50  7.7  6.2 999 1018.9   9.0   4.7 999.0 99.0",
      "1995 03 01 01 999 99.0 99.0 99.00 99.0 99.0 999 9999.0 999.0 999.0 999.0 99.0",
    ].join("\n");
    // Old files have one header line; the parser skips a second, so repeat it as units.
    const text = yearly.replace("\n", "\n#units\n");
    server.use(
      http.get("*/data/historical/stdmet/44011h1995.txt.gz", async () =>
        HttpResponse.arrayBuffer(await gzip(text))
      )
    );

    const result = await fetchNdbcHistory(
      "44011",
      new Date("1995-03-01T00:00:00Z"),
      new Date("1995-03-02T00:00:00Z")
    );

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      timestamp: new Date("1995-03-01T00:00:00Z"),
      windDirDeg: 191,
      windSpeedKmh: 27,
      sigWaveHeightM: 2.5,
      pressureHpa: 1018.9,
      waveDirDeg: undefined,
      dewPointC: undefined,
    });
    expect(result[1]).toMatchObject({ windSpeedKmh: undefined, pressureHpa: undefined });
  });

  it("falls back to monthly files when the year is not archived yet", async () => {
    const month = [
      "#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS  TIDE",
      "#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC   mi    ft",
      "2026 10 01 00 00 313  3.9  4.7  1.10 99.00 99.00 999 1019.3  14.9  15.1  14.0 99.0 99.00",
    ].join("\n");
    server.use(
      http.get("*/data/historical/stdmet/*", () => new HttpResponse(null, { status: 404 })),
      http.get(
        "*/data/stdmet/Oct/44011102026.txt.gz",
        () => new HttpResponse(null, { status: 404 })
      ),
      http.get("*/data/stdmet/Oct/44011.txt", () => new HttpResponse(month))
    );

    const result = await fetchNdbcHistory(
      "44011",
      new Date("2026-10-01T00:00:00Z"),
      new Date("2026-10-02T00:00:00Z")
    );

    expect(result).toEqual([
      expect.objectContaining({
        timestamp: new Date("2026-10-01T00:00:00Z"),
        sigWaveHeightM: 1.1,
        peakWavePeriodS: undefined,
      }),
    ]);
  });
});

describe("Environment Canada history", () => {
  it("reads buoy reports from the archive under the 5-digit WMO ID", async () => {
    let query = "";
    server.use(
      http.get(
        "https://data.cioospacific.ca/erddap/tabledap/ECCC_MSC_BUOYS.json",
        ({ request }) => {
          query = decodeURIComponent(new URL(request.url).search);
          return HttpResponse.json({
            table: {
              columnNames: [
                "time",
                "avg_sig_wave_hgt_pst20mts",
                "max_wave_hgt_pst20mts",
                "pk_wave_pd_pst20mts",
                "avg_pk_wave_dir_pst20mts",
              ],
              rows: [["2025-07-01T00:00:00Z", 1.2, 2.1, 9, 183]],
            },
          });
        }
      )
    );

    const result = await fetchEcBuoyHistory(
      "4400488",
      new Date("2025-07-01T00:00:00Z"),
      new Date("2025-07-02T00:00:00Z")
    );

    expect(query).toContain('wmo_synop_id="44488"');
    expect(result).toEqual([
      expect.objectContaining({
        stationId: "4400488",
        timestamp: new Date("2025-07-01T00:00:00Z"),
        sigWaveHeightM: 1.2,
        waveDirDeg: 183,
      }),
    ]);
  });

  it("falls back to the MEDS archive for months the report archive lacks", async () => {
    let medsQuery = "";
    server.use(
      http.get(OSMC_URL, () => new HttpResponse(null, { status: 404 })),
      http.get(
        "https://data.cioospacific.ca/erddap/tabledap/ECCC_MSC_BUOYS.json",
        () => new HttpResponse(null, { status: 404 })
      ),
      http.get(
        "https://data.cioospacific.ca/erddap/tabledap/DFO_MEDS_BUOYS.json",
        ({ request }) => {
          medsQuery = decodeURIComponent(new URL(request.url).search);
          return HttpResponse.json({
            table: {
              columnNames: [
                "time",
                "Q_FLAG",
                "VCAR",
                "VTPK",
                "VCMX",
                "WDIR",
                "WSPD",
                "GSPD",
                "ATMS",
              ],
              rows: [
                ["2010-07-01T00:20:00Z", 1, 1.67, 10.24, 2.8, 238, 5, 10, 1014.3],
                ["2010-07-01T01:20:00Z", 0, 10000, 10000, null, 190, 2.5, 3, 1008.9],
                ["2010-07-01T02:20:00Z", 4, 9.5, 3, 12, 200, 2, 2.5, 1008],
              ],
            },
          });
        }
      )
    );

    const result = await fetchEcBuoyHistory(
      "44258",
      new Date("2010-07-01T00:00:00Z"),
      new Date("2010-07-02T00:00:00Z")
    );

    expect(medsQuery).toContain('STN_ID="C44258"');
    expect(result[0]).toMatchObject({
      timestamp: new Date("2010-07-01T00:20:00Z"),
      sigWaveHeightM: 1.67,
      peakWavePeriodS: 10.24,
      maxWaveHeightM: 2.8,
      windDirDeg: 238,
      windSpeedKmh: 18,
      windGustKmh: 36,
      pressureHpa: 1014.3,
    });
    // 10000 marks a missing reading; flag 4 marks the waves as wrong.
    expect(result[1].sigWaveHeightM).toBeUndefined();
    expect(result[1].windSpeedKmh).toBe(9);
    expect(result[2].sigWaveHeightM).toBeUndefined();
    expect(result[2].windDirDeg).toBe(200);
  });

  it("fills readings the report archive lacks from MEDS, then OSMC, by hour", async () => {
    let osmcUrl = "";
    server.use(
      http.get("https://data.cioospacific.ca/erddap/tabledap/ECCC_MSC_BUOYS.json", () =>
        HttpResponse.json({
          table: {
            columnNames: [
              "time",
              "avg_wave_hgt_pst20mts",
              "pk_wave_pd_pst20mts",
              "avg_wnd_spd_pst10mts",
            ],
            rows: [
              ["2023-10-01T00:05:00Z", 0.5, 10, 12.2],
              ["2023-10-01T01:05:00Z", 0.4, 9, 13.7],
            ],
          },
        })
      ),
      http.get("https://data.cioospacific.ca/erddap/tabledap/DFO_MEDS_BUOYS.json", () =>
        HttpResponse.json({
          table: {
            columnNames: ["time", "Q_FLAG", "VCAR", "VTPK", "VCMX", "WSPD"],
            rows: [["2023-10-01T00:20:00Z", 1, 0.9, 11, 1.5, 4]],
          },
        })
      ),
      http.get(OSMC_URL, ({ request }) => {
        osmcUrl = request.url;
        return HttpResponse.json({
          table: {
            columnNames: ["time", "wvht", "windspd", "winddir", "sst", "atmp", "slp"],
            rows: [
              ["2023-10-01T00:00:00Z", 0.8, 3, 60, 15.1, 15, 1022.4],
              ["2023-10-01T01:00:00Z", 0.7, 4, 70, 15.1, 15, 1022.5],
              ["2023-10-01T02:00:00Z", 0.8, 5, 80, null, 14.4, 1022.1],
            ],
          },
        });
      })
    );

    const result = await fetchEcBuoyHistory(
      "44258",
      new Date("2023-10-01T00:00:00Z"),
      new Date("2023-10-02T00:00:00Z")
    );

    // OSMC's server refuses quotes and comparison signs that aren't encoded.
    expect(osmcUrl).toContain("platform_code=%2244258%22");
    expect(osmcUrl).toContain("time%3E%3D2023-10-01T00:00:00.000Z");
    expect(result.map((r) => r.timestamp)).toEqual([
      new Date("2023-10-01T00:05:00Z"),
      new Date("2023-10-01T01:05:00Z"),
      new Date("2023-10-01T02:00:00Z"),
    ]);
    // The report archive's own readings stay; MEDS fills before OSMC.
    expect(result[0]).toMatchObject({
      meanWaveHeightM: 0.5,
      peakWavePeriodS: 10,
      sigWaveHeightM: 0.9,
      maxWaveHeightM: 1.5,
      windDirDeg: 60,
      seaTempC: 15.1,
    });
    expect(result[1]).toMatchObject({
      meanWaveHeightM: 0.4,
      sigWaveHeightM: 0.7,
      peakWavePeriodS: 9,
    });
    expect(result[1].maxWaveHeightM).toBeUndefined();
    expect(result[2]).toMatchObject({ sigWaveHeightM: 0.8, windSpeedKmh: 18, pressureHpa: 1022.1 });
    expect(result[2].seaTempC).toBeUndefined();
  });

  it("converts climate archive wind direction from tens of degrees", () => {
    expect(
      parseClimateHour("CAOS", {
        UTC_DATE: "2025-07-01T04:00:00",
        WIND_SPEED: 6,
        WIND_DIRECTION: 36,
        TEMP: 13.2,
      })
    ).toMatchObject({
      stationId: "CAOS",
      timestamp: new Date("2025-07-01T04:00:00Z"),
      windSpeedKmh: 6,
      windDirDeg: 0,
      airTempC: 13.2,
    });
    expect(parseClimateHour("CAOS", { WIND_SPEED: 0, WIND_DIRECTION: 0 }).windDirDeg).toBe(
      undefined
    );
  });
});

describe("Candhis history", () => {
  it("asks the archive view for each month within the station page's session", async () => {
    const requests: string[] = [];
    server.use(
      http.get("https://candhis.cerema.fr/_public_/campagne.php", () =>
        HttpResponse.html("", { headers: { "Set-Cookie": "PHPSESSID=abc; path=/" } })
      ),
      http.post("https://candhis.cerema.fr/_public_/campagne.php", async ({ request }) => {
        const form = new URLSearchParams(await request.text());
        requests.push(`${request.headers.get("Cookie")} ${form.get("inputDate")}`);
        return HttpResponse.html(String.raw`
          <h4>Campagne  97501 Saint-Pierre et Miquelon</h4>
          <script>
            arrDataPHP[0] = eval('[["2025-10-31 23:30",2.3,"<b>H1\/3 (m)<\/b>"],["2025-11-01 00:00",2.4,"<b>H1\/3 (m)<\/b>"]]');
          </script>`);
      })
    );

    const result = await fetchCandhisHistory(
      CANDHIS_STATION.stationId,
      new Date("2025-10-31T00:00:00Z"),
      new Date("2025-11-02T00:00:00Z")
    );

    expect(requests).toEqual([
      "PHPSESSID=abc 31/10/2025 - 31/10/2025",
      "PHPSESSID=abc 01/11/2025 - 01/11/2025",
    ]);
    // Each month keeps only its own readings, so nothing is counted twice.
    expect(result.map((o) => [o.timestamp, o.sigWaveHeightM])).toEqual([
      [new Date("2025-10-31T23:30:00Z"), 2.3],
      [new Date("2025-11-01T00:00:00Z"), 2.4],
    ]);
  });
});

describe("NERACOOS history", () => {
  it("joins weather and waves taken at the same time, dropping suspect readings", async () => {
    const table = (columnNames: string[], rows: unknown[][]) =>
      HttpResponse.json({ table: { columnNames, rows } });
    server.use(
      http.get("https://data.neracoos.org/erddap/tabledap/M01_met.json", () =>
        table(
          [
            "time",
            "wind_speed",
            "wind_speed_qc_agg",
            "wind_gust",
            "wind_gust_qc_agg",
            "wind_direction",
            "wind_direction_qc_agg",
            "barometric_pressure",
            "barometric_pressure_qc_agg",
          ],
          [
            ["2022-07-01T00:00:00Z", 5, 1, 6, 1, 190, 1, 1012, 3],
            ["2022-07-01T00:10:00Z", 4, 1, 5, 1, 185, 1, 1012, 1],
          ]
        )
      ),
      http.get("https://data.neracoos.org/erddap/tabledap/M01_waves.json", () =>
        table(
          [
            "time",
            "significant_wave_height",
            "significant_wave_height_qc_agg",
            "mean_wave_direction",
            "mean_wave_direction_qc_agg",
          ],
          [["2022-07-01T00:00:00Z", 0.66, 1, 124, 1]]
        )
      ),
      http.get(
        "https://data.neracoos.org/erddap/tabledap/M01_ocean_001m.json",
        () => new HttpResponse(null, { status: 404 })
      )
    );

    const result = await fetchNeracoosHistory(
      "M01",
      new Date("2022-07-01T00:00:00Z"),
      new Date("2022-07-02T00:00:00Z")
    );

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      stationId: "M01",
      source: "neracoos",
      windSpeedKmh: 18,
      windGustKmh: 21.6,
      windDirDeg: 190,
      sigWaveHeightM: 0.66,
      waveDirDeg: 124,
    });
    // Flag 3 marks the pressure as suspect.
    expect(result[0].pressureHpa).toBeUndefined();
    expect(result[1]).toMatchObject({ windSpeedKmh: 14.4, pressureHpa: 1012 });
  });
});

describe("NERACOOS stations", () => {
  it("lists each buoy at its latest position with a link to its page", async () => {
    server.use(
      http.get("https://data.neracoos.org/erddap/tabledap/:dataset", ({ params }) =>
        HttpResponse.json({
          table: {
            columnNames: ["time", "latitude", "longitude"],
            rows: [["2026-12-09T23:00:00Z", params.dataset === "M01_met.json" ? 43.49 : 44.1, -68]],
          },
        })
      )
    );

    const stations = await listNeracoosStations();

    expect(stations).toEqual([
      expect.objectContaining({
        stationId: "M01",
        source: "neracoos",
        stationName: "Jordan Basin",
        latitude: 43.49,
        webUrl: "https://mariners.neracoos.org/platform/M01",
      }),
      expect.objectContaining({
        stationId: "I01",
        stationName: "Eastern Maine Shelf",
        latitude: 44.1,
      }),
    ]);
  });
});
