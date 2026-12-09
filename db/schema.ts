import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, real, primaryKey, index } from "drizzle-orm/sqlite-core";

/**
 * Stations table - stores station/buoy metadata.
 * Matches the StationInfo interface from scrapers.
 */
export const stations = sqliteTable(
  "stations",
  {
    // Identity (composite primary key)
    stationId: text("station_id").notNull(),
    source: text("source", {
      enum: ["environment_canada", "luna_ocean", "ndbc", "smart_atlantic", "candhis", "neracoos"],
    }).notNull(),

    // Metadata
    stationName: text("station_name"),
    // Curated name for the app. Station imports only update stationName.
    displayName: text("display_name"),
    stationType: text("station_type", { enum: ["buoy", "land"] }).notNull(),

    // Location
    latitude: real("latitude"),
    longitude: real("longitude"),

    // Status
    isActive: integer("is_active", { mode: "boolean" }),

    // External URL for this station's web page (e.g. SmartAtlantic station page)
    webUrl: text("web_url"),

    // Reporting interval (detected from historical observations)
    // JSON array of typical minutes past the hour, e.g., "[5]" for :05 hourly, "[24,54]" for twice hourly
    // Null if the station has a drifting schedule (reports at varying minutes).
    // Note: Drifting schedules typically indicate a struggling/failing station (power issues,
    // frequent resets, poor connectivity) rather than intentional design.
    reportingMinutes: text("reporting_minutes"),
    // Interval between observations in minutes (e.g., 60 for hourly, 30 for twice hourly)
    // Populated for all stations, useful for drifting stations where reportingMinutes is null
    reportingIntervalMinutes: integer("reporting_interval_minutes"),
    // When the reporting interval was last detected
    reportingIntervalDetectedAt: text("reporting_interval_detected_at"),

    // Available fields (detected from historical observations)
    // JSON array of field names that this station reports, e.g., ["windSpeedKmh", "sigWaveHeightM"]
    availableFields: text("available_fields"),
    // When the available fields were last detected
    availableFieldsDetectedAt: text("available_fields_detected_at"),

    // Timestamp of the most recent observation (updated during scrape)
    latestObservationAt: text("latest_observation_at"),

    // Timestamps
    createdAt: text("created_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [primaryKey({ columns: [table.stationId, table.source] })]
);

export type Station = typeof stations.$inferSelect;
export type NewStation = typeof stations.$inferInsert;

/**
 * Observations table - stores time-series observation data.
 * Matches the ObservationData interface from scrapers.
 */
export const observations = sqliteTable(
  "observations",
  {
    // Identity (composite primary key) - references stations(station_id, source)
    stationId: text("station_id").notNull(),
    source: text("source", {
      enum: ["environment_canada", "luna_ocean", "ndbc", "smart_atlantic", "candhis", "neracoos"],
    }).notNull(),
    timestamp: text("timestamp").notNull(),

    // Wind (km/h)
    windSpeedKmh: real("wind_speed_kmh"),
    windGustKmh: real("wind_gust_kmh"),
    maxAvgWindSpeedKmh: real("max_avg_wind_speed_kmh"),
    windDirDeg: real("wind_dir_deg"),

    // Waves (meters, seconds)
    sigWaveHeightM: real("sig_wave_height_m"),
    maxWaveHeightM: real("max_wave_height_m"),
    meanWaveHeightM: real("mean_wave_height_m"),
    peakWaveHeightM: real("peak_wave_height_m"),
    maxAvgWaveHeightM: real("max_avg_wave_height_m"),
    maxAvgWavePeriodS: real("max_avg_wave_period_s"),
    sigWavePeriodS: real("sig_wave_period_s"),
    peakWavePeriodS: real("peak_wave_period_s"),
    meanWavePeriodS: real("mean_wave_period_s"),
    maxWavePeriodS: real("max_wave_period_s"),
    waveDirDeg: real("wave_dir_deg"),
    waveSpreadDeg: real("wave_spread_deg"),

    // Temperature (Celsius)
    airTempC: real("air_temp_c"),
    seaTempC: real("sea_temp_c"),
    dewPointC: real("dew_point_c"),
    windChillC: real("wind_chill_c"),
    humidexC: real("humidex_c"),
    maxTemp1hrC: real("max_temp_1hr_c"),
    minTemp1hrC: real("min_temp_1hr_c"),

    // Atmosphere
    humidityPct: real("humidity_pct"),
    pressureHpa: real("pressure_hpa"),

    // Precipitation (land stations)
    precip1hrMm: real("precip_1hr_mm"),
    precip24hrMm: real("precip_24hr_mm"),
    snowDepthCm: real("snow_depth_cm"),

    // Ocean currents/tide
    currentSpeedMs: real("current_speed_ms"),
    currentDirDeg: real("current_dir_deg"),
    tideHeightM: real("tide_height_m"),

    // Metadata
    scrapedAt: text("scraped_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    primaryKey({ columns: [table.stationId, table.source, table.timestamp] }),
    // Index for time-range queries (e.g., "observations from the last 8 hours")
    index("idx_observations_timestamp").on(table.timestamp),
  ]
);

export type Observation = typeof observations.$inferSelect;
export type NewObservation = typeof observations.$inferInsert;
