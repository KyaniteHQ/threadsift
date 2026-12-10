CREATE TABLE `pending_owner_keys` (
	`flow` text PRIMARY KEY NOT NULL,
	`key_digest` text NOT NULL,
	`proof_digest` text NOT NULL,
	`revoke_tokens` integer NOT NULL,
	CONSTRAINT "pending_owner_key_flow" CHECK("pending_owner_keys"."flow" in ('setup', 'reset', 'change')),
	CONSTRAINT "pending_owner_key_revoke" CHECK("pending_owner_keys"."revoke_tokens" in (0, 1) and ("pending_owner_keys"."flow" = 'reset' or "pending_owner_keys"."revoke_tokens" = 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pending_owner_keys_key_digest_unique` ON `pending_owner_keys` (`key_digest`);--> statement-breakpoint
DROP TABLE `throttles`;--> statement-breakpoint
ALTER TABLE `owner` ADD `key_digest` text;--> statement-breakpoint
ALTER TABLE `owner` DROP COLUMN `password_hash`;