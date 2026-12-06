DROP TABLE `x_checks`;
ALTER TABLE `threads` DROP COLUMN `follow_up_ids`;
ALTER TABLE `x_api_settings` DROP COLUMN `check_limit_micros`;
ALTER TABLE `x_api_spend` DROP COLUMN `check_micros`;
DELETE FROM `d1_migrations` WHERE `name` = '0023_x_check.sql';
