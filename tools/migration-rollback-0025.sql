ALTER TABLE `items` DROP COLUMN `reading_progress`;
DELETE FROM `d1_migrations` WHERE `name` = '0025_reading_progress.sql';
