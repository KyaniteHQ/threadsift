ALTER TABLE `items` DROP COLUMN `digest_failed`;--> statement-breakpoint
ALTER TABLE `items` DROP COLUMN `read_state`;--> statement-breakpoint
UPDATE `restores` SET `restored` = json_remove(`restored`, '$."open-unrecorded"');
