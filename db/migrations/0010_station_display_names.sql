ALTER TABLE `stations` ADD `display_name` text;--> statement-breakpoint

WITH `names` (`source`, `station_id`, `display_name`) AS (
  VALUES
    ('environment_canada', 'CACP', 'Baccaro Point'),
    ('environment_canada', 'CWBV', 'Beaver Island'),
    ('environment_canada', 'CWEF', 'St. Paul Island'),
    ('environment_canada', 'CWRN', 'Hart Island'),
    ('environment_canada', 'CYQY', 'Sydney Airport'),
    ('ndbc', '44011', 'Georges Bank'),
    ('ndbc', '44027', 'Jonesport'),
    ('ndbc', '44034', 'Eastern Maine Shelf'),
    ('ndbc', '44037', 'Jordan Basin')
)
UPDATE `stations`
SET `display_name` = `names`.`display_name`
FROM `names`
WHERE `stations`.`source` = `names`.`source`
  AND `stations`.`station_id` = `names`.`station_id`
  AND `stations`.`display_name` IS NULL;
