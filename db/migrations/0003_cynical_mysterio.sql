PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_observations` (
	`station_id` text NOT NULL,
	`source` text NOT NULL,
	`timestamp` text NOT NULL,
	`wind_speed_kmh` real,
	`wind_gust_kmh` real,
	`wind_dir_deg` real,
	`sig_wave_height_m` real,
	`max_wave_height_m` real,
	`sig_wave_period_s` real,
	`peak_wave_period_s` real,
	`mean_wave_period_s` real,
	`max_wave_period_s` real,
	`wave_dir_deg` real,
	`wave_spread_deg` real,
	`air_temp_c` real,
	`sea_temp_c` real,
	`dew_point_c` real,
	`wind_chill_c` real,
	`humidex_c` real,
	`max_temp_1hr_c` real,
	`min_temp_1hr_c` real,
	`humidity_pct` real,
	`pressure_hpa` real,
	`precip_1hr_mm` real,
	`precip_24hr_mm` real,
	`snow_depth_cm` real,
	`current_speed_ms` real,
	`current_dir_deg` real,
	`tide_height_m` real,
	`scraped_at` text DEFAULT (datetime('now')) NOT NULL,
	PRIMARY KEY(`station_id`, `source`, `timestamp`)
);
--> statement-breakpoint
INSERT INTO `__new_observations`("station_id", "source", "timestamp", "wind_speed_kmh", "wind_gust_kmh", "wind_dir_deg", "sig_wave_height_m", "max_wave_height_m", "sig_wave_period_s", "peak_wave_period_s", "mean_wave_period_s", "max_wave_period_s", "wave_dir_deg", "wave_spread_deg", "air_temp_c", "sea_temp_c", "dew_point_c", "wind_chill_c", "humidex_c", "max_temp_1hr_c", "min_temp_1hr_c", "humidity_pct", "pressure_hpa", "precip_1hr_mm", "precip_24hr_mm", "snow_depth_cm", "current_speed_ms", "current_dir_deg", "tide_height_m", "scraped_at") SELECT "station_id", "source", "timestamp", "wind_speed_kmh", "wind_gust_kmh", "wind_dir_deg", "sig_wave_height_m", "max_wave_height_m", "sig_wave_period_s", "peak_wave_period_s", "mean_wave_period_s", "max_wave_period_s", "wave_dir_deg", "wave_spread_deg", "air_temp_c", "sea_temp_c", "dew_point_c", "wind_chill_c", "humidex_c", "max_temp_1hr_c", "min_temp_1hr_c", "humidity_pct", "pressure_hpa", "precip_1hr_mm", "precip_24hr_mm", "snow_depth_cm", "current_speed_ms", "current_dir_deg", "tide_height_m", "scraped_at" FROM `observations`;--> statement-breakpoint
DROP TABLE `observations`;--> statement-breakpoint
ALTER TABLE `__new_observations` RENAME TO `observations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `idx_observations_timestamp` ON `observations` (`timestamp`);--> statement-breakpoint
CREATE TABLE `__new_stations` (
	`station_id` text NOT NULL,
	`source` text NOT NULL,
	`station_name` text,
	`station_type` text NOT NULL,
	`latitude` real,
	`longitude` real,
	`is_active` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	PRIMARY KEY(`station_id`, `source`)
);
--> statement-breakpoint
INSERT INTO `__new_stations`("station_id", "source", "station_name", "station_type", "latitude", "longitude", "is_active", "created_at", "updated_at") SELECT "station_id", "source", "station_name", "station_type", "latitude", "longitude", "is_active", "created_at", "updated_at" FROM `stations`;--> statement-breakpoint
DROP TABLE `stations`;--> statement-breakpoint
ALTER TABLE `__new_stations` RENAME TO `stations`;