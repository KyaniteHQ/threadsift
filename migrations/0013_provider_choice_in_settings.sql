CREATE TABLE `__new_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`base_url` text,
	`model` text,
	`sealed_key` text,
	`effort` text,
	`cli_choice` text,
	CONSTRAINT "settings_is_one_row" CHECK("__new_settings"."id" = 1),
	CONSTRAINT "settings_http_columns" CHECK("__new_settings"."provider" not in ('openai-compatible', 'openrouter', 'anthropic', 'openai', 'xai') or ("__new_settings"."base_url" is not null and "__new_settings"."model" is not null and "__new_settings"."cli_choice" is null and ("__new_settings"."sealed_key" is not null or "__new_settings"."provider" in ('openai-compatible')))),
	CONSTRAINT "settings_binding_columns" CHECK("__new_settings"."provider" not in ('workers-ai') or ("__new_settings"."base_url" is null and "__new_settings"."sealed_key" is null and "__new_settings"."model" is not null and "__new_settings"."effort" is null and "__new_settings"."cli_choice" is null)),
	CONSTRAINT "settings_cli_columns" CHECK("__new_settings"."provider" not in ('claude-code', 'codex') or ("__new_settings"."base_url" is null and "__new_settings"."sealed_key" is null and "__new_settings"."cli_choice" is not null and "__new_settings"."cli_choice" in ('recommended', 'cli-defaults', 'custom') and (("__new_settings"."cli_choice" = 'custom' and ("__new_settings"."model" is not null or "__new_settings"."effort" is not null)) or ("__new_settings"."cli_choice" <> 'custom' and "__new_settings"."model" is null and "__new_settings"."effort" is null)))),
	CONSTRAINT "settings_bot_columns" CHECK("__new_settings"."provider" not in ('grok-bot') or ("__new_settings"."base_url" is null and "__new_settings"."model" is null and "__new_settings"."sealed_key" is null and "__new_settings"."effort" is null and "__new_settings"."cli_choice" is null)),
	CONSTRAINT "settings_no_empty_text" CHECK(("__new_settings"."model" is null or "__new_settings"."model" <> '') and ("__new_settings"."sealed_key" is null or "__new_settings"."sealed_key" <> '') and ("__new_settings"."effort" is null or "__new_settings"."effort" <> '')),
	CONSTRAINT "settings_effort_provider" CHECK("__new_settings"."effort" is null or "__new_settings"."provider" in ('openrouter', 'anthropic', 'xai', 'claude-code', 'codex'))
);
--> statement-breakpoint
INSERT INTO `__new_settings`("id", "provider", "base_url", "model", "sealed_key", "effort", "cli_choice")
SELECT "id", "provider", "base_url", "model", "sealed_key", "effort", "cli_choice"
FROM `settings`
WHERE NOT EXISTS (SELECT 1 FROM `grok_bot_settings` WHERE `id` = 1 AND `use_as_provider` = 1);--> statement-breakpoint
INSERT INTO `__new_settings`("id", "provider")
SELECT 1, 'grok-bot'
FROM `grok_bot_settings`
WHERE `id` = 1 AND `use_as_provider` = 1;--> statement-breakpoint
DROP TABLE `settings`;--> statement-breakpoint
ALTER TABLE `__new_settings` RENAME TO `settings`;--> statement-breakpoint
CREATE TRIGGER `settings_revision_delete` AFTER DELETE ON `settings` BEGIN
	UPDATE `ai_settings_revision` SET `revision` = `revision` + 1 WHERE `id` = 1;
END;--> statement-breakpoint
CREATE TRIGGER `settings_revision_insert` AFTER INSERT ON `settings` BEGIN
	UPDATE `ai_settings_revision` SET `revision` = `revision` + 1 WHERE `id` = 1;
END;--> statement-breakpoint
CREATE TRIGGER `settings_revision_update` AFTER UPDATE ON `settings` BEGIN
	UPDATE `ai_settings_revision` SET `revision` = `revision` + 1 WHERE `id` = 1;
END;--> statement-breakpoint
ALTER TABLE `grok_bot_settings` DROP COLUMN `use_as_provider`;