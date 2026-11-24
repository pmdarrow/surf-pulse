import { describe, expect, it } from "vitest";
import { toMapStation } from "../station-map";
import { TRACKED_STATIONS, type TrackedStation } from "../stations";

const tracked: TrackedStation = { source: "environment_canada", stationId: "44258" };
const now = new Date("2026-10-08T12:00:00Z");
const metadata = {
  stationName: "HALIFAX HARBOUR",
  displayName: null,
  stationType: "buoy" as const,
  latitude: 44.5017,
  longitude: -63.4026,
  webUrl: null,
};
const reading = {
  timestamp: "2026-10-08T11:00:00Z",
  windSpeedKmh: 0,
  windGustKmh: null,
  windDirDeg: 0,
  sigWaveHeightM: 0,
  peakWavePeriodS: 12,
  sigWavePeriodS: 9,
  meanWavePeriodS: 6,
  maxWavePeriodS: null,
  waveDirDeg: 270,
};

describe("station map readings", () => {
  it("uses the curated station name when set and falls back to the provider name", () => {
    expect(toMapStation(tracked, { ...metadata, displayName: "LaHave Bank" }, [], now)?.name).toBe(
      "LaHave Bank"
    );
    expect(toMapStation(tracked, metadata, [], now)?.name).toBe("Halifax Harbour");
  });

  it("preserves calm readings and from bearings, and prefers significant wave period", () => {
    const station = toMapStation(tracked, metadata, [reading], now);
    expect(station?.wind).toEqual({ speedKmh: 0, gustKmh: null, dirDeg: 0 });
    expect(station?.swell).toEqual({ heightM: 0, periodS: 9, dirDeg: 270 });
    expect(station?.stale).toBe(false);
  });

  it("falls back to peak, then mean period without mixing observations", () => {
    expect(
      toMapStation(tracked, metadata, [{ ...reading, sigWavePeriodS: null }], now)?.swell?.periodS
    ).toBe(12);
    expect(
      toMapStation(
        tracked,
        metadata,
        [{ ...reading, peakWavePeriodS: null, sigWavePeriodS: null }],
        now
      )?.swell?.periodS
    ).toBe(6);
  });

  it("shows a reported maximum period when the buoy has no peak, significant, or mean period", () => {
    const station = toMapStation(
      tracked,
      metadata,
      [
        {
          ...reading,
          peakWavePeriodS: null,
          sigWavePeriodS: null,
          meanWavePeriodS: null,
          maxWavePeriodS: 7,
        },
      ],
      now
    );
    expect(station?.swell?.periodS).toBe(7);
  });

  it("shows HKB at its configured location with a clean name and fresh wave-only readings", () => {
    const hkb = TRACKED_STATIONS.find((s) => s.stationId === "SmartAtlantic_XEOS_hkb_buoy")!;
    const waves = { ...reading, windSpeedKmh: null, windDirDeg: null };
    expect(toMapStation(hkb, undefined, [waves], now)).toMatchObject({
      name: "Meagher's Beach",
      latitude: 44.5973,
      longitude: -63.5427,
      wind: null,
      waveOnly: true,
      stale: false,
    });
    expect(
      toMapStation(hkb, { ...metadata, stationName: "XEOS HKB Buoy Wave Sensor" }, [waves], now)
        ?.name
    ).toBe("Meagher's Beach");
    expect(toMapStation(hkb, undefined, [], now)?.stale).toBe(true);
  });

  it("keeps a buoy visible with missing readings and flags old observations", () => {
    const missing = toMapStation(tracked, metadata, [], now);
    expect(missing?.wind).toBeNull();
    expect(missing?.swell).toBeNull();
    expect(missing?.stale).toBe(true);
    expect(
      toMapStation(tracked, metadata, [{ ...reading, timestamp: "2026-10-08T10:29:00Z" }], now)
        ?.stale
    ).toBe(true);
  });

  it("keeps wind and wave reports separate when the latest row contains only temperatures", () => {
    const waves = { ...reading, timestamp: "2026-10-08T09:00:00Z", waveDirDeg: null };
    const wind = {
      ...reading,
      timestamp: "2026-10-08T11:30:00Z",
      windSpeedKmh: 24,
      sigWaveHeightM: null,
      peakWavePeriodS: null,
      sigWavePeriodS: null,
      meanWavePeriodS: null,
      waveDirDeg: null,
    };
    const latest = {
      ...wind,
      timestamp: "2026-10-08T11:50:00Z",
      windSpeedKmh: null,
      windGustKmh: null,
      windDirDeg: null,
    };
    expect(toMapStation(tracked, metadata, [latest, wind], now)).toMatchObject({
      wind: { speedKmh: 24 },
      swell: null,
    });
    const station = toMapStation(tracked, metadata, [waves, latest, wind], now);
    expect(station?.wind?.speedKmh).toBe(24);
    expect(station?.windTimestamp).toBe(wind.timestamp);
    expect(station?.swell).toEqual({ heightM: 0, periodS: 9, dirDeg: null });
    expect(station?.waveTimestamp).toBe(waves.timestamp);
    expect(station?.timestamp).toBe(latest.timestamp);
    expect(station?.stale).toBe(true);
  });

  it("does not fill missing wave fields from another report", () => {
    const older = { ...reading, timestamp: "2026-10-08T10:50:00Z" };
    const newer = { ...reading, timestamp: "2026-10-08T11:50:00Z", waveDirDeg: null };
    const station = toMapStation(tracked, metadata, [newer, older], now);
    expect(station?.swell?.dirDeg).toBeNull();
    expect(station?.waveTimestamp).toBe(newer.timestamp);
  });

  it("shows only wind at land stations", () => {
    const station = toMapStation(tracked, { ...metadata, stationType: "land" }, [reading], now);
    expect(station?.kind).toBe("wind");
    expect(station?.swell).toBeNull();
  });

  it("uses Jordan Basin's listed location before metadata arrives, then prefers stored coordinates", () => {
    const jordan = TRACKED_STATIONS.find((station) => station.stationId === "44037")!;
    expect(toMapStation(jordan, undefined, [], now)).toMatchObject({
      id: "ndbc:44037",
      name: "Jordan Basin",
      latitude: 43.497,
      longitude: -67.876,
    });
    expect(toMapStation(jordan, metadata, [], now)?.longitude).toBe(metadata.longitude);
  });

  it("omits stations with unknown or invalid coordinates rather than plotting them at zero", () => {
    expect(toMapStation(tracked, undefined, [reading], now)).toBeNull();
    expect(toMapStation(tracked, { ...metadata, latitude: 91 }, [reading], now)).toBeNull();
    expect(toMapStation(tracked, { ...metadata, longitude: NaN }, [reading], now)).toBeNull();
  });
});
