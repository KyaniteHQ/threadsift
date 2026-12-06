UPDATE `items` SET `digest_failed` = CASE WHEN `digest_failure` IS NOT NULL THEN 1 ELSE 0 END;
ALTER TABLE `items` DROP COLUMN `digest_failure`;
DELETE FROM `d1_migrations` WHERE `name` = '0024_digest_failure.sql';
