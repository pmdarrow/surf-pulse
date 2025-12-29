PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_stations` (
	`station_id` text NOT NULL,
	`source` text NOT NULL,
	`station_name` text,
	`station_type` text NOT NULL,
	`latitude` real,
	`longitude` real,
	`is_active` integer,
	`created_at` text DEFAULT '(datetime(''now''))' NOT NULL,
	`updated_at` text DEFAULT '(datetime(''now''))' NOT NULL,
	PRIMARY KEY(`station_id`, `source`)
);
--> statement-breakpoint
INSERT INTO `__new_stations`("station_id", "source", "station_name", "station_type", "latitude", "longitude", "is_active", "created_at", "updated_at") SELECT "station_id", "source", "station_name", "station_type", "latitude", "longitude", "is_active", "created_at", "updated_at" FROM `stations`;--> statement-breakpoint
DROP TABLE `stations`;--> statement-breakpoint
ALTER TABLE `__new_stations` RENAME TO `stations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `observations` DROP COLUMN `station_name`;--> statement-breakpoint
ALTER TABLE `observations` DROP COLUMN `latitude`;--> statement-breakpoint
ALTER TABLE `observations` DROP COLUMN `longitude`;--> statement-breakpoint
ALTER TABLE `observations` DROP COLUMN `elevation_m`;