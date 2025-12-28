import {
  sqliteTable,
  text,
  integer,
  real,
  primaryKey,
} from "drizzle-orm/sqlite-core";

export const stations = sqliteTable("stations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: text("type", { enum: ["buoy", "land"] }).notNull(),
  location: text("location").notNull(),
  createdAt: text("created_at").default("(datetime('now'))"),
});

export type Station = typeof stations.$inferSelect;
export type NewStation = typeof stations.$inferInsert;

export const observations = sqliteTable(
  "observations",
  {
    // Identity (composite primary key)
    stationId: text("station_id").notNull(),
    source: text("source", {
      enum: ["environment_canada", "luna_ocean", "smart_atlantic"],
    }).notNull(),
    timestamp: text("timestamp").notNull(),

    stationName: text("station_name"),

    // Location
    latitude: real("latitude"),
    longitude: real("longitude"),
    elevationM: real("elevation_m"),

    // Wind (km/h)
    windSpeedKmh: real("wind_speed_kmh"),
    windGustKmh: real("wind_gust_kmh"),
    windDirDeg: real("wind_dir_deg"),

    // Waves (meters, seconds)
    sigWaveHeightM: real("sig_wave_height_m"),
    maxWaveHeightM: real("max_wave_height_m"),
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
    scrapedAt: text("scraped_at").notNull().default("(datetime('now'))"),
  },
  (table) => [primaryKey({ columns: [table.stationId, table.source, table.timestamp] })]
);

export type Observation = typeof observations.$inferSelect;
export type NewObservation = typeof observations.$inferInsert;
