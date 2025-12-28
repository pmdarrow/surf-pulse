/**
 * Base data classes for normalized weather/ocean observations.
 */

/**
 * Normalized observation data from any weather/ocean data source.
 *
 * All units are standardized:
 * - Wind speed: km/h
 * - Wave height: meters
 * - Wave period: seconds
 * - Temperature: Celsius
 * - Pressure: hPa
 * - Directions: degrees (0-360)
 */
export interface ObservationData {
  // Identity
  stationId: string;
  source: "environment_canada" | "luna_ocean" | "smart_atlantic";
  stationName?: string;

  // Location
  latitude?: number;
  longitude?: number;
  elevationM?: number;

  // Time
  timestamp?: Date; // Always UTC

  // Wind (km/h)
  windSpeedKmh?: number;
  windGustKmh?: number;
  windDirDeg?: number;

  // Waves (meters, seconds)
  sigWaveHeightM?: number;
  maxWaveHeightM?: number;
  sigWavePeriodS?: number;
  peakWavePeriodS?: number;
  meanWavePeriodS?: number;
  maxWavePeriodS?: number;
  waveDirDeg?: number;
  waveSpreadDeg?: number;

  // Temperature (Celsius)
  airTempC?: number;
  seaTempC?: number;
  dewPointC?: number;
  windChillC?: number;
  humidexC?: number;
  maxTemp1hrC?: number;
  minTemp1hrC?: number;

  // Atmosphere
  humidityPct?: number;
  pressureHpa?: number; // Sea level pressure preferred

  // Precipitation (land stations)
  precip1hrMm?: number;
  precip24hrMm?: number;
  snowDepthCm?: number;

  // Ocean currents/tide
  currentSpeedMs?: number;
  currentDirDeg?: number;
  tideHeightM?: number;
}
