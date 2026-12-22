CREATE TABLE `item_file_objects` (
	`id` text PRIMARY KEY NOT NULL,
	`restore_id` integer NOT NULL,
	`key` text NOT NULL,
	`published` integer DEFAULT false NOT NULL,
	`absent` integer NOT NULL,
	FOREIGN KEY (`restore_id`) REFERENCES `restores`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "item_file_objects_id" CHECK(length("item_file_objects"."id") = 32 and "item_file_objects"."id" not glob '*[^0-9a-f]*'),
	CONSTRAINT "item_file_objects_key" CHECK("item_file_objects"."key" glob 'items/[1-9]*/?*'),
	CONSTRAINT "item_file_objects_published" CHECK("item_file_objects"."published" in (0, 1)),
	CONSTRAINT "item_file_objects_absent" CHECK("item_file_objects"."absent" in (0, 1))
);
--> statement-breakpoint
CREATE INDEX `item_file_objects_copies` ON `item_file_objects` (`key`,`restore_id`);--> statement-breakpoint
CREATE INDEX `item_file_objects_run` ON `item_file_objects` (`restore_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `item_file_objects_current` ON `item_file_objects` (`restore_id`,`key`) WHERE "item_file_objects"."published" = 1;--> statement-breakpoint
ALTER TABLE `file_cleaning` ADD `object_cursor` text;--> statement-breakpoint
ALTER TABLE `file_cleaning` ADD `mapping_cursor` text;--> statement-breakpoint
ALTER TABLE `restores` ADD `part_manifest` text;--> statement-breakpoint
ALTER TABLE `restores` ADD `parts_released` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `restores` ADD `generation_files` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TRIGGER restores_initial_layout
BEFORE INSERT ON restores
WHEN NEW.generation_files <> 0 OR NEW.parts_released <> 0 OR NEW.phase GLOB 'generation-*'
  OR (NEW.part_manifest IS NOT NULL AND (NEW.state <> 'uploading' OR NEW.part_manifest <> '{}'))
BEGIN
  SELECT RAISE(ABORT, 'Invalid initial Restore layout');
END;
--> statement-breakpoint
CREATE TRIGGER restores_frozen_upload
BEFORE UPDATE ON restores
WHEN (OLD.state <> 'uploading' AND NEW.state = 'uploading')
  OR (OLD.state <> 'uploading' AND (NEW.part_manifest IS NOT OLD.part_manifest OR NEW.generation_files <> OLD.generation_files))
  OR (OLD.state = 'uploading' AND OLD.part_manifest IS NOT NULL AND NEW.state = 'failed' AND NEW.parts_released <> 1)
  OR (OLD.state = 'uploading' AND NEW.state <> 'running' AND NEW.generation_files <> 0)
  OR (OLD.state = 'uploading' AND NEW.state <> 'uploading' AND NEW.part_manifest IS NOT OLD.part_manifest)
  OR (NEW.generation_files = 0 AND NEW.phase GLOB 'generation-*')
  OR (NEW.generation_files = 1 AND NEW.state IN ('running','paused','done','failed')
      AND NEW.phase NOT IN ('generation-check','generation-tables','generation-files','generation-search','generation-highlights','generation-finish'))
  OR NEW.generation_files NOT IN (0, 1) OR NEW.parts_released NOT IN (0, 1)
  OR (NEW.generation_files <> 0 AND NEW.part_manifest IS NULL)
  OR (NEW.state = 'running' AND NEW.parts_released = 1)
  OR ((OLD.part_manifest IS NULL) <> (NEW.part_manifest IS NULL))
  OR (OLD.state = 'uploading' AND NEW.state = 'uploading' AND OLD.part_manifest IS NOT NULL AND NEW.part_manifest IS OLD.part_manifest)
  OR (OLD.state = 'uploading' AND NEW.state = 'running' AND OLD.part_manifest IS NULL AND NEW.phase <> 'check')
  OR (OLD.state = 'uploading' AND NEW.state = 'running' AND OLD.part_manifest IS NOT NULL
      AND (NEW.generation_files <> 1 OR NEW.phase <> 'generation-check' OR NEW.part_manifest IS NOT OLD.part_manifest))
  OR (OLD.parts_released = 1 AND NEW.parts_released <> 1)
BEGIN
  SELECT RAISE(ABORT, 'Restore upload is frozen');
END;
