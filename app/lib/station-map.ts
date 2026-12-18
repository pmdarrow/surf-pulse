import type { Observation, Station } from "@db/schema";
import type { StationChipData } from "@/components/station-map/types";
import { getStationUrl, toTitleCase } from "./formatting";
import { parseReportingMinutes, type ReportingSchedule } from "./missed-reports";
import { stationKey, type TrackedStation } from "./stations";

export interface MapStation extends StationChipData {
  latitude: number;
  longitude: number;
  source: string;
  stationId: string;
  timestamp: string | null;
  windTimestamp: string | null;
  waveTimestamp: string | null;
  waveOnly?: boolean;
  webUrl: string | null;
  airTempC?: number | null;
  seaTempC?: number | null;
  /** When the station reports, so readings it missed can be shown. */
  schedule?: ReportingSchedule | null;
}

type MapReading = Pick<
  Observation,
  | "timestamp"
  | "windSpeedKmh"
  | "windGustKmh"
  | "windDirDeg"
  | "sigWaveHeightM"
  | "peakWavePeriodS"
  | "sigWavePeriodS"
  | "meanWavePeriodS"
  | "maxWavePeriodS"
  | "waveDirDeg"
> &
  Partial<Pick<Observation, "airTempC" | "seaTempC">>;
type MapMetadata = Pick<
  Station,
  "stationName" | "displayName" | "stationType" | "latitude" | "longitude" | "webUrl"
> &
  Partial<Pick<Station, "reportingMinutes" | "reportingIntervalMinutes">>;

/** Adapt stored observations without inventing readings for missing fields. */
export function toMapStation(
  tracked: TrackedStation,
  station: MapMetadata | undefined,
  readings: MapReading[],
  now: Date
): MapStation | null {
  const latitude = station?.latitude ?? tracked.fallback?.latitude;
  const longitude = station?.longitude ?? tracked.fallback?.longitude;
  if (
    latitude == null ||
    longitude == null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }

  const kind = (station?.stationType ?? tracked.fallback?.stationType) === "land" ? "wind" : "buoy";
  const ordered = [...readings].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const observation = ordered[0];
  const windObservation = ordered.find((reading) =>
    [reading.windSpeedKmh, reading.windGustKmh, reading.windDirDeg].some((value) => value != null)
  );
  const waveObservation = ordered.find((reading) =>
    [
      reading.sigWaveHeightM,
      reading.peakWavePeriodS,
      reading.sigWavePeriodS,
      reading.meanWavePeriodS,
      reading.maxWavePeriodS,
      reading.waveDirDeg,
    ].some((value) => value != null)
  );
  const isStale = (timestamp: string | undefined) => {
    const age = timestamp ? now.getTime() - new Date(timestamp).getTime() : NaN;
    return !Number.isFinite(age) || age > 90 * 60 * 1000;
  };

  return {
    id: stationKey(tracked),
    name:
      station?.displayName?.trim() ||
      tracked.displayName ||
      (station?.stationName
        ? toTitleCase(station.stationName)
        : (tracked.fallback?.name ?? tracked.stationId)),
    kind,
    latitude,
    longitude,
    source: tracked.source,
    stationId: tracked.stationId,
    timestamp: observation?.timestamp ?? null,
    windTimestamp: windObservation?.timestamp ?? null,
    waveTimestamp: kind === "buoy" ? (waveObservation?.timestamp ?? null) : null,
    waveOnly: tracked.waveOnly,
    webUrl: station?.webUrl ?? getStationUrl(tracked.source, tracked.stationId),
    airTempC: ordered.find((reading) => reading.airTempC != null)?.airTempC ?? null,
    seaTempC: ordered.find((reading) => reading.seaTempC != null)?.seaTempC ?? null,
    schedule: station?.reportingIntervalMinutes
      ? {
          intervalMinutes: station.reportingIntervalMinutes,
          minutes: parseReportingMinutes(station.reportingMinutes),
        }
      : null,
    stale:
      (!tracked.waveOnly && isStale(windObservation?.timestamp)) ||
      (kind === "buoy" && isStale(waveObservation?.timestamp)),
    wind: windObservation
      ? {
          speedKmh: windObservation.windSpeedKmh,
          gustKmh: windObservation.windGustKmh,
          dirDeg: windObservation.windDirDeg,
        }
      : null,
    swell:
      kind === "buoy" && waveObservation
        ? {
            heightM: waveObservation.sigWaveHeightM,
            periodS:
              waveObservation.sigWavePeriodS ??
              waveObservation.peakWavePeriodS ??
              waveObservation.maxWavePeriodS ??
              waveObservation.meanWavePeriodS,
            dirDeg: waveObservation.waveDirDeg,
          }
        : null,
  };
}
